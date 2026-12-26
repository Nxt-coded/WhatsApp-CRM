import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  aiRecommendations,
  aiUsageRecords,
  auditLogs,
  automationExecutions,
  automationWorkflows,
  campaignRecipients,
  campaigns,
  consentRecords,
  contacts,
  conversations,
  conversions,
  customFields,
  followups,
  leadScoreRules,
  messages,
  notifications,
  products,
  subscriptions,
  tenantMembers,
  tenants,
  usageRecords,
  users,
} from '../../src/db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
  requireTenant,
} from '../../src/middleware/auth.ts';
import { aiService, type BusinessContext } from '../services/aiService.ts';
import { dispatchWhatsAppMessage } from '../services/whatsappService.ts';
import { normalizePhoneE164, safeExternalUrl } from '../lib/crypto.ts';

export const intelligenceRouter = Router();

async function loadBusinessContext(tenantId: string): Promise<BusinessContext> {
  const [t] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  return {
    businessName: t?.name || 'Business Workspace',
    industry: t?.industry || 'General Business',
    country: t?.country || 'Nigeria',
    currency: t?.currency || 'NGN',
    aiProfile: t?.aiProfile ?? null,
  };
}

async function trackAiUsage(tenantId: string, userId: string, feature: string, status: string) {
  await db.insert(aiUsageRecords).values({
    tenantId,
    userId,
    feature,
    model: aiService.modelName,
    tokensEstimate: 450,
    status,
  });
  const periodKey = new Date().toISOString().slice(0, 7);
  await db
    .insert(usageRecords)
    .values({ tenantId, periodKey, aiCallsCount: 1 })
    .onConflictDoUpdate({
      target: [usageRecords.tenantId, usageRecords.periodKey],
      set: { aiCallsCount: sql`${usageRecords.aiCallsCount} + 1`, updatedAt: new Date() },
    });
}

// ── AI Marketing Assistant (Server-Side Gemini Interactions API) ────────────

intelligenceRouter.post('/ai/generate-messages', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const schema = z.object({
    productOrService: z.string().min(2).max(300),
    targetAudience: z.string().min(2).max(300),
    objective: z.string().min(2).max(200),
    tone: z.string().min(2).max(120),
    cta: z.string().min(2).max(200),
    extraContext: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please fill out all message generator fields.' });
    return;
  }

  try {
    const biz = await loadBusinessContext(req.tenant!.tenantId);
    const result = await aiService.generateCampaignMessages(biz, parsed.data);
    await trackAiUsage(req.tenant!.tenantId, req.dbUser!.id, 'message_generator', 'success');
    res.json({ ...result, model: aiService.modelName, promptVersion: aiService.promptVersion });
  } catch (err) {
    console.error('AI generate messages error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to generate messages with Gemini AI.',
    });
  }
});

intelligenceRouter.post('/ai/improve-message', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const schema = z.object({
    message: z.string().min(5).max(1500),
    mode: z.enum(['shorter', 'persuasive', 'conversational', 'professional', 'personalized', 'different_angle']),
    audience: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a message to improve.' });
    return;
  }
  try {
    const biz = await loadBusinessContext(req.tenant!.tenantId);
    const result = await aiService.improveMessage(biz, parsed.data);
    await trackAiUsage(req.tenant!.tenantId, req.dbUser!.id, 'message_improver', 'success');
    res.json({ ...result, model: aiService.modelName });
  } catch (err) {
    console.error('AI improve error:', err);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to improve message.' });
  }
});

intelligenceRouter.post('/ai/analyse-response', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const schema = z.object({
    conversationId: z.string().uuid(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid conversationId is required.' });
    return;
  }
  const tenantId = req.tenant!.tenantId;
  try {
    const [row] = await db
      .select({ conv: conversations, contact: contacts })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(and(eq(conversations.id, parsed.data.conversationId), eq(conversations.tenantId, tenantId)))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const msgRows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, row.conv.id), eq(messages.tenantId, tenantId)))
      .orderBy(desc(messages.createdAt))
      .limit(12);

    const chronological = [...msgRows].reverse();
    const historyText = chronological.map((m) => `${m.direction === 'inbound' ? 'CUSTOMER' : 'TEAM'}: ${m.content}`).join('\n');
    const latestInbound = [...chronological].reverse().find((m) => m.direction === 'inbound')?.content || row.conv.lastMessagePreview || '';

    const biz = await loadBusinessContext(tenantId);
    const analysis = await aiService.analyseCustomerResponse(biz, {
      contactName: row.contact.fullName,
      messageHistory: historyText,
      latestMessage: latestInbound,
    });

    const [saved] = await db
      .insert(aiRecommendations)
      .values({
        tenantId,
        contactId: row.contact.id,
        conversationId: row.conv.id,
        type: 'response_analysis',
        title: `${analysis.intent} (${analysis.interestLevel} Interest)`,
        reasoning: analysis.recommendedAction,
        suggestedMessage: analysis.suggestedReply,
        analysisData: analysis as unknown as Record<string, unknown>,
        modelVersion: aiService.modelName,
        promptVersion: aiService.promptVersion,
        status: 'pending',
      })
      .returning();

    await trackAiUsage(tenantId, req.dbUser!.id, 'response_analyser', 'success');
    res.json({ analysis, recommendation: saved });
  } catch (err) {
    console.error('AI response analysis error:', err);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to analyse response.' });
  }
});

intelligenceRouter.post('/ai/daily-briefing', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  try {
    const [allFollowups, allConvs, allCampaigns, allRecs, allContacts] = await Promise.all([
      db.select().from(followups).where(eq(followups.tenantId, tenantId)),
      db.select().from(conversations).where(eq(conversations.tenantId, tenantId)),
      db.select().from(campaigns).where(eq(campaigns.tenantId, tenantId)),
      db.select().from(campaignRecipients).where(eq(campaignRecipients.tenantId, tenantId)),
      db.select().from(contacts).where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt))),
    ]);

    const snapshot = {
      totalContacts: allContacts.length,
      optedInContacts: allContacts.filter((c) => c.consentStatus === 'opted_in').length,
      optedOutContacts: allContacts.filter((c) => c.consentStatus === 'opted_out').length,
      qualifiedLeads: allContacts.filter((c) => ['qualified', 'proposal'].includes(c.leadStatus)).length,
      overdueFollowups: allFollowups.filter((f) => f.status === 'overdue').length,
      dueTodayFollowups: allFollowups.filter((f) => f.status === 'due_today').length,
      awaitingApprovalFollowups: allFollowups.filter((f) => f.status === 'awaiting_approval').length,
      unansweredConversations: allConvs.filter((c) => c.status === 'awaiting_reply').length,
      campaignsAwaitingApproval: allCampaigns.filter((c) => c.status === 'awaiting_approval').length,
      failedMessages: allRecs.filter((r) => ['failed', 'undeliverable'].includes(r.status)).length,
    };

    const biz = await loadBusinessContext(tenantId);
    const result = await aiService.generateDailyBriefing(biz, snapshot);
    await trackAiUsage(tenantId, req.dbUser!.id, 'daily_briefing', 'success');
    res.json({ ...result, snapshot, generatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('AI daily briefing error:', err);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to generate marketing briefing.' });
  }
});

intelligenceRouter.post('/ai/analyse-campaign/:id', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  try {
    const [camp] = await db.select().from(campaigns).where(and(eq(campaigns.id, req.params.id), eq(campaigns.tenantId, tenantId))).limit(1);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    const recs = await db.select().from(campaignRecipients).where(and(eq(campaignRecipients.campaignId, camp.id), eq(campaignRecipients.tenantId, tenantId)));
    const convs = await db.select().from(conversions).where(and(eq(conversions.campaignId, camp.id), eq(conversions.tenantId, tenantId)));
    const metrics = {
      campaignName: camp.name,
      objective: camp.objective,
      status: camp.status,
      eligibleAudience: camp.eligibleCount,
      excludedAudience: camp.excludedCount,
      sent: recs.filter((r) => ['sent', 'delivered', 'read', 'failed'].includes(r.status)).length,
      delivered: recs.filter((r) => ['delivered', 'read'].includes(r.status)).length,
      readWithReceipt: recs.filter((r) => r.status === 'read').length,
      failed: recs.filter((r) => ['failed', 'undeliverable'].includes(r.status)).length,
      replied: recs.filter((r) => r.repliedAt !== null).length,
      conversionsAttributed: convs.length,
      revenueAttributed: convs.reduce((s, c) => s + Number(c.amount || 0), 0),
    };
    const biz = await loadBusinessContext(tenantId);
    const analysis = await aiService.analyseCampaign(biz, metrics);
    await trackAiUsage(tenantId, req.dbUser!.id, 'campaign_analyst', 'success');
    res.json({ analysis, metrics });
  } catch (err) {
    console.error('AI campaign analyst error:', err);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to analyse campaign.' });
  }
});

// ── AI Lead Finder (Google Search Grounded Public B2B Discovery) ────────────

intelligenceRouter.post(
  '/ai/discover-leads',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      industry: z.string().min(2).max(160),
      location: z.string().min(2).max(160),
      targetProfile: z.string().max(400).optional(),
      count: z.number().int().min(3).max(12).default(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please specify a target industry and location.' });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    try {
      const [tenantRow, existingContacts, biz] = await Promise.all([
        db.select({ cc: tenants.defaultCountryCode }).from(tenants).where(eq(tenants.id, tenantId)).limit(1),
        db
          .select({ phoneE164: contacts.phoneE164, company: contacts.company, fullName: contacts.fullName })
          .from(contacts)
          .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt))),
        loadBusinessContext(tenantId),
      ]);

      const defaultCC = tenantRow[0]?.cc || '+234';
      const existingPhones = new Set(existingContacts.map((c) => c.phoneE164));
      const existingNames = new Set(
        existingContacts
          .flatMap((c) => [c.company, c.fullName])
          .filter(Boolean)
          .map((n) => String(n).trim().toLowerCase()),
      );

      const discovery = await aiService.discoverBusinessProspects(biz, parsed.data);

      const enriched = discovery.prospects.map((p) => {
        const phoneE164 = p.publicPhone ? normalizePhoneE164(p.publicPhone, defaultCC) : null;
        const alreadyInCrm = Boolean(
          (phoneE164 && existingPhones.has(phoneE164)) ||
            existingNames.has(p.companyName.trim().toLowerCase()),
        );
        return {
          ...p,
          phoneE164,
          website: safeExternalUrl(p.website),
          sourceUrl: safeExternalUrl(p.sourceUrl),
          alreadyInCrm,
        };
      });

      const safeSources = discovery.sources
        .map((s) => ({ url: safeExternalUrl(s.url), title: s.title }))
        .filter((s): s is { url: string; title: string | undefined } => Boolean(s.url));

      await trackAiUsage(tenantId, req.dbUser!.id, 'lead_discovery', 'success');
      await db.insert(auditLogs).values({
        tenantId,
        userId: req.dbUser!.id,
        action: 'ai.leads_discovered',
        entityType: 'contact',
        metadata: {
          industry: parsed.data.industry,
          location: parsed.data.location,
          foundCount: enriched.length,
          withPhoneCount: enriched.filter((e) => Boolean(e.phoneE164)).length,
        },
      });

      res.json({
        prospects: enriched,
        sources: safeSources,
        summaryNote: discovery.summaryNote,
        model: aiService.modelName,
        searchedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('AI lead discovery error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to discover business prospects right now.',
      });
    }
  },
);

intelligenceRouter.post(
  '/ai/discover-leads/add',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      prospects: z
        .array(
          z.object({
            companyName: z.string().min(1).max(160),
            publicPhone: z.string().max(40).optional().nullable(),
            email: z.string().max(160).optional().nullable(),
            city: z.string().max(100).optional().nullable(),
            category: z.string().max(100).optional().nullable(),
            website: z.string().max(300).optional().nullable(),
            fitReason: z.string().max(500).optional().nullable(),
            sourceUrl: z.string().max(500).optional().nullable(),
          }),
        )
        .min(1)
        .max(50),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select at least one valid prospect to add.' });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    try {
      const [tenantRow, existingRows] = await Promise.all([
        db
          .select({ cc: tenants.defaultCountryCode, country: tenants.country })
          .from(tenants)
          .where(eq(tenants.id, tenantId))
          .limit(1),
        db
          .select({ phoneE164: contacts.phoneE164 })
          .from(contacts)
          .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt))),
      ]);

      const defaultCC = tenantRow[0]?.cc || '+234';
      const defaultCountry = tenantRow[0]?.country || 'Nigeria';
      const existingPhones = new Set(existingRows.map((r) => r.phoneE164));

      let added = 0;
      let skippedDuplicates = 0;
      let skippedNoPhone = 0;
      const now = new Date();

      for (const p of parsed.data.prospects) {
        const phoneE164 = p.publicPhone ? normalizePhoneE164(p.publicPhone, defaultCC) : null;
        if (!phoneE164) {
          skippedNoPhone++;
          continue;
        }
        if (existingPhones.has(phoneE164)) {
          skippedDuplicates++;
          continue;
        }

        const safeSourceUrl = safeExternalUrl(p.sourceUrl) || safeExternalUrl(p.website);
        const [created] = await db
          .insert(contacts)
          .values({
            tenantId,
            fullName: p.companyName.trim(),
            firstName: p.companyName.trim().split(' ')[0] || null,
            company: p.companyName.trim(),
            phoneRaw: p.publicPhone || phoneE164,
            phoneE164,
            email: p.email?.trim() || null,
            city: p.city?.trim() || null,
            industry: p.category?.trim() || null,
            country: defaultCountry,
            source: 'AI Lead Discovery',
            leadStatus: 'new',
            // Hard-coded NDPA 2023 & Meta WhatsApp Policy safeguard:
            // Publicly discovered numbers NEVER receive automatic marketing opt-in.
            consentStatus: 'pending',
            isDemo: false,
          })
          .returning({ id: contacts.id });

        existingPhones.add(phoneE164);

        await db.insert(consentRecords).values({
          tenantId,
          contactId: created.id,
          status: 'pending',
          source: 'ai_public_discovery',
          channel: 'whatsapp',
          wordingVersion: 'v1.0-ndpa-2023',
          notes: `Public business listing found via AI Lead Discovery${
            safeSourceUrl ? ` (${safeSourceUrl})` : ''
          }. Blocked from promotional WhatsApp campaigns until explicit opt-in is recorded.`,
          recordedByUserId: req.dbUser!.id,
          recordedAt: now,
        });

        added++;
      }

      await db.insert(auditLogs).values({
        tenantId,
        userId: req.dbUser!.id,
        action: 'ai.discovered_leads_added',
        entityType: 'contact',
        metadata: { added, skippedDuplicates, skippedNoPhone },
      });

      if (added > 0) {
        await db.insert(notifications).values({
          tenantId,
          title: `Added ${added} discovered prospects`,
          body: 'Saved as Pending verification. Record explicit opt-in before including them in WhatsApp campaigns.',
          linkType: 'contacts',
          read: false,
        });
      }

      res.status(201).json({ added, skippedDuplicates, skippedNoPhone });
    } catch (err) {
      console.error('Add discovered leads error:', err);
      res.status(500).json({ error: 'Unable to save discovered prospects to CRM' });
    }
  },
);

intelligenceRouter.get('/ai/recommendations', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db
    .select({
      recommendation: aiRecommendations,
      contactName: contacts.fullName,
      consentStatus: contacts.consentStatus,
    })
    .from(aiRecommendations)
    .leftJoin(contacts, eq(aiRecommendations.contactId, contacts.id))
    .where(eq(aiRecommendations.tenantId, req.tenant!.tenantId))
    .orderBy(desc(aiRecommendations.createdAt))
    .limit(40);
  res.json({ recommendations: rows });
});

intelligenceRouter.post(
  '/ai/recommendations/:id/decision',
  requireAuth,
  requireTenant,
  requirePermission('ai:approve'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      decision: z.enum(['approve', 'reject']),
      finalMessage: z.string().max(2000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid approval decision' });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    const [rec] = await db
      .select()
      .from(aiRecommendations)
      .where(and(eq(aiRecommendations.id, req.params.id), eq(aiRecommendations.tenantId, tenantId)))
      .limit(1);

    if (!rec) {
      res.status(404).json({ error: 'AI recommendation not found' });
      return;
    }

    if (parsed.data.decision === 'reject') {
      await db
        .update(aiRecommendations)
        .set({ status: 'rejected', approvedByUserId: req.dbUser!.id, approvedAt: new Date() })
        .where(eq(aiRecommendations.id, rec.id));
      res.json({ status: 'rejected' });
      return;
    }

    const finalMsg = (parsed.data.finalMessage || rec.suggestedMessage || '').trim();
    if (!finalMsg) {
      res.status(400).json({ error: 'A message body is required to approve.' });
      return;
    }

    let sendOutcome = 'approved_without_send';
    if (rec.contactId && rec.conversationId) {
      const [contact] = await db.select().from(contacts).where(eq(contacts.id, rec.contactId)).limit(1);
      if (contact?.consentStatus === 'opted_out') {
        res.status(403).json({ error: 'Cannot send: This contact has opted out of WhatsApp marketing.' });
        return;
      }
      if (contact) {
        const sendRes = await dispatchWhatsAppMessage({
          tenantId,
          toE164: contact.phoneE164,
          messageType: 'text',
          content: finalMsg,
        });
        if (!sendRes.ok) {
          sendOutcome = `failed: ${sendRes.error}`;
        } else {
          sendOutcome = sendRes.isSimulated ? 'sent_simulated_demo' : 'sent_live';
          await db.insert(messages).values({
            tenantId,
            conversationId: rec.conversationId,
            contactId: rec.contactId,
            metaMessageId: sendRes.metaMessageId,
            direction: 'outbound',
            messageType: 'text',
            content: finalMsg,
            status: sendRes.isSimulated ? 'delivered' : 'sent',
            isSimulated: sendRes.isSimulated,
            isDemo: sendRes.isSimulated,
            createdByUserId: req.dbUser!.id,
            sentAt: new Date(),
            deliveredAt: sendRes.isSimulated ? new Date() : null,
          });
        }
      }
    }

    const edited = finalMsg !== (rec.suggestedMessage || '').trim();
    await db
      .update(aiRecommendations)
      .set({
        status: edited ? 'edited_and_approved' : 'approved',
        finalApprovedMessage: finalMsg,
        approvedByUserId: req.dbUser!.id,
        approvedAt: new Date(),
        sendOutcome,
      })
      .where(eq(aiRecommendations.id, rec.id));

    await db.insert(auditLogs).values({
      tenantId,
      userId: req.dbUser!.id,
      action: 'ai.recommendation_approved',
      entityType: 'ai_recommendation',
      entityId: rec.id,
      metadata: { edited, sendOutcome, model: rec.modelVersion },
    });

    res.json({ status: edited ? 'edited_and_approved' : 'approved', sendOutcome });
  },
);

// ── Follow-Up Manager ───────────────────────────────────────────────────────

intelligenceRouter.get('/followups', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const rows = await db
    .select({
      followup: followups,
      contactName: contacts.fullName,
      company: contacts.company,
      phoneE164: contacts.phoneE164,
      leadScore: contacts.leadScore,
      consentStatus: contacts.consentStatus,
    })
    .from(followups)
    .innerJoin(contacts, eq(followups.contactId, contacts.id))
    .where(eq(followups.tenantId, tenantId))
    .orderBy(followups.dueAt);

  res.json({ followups: rows });
});

intelligenceRouter.post('/followups', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const schema = z.object({
    contactId: z.string().uuid(),
    reason: z.string().min(3).max(400),
    recommendedAction: z.string().max(400).optional(),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    dueAt: z.string(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid follow-up details' });
    return;
  }
  const [created] = await db
    .insert(followups)
    .values({
      tenantId: req.tenant!.tenantId,
      contactId: parsed.data.contactId,
      assignedMemberId: req.tenant!.memberId,
      reason: parsed.data.reason,
      recommendedAction: parsed.data.recommendedAction || null,
      priority: parsed.data.priority,
      status: 'pending',
      dueAt: new Date(parsed.data.dueAt),
    })
    .returning();
  res.status(201).json({ followup: created });
});

intelligenceRouter.post('/followups/:id/generate-draft', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  try {
    const [row] = await db
      .select({ f: followups, c: contacts })
      .from(followups)
      .innerJoin(contacts, eq(followups.contactId, contacts.id))
      .where(and(eq(followups.id, req.params.id), eq(followups.tenantId, tenantId)))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: 'Follow-up not found' });
      return;
    }

    const recentMsgs = await db
      .select()
      .from(messages)
      .where(and(eq(messages.contactId, row.c.id), eq(messages.tenantId, tenantId)))
      .orderBy(desc(messages.createdAt))
      .limit(8);

    const biz = await loadBusinessContext(tenantId);
    const advice = await aiService.generateFollowupAdvice(biz, {
      contactName: row.c.fullName,
      leadStatus: row.c.leadStatus,
      leadScore: row.c.leadScore,
      lastInteractionSummary: row.f.reason,
      recentMessages: recentMsgs
        .reverse()
        .map((m) => `${m.direction === 'inbound' ? 'CUSTOMER' : 'TEAM'}: ${m.content}`)
        .join('\n') || 'No prior messages logged yet.',
    });

    const [updated] = await db
      .update(followups)
      .set({
        recommendedAction: advice.recommendedAction,
        aiDraftMessage: advice.draftMessage,
        status: 'awaiting_approval',
        updatedAt: new Date(),
      })
      .where(eq(followups.id, row.f.id))
      .returning();

    await trackAiUsage(tenantId, req.dbUser!.id, 'followup_adviser', 'success');
    res.json({ followup: updated, advice });
  } catch (err) {
    console.error('Follow-up AI draft error:', err);
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to generate AI follow-up draft.' });
  }
});

intelligenceRouter.patch('/followups/:id', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const schema = z.object({
    status: z.enum(['pending', 'due_today', 'overdue', 'awaiting_approval', 'approved', 'completed', 'snoozed', 'cancelled']).optional(),
    aiDraftMessage: z.string().max(1500).optional(),
    dueAt: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid follow-up update' });
    return;
  }
  const [updated] = await db
    .update(followups)
    .set({
      status: parsed.data.status,
      aiDraftMessage: parsed.data.aiDraftMessage,
      dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : undefined,
      completedAt: parsed.data.status === 'completed' ? new Date() : undefined,
      updatedAt: new Date(),
    })
    .where(and(eq(followups.id, req.params.id), eq(followups.tenantId, req.tenant!.tenantId)))
    .returning();
  res.json({ followup: updated });
});

// ── Automation Workflows ────────────────────────────────────────────────────

intelligenceRouter.get('/automation', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const workflows = await db
    .select()
    .from(automationWorkflows)
    .where(eq(automationWorkflows.tenantId, tenantId))
    .orderBy(desc(automationWorkflows.createdAt));

  const executions = await db
    .select({
      execution: automationExecutions,
      workflowName: automationWorkflows.name,
      contactName: contacts.fullName,
    })
    .from(automationExecutions)
    .innerJoin(automationWorkflows, eq(automationExecutions.workflowId, automationWorkflows.id))
    .innerJoin(contacts, eq(automationExecutions.contactId, contacts.id))
    .where(eq(automationExecutions.tenantId, tenantId))
    .orderBy(desc(automationExecutions.startedAt))
    .limit(30);

  res.json({ workflows, executions });
});

intelligenceRouter.post('/automation', requireAuth, requireTenant, requirePermission('automation:manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(160),
    description: z.string().max(400).optional(),
    triggerType: z.string().default('new_eligible_lead'),
    status: z.enum(['draft', 'active', 'paused', 'archived']).default('draft'),
    steps: z.array(
      z.object({
        id: z.string(),
        type: z.enum(['trigger', 'condition', 'delay', 'action', 'approval', 'exit']),
        label: z.string(),
      }),
    ),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid workflow definition' });
    return;
  }
  const [created] = await db
    .insert(automationWorkflows)
    .values({
      tenantId: req.tenant!.tenantId,
      name: parsed.data.name,
      description: parsed.data.description || null,
      triggerType: parsed.data.triggerType,
      status: parsed.data.status,
      steps: parsed.data.steps,
      exitConditions: ['opted_out'],
      createdByUserId: req.dbUser!.id,
    })
    .returning();
  res.status(201).json({ workflow: created });
});

intelligenceRouter.patch('/automation/:id', requireAuth, requireTenant, requirePermission('automation:manage'), async (req: AuthRequest, res) => {
  const schema = z.object({ status: z.enum(['draft', 'active', 'paused', 'archived']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  const [updated] = await db
    .update(automationWorkflows)
    .set({ status: parsed.data.status, updatedAt: new Date() })
    .where(and(eq(automationWorkflows.id, req.params.id), eq(automationWorkflows.tenantId, req.tenant!.tenantId)))
    .returning();
  res.json({ workflow: updated });
});

// ── Analytics & Revenue Attribution ─────────────────────────────────────────

intelligenceRouter.get('/analytics', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  try {
    const [allContacts, allCampaigns, allRecipients, allConversions, allMembers, allFollowups, allConvs] = await Promise.all([
      db.select().from(contacts).where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt))),
      db.select().from(campaigns).where(eq(campaigns.tenantId, tenantId)),
      db.select().from(campaignRecipients).where(eq(campaignRecipients.tenantId, tenantId)),
      db.select().from(conversions).where(eq(conversions.tenantId, tenantId)),
      db.select({ id: tenantMembers.id, displayName: tenantMembers.displayName, title: tenantMembers.title, userFullName: users.fullName }).from(tenantMembers).leftJoin(users, eq(tenantMembers.userId, users.id)).where(eq(tenantMembers.tenantId, tenantId)),
      db.select().from(followups).where(eq(followups.tenantId, tenantId)),
      db.select().from(conversations).where(eq(conversations.tenantId, tenantId)),
    ]);

    const campaignAnalytics = allCampaigns.map((c) => {
      const recs = allRecipients.filter((r) => r.campaignId === c.id);
      const sent = recs.filter((r) => ['sent', 'delivered', 'read', 'failed', 'undeliverable'].includes(r.status)).length;
      const delivered = recs.filter((r) => ['delivered', 'read'].includes(r.status)).length;
      const read = recs.filter((r) => r.status === 'read').length;
      const failed = recs.filter((r) => ['failed', 'undeliverable'].includes(r.status)).length;
      const replies = recs.filter((r) => r.repliedAt !== null).length;
      const campConvs = allConversions.filter((cv) => cv.campaignId === c.id);
      const revenue = campConvs.reduce((s, cv) => s + Number(cv.amount || 0), 0);
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        totalAudience: c.audienceCount,
        eligible: c.eligibleCount,
        sent,
        delivered,
        read,
        failed,
        replies,
        conversions: campConvs.length,
        revenueAttributed: revenue,
        deliveryRate: sent > 0 ? Number(((delivered / sent) * 100).toFixed(1)) : null,
        readRate: delivered > 0 ? Number(((read / delivered) * 100).toFixed(1)) : null,
        replyRate: delivered > 0 ? Number(((replies / delivered) * 100).toFixed(1)) : null,
        conversionRate: c.eligibleCount > 0 ? Number(((campConvs.length / c.eligibleCount) * 100).toFixed(1)) : null,
      };
    });

    const sourceMap = new Map<string, number>();
    const stageMap = new Map<string, number>();
    for (const c of allContacts) {
      const s = c.source || 'Unknown';
      sourceMap.set(s, (sourceMap.get(s) || 0) + 1);
      stageMap.set(c.leadStatus, (stageMap.get(c.leadStatus) || 0) + 1);
    }

    const teamAnalytics = allMembers.map((m) => ({
      id: m.id,
      name: m.userFullName || m.displayName || 'Team Member',
      title: m.title || 'Member',
      contactsManaged: allContacts.filter((c) => c.assignedMemberId === m.id).length,
      conversationsHandled: allConvs.filter((cv) => cv.assignedMemberId === m.id).length,
      followupsCompleted: allFollowups.filter((f) => f.assignedMemberId === m.id && f.status === 'completed').length,
      qualifiedLeads: allContacts.filter((c) => c.assignedMemberId === m.id && ['qualified', 'proposal', 'converted'].includes(c.leadStatus)).length,
      revenueAttributed: allConversions.filter((cv) => cv.assignedMemberId === m.id).reduce((s, cv) => s + Number(cv.amount || 0), 0),
    }));

    res.json({
      campaignAnalytics,
      contactSources: Array.from(sourceMap.entries()).map(([source, count]) => ({ source, count })),
      leadStages: Array.from(stageMap.entries()).map(([stage, count]) => ({ stage, count })),
      teamAnalytics,
      totalAttributedRevenue: allConversions.reduce((s, cv) => s + Number(cv.amount || 0), 0),
      totalConversions: allConversions.length,
    });
  } catch (err) {
    console.error('Analytics error:', err);
    res.status(500).json({ error: 'Unable to load analytics' });
  }
});

// ── Billing, Notifications, Settings & NDPA Data Export ─────────────────────

intelligenceRouter.get('/billing', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const periodKey = new Date().toISOString().slice(0, 7);
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)).limit(1);
  const [usage] = await db.select().from(usageRecords).where(and(eq(usageRecords.tenantId, tenantId), eq(usageRecords.periodKey, periodKey))).limit(1);
  res.json({
    subscription: sub,
    usage: usage || { messagesSent: 0, messagesDelivered: 0, aiCallsCount: 0, activeContacts: 0, activeUsers: 1 },
    plans: [
      { id: 'starter', name: 'Starter', audience: 'For solo founders & small shops', monthlyPriceNGN: 35000, maxUsers: 2, maxNumbers: 1, maxContacts: 2500, maxAiCalls: 100 },
      { id: 'growth', name: 'Growth', audience: 'For growing marketing teams', monthlyPriceNGN: 75000, maxUsers: 5, maxNumbers: 1, maxContacts: 10000, maxAiCalls: 500 },
      { id: 'professional', name: 'Professional', audience: 'For scaling agencies & sales orgs', monthlyPriceNGN: 185000, maxUsers: 15, maxNumbers: 3, maxContacts: 50000, maxAiCalls: 2500 },
      { id: 'business', name: 'Business', audience: 'For multi-branch enterprises', monthlyPriceNGN: 450000, maxUsers: 100, maxNumbers: 10, maxContacts: 250000, maxAiCalls: 10000 },
    ],
  });
});

intelligenceRouter.get('/notifications', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.tenantId, req.tenant!.tenantId))
    .orderBy(desc(notifications.createdAt))
    .limit(20);
  res.json({ notifications: rows });
});

intelligenceRouter.post('/notifications/read-all', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  await db.update(notifications).set({ read: true }).where(eq(notifications.tenantId, req.tenant!.tenantId));
  res.json({ ok: true });
});

intelligenceRouter.get('/settings/lead-rules', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db.select().from(leadScoreRules).where(eq(leadScoreRules.tenantId, req.tenant!.tenantId));
  res.json({ rules: rows });
});

intelligenceRouter.patch('/settings/lead-rules/:id', requireAuth, requireTenant, requirePermission('settings:manage'), async (req: AuthRequest, res) => {
  const schema = z.object({ points: z.number().int().min(-100).max(100), enabled: z.boolean().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid lead rule update' });
    return;
  }
  const [updated] = await db
    .update(leadScoreRules)
    .set(parsed.data)
    .where(and(eq(leadScoreRules.id, req.params.id), eq(leadScoreRules.tenantId, req.tenant!.tenantId)))
    .returning();
  res.json({ rule: updated });
});

intelligenceRouter.get('/settings/products', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db.select().from(products).where(eq(products.tenantId, req.tenant!.tenantId));
  res.json({ products: rows });
});

intelligenceRouter.get('/settings/custom-fields', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db.select().from(customFields).where(eq(customFields.tenantId, req.tenant!.tenantId));
  res.json({ fields: rows });
});

intelligenceRouter.get('/settings/audit-logs', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.tenantId, req.tenant!.tenantId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(50);
  res.json({ logs: rows });
});

intelligenceRouter.get('/settings/export-contacts', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.tenantId, req.tenant!.tenantId), isNull(contacts.deletedAt)));
  res.json({ exportedAt: new Date().toISOString(), count: rows.length, contacts: rows });
});
