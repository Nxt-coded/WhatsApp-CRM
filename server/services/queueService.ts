import { and, eq, lte, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  campaignRecipients,
  campaigns,
  contacts,
  conversations,
  jobQueue,
  messageEvents,
  messages,
  messageTemplates,
  usageRecords,
} from '../../src/db/schema.ts';
import { sanitizeTemplateVariables } from '../lib/crypto.ts';
import { dispatchWhatsAppMessage } from './whatsappService.ts';

export async function enqueueCampaignSendJobs(tenantId: string, campaignId: string) {
  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.tenantId, tenantId)))
    .limit(1);

  if (!campaign) throw new Error('Campaign not found');

  const recipients = await db
    .select({
      recipient: campaignRecipients,
      contact: contacts,
    })
    .from(campaignRecipients)
    .innerJoin(contacts, eq(campaignRecipients.contactId, contacts.id))
    .where(
      and(
        eq(campaignRecipients.campaignId, campaignId),
        eq(campaignRecipients.tenantId, tenantId),
        eq(campaignRecipients.status, 'pending'),
      ),
    );

  let queuedCount = 0;
  for (const { recipient, contact } of recipients) {
    // Revalidate consent before queueing
    if (contact.consentStatus !== 'opted_in' || contact.deletedAt) {
      await db
        .update(campaignRecipients)
        .set({
          status: 'excluded',
          exclusionReason:
            contact.consentStatus === 'opted_out'
              ? 'contact_opted_out'
              : 'missing_marketing_consent',
        })
        .where(eq(campaignRecipients.id, recipient.id));
      continue;
    }

    const personalized = sanitizeTemplateVariables(campaign.messageBody, contact);
    const idempotencyKey = `camp:${campaignId}:contact:${contact.id}`;

    await db
      .update(campaignRecipients)
      .set({ status: 'queued', personalizedBody: personalized })
      .where(eq(campaignRecipients.id, recipient.id));

    await db
      .insert(jobQueue)
      .values({
        tenantId,
        jobType: 'send_campaign_message',
        idempotencyKey,
        payload: {
          campaignId,
          recipientId: recipient.id,
          contactId: contact.id,
          whatsappAccountId: campaign.whatsappAccountId,
          templateId: campaign.templateId,
          personalizedBody: personalized,
        },
        status: 'queued',
      })
      .onConflictDoNothing({ target: jobQueue.idempotencyKey });

    queuedCount++;
  }

  return { queuedCount };
}

export async function processQueuedJobs(tenantId: string, limit = 25) {
  const now = new Date();
  const jobs = await db
    .select()
    .from(jobQueue)
    .where(
      and(
        eq(jobQueue.tenantId, tenantId),
        eq(jobQueue.status, 'queued'),
        lte(jobQueue.runAfter, now),
      ),
    )
    .limit(limit);

  let processed = 0;
  let failed = 0;
  let cancelled = 0;

  for (const job of jobs) {
    const payload = job.payload as {
      campaignId: string;
      recipientId: string;
      contactId: string;
      whatsappAccountId?: string | null;
      templateId?: string | null;
      personalizedBody: string;
    };

    try {
      await db
        .update(jobQueue)
        .set({ status: 'processing', attempts: job.attempts + 1, updatedAt: new Date() })
        .where(eq(jobQueue.id, job.id));

      // Check campaign state (respect pause/cancel)
      const [campaign] = await db
        .select()
        .from(campaigns)
        .where(and(eq(campaigns.id, payload.campaignId), eq(campaigns.tenantId, tenantId)))
        .limit(1);

      if (!campaign || campaign.status === 'paused' || campaign.status === 'cancelled') {
        await db
          .update(jobQueue)
          .set({ status: campaign?.status === 'cancelled' ? 'cancelled' : 'queued', updatedAt: new Date() })
          .where(eq(jobQueue.id, job.id));
        if (campaign?.status === 'cancelled') cancelled++;
        continue;
      }

      // Check recipient isn't already delivered/sent (never double-send!)
      const [rec] = await db
        .select()
        .from(campaignRecipients)
        .where(eq(campaignRecipients.id, payload.recipientId))
        .limit(1);

      if (!rec || ['sent', 'delivered', 'read', 'cancelled'].includes(rec.status)) {
        await db
          .update(jobQueue)
          .set({ status: 'completed', updatedAt: new Date() })
          .where(eq(jobQueue.id, job.id));
        continue;
      }

      // MANDATORY pre-send opt-out & consent revalidation
      const [contact] = await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, payload.contactId), eq(contacts.tenantId, tenantId)))
        .limit(1);

      if (!contact || contact.consentStatus !== 'opted_in' || contact.deletedAt) {
        await db
          .update(campaignRecipients)
          .set({ status: 'cancelled', exclusionReason: 'opted_out_before_send' })
          .where(eq(campaignRecipients.id, rec.id));
        await db
          .update(jobQueue)
          .set({ status: 'cancelled', lastError: 'Pre-send consent check failed', updatedAt: new Date() })
          .where(eq(jobQueue.id, job.id));
        cancelled++;
        continue;
      }

      // Resolve template info if used
      let templateName: string | undefined;
      let templateLanguage: string | undefined;
      if (payload.templateId) {
        const [tpl] = await db
          .select()
          .from(messageTemplates)
          .where(eq(messageTemplates.id, payload.templateId))
          .limit(1);
        if (tpl && tpl.status !== 'APPROVED') {
          throw new Error('Selected WhatsApp template is not approved for sending.');
        }
        templateName = tpl?.name;
        templateLanguage = tpl?.language;
      }

      const sendResult = await dispatchWhatsAppMessage({
        tenantId,
        accountId: payload.whatsappAccountId,
        toE164: contact.phoneE164,
        messageType: templateName ? 'template' : 'text',
        content: payload.personalizedBody,
        templateName,
        templateLanguage,
        templateVariables: [contact.firstName || contact.fullName, contact.company || '', contact.city || ''],
      });

      if (!sendResult.ok) {
        throw new Error(sendResult.error || 'WhatsApp dispatch failed');
      }

      // Ensure conversation exists
      let convRows = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.tenantId, tenantId), eq(conversations.contactId, contact.id)))
        .limit(1);
      let conv = convRows[0];
      if (!conv) {
        const [createdConv] = await db
          .insert(conversations)
          .values({
            tenantId,
            contactId: contact.id,
            status: 'open',
            unreadCount: 0,
            lastMessagePreview: payload.personalizedBody.slice(0, 140),
            lastMessageDirection: 'outbound',
            lastMessageAt: new Date(),
            isDemo: sendResult.isSimulated,
          })
          .returning();
        conv = createdConv;
      }

      const sendTime = new Date();
      const [insertedMsg] = await db
        .insert(messages)
        .values({
          tenantId,
          conversationId: conv.id,
          contactId: contact.id,
          campaignId: campaign.id,
          whatsappAccountId: payload.whatsappAccountId ?? null,
          templateId: payload.templateId ?? null,
          metaMessageId: sendResult.metaMessageId,
          direction: 'outbound',
          messageType: templateName ? 'template' : 'text',
          content: payload.personalizedBody,
          status: sendResult.isSimulated ? 'delivered' : 'sent',
          readStatusAvailable: false,
          isSimulated: sendResult.isSimulated,
          isDemo: sendResult.isSimulated,
          idempotencyKey: job.idempotencyKey,
          sentAt: sendTime,
          deliveredAt: sendResult.isSimulated ? sendTime : null,
        })
        .returning();

      await db.insert(messageEvents).values({
        tenantId,
        messageId: insertedMsg.id,
        eventType: sendResult.isSimulated ? 'delivered' : 'sent',
        metaEventId: `evt_${sendResult.metaMessageId}`,
        isSimulated: sendResult.isSimulated,
        payload: { mode: sendResult.mode, campaignId: campaign.id },
        eventTimestamp: sendTime,
      });

      await db
        .update(campaignRecipients)
        .set({
          status: sendResult.isSimulated ? 'delivered' : 'sent',
          metaMessageId: sendResult.metaMessageId,
          sentAt: sendTime,
          deliveredAt: sendResult.isSimulated ? sendTime : null,
        })
        .where(eq(campaignRecipients.id, rec.id));

      await db
        .update(contacts)
        .set({ lastContactedAt: sendTime, lastInteractionAt: sendTime, updatedAt: sendTime })
        .where(eq(contacts.id, contact.id));

      await db
        .update(jobQueue)
        .set({ status: 'completed', updatedAt: new Date() })
        .where(eq(jobQueue.id, job.id));

      // Increment usage record
      const periodKey = new Date().toISOString().slice(0, 7);
      await db
        .insert(usageRecords)
        .values({
          tenantId,
          periodKey,
          messagesSent: 1,
          messagesDelivered: sendResult.isSimulated ? 1 : 0,
        })
        .onConflictDoUpdate({
          target: [usageRecords.tenantId, usageRecords.periodKey],
          set: {
            messagesSent: sql`${usageRecords.messagesSent} + 1`,
            messagesDelivered: sendResult.isSimulated
              ? sql`${usageRecords.messagesDelivered} + 1`
              : usageRecords.messagesDelivered,
            updatedAt: new Date(),
          },
        });

      processed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      const nextAttempts = job.attempts + 1;
      const isDead = nextAttempts >= job.maxAttempts;
      const backoffMs = Math.pow(2, nextAttempts) * 1000 * 15;

      await db
        .update(jobQueue)
        .set({
          status: isDead ? 'dead_letter' : 'queued',
          lastError: msg,
          runAfter: new Date(Date.now() + backoffMs),
          updatedAt: new Date(),
        })
        .where(eq(jobQueue.id, job.id));

      if (isDead) {
        await db
          .update(campaignRecipients)
          .set({
            status: 'failed',
            failedAt: new Date(),
            failureReason: msg,
            retryCount: nextAttempts,
          })
          .where(eq(campaignRecipients.id, payload.recipientId));
      }
      failed++;
    }
  }

  return { processed, failed, cancelled };
}
