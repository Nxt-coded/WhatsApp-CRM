import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  auditLogs,
  campaignRecipients,
  campaigns,
  contacts,
  conversations,
  internalNotes,
  messageEvents,
  messageTemplates,
  messages,
  segments,
  webhookLogs,
  whatsappAccounts,
  whatsappNumbers,
} from '../../src/db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
  requireTenant,
} from '../../src/middleware/auth.ts';
import { encryptSecret, sanitizeTemplateVariables } from '../lib/crypto.ts';
import { enqueueCampaignSendJobs, processQueuedJobs } from '../services/queueService.ts';
import {
  dispatchWhatsAppMessage,
  isMetaConfigured,
  processInboundCustomerMessage,
  processMessageStatusEvent,
  verifyWebhookSignature,
} from '../services/whatsappService.ts';
import {
  commitWhatsAppAlignment,
  getDemoWhatsAppSyncBatch,
  getWhatsAppSyncStatus,
  previewWhatsAppAlignment,
  requestMetaCoexistenceSync,
  type IncomingSyncContact,
} from '../services/whatsappSyncService.ts';

export const messagingRouter = Router();

// ── WhatsApp Integration & Embedded Signup ──────────────────────────────────

messagingRouter.get('/whatsapp/status', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const accounts = await db
    .select({
      id: whatsappAccounts.id,
      wabaId: whatsappAccounts.wabaId,
      businessName: whatsappAccounts.businessName,
      accountQuality: whatsappAccounts.accountQuality,
      messagingLimitTier: whatsappAccounts.messagingLimitTier,
      connectionMode: whatsappAccounts.connectionMode,
      status: whatsappAccounts.status,
      lastWebhookAt: whatsappAccounts.lastWebhookAt,
      lastTemplateSyncAt: whatsappAccounts.lastTemplateSyncAt,
    })
    .from(whatsappAccounts)
    .where(eq(whatsappAccounts.tenantId, tenantId));

  const numbers = await db
    .select()
    .from(whatsappNumbers)
    .where(eq(whatsappNumbers.tenantId, tenantId));

  const recentWebhooks = await db
    .select()
    .from(webhookLogs)
    .where(eq(webhookLogs.tenantId, tenantId))
    .orderBy(desc(webhookLogs.receivedAt))
    .limit(10);

  res.json({
    metaConfiguredOnServer: isMetaConfigured(),
    metaAppIdPresent: Boolean(process.env['META_APP_ID']),
    metaConfigIdPresent: Boolean(process.env['META_CONFIG_ID']),
    verifyTokenPresent: Boolean(process.env['META_VERIFY_TOKEN']),
    webhookSecretPresent: Boolean(process.env['META_WEBHOOK_SECRET']),
    apiVersion: process.env['META_API_VERSION'] || 'v21.0',
    accounts,
    numbers,
    recentWebhooks,
  });
});

// ── WhatsApp Contact Sync & Alignment ───────────────────────────────────────

const syncContactSchema = z.object({
  fullName: z.string().max(160).default(''),
  phone: z.string().min(3).max(40),
  email: z.string().max(160).optional().nullable(),
  company: z.string().max(160).optional().nullable(),
  city: z.string().max(80).optional().nullable(),
  industry: z.string().max(100).optional().nullable(),
  waId: z.string().max(60).optional().nullable(),
  lastMessageSnippet: z.string().max(300).optional().nullable(),
});

messagingRouter.get('/whatsapp/sync/status', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  try {
    const status = await getWhatsAppSyncStatus(req.tenant!.tenantId);
    res.json({ ...status, metaConfiguredOnServer: isMetaConfigured() });
  } catch (err) {
    console.error('WhatsApp sync status error:', err);
    res.status(500).json({ error: 'Unable to load WhatsApp sync status' });
  }
});

messagingRouter.get(
  '/whatsapp/sync/demo-batch',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  (_req: AuthRequest, res) => {
    res.json({
      sourceType: 'demo_whatsapp',
      isDemo: true,
      contacts: getDemoWhatsAppSyncBatch(),
    });
  },
);

messagingRouter.post(
  '/whatsapp/sync/preview',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      contacts: z.array(syncContactSchema).min(1).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide between 1 and 2,000 WhatsApp contacts to preview alignment.' });
      return;
    }
    try {
      const preview = await previewWhatsAppAlignment({
        tenantId: req.tenant!.tenantId,
        incoming: parsed.data.contacts,
      });
      res.json(preview);
    } catch (err) {
      console.error('WhatsApp sync preview error:', err);
      res.status(500).json({ error: 'Unable to generate alignment preview' });
    }
  },
);

messagingRouter.post(
  '/whatsapp/sync/commit',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      contacts: z.array(syncContactSchema).min(1).max(2000),
      sourceType: z
        .enum(['meta_coexistence', 'vcard', 'chat_export', 'demo_whatsapp', 'manual'])
        .default('vcard'),
      strategy: z
        .enum(['fill_blank', 'prefer_whatsapp', 'keep_crm', 'skip'])
        .default('fill_blank'),
      createConversations: z.boolean().default(false),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid WhatsApp sync payload', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await commitWhatsAppAlignment({
        tenantId: req.tenant!.tenantId,
        userId: req.dbUser!.id,
        isDemoTenant: req.tenant!.isDemo,
        incoming: parsed.data.contacts,
        sourceType: parsed.data.sourceType,
        strategy: parsed.data.strategy,
        createConversations: parsed.data.createConversations,
        notes: parsed.data.notes,
      });
      res.json(result);
    } catch (err) {
      console.error('WhatsApp sync commit error:', err);
      res.status(500).json({ error: 'Unable to save aligned WhatsApp contacts' });
    }
  },
);

messagingRouter.post(
  '/whatsapp/sync/meta',
  requireAuth,
  requireTenant,
  requirePermission('whatsapp:manage'),
  async (req: AuthRequest, res) => {
    try {
      const result = await requestMetaCoexistenceSync(req.tenant!.tenantId);
      if (!result.ok) {
        res.status(result.mode === 'demo' ? 400 : 502).json(result);
        return;
      }
      await db.insert(auditLogs).values({
        tenantId: req.tenant!.tenantId,
        userId: req.dbUser!.id,
        action: 'whatsapp.coexistence_sync_requested',
        entityType: 'whatsapp_account',
        metadata: { requestId: result.requestId || null },
      });
      res.json(result);
    } catch (err) {
      console.error('Meta coexistence sync error:', err);
      res.status(500).json({ error: 'Unable to request Meta WhatsApp contact sync' });
    }
  },
);

messagingRouter.post(
  '/whatsapp/embedded-signup/exchange',
  requireAuth,
  requireTenant,
  requirePermission('whatsapp:manage'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      code: z.string().min(4),
      wabaId: z.string().min(3),
      phoneNumberId: z.string().min(3),
      displayPhoneNumber: z.string().min(6),
      verifiedName: z.string().min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Embedded Signup payload' });
      return;
    }

    if (!isMetaConfigured()) {
      res.status(400).json({
        error:
          'Meta Cloud API server credentials (META_APP_ID, META_APP_SECRET, META_VERIFY_TOKEN) are not configured in this environment. Configure them in Settings > Secrets before connecting a live WhatsApp number.',
      });
      return;
    }

    try {
      const apiVersion = process.env['META_API_VERSION'] || 'v21.0';
      const tokenUrl = new URL(`https://graph.facebook.com/${apiVersion}/oauth/access_token`);
      tokenUrl.searchParams.set('client_id', process.env['META_APP_ID']!);
      tokenUrl.searchParams.set('client_secret', process.env['META_APP_SECRET']!);
      tokenUrl.searchParams.set('code', parsed.data.code);

      const tokenResp = await fetch(tokenUrl.toString());
      const tokenData = (await tokenResp.json()) as { access_token?: string; error?: { message?: string } };
      if (!tokenResp.ok || !tokenData.access_token) {
        res.status(502).json({
          error: tokenData.error?.message || 'Meta declined the Embedded Signup authorization code.',
        });
        return;
      }

      const encrypted = encryptSecret(tokenData.access_token);
      const tenantId = req.tenant!.tenantId;

      const [account] = await db
        .insert(whatsappAccounts)
        .values({
          tenantId,
          wabaId: parsed.data.wabaId,
          businessName: parsed.data.verifiedName,
          accountQuality: 'GREEN',
          messagingLimitTier: 'TIER_1K',
          connectionMode: 'live',
          status: 'connected',
          accessTokenEncrypted: encrypted,
        })
        .returning();

      const [num] = await db
        .insert(whatsappNumbers)
        .values({
          tenantId,
          accountId: account.id,
          phoneNumberId: parsed.data.phoneNumberId,
          displayPhoneNumber: parsed.data.displayPhoneNumber,
          verifiedName: parsed.data.verifiedName,
          qualityRating: 'GREEN',
          isPrimary: true,
          status: 'connected',
        })
        .returning();

      res.status(201).json({ account: { id: account.id, status: account.status, connectionMode: 'live' }, number: num });
    } catch (err) {
      console.error('Embedded signup exchange error:', err);
      res.status(500).json({ error: 'Unable to exchange Meta authorization code' });
    }
  },
);

// ── Templates ───────────────────────────────────────────────────────────────

messagingRouter.get('/templates', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(messageTemplates)
    .where(eq(messageTemplates.tenantId, req.tenant!.tenantId))
    .orderBy(desc(messageTemplates.syncedAt));
  res.json({ templates: rows });
});

messagingRouter.post(
  '/templates/sync',
  requireAuth,
  requireTenant,
  requirePermission('templates:manage'),
  async (req: AuthRequest, res) => {
    const tenantId = req.tenant!.tenantId;
    const [account] = await db
      .select()
      .from(whatsappAccounts)
      .where(eq(whatsappAccounts.tenantId, tenantId))
      .limit(1);

    if (account?.connectionMode === 'live' && account.wabaId && account.accessTokenEncrypted) {
      res.status(501).json({
        error: 'Live Meta template sync is ready once META_API_VERSION and verified Business Portfolio permissions are approved on your WABA.',
      });
      return;
    }

    await db
      .update(whatsappAccounts)
      .set({ lastTemplateSyncAt: new Date() })
      .where(eq(whatsappAccounts.tenantId, tenantId));

    const rows = await db
      .select()
      .from(messageTemplates)
      .where(eq(messageTemplates.tenantId, tenantId));

    res.json({
      synced: true,
      mode: 'demo',
      count: rows.length,
      message: 'Refreshed demo template catalog. Connect a live Meta WABA to sync approved Meta templates.',
    });
  },
);

// ── Campaigns ───────────────────────────────────────────────────────────────

messagingRouter.get('/campaigns', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  try {
    const campRows = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.tenantId, tenantId))
      .orderBy(desc(campaigns.createdAt));

    const recs = await db
      .select()
      .from(campaignRecipients)
      .where(eq(campaignRecipients.tenantId, tenantId));

    const enriched = campRows.map((c) => {
      const cRecs = recs.filter((r) => r.campaignId === c.id);
      const sent = cRecs.filter((r) => ['sent', 'delivered', 'read', 'failed', 'undeliverable'].includes(r.status)).length;
      const delivered = cRecs.filter((r) => ['delivered', 'read'].includes(r.status)).length;
      const read = cRecs.filter((r) => r.status === 'read').length;
      const failed = cRecs.filter((r) => ['failed', 'undeliverable'].includes(r.status)).length;
      const replied = cRecs.filter((r) => r.repliedAt !== null).length;
      const excluded = cRecs.filter((r) => r.status === 'excluded' || r.status === 'cancelled').length;
      return {
        ...c,
        metrics: {
          totalRecipients: cRecs.length || c.audienceCount,
          sent,
          delivered,
          read,
          failed,
          replied,
          excluded,
          deliveryRate: sent > 0 ? Math.round((delivered / sent) * 100) : null,
          readRate: delivered > 0 ? Math.round((read / delivered) * 100) : null,
          replyRate: delivered > 0 ? Math.round((replied / delivered) * 100) : null,
        },
      };
    });

    res.json({ campaigns: enriched });
  } catch (err) {
    console.error('List campaigns error:', err);
    res.status(500).json({ error: 'Unable to load campaigns' });
  }
});

messagingRouter.get('/campaigns/:id', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, req.params.id), eq(campaigns.tenantId, tenantId)))
    .limit(1);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found' });
    return;
  }

  const recipients = await db
    .select({
      recipient: campaignRecipients,
      contactName: contacts.fullName,
      phoneE164: contacts.phoneE164,
      consentStatus: contacts.consentStatus,
      company: contacts.company,
    })
    .from(campaignRecipients)
    .innerJoin(contacts, eq(campaignRecipients.contactId, contacts.id))
    .where(and(eq(campaignRecipients.campaignId, campaign.id), eq(campaignRecipients.tenantId, tenantId)));

  res.json({ campaign, recipients });
});

const createCampaignSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().max(600).optional(),
  objective: z.string().default('lead_generation'),
  type: z.string().default('broadcast'),
  templateId: z.string().uuid().optional().nullable(),
  segmentId: z.string().uuid().optional().nullable(),
  messageBody: z.string().min(5).max(1500),
  scheduledAt: z.string().optional().nullable(),
  submitForApproval: z.boolean().default(true),
});

messagingRouter.post(
  '/campaigns',
  requireAuth,
  requireTenant,
  requirePermission('campaigns:write'),
  async (req: AuthRequest, res) => {
    const parsed = createCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campaign details', details: parsed.error.flatten() });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    try {
      // Strictly disallow unapproved templates
      if (parsed.data.templateId) {
        const [tpl] = await db
          .select()
          .from(messageTemplates)
          .where(and(eq(messageTemplates.id, parsed.data.templateId), eq(messageTemplates.tenantId, tenantId)))
          .limit(1);
        if (!tpl) {
          res.status(400).json({ error: 'Selected template does not exist.' });
          return;
        }
        if (tpl.status !== 'APPROVED') {
          res.status(400).json({ error: 'Only Meta-APPROVED templates can be used in campaigns.' });
          return;
        }
      }

      const [account] = await db
        .select()
        .from(whatsappAccounts)
        .where(eq(whatsappAccounts.tenantId, tenantId))
        .limit(1);

      let allContacts = await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)));

      if (parsed.data.segmentId) {
        const [seg] = await db
          .select()
          .from(segments)
          .where(and(eq(segments.id, parsed.data.segmentId), eq(segments.tenantId, tenantId)))
          .limit(1);
        if (seg?.filters) {
          const f = seg.filters;
          allContacts = allContacts.filter((c) => {
            if (f.leadStatuses?.length && !f.leadStatuses.includes(c.leadStatus)) return false;
            if (f.cities?.length && (!c.city || !f.cities.includes(c.city))) return false;
            if (typeof f.minScore === 'number' && c.leadScore < f.minScore) return false;
            return true;
          });
        }
      }

      const eligible = allContacts.filter((c) => c.consentStatus === 'opted_in');
      const excluded = allContacts.filter((c) => c.consentStatus !== 'opted_in');

      const [campaign] = await db
        .insert(campaigns)
        .values({
          tenantId,
          whatsappAccountId: account?.id ?? null,
          templateId: parsed.data.templateId ?? null,
          segmentId: parsed.data.segmentId ?? null,
          name: parsed.data.name,
          description: parsed.data.description || null,
          objective: parsed.data.objective,
          type: parsed.data.type,
          status: parsed.data.submitForApproval ? 'awaiting_approval' : 'draft',
          messageBody: parsed.data.messageBody,
          scheduledAt: parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null,
          timezone: req.tenant!.timezone,
          audienceCount: allContacts.length,
          eligibleCount: eligible.length,
          excludedCount: excluded.length,
          createdByUserId: req.dbUser!.id,
          isDemo: req.tenant!.isDemo || account?.connectionMode !== 'live',
        })
        .returning();

      for (const c of allContacts) {
        const isEligible = c.consentStatus === 'opted_in';
        await db.insert(campaignRecipients).values({
          tenantId,
          campaignId: campaign.id,
          contactId: c.id,
          status: isEligible ? 'pending' : 'excluded',
          exclusionReason: isEligible
            ? null
            : c.consentStatus === 'opted_out'
            ? 'contact_opted_out'
            : 'missing_marketing_consent',
          personalizedBody: sanitizeTemplateVariables(parsed.data.messageBody, c),
        });
      }

      await db.insert(auditLogs).values({
        tenantId,
        userId: req.dbUser!.id,
        action: 'campaign.created',
        entityType: 'campaign',
        entityId: campaign.id,
        metadata: { name: campaign.name, eligibleCount: eligible.length, excludedCount: excluded.length },
      });

      res.status(201).json({ campaign });
    } catch (err) {
      console.error('Create campaign error:', err);
      res.status(500).json({ error: 'Unable to create campaign' });
    }
  },
);

messagingRouter.post(
  '/campaigns/:id/action',
  requireAuth,
  requireTenant,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      action: z.enum(['approve', 'reject', 'launch', 'pause', 'resume', 'cancel']),
      comment: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campaign action' });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    const campaignId = req.params.id;
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.tenantId, tenantId)))
      .limit(1);
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    try {
      const act = parsed.data.action;
      if (act === 'approve') {
        await db
          .update(campaigns)
          .set({
            status: 'approved',
            approvedByUserId: req.dbUser!.id,
            approvedAt: new Date(),
            approvalComment: parsed.data.comment || null,
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, campaignId));
        res.json({ status: 'approved' });
        return;
      }
      if (act === 'reject') {
        await db
          .update(campaigns)
          .set({
            status: 'rejected',
            approvalComment: parsed.data.comment || 'Changes requested',
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, campaignId));
        res.json({ status: 'rejected' });
        return;
      }
      if (act === 'launch' || act === 'resume') {
        if (!['approved', 'paused', 'scheduled'].includes(campaign.status)) {
          res.status(400).json({ error: 'Campaign must be approved before launching.' });
          return;
        }
        await db
          .update(campaigns)
          .set({ status: 'running', updatedAt: new Date() })
          .where(eq(campaigns.id, campaignId));
        const q = await enqueueCampaignSendJobs(tenantId, campaignId);
        const p = await processQueuedJobs(tenantId, 50);
        if (p.failed === 0) {
          await db
            .update(campaigns)
            .set({ status: 'completed', updatedAt: new Date() })
            .where(eq(campaigns.id, campaignId));
        }
        res.json({ queued: q.queuedCount, processed: p.processed, failed: p.failed, cancelled: p.cancelled });
        return;
      }
      if (act === 'pause') {
        await db.update(campaigns).set({ status: 'paused', updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
        res.json({ status: 'paused' });
        return;
      }
      if (act === 'cancel') {
        await db.update(campaigns).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
        await db
          .update(campaignRecipients)
          .set({ status: 'cancelled', exclusionReason: 'campaign_cancelled' })
          .where(
            and(
              eq(campaignRecipients.campaignId, campaignId),
              inArray(campaignRecipients.status, ['pending', 'queued']),
            ),
          );
        res.json({ status: 'cancelled' });
        return;
      }
    } catch (err) {
      console.error('Campaign action error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to execute campaign action' });
    }
  },
);

// ── Shared WhatsApp Inbox ───────────────────────────────────────────────────

messagingRouter.get('/conversations', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';

  try {
    const rows = await db
      .select({
        conversation: conversations,
        contact: {
          id: contacts.id,
          fullName: contacts.fullName,
          phoneE164: contacts.phoneE164,
          company: contacts.company,
          city: contacts.city,
          leadStatus: contacts.leadStatus,
          leadScore: contacts.leadScore,
          consentStatus: contacts.consentStatus,
        },
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(eq(conversations.tenantId, tenantId))
      .orderBy(desc(conversations.lastMessageAt));

    const filtered = rows.filter((r) => {
      const c = r.conversation;
      if (filter === 'unassigned') return !c.assignedMemberId;
      if (filter === 'mine') return c.assignedMemberId === req.tenant!.memberId;
      if (filter === 'unread') return c.unreadCount > 0;
      if (filter === 'awaiting_reply') return c.status === 'awaiting_reply';
      if (filter === 'resolved') return c.status === 'resolved';
      return true;
    });

    res.json({ conversations: filtered });
  } catch (err) {
    console.error('List conversations error:', err);
    res.status(500).json({ error: 'Unable to load inbox conversations' });
  }
});

messagingRouter.get('/conversations/:id', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const [row] = await db
    .select({
      conversation: conversations,
      contact: contacts,
    })
    .from(conversations)
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .where(and(eq(conversations.id, req.params.id), eq(conversations.tenantId, tenantId)))
    .limit(1);

  if (!row) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }

  const [msgRows, noteRows, campRows] = await Promise.all([
    db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, req.params.id), eq(messages.tenantId, tenantId)))
      .orderBy(messages.createdAt),
    db
      .select()
      .from(internalNotes)
      .where(and(eq(internalNotes.conversationId, req.params.id), eq(internalNotes.tenantId, tenantId)))
      .orderBy(desc(internalNotes.createdAt)),
    db
      .select({ campaignName: campaigns.name, status: campaignRecipients.status, sentAt: campaignRecipients.sentAt })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaignRecipients.campaignId, campaigns.id))
      .where(and(eq(campaignRecipients.contactId, row.contact.id), eq(campaignRecipients.tenantId, tenantId))),
  ]);

  // Clear unread count when viewing
  if (row.conversation.unreadCount > 0) {
    await db
      .update(conversations)
      .set({ unreadCount: 0 })
      .where(eq(conversations.id, row.conversation.id));
  }

  const windowOpen = row.conversation.customerWindowExpiresAt
    ? new Date(row.conversation.customerWindowExpiresAt).getTime() > Date.now()
    : false;

  res.json({
    conversation: { ...row.conversation, windowOpen },
    contact: row.contact,
    messages: msgRows,
    notes: noteRows,
    campaigns: campRows,
  });
});

messagingRouter.post(
  '/conversations/:id/messages',
  requireAuth,
  requireTenant,
  requirePermission('inbox:reply'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      content: z.string().min(1).max(2000),
      messageType: z.enum(['text', 'template']).default('text'),
      templateId: z.string().uuid().optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid message content' });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    const [row] = await db
      .select({ conversation: conversations, contact: contacts })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(and(eq(conversations.id, req.params.id), eq(conversations.tenantId, tenantId)))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    if (row.contact.consentStatus === 'opted_out') {
      res.status(403).json({
        error: 'Blocked: This contact has opted out of WhatsApp communications.',
      });
      return;
    }

    const windowOpen = row.conversation.customerWindowExpiresAt
      ? new Date(row.conversation.customerWindowExpiresAt).getTime() > Date.now()
      : false;

    if (!windowOpen && parsed.data.messageType !== 'template') {
      res.status(400).json({
        error:
          'Outside the 24-hour customer service window. Please select an approved WhatsApp template to initiate contact.',
      });
      return;
    }

    let templateName: string | undefined;
    let templateLanguage: string | undefined;
    let finalBody = parsed.data.content;
    if (parsed.data.messageType === 'template' && parsed.data.templateId) {
      const [tpl] = await db
        .select()
        .from(messageTemplates)
        .where(and(eq(messageTemplates.id, parsed.data.templateId), eq(messageTemplates.tenantId, tenantId)))
        .limit(1);
      if (!tpl || tpl.status !== 'APPROVED') {
        res.status(400).json({ error: 'Only approved WhatsApp templates may be sent.' });
        return;
      }
      templateName = tpl.name;
      templateLanguage = tpl.language;
      finalBody = sanitizeTemplateVariables(tpl.bodyText, row.contact);
    }

    const sendRes = await dispatchWhatsAppMessage({
      tenantId,
      toE164: row.contact.phoneE164,
      messageType: parsed.data.messageType,
      content: finalBody,
      templateName,
      templateLanguage,
    });

    if (!sendRes.ok) {
      res.status(502).json({ error: sendRes.error || 'Failed to send WhatsApp message' });
      return;
    }

    const now = new Date();
    const [msg] = await db
      .insert(messages)
      .values({
        tenantId,
        conversationId: row.conversation.id,
        contactId: row.contact.id,
        templateId: parsed.data.templateId ?? null,
        metaMessageId: sendRes.metaMessageId,
        direction: 'outbound',
        messageType: parsed.data.messageType,
        content: finalBody,
        status: sendRes.isSimulated ? 'delivered' : 'sent',
        readStatusAvailable: false,
        isSimulated: sendRes.isSimulated,
        isDemo: sendRes.isSimulated,
        createdByUserId: req.dbUser!.id,
        sentAt: now,
        deliveredAt: sendRes.isSimulated ? now : null,
      })
      .returning();

    await db.insert(messageEvents).values({
      tenantId,
      messageId: msg.id,
      eventType: sendRes.isSimulated ? 'delivered' : 'sent',
      metaEventId: `evt_${sendRes.metaMessageId}`,
      isSimulated: sendRes.isSimulated,
      payload: { mode: sendRes.mode },
      eventTimestamp: now,
    });

    await db
      .update(conversations)
      .set({
        status: 'open',
        lastMessagePreview: finalBody.slice(0, 140),
        lastMessageDirection: 'outbound',
        lastMessageAt: now,
        updatedAt: now,
      })
      .where(eq(conversations.id, row.conversation.id));

    await db
      .update(contacts)
      .set({ lastContactedAt: now, lastInteractionAt: now, updatedAt: now })
      .where(eq(contacts.id, row.contact.id));

    res.status(201).json({ message: msg, mode: sendRes.mode });
  },
);

messagingRouter.post(
  '/conversations/:id/notes',
  requireAuth,
  requireTenant,
  async (req: AuthRequest, res) => {
    const schema = z.object({ body: z.string().min(1).max(1000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Note text is required' });
      return;
    }
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, req.params.id), eq(conversations.tenantId, req.tenant!.tenantId)))
      .limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    const [note] = await db
      .insert(internalNotes)
      .values({
        tenantId: req.tenant!.tenantId,
        conversationId: conv.id,
        contactId: conv.contactId,
        authorUserId: req.dbUser!.id,
        body: parsed.data.body,
      })
      .returning();
    res.status(201).json({ note });
  },
);

messagingRouter.patch(
  '/conversations/:id',
  requireAuth,
  requireTenant,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      status: z.enum(['open', 'awaiting_reply', 'resolved']).optional(),
      assignedMemberId: z.string().uuid().nullable().optional(),
      unreadCount: z.number().int().min(0).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid conversation update' });
      return;
    }
    const [updated] = await db
      .update(conversations)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(conversations.id, req.params.id), eq(conversations.tenantId, req.tenant!.tenantId)))
      .returning();
    res.json({ conversation: updated });
  },
);

// Explicit Demo-Mode simulation endpoint for testing inbound replies & opt-out keywords
messagingRouter.post(
  '/conversations/:id/simulate-inbound',
  requireAuth,
  requireTenant,
  async (req: AuthRequest, res) => {
    const schema = z.object({ content: z.string().min(1).max(1000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message content is required' });
      return;
    }
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, req.params.id), eq(conversations.tenantId, req.tenant!.tenantId)))
      .limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const result = await processInboundCustomerMessage({
      tenantId: req.tenant!.tenantId,
      contactId: conv.contactId,
      content: parsed.data.content,
      metaMessageId: `wamid.SIM_IN_${crypto.randomBytes(6).toString('hex')}`,
      isSimulated: true,
    });
    res.status(201).json(result);
  },
);

// ── Official Meta WhatsApp Webhook Endpoints ────────────────────────────────

messagingRouter.get('/webhooks/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const verifyToken = process.env['META_VERIFY_TOKEN'];
  if (!verifyToken) {
    res.status(503).send('META_VERIFY_TOKEN not configured');
    return;
  }
  if (mode === 'subscribe' && token === verifyToken) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.status(403).send('Verification failed');
});

messagingRouter.post('/webhooks/whatsapp', async (req, res) => {
  const rawBody = (req as { rawBody?: Buffer }).rawBody;
  const sig = req.headers['x-hub-signature-256'];

  if (process.env['META_WEBHOOK_SECRET'] || process.env['META_APP_SECRET']) {
    if (!rawBody || !verifyWebhookSignature(rawBody, typeof sig === 'string' ? sig : undefined)) {
      res.status(401).json({ error: 'Invalid webhook signature' });
      return;
    }
  } else {
    res.status(503).json({ error: 'Webhook secret not configured on server' });
    return;
  }

  // Acknowledge rapidly to Meta
  res.status(200).json({ received: true });

  // Process asynchronously
  try {
    const body = req.body as {
      entry?: Array<{
        changes?: Array<{
          field?: string;
          value?: {
            metadata?: { phone_number_id?: string };
            messages?: Array<{ id: string; from: string; text?: { body?: string }; type?: string; timestamp?: string }>;
            statuses?: Array<{ id: string; status: string; timestamp?: string; errors?: Array<{ title?: string }> }>;
            state_sync?: Array<{
              type?: string;
              action?: string;
              contact?: { full_name?: string; first_name?: string; phone_number?: string };
            }>;
          };
        }>;
      }>;
    };

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const val = change.value;
        const phoneNumberId = val?.metadata?.phone_number_id;
        if (!phoneNumberId) continue;

        const [waNum] = await db
          .select()
          .from(whatsappNumbers)
          .where(eq(whatsappNumbers.phoneNumberId, phoneNumberId))
          .limit(1);
        if (!waNum) continue;

        await db
          .update(whatsappAccounts)
          .set({ lastWebhookAt: new Date() })
          .where(eq(whatsappAccounts.id, waNum.accountId));

        // Meta WhatsApp Business App Coexistence contact state sync
        if (change.field === 'smb_app_state_sync' && val?.state_sync?.length) {
          const incomingContacts: IncomingSyncContact[] = [];
          for (const item of val.state_sync) {
            if (item.type === 'contact' && item.action !== 'remove' && item.contact?.phone_number) {
              incomingContacts.push({
                fullName: item.contact.full_name || item.contact.first_name || item.contact.phone_number,
                phone: item.contact.phone_number,
              });
            }
          }
          if (incomingContacts.length > 0) {
            await commitWhatsAppAlignment({
              tenantId: waNum.tenantId,
              isDemoTenant: false,
              incoming: incomingContacts,
              sourceType: 'meta_coexistence',
              strategy: 'fill_blank',
              createConversations: false,
              notes: 'Automatically aligned from Meta smb_app_state_sync webhook',
            });
            await db.insert(webhookLogs).values({
              tenantId: waNum.tenantId,
              eventType: 'smb_app_state_sync',
              verified: true,
              status: 'processed',
              payload: { contactCount: incomingContacts.length },
              processedAt: new Date(),
            });
          }
        }

        for (const msg of val?.messages || []) {
          const fromE164 = msg.from.startsWith('+') ? msg.from : `+${msg.from}`;
          let [contact] = await db
            .select()
            .from(contacts)
            .where(and(eq(contacts.tenantId, waNum.tenantId), eq(contacts.phoneE164, fromE164)))
            .limit(1);
          if (!contact) {
            const [created] = await db
              .insert(contacts)
              .values({
                tenantId: waNum.tenantId,
                fullName: fromE164,
                phoneRaw: msg.from,
                phoneE164: fromE164,
                source: 'WhatsApp Inbound',
                consentStatus: 'pending',
              })
              .returning();
            contact = created;
          }
          await processInboundCustomerMessage({
            tenantId: waNum.tenantId,
            contactId: contact.id,
            content: msg.text?.body || `[${msg.type || 'media'} message]`,
            metaMessageId: msg.id,
            isSimulated: false,
            messageType: msg.type || 'text',
            timestamp: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date(),
          });
        }

        for (const st of val?.statuses || []) {
          const [msgRow] = await db
            .select({ id: messages.id })
            .from(messages)
            .where(and(eq(messages.tenantId, waNum.tenantId), eq(messages.metaMessageId, st.id)))
            .limit(1);
          if (msgRow && ['sent', 'delivered', 'read', 'failed', 'undeliverable'].includes(st.status)) {
            await processMessageStatusEvent({
              tenantId: waNum.tenantId,
              messageId: msgRow.id,
              newStatus: st.status as 'sent' | 'delivered' | 'read' | 'failed' | 'undeliverable',
              metaEventId: `status_${st.id}_${st.status}`,
              isSimulated: false,
              failureReason: st.errors?.[0]?.title,
              eventTimestamp: st.timestamp ? new Date(Number(st.timestamp) * 1000) : new Date(),
            });
          }
        }
      }
    }
  } catch (err) {
    console.error('Webhook async processing error:', err);
  }
});
