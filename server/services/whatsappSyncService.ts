import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  auditLogs,
  consentRecords,
  contacts,
  conversations,
  notifications,
  tenants,
  whatsappAccounts,
  whatsappNumbers,
} from '../../src/db/schema.ts';
import { decryptSecret, normalizePhoneE164 } from '../lib/crypto.ts';

export interface IncomingSyncContact {
  fullName: string;
  phone: string;
  email?: string | null;
  company?: string | null;
  city?: string | null;
  industry?: string | null;
  waId?: string | null;
  lastMessageSnippet?: string | null;
}

export type SyncSourceType =
  | 'meta_coexistence'
  | 'vcard'
  | 'chat_export'
  | 'demo_whatsapp'
  | 'manual';

export type AlignmentStrategy =
  | 'fill_blank'
  | 'prefer_whatsapp'
  | 'keep_crm'
  | 'skip';

export interface AlignmentPreviewRow {
  rowIndex: number;
  phoneRaw: string;
  phoneE164: string | null;
  incomingName: string;
  incomingCompany: string | null;
  incomingEmail: string | null;
  incomingCity: string | null;
  existingContactId: string | null;
  existingName: string | null;
  existingCompany: string | null;
  existingEmail: string | null;
  existingConsent: string | null;
  matchStatus:
    | 'new'
    | 'update_available'
    | 'already_aligned'
    | 'opted_out_protected'
    | 'invalid';
  changes: string[];
  reason?: string;
}

export interface AlignmentPreviewResult {
  summary: {
    total: number;
    newCount: number;
    updateAvailableCount: number;
    alreadyAlignedCount: number;
    optedOutProtectedCount: number;
    invalidCount: number;
  };
  rows: AlignmentPreviewRow[];
}

export interface SyncCommitResult {
  created: number;
  updated: number;
  skipped: number;
  protectedOptOuts: number;
  invalid: number;
  conversationsLinked: number;
  sourceType: SyncSourceType;
  syncedAt: string;
}

const SOURCE_LABELS: Record<SyncSourceType, string> = {
  meta_coexistence: 'WhatsApp Coexistence Sync',
  vcard: 'WhatsApp vCard Sync',
  chat_export: 'WhatsApp Chat Export Sync',
  demo_whatsapp: 'WhatsApp Sync (Demo)',
  manual: 'WhatsApp Manual Sync',
};

function isPlaceholderName(name: string | null | undefined, phoneE164: string): boolean {
  if (!name || !name.trim()) return true;
  const cleaned = name.replace(/[\s\-()]/g, '');
  const phoneCleaned = phoneE164.replace(/[\s\-()]/g, '');
  return cleaned === phoneCleaned || /^\+?\d{7,}$/.test(cleaned);
}

function cleanDisplayName(raw: string, fallbackPhone: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  return trimmed || fallbackPhone;
}

export async function previewWhatsAppAlignment(params: {
  tenantId: string;
  incoming: IncomingSyncContact[];
}): Promise<AlignmentPreviewResult> {
  const [tenant] = await db
    .select({ defaultCountryCode: tenants.defaultCountryCode })
    .from(tenants)
    .where(eq(tenants.id, params.tenantId))
    .limit(1);

  const defaultCC = tenant?.defaultCountryCode || '+234';

  const existingRows = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.tenantId, params.tenantId), isNull(contacts.deletedAt)));

  const existingByPhone = new Map<string, (typeof existingRows)[number]>();
  for (const row of existingRows) {
    existingByPhone.set(row.phoneE164, row);
  }

  // Deduplicate incoming rows by normalized E.164 phone number, keeping richer entries
  const seenIncoming = new Set<string>();
  const rows: AlignmentPreviewRow[] = [];

  let newCount = 0;
  let updateAvailableCount = 0;
  let alreadyAlignedCount = 0;
  let optedOutProtectedCount = 0;
  let invalidCount = 0;

  for (let i = 0; i < params.incoming.length; i++) {
    const item = params.incoming[i];
    const phoneE164 = normalizePhoneE164(item.phone, defaultCC);
    const incomingName = cleanDisplayName(item.fullName || '', phoneE164 || item.phone);
    const incomingCompany = item.company?.trim() || null;
    const incomingEmail = item.email?.trim() || null;
    const incomingCity = item.city?.trim() || null;

    if (!phoneE164) {
      invalidCount++;
      rows.push({
        rowIndex: i + 1,
        phoneRaw: item.phone,
        phoneE164: null,
        incomingName,
        incomingCompany,
        incomingEmail,
        incomingCity,
        existingContactId: null,
        existingName: null,
        existingCompany: null,
        existingEmail: null,
        existingConsent: null,
        matchStatus: 'invalid',
        changes: [],
        reason: 'Could not normalize to a valid international E.164 phone number',
      });
      continue;
    }

    if (seenIncoming.has(phoneE164)) {
      continue;
    }
    seenIncoming.add(phoneE164);

    const existing = existingByPhone.get(phoneE164);
    if (!existing) {
      newCount++;
      rows.push({
        rowIndex: i + 1,
        phoneRaw: item.phone,
        phoneE164,
        incomingName,
        incomingCompany,
        incomingEmail,
        incomingCity,
        existingContactId: null,
        existingName: null,
        existingCompany: null,
        existingEmail: null,
        existingConsent: null,
        matchStatus: 'new',
        changes: ['Create CRM contact (consent: pending verification)'],
      });
      continue;
    }

    if (existing.consentStatus === 'opted_out') {
      optedOutProtectedCount++;
      rows.push({
        rowIndex: i + 1,
        phoneRaw: item.phone,
        phoneE164,
        incomingName,
        incomingCompany,
        incomingEmail,
        incomingCity,
        existingContactId: existing.id,
        existingName: existing.fullName,
        existingCompany: existing.company,
        existingEmail: existing.email,
        existingConsent: existing.consentStatus,
        matchStatus: 'opted_out_protected',
        changes: [],
        reason: 'Suppressed contact — consent opt-out is permanently preserved during sync',
      });
      continue;
    }

    const changes: string[] = [];
    const incomingHasRealName = !isPlaceholderName(incomingName, phoneE164);
    const existingHasPlaceholder = isPlaceholderName(existing.fullName, phoneE164);

    if (incomingHasRealName && existing.fullName.trim().toLowerCase() !== incomingName.toLowerCase()) {
      changes.push(
        existingHasPlaceholder
          ? `Replace number-only name with "${incomingName}"`
          : `Name differs: "${existing.fullName}" → "${incomingName}"`,
      );
    }
    if (incomingCompany && (!existing.company || existing.company.trim().toLowerCase() !== incomingCompany.toLowerCase())) {
      changes.push(
        existing.company
          ? `Company differs: "${existing.company}" → "${incomingCompany}"`
          : `Add company "${incomingCompany}"`,
      );
    }
    if (incomingEmail && (!existing.email || existing.email.trim().toLowerCase() !== incomingEmail.toLowerCase())) {
      changes.push(
        existing.email
          ? `Email differs: "${existing.email}" → "${incomingEmail}"`
          : `Add email "${incomingEmail}"`,
      );
    }
    if (incomingCity && !existing.city) {
      changes.push(`Add city "${incomingCity}"`);
    }

    if (changes.length > 0) {
      updateAvailableCount++;
      rows.push({
        rowIndex: i + 1,
        phoneRaw: item.phone,
        phoneE164,
        incomingName,
        incomingCompany,
        incomingEmail,
        incomingCity,
        existingContactId: existing.id,
        existingName: existing.fullName,
        existingCompany: existing.company,
        existingEmail: existing.email,
        existingConsent: existing.consentStatus,
        matchStatus: 'update_available',
        changes,
      });
    } else {
      alreadyAlignedCount++;
      rows.push({
        rowIndex: i + 1,
        phoneRaw: item.phone,
        phoneE164,
        incomingName,
        incomingCompany,
        incomingEmail,
        incomingCity,
        existingContactId: existing.id,
        existingName: existing.fullName,
        existingCompany: existing.company,
        existingEmail: existing.email,
        existingConsent: existing.consentStatus,
        matchStatus: 'already_aligned',
        changes: [],
      });
    }
  }

  return {
    summary: {
      total: rows.length,
      newCount,
      updateAvailableCount,
      alreadyAlignedCount,
      optedOutProtectedCount,
      invalidCount,
    },
    rows,
  };
}

export async function commitWhatsAppAlignment(params: {
  tenantId: string;
  userId?: string | null;
  isDemoTenant: boolean;
  incoming: IncomingSyncContact[];
  sourceType: SyncSourceType;
  strategy: AlignmentStrategy;
  createConversations?: boolean;
  notes?: string;
}): Promise<SyncCommitResult> {
  const [tenant] = await db
    .select({ defaultCountryCode: tenants.defaultCountryCode, country: tenants.country })
    .from(tenants)
    .where(eq(tenants.id, params.tenantId))
    .limit(1);

  const defaultCC = tenant?.defaultCountryCode || '+234';
  const defaultCountry = tenant?.country || 'Nigeria';
  const sourceLabel = SOURCE_LABELS[params.sourceType] || 'WhatsApp Sync';

  const existingRows = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.tenantId, params.tenantId), isNull(contacts.deletedAt)));

  const existingByPhone = new Map<string, (typeof existingRows)[number]>();
  for (const row of existingRows) {
    existingByPhone.set(row.phoneE164, row);
  }

  const seenIncoming = new Set<string>();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let protectedOptOuts = 0;
  let invalid = 0;
  let conversationsLinked = 0;
  const now = new Date();
  const isDemoSync = params.isDemoTenant || params.sourceType === 'demo_whatsapp';

  for (const item of params.incoming) {
    const phoneE164 = normalizePhoneE164(item.phone, defaultCC);
    if (!phoneE164) {
      invalid++;
      continue;
    }
    if (seenIncoming.has(phoneE164)) {
      continue;
    }
    seenIncoming.add(phoneE164);

    const incomingName = cleanDisplayName(item.fullName || '', phoneE164);
    const incomingCompany = item.company?.trim() || null;
    const incomingEmail = item.email?.trim() || null;
    const incomingCity = item.city?.trim() || null;
    const incomingIndustry = item.industry?.trim() || null;

    const existing = existingByPhone.get(phoneE164);

    if (!existing) {
      const [firstName, ...rest] = incomingName.split(' ');
      const [inserted] = await db
        .insert(contacts)
        .values({
          tenantId: params.tenantId,
          fullName: incomingName,
          firstName: firstName || null,
          lastName: rest.join(' ') || null,
          phoneRaw: item.phone,
          phoneE164,
          email: incomingEmail,
          company: incomingCompany,
          city: incomingCity,
          industry: incomingIndustry,
          country: defaultCountry,
          source: sourceLabel,
          leadStatus: 'new',
          // NDPA 2023 compliance: syncing contacts from WhatsApp never grants automatic marketing opt-in
          consentStatus: 'pending',
          isDemo: isDemoSync,
          lastInteractionAt: item.lastMessageSnippet ? now : null,
        })
        .returning();

      existingByPhone.set(phoneE164, inserted);

      await db.insert(consentRecords).values({
        tenantId: params.tenantId,
        contactId: inserted.id,
        status: 'pending',
        source: params.sourceType,
        channel: 'whatsapp',
        wordingVersion: 'v1.0-ndpa-2023',
        notes:
          params.notes ||
          `Synced via ${sourceLabel}. Marketing opt-in must be verified before promotional sends.`,
        recordedByUserId: params.userId ?? null,
        recordedAt: now,
      });

      if (params.createConversations) {
        await db.insert(conversations).values({
          tenantId: params.tenantId,
          contactId: inserted.id,
          status: 'open',
          unreadCount: 0,
          lastMessagePreview: item.lastMessageSnippet
            ? item.lastMessageSnippet.slice(0, 140)
            : 'Synced from WhatsApp contacts',
          lastMessageDirection: 'inbound',
          lastMessageAt: now,
          isDemo: isDemoSync,
        });
        conversationsLinked++;
      }

      created++;
      continue;
    }

    // Opted-out contacts are NEVER re-subscribed or overwritten
    if (existing.consentStatus === 'opted_out') {
      protectedOptOuts++;
      continue;
    }

    if (params.strategy === 'skip' || params.strategy === 'keep_crm') {
      skipped++;
      continue;
    }

    const updates: Partial<typeof contacts.$inferInsert> = {};
    const incomingHasRealName = !isPlaceholderName(incomingName, phoneE164);
    const existingHasPlaceholder = isPlaceholderName(existing.fullName, phoneE164);

    if (params.strategy === 'prefer_whatsapp') {
      if (incomingHasRealName && incomingName !== existing.fullName) {
        const [firstName, ...rest] = incomingName.split(' ');
        updates.fullName = incomingName;
        updates.firstName = firstName || null;
        updates.lastName = rest.join(' ') || null;
      }
      if (incomingCompany && incomingCompany !== existing.company) updates.company = incomingCompany;
      if (incomingEmail && incomingEmail !== existing.email) updates.email = incomingEmail;
      if (incomingCity && incomingCity !== existing.city) updates.city = incomingCity;
      if (incomingIndustry && incomingIndustry !== existing.industry) updates.industry = incomingIndustry;
    } else {
      // fill_blank (recommended default)
      if (incomingHasRealName && existingHasPlaceholder) {
        const [firstName, ...rest] = incomingName.split(' ');
        updates.fullName = incomingName;
        updates.firstName = firstName || null;
        updates.lastName = rest.join(' ') || null;
      }
      if (incomingCompany && !existing.company) updates.company = incomingCompany;
      if (incomingEmail && !existing.email) updates.email = incomingEmail;
      if (incomingCity && !existing.city) updates.city = incomingCity;
      if (incomingIndustry && !existing.industry) updates.industry = incomingIndustry;
    }

    if (Object.keys(updates).length > 0) {
      updates.updatedAt = now;
      await db
        .update(contacts)
        .set(updates)
        .where(and(eq(contacts.id, existing.id), eq(contacts.tenantId, params.tenantId)));
      updated++;
    } else {
      skipped++;
    }
  }

  await db.insert(auditLogs).values({
    tenantId: params.tenantId,
    userId: params.userId ?? null,
    action: 'whatsapp.contacts_synced',
    entityType: 'contact',
    metadata: {
      sourceType: params.sourceType,
      strategy: params.strategy,
      created,
      updated,
      skipped,
      protectedOptOuts,
      invalid,
      conversationsLinked,
      isDemoSync,
    },
  });

  if (created > 0 || updated > 0) {
    await db.insert(notifications).values({
      tenantId: params.tenantId,
      title: `${sourceLabel} complete`,
      body: `Aligned ${created} new and ${updated} updated contacts${
        protectedOptOuts > 0 ? ` (${protectedOptOuts} opt-out protected)` : ''
      }.`,
      linkType: 'contacts',
      read: false,
    });
  }

  return {
    created,
    updated,
    skipped,
    protectedOptOuts,
    invalid,
    conversationsLinked,
    sourceType: params.sourceType,
    syncedAt: now.toISOString(),
  };
}

export async function getWhatsAppSyncStatus(tenantId: string) {
  const [account] = await db
    .select({
      id: whatsappAccounts.id,
      wabaId: whatsappAccounts.wabaId,
      businessName: whatsappAccounts.businessName,
      connectionMode: whatsappAccounts.connectionMode,
      status: whatsappAccounts.status,
      lastWebhookAt: whatsappAccounts.lastWebhookAt,
    })
    .from(whatsappAccounts)
    .where(eq(whatsappAccounts.tenantId, tenantId))
    .limit(1);

  const [primaryNumber] = await db
    .select({
      id: whatsappNumbers.id,
      phoneNumberId: whatsappNumbers.phoneNumberId,
      displayPhoneNumber: whatsappNumbers.displayPhoneNumber,
      verifiedName: whatsappNumbers.verifiedName,
      coexistenceEligible: whatsappNumbers.coexistenceEligible,
      status: whatsappNumbers.status,
    })
    .from(whatsappNumbers)
    .where(and(eq(whatsappNumbers.tenantId, tenantId), eq(whatsappNumbers.isPrimary, true)))
    .limit(1);

  const [allContacts, lastSyncLogs] = await Promise.all([
    db
      .select({
        id: contacts.id,
        fullName: contacts.fullName,
        phoneE164: contacts.phoneE164,
        source: contacts.source,
        consentStatus: contacts.consentStatus,
      })
      .from(contacts)
      .where(and(eq(contacts.tenantId, tenantId), isNull(contacts.deletedAt))),
    db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.tenantId, tenantId), eq(auditLogs.action, 'whatsapp.contacts_synced')))
      .orderBy(desc(auditLogs.createdAt))
      .limit(5),
  ]);

  const syncedContactsCount = allContacts.filter((c) =>
    (c.source || '').toLowerCase().includes('whatsapp'),
  ).length;
  const unnamedContactsCount = allContacts.filter((c) =>
    isPlaceholderName(c.fullName, c.phoneE164),
  ).length;

  return {
    account: account ?? null,
    primaryNumber: primaryNumber ?? null,
    totalContacts: allContacts.length,
    syncedContactsCount,
    unnamedContactsCount,
    pendingConsentCount: allContacts.filter((c) => c.consentStatus === 'pending').length,
    recentSyncs: lastSyncLogs.map((l) => ({
      id: l.id,
      metadata: l.metadata,
      createdAt: l.createdAt,
    })),
  };
}

/**
 * Triggers Meta WhatsApp Business App Coexistence contact state sync.
 * Strictly requires a live connected account with an encrypted access token.
 * Never silently falls back to simulation.
 */
export async function requestMetaCoexistenceSync(tenantId: string): Promise<{
  ok: boolean;
  error?: string;
  requestId?: string;
  mode: 'live' | 'demo';
}> {
  const [account] = await db
    .select()
    .from(whatsappAccounts)
    .where(eq(whatsappAccounts.tenantId, tenantId))
    .limit(1);

  if (!account || account.connectionMode !== 'live') {
    return {
      ok: false,
      mode: 'demo',
      error:
        'Live Meta WhatsApp Coexistence is not connected yet. Use vCard (.vcf) or WhatsApp Chat Export (.txt) sync now, or test with the Demo WhatsApp Sync preview.',
    };
  }

  if (!account.accessTokenEncrypted) {
    return {
      ok: false,
      mode: 'live',
      error: 'Live WhatsApp account is missing an access token. Reconnect Meta Embedded Signup.',
    };
  }

  const [primaryNumber] = await db
    .select()
    .from(whatsappNumbers)
    .where(and(eq(whatsappNumbers.accountId, account.id), eq(whatsappNumbers.isPrimary, true)))
    .limit(1);

  if (!primaryNumber?.phoneNumberId) {
    return {
      ok: false,
      mode: 'live',
      error: 'No primary WhatsApp Phone Number ID is registered on this account.',
    };
  }

  try {
    const accessToken = decryptSecret(account.accessTokenEncrypted);
    const apiVersion = process.env['META_API_VERSION'] || 'v21.0';
    const resp = await fetch(
      `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(primaryNumber.phoneNumberId)}/smb_app_data`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          sync_type: 'smb_app_state_sync',
        }),
      },
    );
    const data = (await resp.json()) as {
      request_id?: string;
      error?: { message?: string };
    };
    if (!resp.ok) {
      return {
        ok: false,
        mode: 'live',
        error:
          data.error?.message ||
          `Meta Cloud API rejected the Coexistence sync request (${resp.status}). Ensure this number is onboarded with WhatsApp Business App Coexistence.`,
      };
    }

    return {
      ok: true,
      mode: 'live',
      requestId: data.request_id,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'live',
      error: err instanceof Error ? err.message : 'Unable to reach Meta Cloud API.',
    };
  }
}

/**
 * Curated realistic demo batch matching ZuriSolar & Energy Ltd (Demo) so users can
 * test new contacts, name/company enrichment conflicts, and opt-out protection immediately.
 */
export function getDemoWhatsAppSyncBatch(): IncomingSyncContact[] {
  return [
    {
      fullName: 'Adebayo Ogunleye',
      phone: '08094442180',
      company: 'Ogunleye Cold Storage Ltd',
      city: 'Lagos',
      industry: 'Logistics & Cold Chain',
      lastMessageSnippet: 'Good afternoon, do you install 20kVA commercial solar systems in Ikeja?',
    },
    {
      fullName: 'Zainab Abdullahi',
      phone: '+2348067719340',
      email: 'zainab@arewamedics.ng',
      company: 'Arewa Diagnostics Centre',
      city: 'Abuja',
      industry: 'Healthcare',
      lastMessageSnippet: 'Please share battery backup options for our lab freezers.',
    },
    {
      fullName: 'Ifeanyi Nwosu',
      phone: '08132294501',
      company: 'Nwosu Plastics & Packaging',
      city: 'Enugu',
      industry: 'Manufacturing',
      lastMessageSnippet: 'Interested in switching two production lines to hybrid solar.',
    },
    {
      fullName: 'Kemi Adeola',
      phone: '+2347058821044',
      email: 'kemi@brassbistro.ng',
      company: 'Brass Bistro Victoria Island',
      city: 'Lagos',
      industry: 'Hospitality',
      lastMessageSnippet: 'Hi, saw your WhatsApp status about diesel savings for restaurants.',
    },
    {
      fullName: 'Sadiq Bello',
      phone: '08023319908',
      company: 'Bello Agro Mills',
      city: 'Kano',
      industry: 'Agriculture',
      lastMessageSnippet: 'Can we book a call on Tuesday to review financing terms?',
    },
    {
      fullName: 'Ngozi Eze (WhatsApp Business)',
      phone: '+2348034120004',
      company: 'Eze Diagnostic Labs Ltd',
      city: 'Port Harcourt',
    },
    {
      fullName: 'Suppressed Demo Contact',
      phone: '+2348034120018',
      company: 'Test Suppression Check',
    },
    {
      fullName: 'Incomplete Number Sample',
      phone: '12345',
    },
  ];
}
