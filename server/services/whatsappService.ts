import crypto from 'crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  automationExecutions,
  campaignRecipients,
  consentRecords,
  contacts,
  conversations,
  leadScoreEvents,
  messageEvents,
  messages,
  notifications,
  webhookLogs,
  whatsappAccounts,
  whatsappNumbers,
} from '../../src/db/schema.ts';
import { decryptSecret, detectOptOutKeyword } from '../lib/crypto.ts';

const STATUS_PRECEDENCE: Record<string, number> = {
  draft: 0,
  awaiting_approval: 1,
  queued: 2,
  submitted: 3,
  sent: 4,
  delivered: 5,
  read: 6,
  failed: 5,
  undeliverable: 5,
  cancelled: 7,
};

export function isMetaConfigured(): boolean {
  return Boolean(
    process.env['META_APP_ID'] &&
      process.env['META_APP_SECRET'] &&
      process.env['META_VERIFY_TOKEN'],
  );
}

export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  const secret = process.env['META_WEBHOOK_SECRET'] || process.env['META_APP_SECRET'];
  if (!secret) {
    return false;
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected =
    'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signatureHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function buildMetaMessagePayload(params: {
  toE164: string;
  messageType: string;
  content: string;
  mediaUrl?: string | null;
  templateName?: string;
  templateLanguage?: string;
  templateVariables?: string[];
  interactiveButtons?: Array<{ id: string; title: string }>;
}) {
  const to = params.toE164.replace(/[^\d]/g, '');
  if (params.messageType === 'template' && params.templateName) {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: params.templateName,
        language: { code: params.templateLanguage || 'en' },
        components: params.templateVariables?.length
          ? [
              {
                type: 'body',
                parameters: params.templateVariables.map((v) => ({ type: 'text', text: v })),
              },
            ]
          : [],
      },
    };
  }
  if (params.messageType === 'image' && params.mediaUrl) {
    return {
      messaging_product: 'whatsapp',
      to,
      type: 'image',
      image: { link: params.mediaUrl, caption: params.content },
    };
  }
  if (params.messageType === 'document' && params.mediaUrl) {
    return {
      messaging_product: 'whatsapp',
      to,
      type: 'document',
      document: { link: params.mediaUrl, caption: params.content },
    };
  }
  if (params.messageType === 'video' && params.mediaUrl) {
    return {
      messaging_product: 'whatsapp',
      to,
      type: 'video',
      video: { link: params.mediaUrl, caption: params.content },
    };
  }
  if (params.messageType === 'audio' && params.mediaUrl) {
    return {
      messaging_product: 'whatsapp',
      to,
      type: 'audio',
      audio: { link: params.mediaUrl },
    };
  }
  if (params.messageType === 'interactive' && params.interactiveButtons?.length) {
    return {
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: params.content },
        action: {
          buttons: params.interactiveButtons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title.slice(0, 20) },
          })),
        },
      },
    };
  }
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: { preview_url: false, body: params.content },
  };
}

export async function dispatchWhatsAppMessage(params: {
  tenantId: string;
  accountId?: string | null;
  toE164: string;
  messageType: string;
  content: string;
  mediaUrl?: string | null;
  templateName?: string;
  templateLanguage?: string;
  templateVariables?: string[];
}): Promise<{
  ok: boolean;
  mode: 'live' | 'demo';
  metaMessageId?: string;
  error?: string;
  isSimulated: boolean;
}> {
  // Check connected account
  let account = null;
  if (params.accountId) {
    const rows = await db
      .select()
      .from(whatsappAccounts)
      .where(
        and(eq(whatsappAccounts.id, params.accountId), eq(whatsappAccounts.tenantId, params.tenantId)),
      )
      .limit(1);
    account = rows[0] ?? null;
  } else {
    const rows = await db
      .select()
      .from(whatsappAccounts)
      .where(eq(whatsappAccounts.tenantId, params.tenantId))
      .limit(1);
    account = rows[0] ?? null;
  }

  // If account is configured for LIVE mode, NEVER silently fall back to simulation!
  if (account?.connectionMode === 'live') {
    if (!account.accessTokenEncrypted) {
      return {
        ok: false,
        mode: 'live',
        isSimulated: false,
        error: 'Live WhatsApp account is missing an access token. Reconnect Meta Embedded Signup.',
      };
    }

    const nums = await db
      .select()
      .from(whatsappNumbers)
      .where(
        and(eq(whatsappNumbers.accountId, account.id), eq(whatsappNumbers.isPrimary, true)),
      )
      .limit(1);
    const phoneNumberId = nums[0]?.phoneNumberId;
    if (!phoneNumberId) {
      return {
        ok: false,
        mode: 'live',
        isSimulated: false,
        error: 'Live WhatsApp account has no Phone Number ID configured.',
      };
    }

    try {
      const accessToken = decryptSecret(account.accessTokenEncrypted);
      const apiVersion = process.env['META_API_VERSION'] || 'v21.0';
      const payload = buildMetaMessagePayload(params);
      const resp = await fetch(
        `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );
      const data = (await resp.json()) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      if (!resp.ok) {
        return {
          ok: false,
          mode: 'live',
          isSimulated: false,
          error: data.error?.message || `Meta Cloud API error (${resp.status})`,
        };
      }
      return {
        ok: true,
        mode: 'live',
        isSimulated: false,
        metaMessageId: data.messages?.[0]?.id,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'live',
        isSimulated: false,
        error: err instanceof Error ? err.message : 'Failed to reach Meta Cloud API',
      };
    }
  }

  // Explicit DEMO mode simulation
  return {
    ok: true,
    mode: 'demo',
    isSimulated: true,
    metaMessageId: `wamid.SIM_${crypto.randomBytes(8).toString('hex')}`,
  };
}

export async function applyContactOptOut(params: {
  tenantId: string;
  contactId: string;
  source: string;
  notes?: string;
  recordedByUserId?: string | null;
}) {
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(contacts)
      .set({
        consentStatus: 'opted_out',
        leadStatus: 'unsubscribed',
        updatedAt: now,
      })
      .where(and(eq(contacts.id, params.contactId), eq(contacts.tenantId, params.tenantId)));

    await tx.insert(consentRecords).values({
      tenantId: params.tenantId,
      contactId: params.contactId,
      status: 'opted_out',
      source: params.source,
      wordingVersion: 'v1.0-ndpa-2023',
      channel: 'whatsapp',
      notes: params.notes || 'Automatic suppression recorded.',
      recordedByUserId: params.recordedByUserId ?? null,
      recordedAt: now,
      withdrawnAt: now,
    });

    // Cancel any queued/draft outbound campaign messages for this contact
    await tx
      .update(campaignRecipients)
      .set({ status: 'cancelled', exclusionReason: 'contact_opted_out' })
      .where(
        and(
          eq(campaignRecipients.tenantId, params.tenantId),
          eq(campaignRecipients.contactId, params.contactId),
          inArray(campaignRecipients.status, ['pending', 'queued']),
        ),
      );

    await tx
      .update(messages)
      .set({ status: 'cancelled', failureReason: 'Cancelled: Contact opted out' })
      .where(
        and(
          eq(messages.tenantId, params.tenantId),
          eq(messages.contactId, params.contactId),
          inArray(messages.status, ['queued', 'draft', 'awaiting_approval']),
        ),
      );

    // Stop active automation executions for this contact
    await tx
      .update(automationExecutions)
      .set({ status: 'stopped_opt_out', completedAt: now })
      .where(
        and(
          eq(automationExecutions.tenantId, params.tenantId),
          eq(automationExecutions.contactId, params.contactId),
          inArray(automationExecutions.status, ['running', 'awaiting_approval']),
        ),
      );

    await tx.insert(leadScoreEvents).values({
      tenantId: params.tenantId,
      contactId: params.contactId,
      delta: -30,
      reason: 'Contact opted out of WhatsApp marketing',
    });
  });
}

export async function processMessageStatusEvent(params: {
  tenantId: string;
  messageId: string;
  newStatus: 'sent' | 'delivered' | 'read' | 'failed' | 'undeliverable';
  metaEventId: string;
  isSimulated: boolean;
  failureReason?: string;
  eventTimestamp?: Date;
  payload?: Record<string, unknown>;
}) {
  const existing = await db
    .select({ id: messageEvents.id })
    .from(messageEvents)
    .where(eq(messageEvents.metaEventId, params.metaEventId))
    .limit(1);

  if (existing.length > 0) {
    return { duplicate: true };
  }

  const msgRows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, params.messageId), eq(messages.tenantId, params.tenantId)))
    .limit(1);
  const msg = msgRows[0];
  if (!msg) return { notFound: true };

  const eventTime = params.eventTimestamp || new Date();

  await db.insert(messageEvents).values({
    tenantId: params.tenantId,
    messageId: msg.id,
    eventType: params.newStatus,
    metaEventId: params.metaEventId,
    isSimulated: params.isSimulated,
    payload: params.payload || {},
    eventTimestamp: eventTime,
  });

  // Preserve out-of-order precedence (never downgrade read back to delivered/sent)
  const currentRank = STATUS_PRECEDENCE[msg.status] ?? 0;
  const nextRank = STATUS_PRECEDENCE[params.newStatus] ?? 0;

  const updates: Partial<typeof messages.$inferInsert> = {};
  if (params.newStatus === 'sent' && !msg.sentAt) updates.sentAt = eventTime;
  if (params.newStatus === 'delivered' && !msg.deliveredAt) updates.deliveredAt = eventTime;
  if (params.newStatus === 'read') {
    updates.readAt = eventTime;
    updates.readStatusAvailable = true;
  }
  if (params.newStatus === 'failed' || params.newStatus === 'undeliverable') {
    updates.failedAt = eventTime;
    updates.failureReason = params.failureReason || 'Delivery failed';
  }
  if (nextRank >= currentRank) {
    updates.status = params.newStatus;
  }

  if (Object.keys(updates).length > 0) {
    await db
      .update(messages)
      .set(updates)
      .where(and(eq(messages.id, msg.id), eq(messages.tenantId, params.tenantId)));
  }

  // Reflect on campaign recipient if linked
  if (msg.campaignId) {
    const recUpdate: Partial<typeof campaignRecipients.$inferInsert> = {};
    if (params.newStatus === 'sent') recUpdate.sentAt = eventTime;
    if (params.newStatus === 'delivered') recUpdate.deliveredAt = eventTime;
    if (params.newStatus === 'read') recUpdate.readAt = eventTime;
    if (params.newStatus === 'failed' || params.newStatus === 'undeliverable') {
      recUpdate.failedAt = eventTime;
      recUpdate.failureReason = params.failureReason || 'Delivery failed';
    }
    if (nextRank >= currentRank) recUpdate.status = params.newStatus;
    if (Object.keys(recUpdate).length > 0) {
      await db
        .update(campaignRecipients)
        .set(recUpdate)
        .where(
          and(
            eq(campaignRecipients.campaignId, msg.campaignId),
            eq(campaignRecipients.contactId, msg.contactId),
            eq(campaignRecipients.tenantId, params.tenantId),
          ),
        );
    }
  }

  return { updated: true };
}

export async function processInboundCustomerMessage(params: {
  tenantId: string;
  contactId: string;
  content: string;
  metaMessageId: string;
  isSimulated: boolean;
  messageType?: string;
  timestamp?: Date;
}) {
  const existingEvent = await db
    .select({ id: webhookLogs.id })
    .from(webhookLogs)
    .where(eq(webhookLogs.metaEventId, params.metaMessageId))
    .limit(1);
  if (existingEvent.length > 0) {
    return { duplicate: true };
  }

  const now = params.timestamp || new Date();
  const windowExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  await db.insert(webhookLogs).values({
    tenantId: params.tenantId,
    metaEventId: params.metaMessageId,
    eventType: params.isSimulated ? 'simulated_inbound_message' : 'inbound_message',
    verified: !params.isSimulated,
    status: 'processed',
    payload: { contactId: params.contactId, content: params.content, isSimulated: params.isSimulated },
    receivedAt: now,
    processedAt: new Date(),
  });

  // Upsert conversation
  let convRows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.tenantId, params.tenantId), eq(conversations.contactId, params.contactId)))
    .limit(1);
  let conv = convRows[0];
  if (!conv) {
    const [created] = await db
      .insert(conversations)
      .values({
        tenantId: params.tenantId,
        contactId: params.contactId,
        status: 'awaiting_reply',
        unreadCount: 1,
        lastMessagePreview: params.content.slice(0, 140),
        lastMessageDirection: 'inbound',
        lastMessageAt: now,
        customerWindowExpiresAt: windowExpiresAt,
        isDemo: params.isSimulated,
      })
      .returning();
    conv = created;
  } else {
    const [updated] = await db
      .update(conversations)
      .set({
        status: 'awaiting_reply',
        unreadCount: (conv.unreadCount || 0) + 1,
        lastMessagePreview: params.content.slice(0, 140),
        lastMessageDirection: 'inbound',
        lastMessageAt: now,
        customerWindowExpiresAt: windowExpiresAt,
        updatedAt: new Date(),
      })
      .where(and(eq(conversations.id, conv.id), eq(conversations.tenantId, params.tenantId)))
      .returning();
    conv = updated;
  }

  const [msg] = await db
    .insert(messages)
    .values({
      tenantId: params.tenantId,
      conversationId: conv.id,
      contactId: params.contactId,
      metaMessageId: params.metaMessageId,
      direction: 'inbound',
      messageType: params.messageType || 'text',
      content: params.content,
      status: 'delivered',
      readStatusAvailable: true,
      isSimulated: params.isSimulated,
      isDemo: params.isSimulated,
      deliveredAt: now,
      createdAt: now,
    })
    .returning();

  // Update contact interaction timestamps and mark campaign reply if any
  const contactRows = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, params.contactId), eq(contacts.tenantId, params.tenantId)))
    .limit(1);
  const contact = contactRows[0];

  if (contact) {
    const optOut = detectOptOutKeyword(params.content);
    if (optOut) {
      await applyContactOptOut({
        tenantId: params.tenantId,
        contactId: contact.id,
        source: 'inbound_stop_keyword',
        notes: `Detected opt-out keyword in message: "${params.content.slice(0, 80)}"`,
      });
    } else {
      const lower = params.content.toLowerCase();
      let scoreDelta = 10;
      let reason = 'Replied to WhatsApp message';
      if (lower.includes('price') || lower.includes('cost') || lower.includes('quote') || lower.includes('how much')) {
        scoreDelta = 20;
        reason = 'Asked for pricing';
      } else if (lower.includes('demo') || lower.includes('inspection') || lower.includes('site visit') || lower.includes('schedule')) {
        scoreDelta = 25;
        reason = 'Requested a demonstration or site visit';
      }

      await db
        .update(contacts)
        .set({
          lastInteractionAt: now,
          lastReplyAt: now,
          leadScore: Math.max(0, (contact.leadScore || 0) + scoreDelta),
          leadStatus: contact.leadStatus === 'new' || contact.leadStatus === 'contacted' ? 'engaged' : contact.leadStatus,
          updatedAt: new Date(),
        })
        .where(and(eq(contacts.id, contact.id), eq(contacts.tenantId, params.tenantId)));

      await db.insert(leadScoreEvents).values({
        tenantId: params.tenantId,
        contactId: contact.id,
        delta: scoreDelta,
        reason,
      });

      // Mark most recent campaign recipient reply
      await db
        .update(campaignRecipients)
        .set({ repliedAt: now })
        .where(
          and(
            eq(campaignRecipients.tenantId, params.tenantId),
            eq(campaignRecipients.contactId, contact.id),
          ),
        );
    }

    await db.insert(notifications).values({
      tenantId: params.tenantId,
      title: optOut ? `Opt-out recorded: ${contact.fullName}` : `New reply from ${contact.fullName}`,
      body: optOut
        ? 'Contact replied with an opt-out keyword and was suppressed from future campaigns.'
        : params.content.slice(0, 120),
      linkType: 'conversation',
      linkId: conv.id,
      read: false,
    });
  }

  return { message: msg, conversation: conv, optedOut: detectOptOutKeyword(params.content) };
}
