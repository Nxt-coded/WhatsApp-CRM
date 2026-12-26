import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  numeric,
  uniqueIndex,
  index,
  primaryKey,
} from 'drizzle-orm/pg-core';

// ── 1. Multi-Tenant & Identity ──────────────────────────────────────────────

export const tenants = pgTable(
  'tenants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    country: text('country').notNull().default('Nigeria'),
    defaultCountryCode: text('default_country_code').notNull().default('+234'),
    currency: text('currency').notNull().default('NGN'),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    industry: text('industry').notNull().default('General Business'),
    website: text('website'),
    phone: text('phone'),
    workingHours: jsonb('working_hours').$type<{
      days: string[];
      start: string;
      end: string;
    }>(),
    aiProfile: jsonb('ai_profile').$type<{
      description?: string;
      productsServices?: string;
      pricingInfo?: string;
      targetCustomers?: string;
      valueProposition?: string;
      commonQuestions?: string;
      objections?: string;
      brandTone?: string;
      marketingObjectives?: string;
      approvedClaims?: string;
    }>(),
    onboardingStep: integer('onboarding_step').notNull().default(1),
    onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
    planTier: text('plan_tier').notNull().default('growth'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('tenants_slug_idx').on(table.slug)],
);

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').notNull(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_firebase_uid_idx').on(table.firebaseUid),
    uniqueIndex('users_email_idx').on(table.email),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(), // Owner, Administrator, Marketing Manager, Marketing Agent, Sales Representative, Analyst
    description: text('description'),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('roles_tenant_idx').on(table.tenantId),
    uniqueIndex('roles_tenant_name_idx').on(table.tenantId, table.name),
  ],
);

export const tenantMembers = pgTable(
  'tenant_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    invitedEmail: text('invited_email'),
    displayName: text('display_name'),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('active'), // active, invited, suspended
    title: text('title'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    index('tenant_members_tenant_idx').on(table.tenantId),
    index('tenant_members_user_idx').on(table.userId),
  ],
);

// ── 2. WhatsApp Business Cloud API ──────────────────────────────────────────

export const whatsappAccounts = pgTable(
  'whatsapp_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    wabaId: text('waba_id'),
    businessName: text('business_name').notNull(),
    accountQuality: text('account_quality').default('UNKNOWN'), // GREEN, YELLOW, RED, UNKNOWN
    messagingLimitTier: text('messaging_limit_tier').default('TIER_1K'),
    connectionMode: text('connection_mode').notNull().default('demo'), // demo, live
    status: text('status').notNull().default('disconnected'), // disconnected, connected, error
    accessTokenEncrypted: text('access_token_encrypted'),
    lastWebhookAt: timestamp('last_webhook_at'),
    lastTemplateSyncAt: timestamp('last_template_sync_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('whatsapp_accounts_tenant_idx').on(table.tenantId)],
);

export const whatsappNumbers = pgTable(
  'whatsapp_numbers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => whatsappAccounts.id, { onDelete: 'cascade' }),
    phoneNumberId: text('phone_number_id'),
    displayPhoneNumber: text('display_phone_number').notNull(),
    verifiedName: text('verified_name').notNull(),
    qualityRating: text('quality_rating').default('UNKNOWN'),
    coexistenceEligible: boolean('coexistence_eligible').notNull().default(false),
    isPrimary: boolean('is_primary').notNull().default(true),
    status: text('status').notNull().default('connected'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('whatsapp_numbers_tenant_idx').on(table.tenantId)],
);

export const messageTemplates = pgTable(
  'message_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    whatsappAccountId: uuid('whatsapp_account_id').references(() => whatsappAccounts.id, {
      onDelete: 'set null',
    }),
    metaTemplateId: text('meta_template_id'),
    name: text('name').notNull(),
    category: text('category').notNull().default('MARKETING'), // MARKETING, UTILITY, AUTHENTICATION
    language: text('language').notNull().default('en'),
    status: text('status').notNull().default('PENDING'), // APPROVED, PENDING, REJECTED
    headerText: text('header_text'),
    bodyText: text('body_text').notNull(),
    footerText: text('footer_text'),
    variables: jsonb('variables').$type<string[]>().notNull().default([]),
    isDemo: boolean('is_demo').notNull().default(false),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    index('message_templates_tenant_idx').on(table.tenantId),
    uniqueIndex('message_templates_tenant_name_lang_idx').on(
      table.tenantId,
      table.name,
      table.language,
    ),
  ],
);

// ── 3. CRM Contacts, Tags, Consent & Lead Scoring ───────────────────────────

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('#059669'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('tags_tenant_idx').on(table.tenantId),
    uniqueIndex('tags_tenant_name_idx').on(table.tenantId, table.name),
  ],
);

export const customFields = pgTable(
  'custom_fields',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    label: text('label').notNull(),
    fieldType: text('field_type').notNull().default('text'), // text, number, select, date, boolean
    options: jsonb('options').$type<string[]>().default([]),
    required: boolean('required').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('custom_fields_tenant_key_idx').on(table.tenantId, table.key)],
);

export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    fullName: text('full_name').notNull(),
    firstName: text('first_name'),
    lastName: text('last_name'),
    phoneRaw: text('phone_raw').notNull(),
    phoneE164: text('phone_e164').notNull(),
    email: text('email'),
    company: text('company'),
    jobTitle: text('job_title'),
    industry: text('industry'),
    country: text('country').default('Nigeria'),
    city: text('city'),
    source: text('source').default('manual'),
    assignedMemberId: uuid('assigned_member_id').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    leadStatus: text('lead_status').notNull().default('new'), // new, contacted, engaged, qualified, proposal, converted, lost, unsubscribed
    leadScore: integer('lead_score').notNull().default(0),
    interests: jsonb('interests').$type<string[]>().notNull().default([]),
    productsOfInterest: jsonb('products_of_interest').$type<string[]>().notNull().default([]),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    consentStatus: text('consent_status').notNull().default('unknown'), // opted_in, pending, opted_out, unknown
    isDemo: boolean('is_demo').notNull().default(false),
    lastInteractionAt: timestamp('last_interaction_at'),
    lastContactedAt: timestamp('last_contacted_at'),
    lastReplyAt: timestamp('last_reply_at'),
    nextFollowupAt: timestamp('next_followup_at'),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('contacts_tenant_idx').on(table.tenantId),
    index('contacts_tenant_phone_idx').on(table.tenantId, table.phoneE164),
    index('contacts_tenant_status_idx').on(table.tenantId, table.leadStatus),
    index('contacts_tenant_consent_idx').on(table.tenantId, table.consentStatus),
    index('contacts_tenant_score_idx').on(table.tenantId, table.leadScore),
  ],
);

export const contactTags = pgTable(
  'contact_tags',
  {
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.contactId, table.tagId] })],
);

export const consentRecords = pgTable(
  'consent_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    status: text('status').notNull(), // opted_in, pending, opted_out
    source: text('source').notNull(), // website_form, whatsapp_opt_in, manual_entry, csv_import_verified, inbound_stop_keyword
    wordingVersion: text('wording_version').notNull().default('v1.0-ndpa-2023'),
    channel: text('channel').notNull().default('whatsapp'),
    notes: text('notes'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
    withdrawnAt: timestamp('withdrawn_at'),
  },
  (table) => [
    index('consent_records_tenant_idx').on(table.tenantId),
    index('consent_records_contact_idx').on(table.contactId),
  ],
);

export const leadScoreRules = pgTable(
  'lead_score_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    eventKey: text('event_key').notNull(),
    label: text('label').notNull(),
    points: integer('points').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('lead_score_rules_tenant_key_idx').on(table.tenantId, table.eventKey)],
);

export const leadScoreEvents = pgTable(
  'lead_score_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    ruleId: uuid('rule_id').references(() => leadScoreRules.id, { onDelete: 'set null' }),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('lead_score_events_tenant_idx').on(table.tenantId),
    index('lead_score_events_contact_idx').on(table.contactId),
  ],
);

export const segments = pgTable(
  'segments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    filters: jsonb('filters')
      .$type<{
        leadStatuses?: string[];
        consentStatuses?: string[];
        cities?: string[];
        countries?: string[];
        industries?: string[];
        sources?: string[];
        tagIds?: string[];
        minScore?: number;
        maxScore?: number;
        hasReplied?: boolean;
        productInterest?: string;
      }>()
      .notNull()
      .default({}),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('segments_tenant_idx').on(table.tenantId)],
);

// ── 4. Campaigns & Recipients ───────────────────────────────────────────────

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    whatsappAccountId: uuid('whatsapp_account_id').references(() => whatsappAccounts.id, {
      onDelete: 'set null',
    }),
    templateId: uuid('template_id').references(() => messageTemplates.id, {
      onDelete: 'set null',
    }),
    segmentId: uuid('segment_id').references(() => segments.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    description: text('description'),
    objective: text('objective').notNull().default('lead_generation'),
    type: text('type').notNull().default('broadcast'),
    status: text('status').notNull().default('draft'), // draft, awaiting_approval, approved, scheduled, running, paused, completed, cancelled, rejected
    messageBody: text('message_body').notNull(),
    mediaUrl: text('media_url'),
    scheduledAt: timestamp('scheduled_at'),
    timezone: text('timezone').notNull().default('Africa/Lagos'),
    sendingWindowStart: text('sending_window_start').default('08:00'),
    sendingWindowEnd: text('sending_window_end').default('19:00'),
    audienceCount: integer('audience_count').notNull().default(0),
    eligibleCount: integer('eligible_count').notNull().default(0),
    excludedCount: integer('excluded_count').notNull().default(0),
    approvalComment: text('approval_comment'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('campaigns_tenant_idx').on(table.tenantId),
    index('campaigns_tenant_status_idx').on(table.tenantId, table.status),
  ],
);

export const campaignRecipients = pgTable(
  'campaign_recipients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'), // pending, queued, excluded, sent, delivered, read, failed, undeliverable, cancelled
    exclusionReason: text('exclusion_reason'),
    personalizedBody: text('personalized_body'),
    metaMessageId: text('meta_message_id'),
    sentAt: timestamp('sent_at'),
    deliveredAt: timestamp('delivered_at'),
    readAt: timestamp('read_at'),
    repliedAt: timestamp('replied_at'),
    failedAt: timestamp('failed_at'),
    failureReason: text('failure_reason'),
    retryCount: integer('retry_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('campaign_recipients_tenant_idx').on(table.tenantId),
    index('campaign_recipients_campaign_idx').on(table.campaignId),
    uniqueIndex('campaign_recipients_campaign_contact_idx').on(table.campaignId, table.contactId),
  ],
);

// ── 5. Conversations, Messages & Events ─────────────────────────────────────

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    whatsappNumberId: uuid('whatsapp_number_id').references(() => whatsappNumbers.id, {
      onDelete: 'set null',
    }),
    assignedMemberId: uuid('assigned_member_id').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('open'), // open, awaiting_reply, resolved
    unreadCount: integer('unread_count').notNull().default(0),
    lastMessagePreview: text('last_message_preview'),
    lastMessageDirection: text('last_message_direction'),
    lastMessageAt: timestamp('last_message_at'),
    customerWindowExpiresAt: timestamp('customer_window_expires_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('conversations_tenant_idx').on(table.tenantId),
    uniqueIndex('conversations_tenant_contact_idx').on(table.tenantId, table.contactId),
    index('conversations_tenant_status_idx').on(table.tenantId, table.status),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
    whatsappAccountId: uuid('whatsapp_account_id').references(() => whatsappAccounts.id, {
      onDelete: 'set null',
    }),
    templateId: uuid('template_id').references(() => messageTemplates.id, { onDelete: 'set null' }),
    metaMessageId: text('meta_message_id'),
    direction: text('direction').notNull(), // inbound, outbound
    messageType: text('message_type').notNull().default('text'), // text, template, image, document, video, audio, interactive
    content: text('content').notNull(),
    mediaUrl: text('media_url'),
    status: text('status').notNull().default('draft'), // draft, awaiting_approval, queued, submitted, sent, delivered, read, failed, undeliverable, cancelled
    readStatusAvailable: boolean('read_status_available').notNull().default(false),
    isSimulated: boolean('is_simulated').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    failureReason: text('failure_reason'),
    idempotencyKey: text('idempotency_key'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sentAt: timestamp('sent_at'),
    deliveredAt: timestamp('delivered_at'),
    readAt: timestamp('read_at'),
    failedAt: timestamp('failed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('messages_tenant_idx').on(table.tenantId),
    index('messages_conversation_idx').on(table.conversationId),
    index('messages_contact_idx').on(table.contactId),
    index('messages_campaign_idx').on(table.campaignId),
    uniqueIndex('messages_idempotency_idx').on(table.idempotencyKey),
  ],
);

export const messageEvents = pgTable(
  'message_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(), // queued, submitted, sent, delivered, read, failed, undeliverable, cancelled
    metaEventId: text('meta_event_id'),
    isSimulated: boolean('is_simulated').notNull().default(false),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    eventTimestamp: timestamp('event_timestamp').defaultNow().notNull(),
    receivedAt: timestamp('received_at').defaultNow().notNull(),
  },
  (table) => [
    index('message_events_tenant_idx').on(table.tenantId),
    index('message_events_message_idx').on(table.messageId),
    uniqueIndex('message_events_meta_event_id_idx').on(table.metaEventId),
  ],
);

export const internalNotes = pgTable(
  'internal_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'cascade',
    }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('internal_notes_tenant_idx').on(table.tenantId),
    index('internal_notes_contact_idx').on(table.contactId),
  ],
);

// ── 6. Follow-Ups & AI Recommendations ──────────────────────────────────────

export const followups = pgTable(
  'followups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    assignedMemberId: uuid('assigned_member_id').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    reason: text('reason').notNull(),
    recommendedAction: text('recommended_action'),
    aiDraftMessage: text('ai_draft_message'),
    status: text('status').notNull().default('pending'), // pending, due_today, overdue, awaiting_approval, approved, completed, snoozed, cancelled
    priority: text('priority').notNull().default('medium'), // low, medium, high, urgent
    dueAt: timestamp('due_at').notNull(),
    snoozedUntil: timestamp('snoozed_until'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('followups_tenant_idx').on(table.tenantId),
    index('followups_tenant_status_idx').on(table.tenantId, table.status),
    index('followups_due_at_idx').on(table.dueAt),
  ],
);

export const aiRecommendations = pgTable(
  'ai_recommendations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'set null' }),
    type: text('type').notNull(), // message_draft, response_analysis, lead_intelligence, followup_advice, campaign_analysis, daily_briefing
    title: text('title').notNull(),
    reasoning: text('reasoning').notNull(),
    suggestedMessage: text('suggested_message'),
    analysisData: jsonb('analysis_data').$type<Record<string, unknown>>(),
    modelVersion: text('model_version').notNull().default('gemini-helium'),
    promptVersion: text('prompt_version').notNull().default('v1.0'),
    status: text('status').notNull().default('pending'), // pending, approved, edited_and_approved, rejected
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    finalApprovedMessage: text('final_approved_message'),
    sendOutcome: text('send_outcome'),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('ai_recommendations_tenant_idx').on(table.tenantId),
    index('ai_recommendations_contact_idx').on(table.contactId),
  ],
);

export const aiUsageRecords = pgTable(
  'ai_usage_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    feature: text('feature').notNull(),
    model: text('model').notNull(),
    tokensEstimate: integer('tokens_estimate').notNull().default(0),
    status: text('status').notNull().default('success'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_usage_records_tenant_idx').on(table.tenantId)],
);

// ── 7. Automation Workflows ─────────────────────────────────────────────────

export const automationWorkflows = pgTable(
  'automation_workflows',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    status: text('status').notNull().default('draft'), // draft, active, paused, archived
    triggerType: text('trigger_type').notNull().default('new_eligible_lead'),
    steps: jsonb('steps')
      .$type<
        Array<{
          id: string;
          type: 'trigger' | 'condition' | 'delay' | 'action' | 'approval' | 'exit';
          label: string;
          config?: Record<string, unknown>;
        }>
      >()
      .notNull()
      .default([]),
    exitConditions: jsonb('exit_conditions').$type<string[]>().notNull().default(['opted_out']),
    executionCount: integer('execution_count').notNull().default(0),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('automation_workflows_tenant_idx').on(table.tenantId)],
);

export const automationExecutions = pgTable(
  'automation_executions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => automationWorkflows.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    currentStepIndex: integer('current_step_index').notNull().default(0),
    status: text('status').notNull().default('running'), // running, awaiting_approval, completed, stopped_opt_out, failed
    context: jsonb('context').$type<Record<string, unknown>>(),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('automation_executions_tenant_idx').on(table.tenantId),
    index('automation_executions_workflow_idx').on(table.workflowId),
  ],
);

// ── 8. Products, Opportunities & Revenue Attribution ────────────────────────

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    priceAmount: numeric('price_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('NGN'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('products_tenant_idx').on(table.tenantId)],
);

export const opportunities = pgTable(
  'opportunities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
    assignedMemberId: uuid('assigned_member_id').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    valueAmount: numeric('value_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('NGN'),
    stage: text('stage').notNull().default('discovery'), // discovery, qualified, proposal, won, lost
    expectedCloseDate: timestamp('expected_close_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('opportunities_tenant_idx').on(table.tenantId)],
);

export const conversions = pgTable(
  'conversions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    campaignId: uuid('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    assignedMemberId: uuid('assigned_member_id').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('NGN'),
    convertedAt: timestamp('converted_at').defaultNow().notNull(),
    notes: text('notes'),
  },
  (table) => [
    index('conversions_tenant_idx').on(table.tenantId),
    index('conversions_campaign_idx').on(table.campaignId),
  ],
);

// ── 9. Notifications, Audit, Billing & Webhooks ─────────────────────────────

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    linkType: text('link_type'),
    linkId: text('link_id'),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_tenant_idx').on(table.tenantId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_tenant_idx').on(table.tenantId)],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planTier: text('plan_tier').notNull().default('growth'), // starter, growth, professional, business
    status: text('status').notNull().default('trialing'), // active, trialing, past_due, cancelled
    paymentProvider: text('payment_provider').notNull().default('paystack'), // paystack, flutterwave, manual
    currency: text('currency').notNull().default('NGN'),
    monthlyPrice: numeric('monthly_price', { precision: 12, scale: 2 }).notNull().default('75000'),
    currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    limits: jsonb('limits')
      .$type<{
        maxUsers: number;
        maxNumbers: number;
        maxContacts: number;
        maxAiCallsPerMonth: number;
      }>()
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('subscriptions_tenant_idx').on(table.tenantId)],
);

export const usageRecords = pgTable(
  'usage_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    periodKey: text('period_key').notNull(), // YYYY-MM
    messagesSent: integer('messages_sent').notNull().default(0),
    messagesDelivered: integer('messages_delivered').notNull().default(0),
    aiCallsCount: integer('ai_calls_count').notNull().default(0),
    activeContacts: integer('active_contacts').notNull().default(0),
    activeUsers: integer('active_users').notNull().default(1),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('usage_records_tenant_period_idx').on(table.tenantId, table.periodKey)],
);

export const webhookLogs = pgTable(
  'webhook_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    metaEventId: text('meta_event_id'),
    eventType: text('event_type').notNull(),
    verified: boolean('verified').notNull().default(false),
    status: text('status').notNull().default('received'), // received, processed, duplicate, failed
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    errorMessage: text('error_message'),
    receivedAt: timestamp('received_at').defaultNow().notNull(),
    processedAt: timestamp('processed_at'),
  },
  (table) => [uniqueIndex('webhook_logs_meta_event_id_idx').on(table.metaEventId)],
);

export const jobQueue = pgTable(
  'job_queue',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    jobType: text('job_type').notNull(), // send_campaign_message
    idempotencyKey: text('idempotency_key').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('queued'), // queued, processing, completed, failed, dead_letter, cancelled
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    lastError: text('last_error'),
    runAfter: timestamp('run_after').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('job_queue_idempotency_idx').on(table.idempotencyKey),
    index('job_queue_status_run_idx').on(table.status, table.runAfter),
  ],
);
