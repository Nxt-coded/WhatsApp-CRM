import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  aiRecommendations,
  auditLogs,
  campaignRecipients,
  campaigns,
  consentRecords,
  contactTags,
  contacts,
  conversations,
  conversions,
  followups,
  internalNotes,
  leadScoreEvents,
  messages,
  notifications,
  opportunities,
  roles,
  segments,
  subscriptions,
  tags,
  tenantMembers,
  tenants,
  usageRecords,
  users,
  whatsappAccounts,
} from '../../src/db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requirePermission,
  requireTenant,
} from '../../src/middleware/auth.ts';
import { formatSlug, normalizePhoneE164 } from '../lib/crypto.ts';
import { createDemoWorkspaceForUser, initializeTenantDefaults } from '../services/seedService.ts';
import { applyContactOptOut } from '../services/whatsappService.ts';

export const crmRouter = Router();

// ── Auth & Workspaces ───────────────────────────────────────────────────────

crmRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const memberships = await db
      .select({
        memberId: tenantMembers.id,
        tenantId: tenants.id,
        tenantName: tenants.name,
        slug: tenants.slug,
        country: tenants.country,
        currency: tenants.currency,
        timezone: tenants.timezone,
        industry: tenants.industry,
        planTier: tenants.planTier,
        isDemo: tenants.isDemo,
        onboardingCompleted: tenants.onboardingCompleted,
        onboardingStep: tenants.onboardingStep,
        roleName: roles.name,
        permissions: roles.permissions,
      })
      .from(tenantMembers)
      .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
      .innerJoin(roles, eq(tenantMembers.roleId, roles.id))
      .where(and(eq(tenantMembers.userId, user.id), eq(tenantMembers.status, 'active')));

    res.json({ user, workspaces: memberships });
  } catch (err) {
    console.error('auth/me error:', err);
    res.status(500).json({ error: 'Unable to load account profile' });
  }
});

const createTenantSchema = z.object({
  name: z.string().min(2).max(120),
  country: z.string().min(2).max(80).default('Nigeria'),
  defaultCountryCode: z.string().min(2).max(6).default('+234'),
  currency: z.string().min(3).max(5).default('NGN'),
  timezone: z.string().min(2).max(60).default('Africa/Lagos'),
  industry: z.string().min(2).max(80).default('General Business'),
  website: z.string().max(200).optional().or(z.literal('')),
  phone: z.string().max(30).optional().or(z.literal('')),
});

crmRouter.post('/tenants', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createTenantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid business details', details: parsed.error.flatten() });
    return;
  }
  try {
    const user = req.dbUser!;
    const [tenant] = await db
      .insert(tenants)
      .values({
        name: parsed.data.name,
        slug: formatSlug(parsed.data.name),
        country: parsed.data.country,
        defaultCountryCode: parsed.data.defaultCountryCode,
        currency: parsed.data.currency,
        timezone: parsed.data.timezone,
        industry: parsed.data.industry,
        website: parsed.data.website || null,
        phone: parsed.data.phone || null,
        onboardingStep: 2,
        onboardingCompleted: false,
        planTier: 'growth',
        isDemo: false,
      })
      .returning();

    await initializeTenantDefaults(tenant.id, user.id, user.fullName, 'growth');

    await db.insert(whatsappAccounts).values({
      tenantId: tenant.id,
      businessName: tenant.name,
      connectionMode: 'demo',
      status: 'disconnected',
      accountQuality: 'UNKNOWN',
      messagingLimitTier: 'TIER_1K',
    });

    await db.insert(auditLogs).values({
      tenantId: tenant.id,
      userId: user.id,
      action: 'tenant.created',
      entityType: 'tenant',
      entityId: tenant.id,
      metadata: { name: tenant.name },
    });

    res.status(201).json({ tenant });
  } catch (err) {
    console.error('Create tenant error:', err);
    res.status(500).json({ error: 'Unable to create business workspace' });
  }
});

crmRouter.post('/tenants/demo', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenant = await createDemoWorkspaceForUser(req.dbUser!);
    res.status(201).json({ tenant });
  } catch (err) {
    console.error('Create demo workspace error:', err);
    res.status(500).json({ error: 'Unable to create demo workspace' });
  }
});

crmRouter.get('/tenants/current', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  try {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, req.tenant!.tenantId))
      .limit(1);
    res.json({ tenant, role: req.tenant!.roleName, permissions: req.tenant!.permissions });
  } catch (err) {
    console.error('Get current tenant error:', err);
    res.status(500).json({ error: 'Unable to load workspace settings' });
  }
});

const updateTenantSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  country: z.string().max(80).optional(),
  defaultCountryCode: z.string().max(6).optional(),
  currency: z.string().max(5).optional(),
  timezone: z.string().max(60).optional(),
  industry: z.string().max(80).optional(),
  website: z.string().max(200).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  onboardingStep: z.number().int().min(1).max(6).optional(),
  onboardingCompleted: z.boolean().optional(),
  aiProfile: z
    .object({
      description: z.string().max(1500).optional(),
      productsServices: z.string().max(1500).optional(),
      pricingInfo: z.string().max(1500).optional(),
      targetCustomers: z.string().max(1000).optional(),
      valueProposition: z.string().max(1000).optional(),
      commonQuestions: z.string().max(1500).optional(),
      objections: z.string().max(1500).optional(),
      brandTone: z.string().max(600).optional(),
      marketingObjectives: z.string().max(1000).optional(),
      approvedClaims: z.string().max(1000).optional(),
    })
    .optional(),
});

crmRouter.patch(
  '/tenants/current',
  requireAuth,
  requireTenant,
  requirePermission('settings:manage'),
  async (req: AuthRequest, res) => {
    const parsed = updateTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings update', details: parsed.error.flatten() });
      return;
    }
    try {
      const [updated] = await db
        .update(tenants)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(tenants.id, req.tenant!.tenantId))
        .returning();
      res.json({ tenant: updated });
    } catch (err) {
      console.error('Update tenant error:', err);
      res.status(500).json({ error: 'Unable to save workspace settings' });
    }
  },
);

// ── Dashboard Overview ──────────────────────────────────────────────────────

crmRouter.get('/dashboard', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  try {
    const allContacts = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)));

    const allRecipients = await db
      .select()
      .from(campaignRecipients)
      .where(eq(campaignRecipients.tenantId, tenantId));

    const allConvs = await db
      .select()
      .from(conversations)
      .where(eq(conversations.tenantId, tenantId));

    const allFollowups = await db
      .select()
      .from(followups)
      .where(eq(followups.tenantId, tenantId));

    const allCampaigns = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.tenantId, tenantId))
      .orderBy(desc(campaigns.createdAt));

    const allConversions = await db
      .select()
      .from(conversions)
      .where(eq(conversions.tenantId, tenantId));

    const totalContacts = allContacts.length;
    const newLeadsPeriod = allContacts.filter((c) => new Date(c.createdAt) >= since).length;
    const qualifiedLeads = allContacts.filter((c) =>
      ['qualified', 'proposal', 'converted'].includes(c.leadStatus),
    ).length;
    const convertedCustomers = allContacts.filter((c) => c.leadStatus === 'converted').length;
    const optedInContacts = allContacts.filter((c) => c.consentStatus === 'opted_in').length;
    const optedOutContacts = allContacts.filter((c) => c.consentStatus === 'opted_out').length;

    const messagesSent = allRecipients.filter((r) =>
      ['sent', 'delivered', 'read', 'failed', 'undeliverable'].includes(r.status),
    ).length;
    const messagesDelivered = allRecipients.filter((r) =>
      ['delivered', 'read'].includes(r.status),
    ).length;
    const messagesRead = allRecipients.filter((r) => r.status === 'read').length;
    const messagesFailed = allRecipients.filter((r) =>
      ['failed', 'undeliverable'].includes(r.status),
    ).length;
    const customerReplies = allRecipients.filter((r) => r.repliedAt !== null).length;

    const overdueFollowups = allFollowups.filter((f) => f.status === 'overdue').length;
    const awaitingApprovalFollowups = allFollowups.filter((f) => f.status === 'awaiting_approval').length;
    const unansweredConvs = allConvs.filter((c) => c.status === 'awaiting_reply').length;
    const campaignsAwaitingApproval = allCampaigns.filter((c) => c.status === 'awaiting_approval').length;
    const attributedRevenue = allConversions.reduce((sum, cv) => sum + Number(cv.amount || 0), 0);

    // Trend series grouped by day (last 7 or 14 buckets from actual records)
    const buckets = days <= 7 ? 7 : 10;
    const stepMs = (days * 24 * 60 * 60 * 1000) / buckets;
    const trendSeries = Array.from({ length: buckets }, (_, idx) => {
      const bucketStart = new Date(since.getTime() + idx * stepMs);
      const bucketEnd = new Date(bucketStart.getTime() + stepMs);
      const label = bucketStart.toLocaleDateString('en-GB', { month: 'short', day: 'numeric' });
      const sent = allRecipients.filter((r) => r.sentAt && new Date(r.sentAt) >= bucketStart && new Date(r.sentAt) < bucketEnd).length;
      const delivered = allRecipients.filter((r) => r.deliveredAt && new Date(r.deliveredAt) >= bucketStart && new Date(r.deliveredAt) < bucketEnd).length;
      const read = allRecipients.filter((r) => r.readAt && new Date(r.readAt) >= bucketStart && new Date(r.readAt) < bucketEnd).length;
      const replies = allRecipients.filter((r) => r.repliedAt && new Date(r.repliedAt) >= bucketStart && new Date(r.repliedAt) < bucketEnd).length;
      const leads = allContacts.filter((c) => new Date(c.createdAt) >= bucketStart && new Date(c.createdAt) < bucketEnd).length;
      return { label, sent, delivered, read, replies, leads };
    });

    const funnel = [
      { stage: 'Total Contacts', count: totalContacts },
      { stage: 'Opted-In Eligible', count: optedInContacts },
      { stage: 'Engaged', count: allContacts.filter((c) => ['engaged', 'qualified', 'proposal', 'converted'].includes(c.leadStatus)).length },
      { stage: 'Qualified', count: qualifiedLeads },
      { stage: 'Converted', count: convertedCustomers },
    ];

    const campaignComparison = allCampaigns.slice(0, 6).map((c) => {
      const recs = allRecipients.filter((r) => r.campaignId === c.id);
      const sent = recs.filter((r) => ['sent', 'delivered', 'read', 'failed'].includes(r.status)).length;
      const delivered = recs.filter((r) => ['delivered', 'read'].includes(r.status)).length;
      const read = recs.filter((r) => r.status === 'read').length;
      const replied = recs.filter((r) => r.repliedAt !== null).length;
      return {
        id: c.id,
        name: c.name.length > 26 ? `${c.name.slice(0, 26)}…` : c.name,
        status: c.status,
        sent,
        delivered,
        read,
        replied,
      };
    });

    const attentionItems = [
      {
        id: 'overdue-followups',
        label: 'Overdue follow-ups',
        count: overdueFollowups,
        severity: overdueFollowups > 0 ? 'crimson' : 'nominal',
        href: '/follow-ups',
      },
      {
        id: 'unanswered-conversations',
        label: 'Customers awaiting reply',
        count: unansweredConvs,
        severity: unansweredConvs > 0 ? 'amber' : 'nominal',
        href: '/inbox',
      },
      {
        id: 'campaigns-approval',
        label: 'Campaigns awaiting approval',
        count: campaignsAwaitingApproval,
        severity: campaignsAwaitingApproval > 0 ? 'amber' : 'nominal',
        href: '/campaigns',
      },
      {
        id: 'ai-drafts-approval',
        label: 'AI drafts awaiting approval',
        count: awaitingApprovalFollowups,
        severity: awaitingApprovalFollowups > 0 ? 'amber' : 'nominal',
        href: '/follow-ups',
      },
      {
        id: 'failed-messages',
        label: 'Failed messages to review',
        count: messagesFailed,
        severity: messagesFailed > 0 ? 'crimson' : 'nominal',
        href: '/campaigns',
      },
    ];

    res.json({
      kpis: {
        totalContacts,
        newLeadsPeriod,
        optedInContacts,
        optedOutContacts,
        messagesSent,
        messagesDelivered,
        messagesRead,
        messagesFailed,
        customerReplies,
        qualifiedLeads,
        convertedCustomers,
        attributedRevenue,
        deliveryRate: messagesSent > 0 ? Math.round((messagesDelivered / messagesSent) * 100) : null,
        readRate: messagesDelivered > 0 ? Math.round((messagesRead / messagesDelivered) * 100) : null,
        replyRate: messagesDelivered > 0 ? Math.round((customerReplies / messagesDelivered) * 100) : null,
      },
      trendSeries,
      funnel,
      campaignComparison,
      attentionItems,
      isDemo: req.tenant!.isDemo,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Unable to load dashboard metrics' });
  }
});

// ── Contacts & Lead Management ──────────────────────────────────────────────

crmRouter.get('/contacts', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const leadStatus = typeof req.query.leadStatus === 'string' ? req.query.leadStatus.trim() : '';
  const consentStatus = typeof req.query.consentStatus === 'string' ? req.query.consentStatus.trim() : '';
  const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));

  try {
    const conditions = [eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)];
    if (leadStatus && leadStatus !== 'all') {
      conditions.push(eq(contacts.leadStatus, leadStatus));
    }
    if (consentStatus && consentStatus !== 'all') {
      conditions.push(eq(contacts.consentStatus, consentStatus));
    }
    if (city && city !== 'all') {
      conditions.push(eq(contacts.city, city));
    }
    if (search) {
      conditions.push(
        or(
          ilike(contacts.fullName, `%${search}%`),
          ilike(contacts.phoneE164, `%${search}%`),
          ilike(contacts.company, `%${search}%`),
          ilike(contacts.email, `%${search}%`),
        )!,
      );
    }

    const rows = await db
      .select()
      .from(contacts)
      .where(and(...conditions))
      .orderBy(desc(contacts.createdAt))
      .limit(limit);

    const ctRows = await db
      .select({ contactId: contactTags.contactId, tagId: tags.id, name: tags.name, color: tags.color })
      .from(contactTags)
      .innerJoin(tags, eq(contactTags.tagId, tags.id))
      .where(eq(tags.tenantId, tenantId));

    const tagMap = new Map<string, Array<{ id: string; name: string; color: string }>>();
    for (const r of ctRows) {
      const list = tagMap.get(r.contactId) || [];
      list.push({ id: r.tagId, name: r.name, color: r.color });
      tagMap.set(r.contactId, list);
    }

    res.json({
      contacts: rows.map((c) => ({ ...c, tags: tagMap.get(c.id) || [] })),
    });
  } catch (err) {
    console.error('List contacts error:', err);
    res.status(500).json({ error: 'Unable to load contacts' });
  }
});

const contactSchema = z.object({
  fullName: z.string().min(1).max(160),
  phone: z.string().min(6).max(30),
  email: z.string().email().optional().or(z.literal('')),
  company: z.string().max(160).optional().or(z.literal('')),
  jobTitle: z.string().max(120).optional().or(z.literal('')),
  industry: z.string().max(100).optional().or(z.literal('')),
  country: z.string().max(80).default('Nigeria'),
  city: z.string().max(80).optional().or(z.literal('')),
  source: z.string().max(80).default('manual'),
  leadStatus: z.string().default('new'),
  consentStatus: z.enum(['opted_in', 'pending', 'opted_out', 'unknown']).default('unknown'),
  consentSource: z.string().max(100).default('manual_entry'),
  consentNotes: z.string().max(500).optional(),
  productsOfInterest: z.array(z.string()).optional(),
});

crmRouter.post(
  '/contacts',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid contact details', details: parsed.error.flatten() });
      return;
    }
    const tenantId = req.tenant!.tenantId;
    const [tenant] = await db.select({ cc: tenants.defaultCountryCode }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const phoneE164 = normalizePhoneE164(parsed.data.phone, tenant?.cc || '+234');
    if (!phoneE164) {
      res.status(400).json({ error: 'Please provide a valid phone number (e.g. 0803... or +234803...)' });
      return;
    }

    try {
      const [firstName, ...rest] = parsed.data.fullName.trim().split(' ');
      const [created] = await db
        .insert(contacts)
        .values({
          tenantId,
          fullName: parsed.data.fullName.trim(),
          firstName,
          lastName: rest.join(' ') || null,
          phoneRaw: parsed.data.phone,
          phoneE164,
          email: parsed.data.email || null,
          company: parsed.data.company || null,
          jobTitle: parsed.data.jobTitle || null,
          industry: parsed.data.industry || null,
          country: parsed.data.country,
          city: parsed.data.city || null,
          source: parsed.data.source,
          leadStatus: parsed.data.leadStatus,
          consentStatus: parsed.data.consentStatus,
          productsOfInterest: parsed.data.productsOfInterest || [],
          isDemo: req.tenant!.isDemo,
        })
        .returning();

      await db.insert(consentRecords).values({
        tenantId,
        contactId: created.id,
        status: parsed.data.consentStatus === 'opted_in' ? 'opted_in' : parsed.data.consentStatus === 'opted_out' ? 'opted_out' : 'pending',
        source: parsed.data.consentSource,
        notes: parsed.data.consentNotes || 'Recorded during contact creation',
        recordedByUserId: req.dbUser!.id,
      });

      res.status(201).json({ contact: created });
    } catch (err) {
      console.error('Create contact error:', err);
      res.status(500).json({ error: 'Unable to create contact' });
    }
  },
);

const importContactsSchema = z.object({
  rows: z
    .array(
      z.object({
        fullName: z.string().min(1),
        phone: z.string().min(5),
        email: z.string().optional().nullable(),
        company: z.string().optional().nullable(),
        city: z.string().optional().nullable(),
        industry: z.string().optional().nullable(),
        source: z.string().optional().nullable(),
        consentConfirmed: z.boolean().optional(),
      }),
    )
    .max(2000),
  duplicateStrategy: z.enum(['skip', 'update']).default('skip'),
  defaultConsentStatus: z.enum(['pending', 'unknown', 'opted_in']).default('pending'),
  consentBasisNote: z.string().max(400).optional(),
});

crmRouter.post(
  '/contacts/import',
  requireAuth,
  requireTenant,
  requirePermission('contacts:import'),
  async (req: AuthRequest, res) => {
    const parsed = importContactsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid import payload', details: parsed.error.flatten() });
      return;
    }

    const tenantId = req.tenant!.tenantId;
    const [tenant] = await db.select({ cc: tenants.defaultCountryCode }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const existing = await db
      .select({ id: contacts.id, phoneE164: contacts.phoneE164 })
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)));
    const existingByPhone = new Map(existing.map((e) => [e.phoneE164, e.id]));

    let imported = 0;
    let updated = 0;
    let skippedDuplicates = 0;
    const invalid: Array<{ row: number; phone: string; reason: string }> = [];

    for (let i = 0; i < parsed.data.rows.length; i++) {
      const r = parsed.data.rows[i];
      const phoneE164 = normalizePhoneE164(r.phone, tenant?.cc || '+234');
      if (!phoneE164) {
        invalid.push({ row: i + 1, phone: r.phone, reason: 'Invalid E.164 phone number' });
        continue;
      }

      const existingId = existingByPhone.get(phoneE164);
      if (existingId) {
        if (parsed.data.duplicateStrategy === 'update') {
          await db
            .update(contacts)
            .set({
              fullName: r.fullName.trim(),
              email: r.email || undefined,
              company: r.company || undefined,
              city: r.city || undefined,
              industry: r.industry || undefined,
              updatedAt: new Date(),
            })
            .where(and(eq(contacts.id, existingId), eq(contacts.tenantId, tenantId)));
          updated++;
        } else {
          skippedDuplicates++;
        }
        continue;
      }

      // Never assume upload grants consent unless explicitly verified per row or batch
      const rowConsent =
        r.consentConfirmed === true
          ? 'opted_in'
          : parsed.data.defaultConsentStatus;

      const [firstName, ...rest] = r.fullName.trim().split(' ');
      const [created] = await db
        .insert(contacts)
        .values({
          tenantId,
          fullName: r.fullName.trim(),
          firstName,
          lastName: rest.join(' ') || null,
          phoneRaw: r.phone,
          phoneE164,
          email: r.email || null,
          company: r.company || null,
          city: r.city || null,
          industry: r.industry || null,
          source: r.source || 'CSV Import',
          leadStatus: 'new',
          consentStatus: rowConsent,
          isDemo: req.tenant!.isDemo,
        })
        .returning({ id: contacts.id });

      existingByPhone.set(phoneE164, created.id);

      await db.insert(consentRecords).values({
        tenantId,
        contactId: created.id,
        status: rowConsent === 'opted_in' ? 'opted_in' : 'pending',
        source: rowConsent === 'opted_in' ? 'csv_import_verified' : 'csv_upload_pending_review',
        notes: parsed.data.consentBasisNote || 'Imported via Contact Import Wizard',
        recordedByUserId: req.dbUser!.id,
      });

      imported++;
    }

    await db.insert(auditLogs).values({
      tenantId,
      userId: req.dbUser!.id,
      action: 'contacts.imported',
      entityType: 'contact',
      metadata: { imported, updated, skippedDuplicates, invalidCount: invalid.length },
    });

    res.json({ imported, updated, skippedDuplicates, invalid });
  },
);

crmRouter.get('/contacts/:id', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const contactId = req.params.id;
  try {
    const [contact] = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.id, contactId), eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)))
      .limit(1);

    if (!contact) {
      res.status(404).json({ error: 'Contact not found' });
      return;
    }

    const [consentHistory, scoreHistory, msgHistory, campHistory, followupList, aiList, noteList, oppList, tagRows] =
      await Promise.all([
        db.select().from(consentRecords).where(and(eq(consentRecords.contactId, contactId), eq(consentRecords.tenantId, tenantId))).orderBy(desc(consentRecords.recordedAt)),
        db.select().from(leadScoreEvents).where(and(eq(leadScoreEvents.contactId, contactId), eq(leadScoreEvents.tenantId, tenantId))).orderBy(desc(leadScoreEvents.createdAt)),
        db.select().from(messages).where(and(eq(messages.contactId, contactId), eq(messages.tenantId, tenantId))).orderBy(desc(messages.createdAt)).limit(50),
        db
          .select({ recipient: campaignRecipients, campaignName: campaigns.name })
          .from(campaignRecipients)
          .innerJoin(campaigns, eq(campaignRecipients.campaignId, campaigns.id))
          .where(and(eq(campaignRecipients.contactId, contactId), eq(campaignRecipients.tenantId, tenantId)))
          .orderBy(desc(campaignRecipients.createdAt)),
        db.select().from(followups).where(and(eq(followups.contactId, contactId), eq(followups.tenantId, tenantId))).orderBy(desc(followups.dueAt)),
        db.select().from(aiRecommendations).where(and(eq(aiRecommendations.contactId, contactId), eq(aiRecommendations.tenantId, tenantId))).orderBy(desc(aiRecommendations.createdAt)),
        db.select().from(internalNotes).where(and(eq(internalNotes.contactId, contactId), eq(internalNotes.tenantId, tenantId))).orderBy(desc(internalNotes.createdAt)),
        db.select().from(opportunities).where(and(eq(opportunities.contactId, contactId), eq(opportunities.tenantId, tenantId))).orderBy(desc(opportunities.createdAt)),
        db.select({ id: tags.id, name: tags.name, color: tags.color }).from(contactTags).innerJoin(tags, eq(contactTags.tagId, tags.id)).where(eq(contactTags.contactId, contactId)),
      ]);

    res.json({
      contact: { ...contact, tags: tagRows },
      consentHistory,
      scoreHistory,
      messages: msgHistory,
      campaignHistory: campHistory,
      followups: followupList,
      aiRecommendations: aiList,
      notes: noteList,
      opportunities: oppList,
    });
  } catch (err) {
    console.error('Get contact detail error:', err);
    res.status(500).json({ error: 'Unable to load contact profile' });
  }
});

crmRouter.patch(
  '/contacts/:id',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const tenantId = req.tenant!.tenantId;
    const contactId = req.params.id;
    const schema = z.object({
      leadStatus: z.string().optional(),
      assignedMemberId: z.string().uuid().nullable().optional(),
      consentStatus: z.enum(['opted_in', 'pending', 'opted_out', 'unknown']).optional(),
      consentNotes: z.string().max(400).optional(),
      company: z.string().max(160).optional(),
      city: z.string().max(80).optional(),
      email: z.string().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid contact update' });
      return;
    }

    try {
      if (parsed.data.consentStatus === 'opted_out') {
        await applyContactOptOut({
          tenantId,
          contactId,
          source: 'manual_unsubscribe',
          notes: parsed.data.consentNotes || 'Manually unsubscribed from CRM profile',
          recordedByUserId: req.dbUser!.id,
        });
      }

      const [updated] = await db
        .update(contacts)
        .set({
          leadStatus: parsed.data.leadStatus,
          assignedMemberId: parsed.data.assignedMemberId,
          consentStatus: parsed.data.consentStatus,
          company: parsed.data.company,
          city: parsed.data.city,
          email: parsed.data.email,
          updatedAt: new Date(),
        })
        .where(and(eq(contacts.id, contactId), eq(contacts.tenantId, tenantId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Contact not found' });
        return;
      }

      if (parsed.data.consentStatus === 'opted_in') {
        await db.insert(consentRecords).values({
          tenantId,
          contactId,
          status: 'opted_in',
          source: 'manual_entry',
          notes: parsed.data.consentNotes || 'Explicit opt-in recorded by team member',
          recordedByUserId: req.dbUser!.id,
        });
      }

      res.json({ contact: updated });
    } catch (err) {
      console.error('Update contact error:', err);
      res.status(500).json({ error: 'Unable to update contact' });
    }
  },
);

crmRouter.post(
  '/contacts/:id/opt-out',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    try {
      await applyContactOptOut({
        tenantId: req.tenant!.tenantId,
        contactId: req.params.id,
        source: 'manual_unsubscribe',
        notes: typeof req.body?.notes === 'string' ? req.body.notes : 'Suppressed via CRM action',
        recordedByUserId: req.dbUser!.id,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Opt-out error:', err);
      res.status(500).json({ error: 'Unable to record opt-out' });
    }
  },
);

crmRouter.post(
  '/contacts/:id/conversions',
  requireAuth,
  requireTenant,
  requirePermission('contacts:write'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      amount: z.number().positive(),
      campaignId: z.string().uuid().optional().nullable(),
      productId: z.string().uuid().optional().nullable(),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid conversion payload' });
      return;
    }
    const tenantId = req.tenant!.tenantId;
    try {
      const [conv] = await db
        .insert(conversions)
        .values({
          tenantId,
          contactId: req.params.id,
          campaignId: parsed.data.campaignId ?? null,
          productId: parsed.data.productId ?? null,
          assignedMemberId: req.tenant!.memberId,
          amount: String(parsed.data.amount),
          currency: req.tenant!.currency,
          notes: parsed.data.notes || 'Recorded sales conversion',
        })
        .returning();

      await db
        .update(contacts)
        .set({ leadStatus: 'converted', updatedAt: new Date() })
        .where(and(eq(contacts.id, req.params.id), eq(contacts.tenantId, tenantId)));

      res.status(201).json({ conversion: conv });
    } catch (err) {
      console.error('Record conversion error:', err);
      res.status(500).json({ error: 'Unable to record conversion' });
    }
  },
);

// ── Segments & Tags ─────────────────────────────────────────────────────────

crmRouter.get('/tags', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const rows = await db.select().from(tags).where(eq(tags.tenantId, req.tenant!.tenantId));
  res.json({ tags: rows });
});

crmRouter.post('/tags', requireAuth, requireTenant, requirePermission('contacts:write'), async (req: AuthRequest, res) => {
  const schema = z.object({ name: z.string().min(1).max(60), color: z.string().max(20).default('#059669') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid tag' });
    return;
  }
  const [created] = await db.insert(tags).values({ tenantId: req.tenant!.tenantId, ...parsed.data }).returning();
  res.status(201).json({ tag: created });
});

crmRouter.get('/segments', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  try {
    const segRows = await db.select().from(segments).where(eq(segments.tenantId, tenantId)).orderBy(desc(segments.createdAt));
    const allContacts = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt)));

    const enriched = segRows.map((seg) => {
      const f = seg.filters || {};
      const matched = allContacts.filter((c) => {
        if (f.leadStatuses?.length && !f.leadStatuses.includes(c.leadStatus)) return false;
        if (f.consentStatuses?.length && !f.consentStatuses.includes(c.consentStatus)) return false;
        if (f.cities?.length && (!c.city || !f.cities.includes(c.city))) return false;
        if (typeof f.minScore === 'number' && c.leadScore < f.minScore) return false;
        if (typeof f.maxScore === 'number' && c.leadScore > f.maxScore) return false;
        if (f.hasReplied && !c.lastReplyAt) return false;
        return true;
      });
      return {
        ...seg,
        matchCount: matched.length,
        eligibleCount: matched.filter((m) => m.consentStatus === 'opted_in').length,
      };
    });

    res.json({ segments: enriched });
  } catch (err) {
    console.error('List segments error:', err);
    res.status(500).json({ error: 'Unable to load segments' });
  }
});

crmRouter.post('/segments', requireAuth, requireTenant, requirePermission('segments:manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    description: z.string().max(400).optional(),
    filters: z.object({
      leadStatuses: z.array(z.string()).optional(),
      consentStatuses: z.array(z.string()).optional(),
      cities: z.array(z.string()).optional(),
      minScore: z.number().optional(),
      maxScore: z.number().optional(),
      hasReplied: z.boolean().optional(),
    }),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid segment definition' });
    return;
  }
  const [created] = await db
    .insert(segments)
    .values({
      tenantId: req.tenant!.tenantId,
      name: parsed.data.name,
      description: parsed.data.description || null,
      filters: parsed.data.filters,
      createdByUserId: req.dbUser!.id,
    })
    .returning();
  res.status(201).json({ segment: created });
});

// ── Team & Roles ────────────────────────────────────────────────────────────

crmRouter.get('/team', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const members = await db
    .select({
      id: tenantMembers.id,
      status: tenantMembers.status,
      title: tenantMembers.title,
      displayName: tenantMembers.displayName,
      invitedEmail: tenantMembers.invitedEmail,
      joinedAt: tenantMembers.joinedAt,
      roleId: roles.id,
      roleName: roles.name,
      userEmail: users.email,
      userFullName: users.fullName,
      avatarUrl: users.avatarUrl,
    })
    .from(tenantMembers)
    .innerJoin(roles, eq(tenantMembers.roleId, roles.id))
    .leftJoin(users, eq(tenantMembers.userId, users.id))
    .where(eq(tenantMembers.tenantId, tenantId));

  const roleRows = await db.select().from(roles).where(eq(roles.tenantId, tenantId));
  res.json({ members, roles: roleRows });
});

crmRouter.post('/team/invite', requireAuth, requireTenant, requirePermission('team:manage'), async (req: AuthRequest, res) => {
  const schema = z.object({
    email: z.string().email(),
    displayName: z.string().min(2).max(120),
    roleId: z.string().uuid(),
    title: z.string().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid invitation details' });
    return;
  }
  const tenantId = req.tenant!.tenantId;

  // Enforce subscription plan user limit
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId)).limit(1);
  const currentMembers = await db.select({ id: tenantMembers.id }).from(tenantMembers).where(eq(tenantMembers.tenantId, tenantId));
  if (sub && currentMembers.length >= sub.limits.maxUsers) {
    res.status(403).json({ error: `Your ${sub.planTier} plan allows up to ${sub.limits.maxUsers} team members. Upgrade in Billing to add more.` });
    return;
  }

  const [roleRow] = await db.select().from(roles).where(and(eq(roles.id, parsed.data.roleId), eq(roles.tenantId, tenantId))).limit(1);
  if (!roleRow) {
    res.status(400).json({ error: 'Invalid role selected' });
    return;
  }

  const [invited] = await db
    .insert(tenantMembers)
    .values({
      tenantId,
      invitedEmail: parsed.data.email.toLowerCase(),
      displayName: parsed.data.displayName,
      roleId: roleRow.id,
      status: 'invited',
      title: parsed.data.title || roleRow.name,
    })
    .returning();

  await db.insert(auditLogs).values({
    tenantId,
    userId: req.dbUser!.id,
    action: 'team.invited',
    entityType: 'tenant_member',
    entityId: invited.id,
    metadata: { email: parsed.data.email, role: roleRow.name },
  });

  res.status(201).json({ member: invited });
});

// ── Global Search ───────────────────────────────────────────────────────────

crmRouter.get('/search', requireAuth, requireTenant, async (req: AuthRequest, res) => {
  const tenantId = req.tenant!.tenantId;
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    res.json({ contacts: [], campaigns: [], conversations: [] });
    return;
  }
  const [cRows, campRows] = await Promise.all([
    db
      .select({ id: contacts.id, fullName: contacts.fullName, phoneE164: contacts.phoneE164, company: contacts.company, leadStatus: contacts.leadStatus })
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt), or(ilike(contacts.fullName, `%${q}%`), ilike(contacts.company, `%${q}%`), ilike(contacts.phoneE164, `%${q}%`))))
      .limit(8),
    db
      .select({ id: campaigns.id, name: campaigns.name, status: campaigns.status })
      .from(campaigns)
      .where(and(eq(campaigns.tenantId, tenantId), ilike(campaigns.name, `%${q}%`)))
      .limit(5),
  ]);
  res.json({ contacts: cRows, campaigns: campRows });
});
