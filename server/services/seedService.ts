import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  aiRecommendations,
  automationExecutions,
  automationWorkflows,
  campaignRecipients,
  campaigns,
  consentRecords,
  contactTags,
  contacts,
  conversations,
  conversions,
  customFields,
  followups,
  internalNotes,
  leadScoreEvents,
  leadScoreRules,
  messageEvents,
  messageTemplates,
  messages,
  notifications,
  opportunities,
  products,
  roles,
  segments,
  subscriptions,
  tags,
  tenantMembers,
  tenants,
  usageRecords,
  whatsappAccounts,
  whatsappNumbers,
} from '../../src/db/schema.ts';
import { ROLE_PERMISSION_PRESETS } from '../../src/middleware/auth.ts';
import { formatSlug } from '../lib/crypto.ts';

export async function initializeTenantDefaults(
  tenantId: string,
  ownerUserId: string,
  ownerName: string,
  planTier: string = 'growth',
) {
  const roleEntries = Object.entries(ROLE_PERMISSION_PRESETS);
  const createdRoles: Record<string, string> = {};

  for (const [name, permissions] of roleEntries) {
    const [r] = await db
      .insert(roles)
      .values({
        tenantId,
        name,
        description: `System role for ${name}`,
        permissions,
        isSystem: true,
      })
      .returning({ id: roles.id, name: roles.name });
    createdRoles[name] = r.id;
  }

  const [ownerMember] = await db
    .insert(tenantMembers)
    .values({
      tenantId,
      userId: ownerUserId,
      displayName: ownerName,
      roleId: createdRoles['Owner'],
      status: 'active',
      title: 'Workspace Owner',
    })
    .returning();

  const defaultRules = [
    { eventKey: 'campaign_reply', label: 'Responded to campaign', points: 10 },
    { eventKey: 'pricing_enquiry', label: 'Asked for pricing', points: 20 },
    { eventKey: 'demo_request', label: 'Requested a demonstration', points: 25 },
    { eventKey: 'product_details', label: 'Asked for product details', points: 15 },
    { eventKey: 'buying_interest', label: 'Expressed buying interest', points: 20 },
    { eventKey: 'inactive_30d', label: 'No engagement for 30 days', points: -10 },
    { eventKey: 'explicit_decline', label: 'Explicitly declined / opted out', points: -30 },
  ];

  for (const rule of defaultRules) {
    await db.insert(leadScoreRules).values({ tenantId, ...rule, enabled: true });
  }

  const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const limitsMap: Record<string, { maxUsers: number; maxNumbers: number; maxContacts: number; maxAiCallsPerMonth: number; price: string }> = {
    starter: { maxUsers: 2, maxNumbers: 1, maxContacts: 2500, maxAiCallsPerMonth: 100, price: '35000' },
    growth: { maxUsers: 5, maxNumbers: 1, maxContacts: 10000, maxAiCallsPerMonth: 500, price: '75000' },
    professional: { maxUsers: 15, maxNumbers: 3, maxContacts: 50000, maxAiCallsPerMonth: 2500, price: '185000' },
    business: { maxUsers: 100, maxNumbers: 10, maxContacts: 250000, maxAiCallsPerMonth: 10000, price: '450000' },
  };
  const tier = limitsMap[planTier] || limitsMap['growth'];

  await db.insert(subscriptions).values({
    tenantId,
    planTier,
    status: 'trialing',
    paymentProvider: 'paystack',
    currency: 'NGN',
    monthlyPrice: tier.price,
    currentPeriodEnd: periodEnd,
    limits: {
      maxUsers: tier.maxUsers,
      maxNumbers: tier.maxNumbers,
      maxContacts: tier.maxContacts,
      maxAiCallsPerMonth: tier.maxAiCallsPerMonth,
    },
  });

  const periodKey = new Date().toISOString().slice(0, 7);
  await db.insert(usageRecords).values({
    tenantId,
    periodKey,
    messagesSent: 0,
    messagesDelivered: 0,
    aiCallsCount: 0,
    activeContacts: 0,
    activeUsers: 1,
  });

  return { ownerMember, rolesByName: createdRoles };
}

export async function createDemoWorkspaceForUser(user: {
  id: string;
  fullName: string;
  email: string;
}) {
  const [tenant] = await db
    .insert(tenants)
    .values({
      name: 'ZuriSolar & Energy Ltd (Demo)',
      slug: formatSlug('zurisolar-demo'),
      country: 'Nigeria',
      defaultCountryCode: '+234',
      currency: 'NGN',
      timezone: 'Africa/Lagos',
      industry: 'Renewable Energy & Solar',
      website: 'https://zurisolar.example',
      phone: '+2348090001122',
      workingHours: { days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], start: '08:30', end: '18:00' },
      aiProfile: {
        description:
          'ZuriSolar & Energy Ltd supplies residential and commercial solar inverter bundles across Lagos, Abuja, and Port Harcourt with installation and 24-month maintenance.',
        productsServices:
          '3.5kVA Home Essential Bundle, 5kVA Family Comfort Bundle, 10kVA Commercial Office System, Lithium Battery Upgrades, Site Power Audits.',
        pricingInfo:
          '3.5kVA Home Essential: ₦1,450,000 | 5kVA Family Comfort: ₦2,650,000 | 10kVA Commercial Office: ₦5,800,000 (prices include Lagos installation; flexible 6-month instalment available for verified buyers).',
        targetCustomers:
          'Homeowners in Lekki, Ikeja, Ikoyi, Maitama, and Gwarinpa; clinics, pharmacies, bakeries, and growing SME offices.',
        valueProposition:
          'Cut monthly diesel generator spend by up to 60% with certified Tier-1 panels, LiFePO4 batteries, and rapid 48-hour Lagos installation.',
        commonQuestions:
          'What appliances can the 5kVA power? Do you install outside Lagos? Is there a warranty? Can I pay in instalments?',
        objections:
          'Upfront cost feels high compared to fuel; unsure about battery lifespan; worried about after-sales support.',
        brandTone: 'Warm, trustworthy, knowledgeable, concise, and respectful Nigerian B2B/B2C professional tone.',
        marketingObjectives:
          'Book free site power audits, qualify high-intent residential & commercial prospects, and convert quotes into completed installations.',
        approvedClaims:
          '5-year panel warranty, 2-year inverter warranty, certified installation engineers, flexible 6-month instalment plan.',
      },
      onboardingStep: 6,
      onboardingCompleted: true,
      planTier: 'growth',
      isDemo: true,
    })
    .returning();

  const { ownerMember, rolesByName } = await initializeTenantDefaults(
    tenant.id,
    user.id,
    user.fullName,
    'growth',
  );

  // Add simulated team members
  const [salesMember] = await db
    .insert(tenantMembers)
    .values({
      tenantId: tenant.id,
      invitedEmail: 'tunde.sales@zurisolar.example',
      displayName: 'Tunde Adeyemi',
      roleId: rolesByName['Sales Representative'],
      status: 'active',
      title: 'Senior Sales Rep (Lagos)',
    })
    .returning();

  const [mktMember] = await db
    .insert(tenantMembers)
    .values({
      tenantId: tenant.id,
      invitedEmail: 'amina.marketing@zurisolar.example',
      displayName: 'Amina Bello',
      roleId: rolesByName['Marketing Manager'],
      status: 'active',
      title: 'Growth & Campaign Lead',
    })
    .returning();

  // WhatsApp Demo Account & Number
  const [waAccount] = await db
    .insert(whatsappAccounts)
    .values({
      tenantId: tenant.id,
      wabaId: 'DEMO_WABA_1048293011',
      businessName: 'ZuriSolar & Energy Ltd (Demo)',
      accountQuality: 'GREEN',
      messagingLimitTier: 'TIER_10K',
      connectionMode: 'demo',
      status: 'connected',
      lastWebhookAt: new Date(Date.now() - 18 * 60 * 1000),
      lastTemplateSyncAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    })
    .returning();

  const [waNumber] = await db
    .insert(whatsappNumbers)
    .values({
      tenantId: tenant.id,
      accountId: waAccount.id,
      phoneNumberId: 'DEMO_PHONE_99283110',
      displayPhoneNumber: '+234 809 000 1122',
      verifiedName: 'ZuriSolar Energy',
      qualityRating: 'GREEN',
      coexistenceEligible: false,
      isPrimary: true,
      status: 'connected',
    })
    .returning();

  // Products
  const [prod35, prod5, prod10] = await db
    .insert(products)
    .values([
      { tenantId: tenant.id, name: '3.5kVA Home Essential Bundle', description: 'Inverter + 2 solar panels + battery', priceAmount: '1450000', currency: 'NGN' },
      { tenantId: tenant.id, name: '5kVA Family Comfort Bundle', description: 'Lithium 5.12kWh + 6 Tier-1 panels', priceAmount: '2650000', currency: 'NGN' },
      { tenantId: tenant.id, name: '10kVA Commercial Office System', description: 'Full backup for SMEs & clinics', priceAmount: '5800000', currency: 'NGN' },
    ])
    .returning();

  // Tags
  const tagDefs = [
    { name: 'Hot Lead', color: '#dc2626' },
    { name: 'Lagos Mainland', color: '#0284c7' },
    { name: 'Victoria Island & Lekki', color: '#059669' },
    { name: 'Commercial SME', color: '#7c3aed' },
    { name: 'Instalment Interest', color: '#d97706' },
    { name: 'Site Audit Requested', color: '#0f766e' },
  ];
  const createdTags = await db
    .insert(tags)
    .values(tagDefs.map((t) => ({ tenantId: tenant.id, ...t })))
    .returning();
  const tagByName = Object.fromEntries(createdTags.map((t) => [t.name, t.id]));

  // Custom fields
  await db.insert(customFields).values([
    { tenantId: tenant.id, key: 'monthly_fuel_spend', label: 'Monthly Diesel/Fuel Spend', fieldType: 'number', required: false },
    { tenantId: tenant.id, key: 'property_type', label: 'Property Type', fieldType: 'select', options: ['Duplex', 'Flat', 'Office', 'Clinic/Pharmacy', 'Warehouse'], required: false },
  ]);

  // Approved & Pending Templates
  const [tplPromo, tplAudit, tplFollowup, tplPending] = await db
    .insert(messageTemplates)
    .values([
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        metaTemplateId: 'DEMO_TPL_001',
        name: 'solar_fuel_savings_intro',
        category: 'MARKETING',
        language: 'en',
        status: 'APPROVED',
        headerText: 'Cut Generator Costs This Quarter',
        bodyText: 'Hi {{1}}, businesses and homes in {{3}} are saving up to 60% on monthly fuel costs with ZuriSolar lithium bundles. Would you like a quick quote tailored for {{2}}?',
        footerText: 'Reply STOP to opt out of marketing updates.',
        variables: ['first_name', 'company', 'city'],
        isDemo: true,
      },
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        metaTemplateId: 'DEMO_TPL_002',
        name: 'site_power_audit_invite',
        category: 'UTILITY',
        language: 'en',
        status: 'APPROVED',
        headerText: 'Complimentary Power Audit',
        bodyText: 'Hello {{1}}, our certified engineering team is scheduling energy audits in {{3}} this week. Reply YES to reserve a convenient slot for {{2}}.',
        footerText: 'ZuriSolar & Energy Ltd',
        variables: ['first_name', 'company', 'city'],
        isDemo: true,
      },
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        metaTemplateId: 'DEMO_TPL_003',
        name: 'instalment_plan_reminder',
        category: 'MARKETING',
        language: 'en',
        status: 'APPROVED',
        headerText: 'Flexible 6-Month Solar Plan',
        bodyText: 'Hi {{1}}, following up on your solar inquiry for {{2}}. Our 6-month instalment plan is open for verified homeowners and SMEs in {{3}}. Shall we share the breakdown?',
        footerText: 'Reply STOP to unsubscribe.',
        variables: ['first_name', 'company', 'city'],
        isDemo: true,
      },
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        metaTemplateId: 'DEMO_TPL_004',
        name: 'holiday_commercial_upgrade',
        category: 'MARKETING',
        language: 'en',
        status: 'PENDING',
        headerText: 'Commercial Lithium Upgrade',
        bodyText: 'Hi {{1}}, upgrade {{2}} to 10kVA solar backup before year-end. Reply for specs.',
        footerText: 'Reply STOP to opt out.',
        variables: ['first_name', 'company'],
        isDemo: true,
      },
    ])
    .returning();

  // Contacts (realistic Nigerian CRM dataset)
  const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);
  const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000);

  const contactDefs = [
    { fullName: 'Chinedu Okafor', phone: '+2348034451120', email: 'chinedu@crestpharm.ng', company: 'CrestMed Pharmacy', jobTitle: 'Managing Director', industry: 'Healthcare', city: 'Lekki', source: 'Instagram Ad', leadStatus: 'qualified', leadScore: 85, consentStatus: 'opted_in', assignedMemberId: ownerMember.id, tags: ['Hot Lead', 'Victoria Island & Lekki', 'Commercial SME'], productsOfInterest: ['10kVA Commercial Office System'], lastInteractionAt: hoursAgo(2), lastReplyAt: hoursAgo(2) },
    { fullName: 'Ngozi Nwosu', phone: '+2348097723410', email: 'ngozi.n@outlook.com', company: 'Homeowner (Ikoyi)', jobTitle: 'Architect', industry: 'Real Estate', city: 'Ikoyi', source: 'Website Form', leadStatus: 'proposal', leadScore: 78, consentStatus: 'opted_in', assignedMemberId: salesMember.id, tags: ['Hot Lead', 'Victoria Island & Lekki', 'Instalment Interest'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: hoursAgo(5), lastReplyAt: hoursAgo(5) },
    { fullName: 'Ibrahim Musa', phone: '+2348023348891', email: 'ibrahim@northernlogix.ng', company: 'Northern Logix Ltd', jobTitle: 'Operations Lead', industry: 'Logistics', city: 'Abuja', source: 'LinkedIn', leadStatus: 'engaged', leadScore: 62, consentStatus: 'opted_in', assignedMemberId: mktMember.id, tags: ['Commercial SME', 'Site Audit Requested'], productsOfInterest: ['10kVA Commercial Office System'], lastInteractionAt: hoursAgo(14), lastReplyAt: hoursAgo(14) },
    { fullName: 'Funke Akintola', phone: '+2348182290045', email: 'funke@bakehouseikeja.ng', company: 'SweetCrumb Bakery', jobTitle: 'Founder', industry: 'Food & Hospitality', city: 'Ikeja', source: 'Referral', leadStatus: 'converted', leadScore: 95, consentStatus: 'opted_in', assignedMemberId: salesMember.id, tags: ['Lagos Mainland', 'Commercial SME'], productsOfInterest: ['10kVA Commercial Office System'], lastInteractionAt: daysAgo(2), lastReplyAt: daysAgo(2) },
    { fullName: 'Seyi Balogun', phone: '+2347015567782', email: 'seyi@balogunstudios.ng', company: 'Balogun Media Studios', jobTitle: 'Creative Director', industry: 'Media', city: 'Yaba', source: 'WhatsApp Click-to-Chat', leadStatus: 'qualified', leadScore: 70, consentStatus: 'opted_in', assignedMemberId: ownerMember.id, tags: ['Lagos Mainland', 'Instalment Interest'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: hoursAgo(8), lastReplyAt: hoursAgo(8) },
    { fullName: 'Halima Garba', phone: '+2349051183304', email: 'halima@garbahomes.ng', company: 'Garba Estates', jobTitle: 'Procurement Head', industry: 'Real Estate', city: 'Abuja', source: 'Trade Fair', leadStatus: 'contacted', leadScore: 40, consentStatus: 'opted_in', assignedMemberId: mktMember.id, tags: ['Commercial SME'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: daysAgo(4) },
    { fullName: 'Oluwaseun Dada', phone: '+2348069921144', email: 'seun.dada@gmail.com', company: 'Private Residence', jobTitle: 'Software Engineer', industry: 'Technology', city: 'Lekki', source: 'Website Form', leadStatus: 'engaged', leadScore: 55, consentStatus: 'opted_in', assignedMemberId: ownerMember.id, tags: ['Victoria Island & Lekki'], productsOfInterest: ['3.5kVA Home Essential Bundle'], lastInteractionAt: hoursAgo(19), lastReplyAt: hoursAgo(19) },
    { fullName: 'Emeka Eze', phone: '+2348134489921', email: 'emeka@apexclinicph.ng', company: 'Apex Diagnostics PH', jobTitle: 'Clinical Director', industry: 'Healthcare', city: 'Port Harcourt', source: 'Referral', leadStatus: 'proposal', leadScore: 80, consentStatus: 'opted_in', assignedMemberId: salesMember.id, tags: ['Hot Lead', 'Commercial SME', 'Site Audit Requested'], productsOfInterest: ['10kVA Commercial Office System'], lastInteractionAt: daysAgo(1), lastReplyAt: daysAgo(1) },
    { fullName: 'Kemi Adebayo', phone: '+2348056612290', email: 'kemi@adebayolaw.ng', company: 'Adebayo & Partners', jobTitle: 'Senior Partner', industry: 'Legal Services', city: 'Victoria Island', source: 'LinkedIn', leadStatus: 'converted', leadScore: 92, consentStatus: 'opted_in', assignedMemberId: ownerMember.id, tags: ['Victoria Island & Lekki', 'Commercial SME'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: daysAgo(5), lastReplyAt: daysAgo(5) },
    { fullName: 'Yusuf Danjuma', phone: '+2348021194480', email: 'yusuf.d@yahoo.com', company: 'Danjuma Autos', jobTitle: 'General Manager', industry: 'Automotive', city: 'Ikeja', source: 'CSV Import', leadStatus: 'new', leadScore: 15, consentStatus: 'pending', assignedMemberId: mktMember.id, tags: ['Lagos Mainland'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: daysAgo(7) },
    { fullName: 'Damilola Fashola', phone: '+2348178823309', email: 'dami@fasholacare.ng', company: 'Luxe Dental Studio', jobTitle: 'Principal Dentist', industry: 'Healthcare', city: 'Lekki', source: 'Instagram Ad', leadStatus: 'contacted', leadScore: 35, consentStatus: 'opted_in', assignedMemberId: salesMember.id, tags: ['Victoria Island & Lekki', 'Commercial SME'], productsOfInterest: ['10kVA Commercial Office System'], lastInteractionAt: daysAgo(3) },
    { fullName: 'Bisi Olatunji', phone: '+2348093341177', email: 'bisi@olatunji.ng', company: 'Private Residence', jobTitle: 'HR Director', industry: 'Banking', city: 'Surulere', source: 'Referral', leadStatus: 'converted', leadScore: 88, consentStatus: 'opted_in', assignedMemberId: salesMember.id, tags: ['Lagos Mainland'], productsOfInterest: ['3.5kVA Home Essential Bundle'], lastInteractionAt: daysAgo(9), lastReplyAt: daysAgo(9) },
    { fullName: 'Samuel Okonkwo', phone: '+2349012239900', email: 'sam.ok@gmail.com', company: 'Okonkwo Retail', jobTitle: 'Owner', industry: 'Retail', city: 'Enugu', source: 'CSV Import', leadStatus: 'unsubscribed', leadScore: 0, consentStatus: 'opted_out', assignedMemberId: null, tags: [], productsOfInterest: [], lastInteractionAt: daysAgo(12) },
    { fullName: 'Zainab Abdullahi', phone: '+2348145562211', email: 'zainab@abujacrafts.ng', company: 'Zaria Home Goods', jobTitle: 'CEO', industry: 'Retail', city: 'Abuja', source: 'Website Form', leadStatus: 'engaged', leadScore: 50, consentStatus: 'opted_in', assignedMemberId: mktMember.id, tags: ['Instalment Interest'], productsOfInterest: ['3.5kVA Home Essential Bundle'], lastInteractionAt: hoursAgo(26), lastReplyAt: hoursAgo(26) },
    { fullName: 'Peter Udo', phone: '+2348037761123', email: 'peter@udofoods.ng', company: 'Udo Coldroom', jobTitle: 'Director', industry: 'Food & Hospitality', city: 'Port Harcourt', source: 'Trade Fair', leadStatus: 'qualified', leadScore: 68, consentStatus: 'opted_in', assignedMemberId: salesMember.id, tags: ['Commercial SME', 'Site Audit Requested'], productsOfInterest: ['10kVA Commercial Office System'], lastInteractionAt: daysAgo(2), lastReplyAt: daysAgo(2) },
    { fullName: 'Yetunde Ogunleye', phone: '+2348120094455', email: 'yetunde@ogacademy.ng', company: 'BrightMind Academy', jobTitle: 'Proprietor', industry: 'Education', city: 'Ikeja', source: 'WhatsApp Click-to-Chat', leadStatus: 'contacted', leadScore: 45, consentStatus: 'opted_in', assignedMemberId: mktMember.id, tags: ['Lagos Mainland', 'Commercial SME'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: daysAgo(6) },
    { fullName: 'Rotimi Ajayi', phone: '+2347034452218', email: 'rotimi@ajayitech.ng', company: 'Ajayi Cloud Labs', jobTitle: 'CTO', industry: 'Technology', city: 'Yaba', source: 'CSV Import', leadStatus: 'new', leadScore: 10, consentStatus: 'unknown', assignedMemberId: null, tags: ['Lagos Mainland'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: daysAgo(15) },
    { fullName: 'Chisom Nnamdi', phone: '+2348081123344', email: 'chisom@nnamdiinteriors.ng', company: 'Nnamdi Interiors', jobTitle: 'Lead Designer', industry: 'Design', city: 'Lekki', source: 'Instagram Ad', leadStatus: 'qualified', leadScore: 64, consentStatus: 'opted_in', assignedMemberId: ownerMember.id, tags: ['Victoria Island & Lekki', 'Instalment Interest'], productsOfInterest: ['5kVA Family Comfort Bundle'], lastInteractionAt: daysAgo(1), lastReplyAt: daysAgo(1) },
  ];

  const insertedContacts: Array<typeof contacts.$inferSelect> = [];
  for (const def of contactDefs) {
    const [firstName, ...rest] = def.fullName.split(' ');
    const [c] = await db
      .insert(contacts)
      .values({
        tenantId: tenant.id,
        fullName: def.fullName,
        firstName,
        lastName: rest.join(' '),
        phoneRaw: def.phone,
        phoneE164: def.phone,
        email: def.email,
        company: def.company,
        jobTitle: def.jobTitle,
        industry: def.industry,
        country: 'Nigeria',
        city: def.city,
        source: def.source,
        assignedMemberId: def.assignedMemberId,
        leadStatus: def.leadStatus,
        leadScore: def.leadScore,
        interests: def.tags,
        productsOfInterest: def.productsOfInterest,
        consentStatus: def.consentStatus,
        isDemo: true,
        lastInteractionAt: def.lastInteractionAt,
        lastContactedAt: def.lastInteractionAt,
        lastReplyAt: def.lastReplyAt ?? null,
        createdAt: daysAgo(Math.floor(Math.random() * 25) + 3),
      })
      .returning();
    insertedContacts.push(c);

    for (const tagName of def.tags) {
      if (tagByName[tagName]) {
        await db.insert(contactTags).values({ contactId: c.id, tagId: tagByName[tagName] });
      }
    }

    await db.insert(consentRecords).values({
      tenantId: tenant.id,
      contactId: c.id,
      status: def.consentStatus === 'opted_out' ? 'opted_out' : def.consentStatus === 'opted_in' ? 'opted_in' : 'pending',
      source: def.consentStatus === 'opted_out' ? 'inbound_stop_keyword' : def.source === 'CSV Import' ? 'csv_upload_pending_review' : 'whatsapp_opt_in',
      wordingVersion: 'v1.0-ndpa-2023',
      channel: 'whatsapp',
      notes: 'Simulated demo consent history record.',
      recordedAt: daysAgo(15),
      withdrawnAt: def.consentStatus === 'opted_out' ? daysAgo(12) : null,
    });

    if (def.leadScore > 0) {
      await db.insert(leadScoreEvents).values({
        tenantId: tenant.id,
        contactId: c.id,
        delta: def.leadScore,
        reason: def.leadScore >= 70 ? 'Pricing inquiry & active site audit discussion' : 'Campaign engagement & profile match',
      });
    }
  }

  // Segments
  const [segHot, segLekki, segSME] = await db
    .insert(segments)
    .values([
      {
        tenantId: tenant.id,
        name: 'High-Intent Opted-In Leads',
        description: 'Score 60+, opted in for WhatsApp marketing, ready for quote or audit.',
        filters: { consentStatuses: ['opted_in'], minScore: 60 },
        createdByUserId: user.id,
      },
      {
        tenantId: tenant.id,
        name: 'Lagos Island & Lekki Prospects',
        description: 'Eligible homeowners and offices across Lekki, Ikoyi, and Victoria Island.',
        filters: { cities: ['Lekki', 'Ikoyi', 'Victoria Island'], consentStatuses: ['opted_in'] },
        createdByUserId: user.id,
      },
      {
        tenantId: tenant.id,
        name: 'Commercial SME Decision Makers',
        description: 'Clinics, bakeries, offices, and logistics companies eligible for 10kVA bundles.',
        filters: { leadStatuses: ['engaged', 'qualified', 'proposal'], consentStatuses: ['opted_in'] },
        createdByUserId: user.id,
      },
    ])
    .returning();

  // Campaigns
  const [camp1, camp2, camp3] = await db
    .insert(campaigns)
    .values([
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        templateId: tplPromo.id,
        segmentId: segSME.id,
        name: 'Q4 Diesel Savings — Lagos & PH SMEs',
        description: 'Reaching opted-in SMEs with verified 10kVA and 5kVA fuel savings breakdown.',
        objective: 'lead_generation',
        type: 'broadcast',
        status: 'completed',
        messageBody: tplPromo.bodyText,
        audienceCount: 15,
        eligibleCount: 12,
        excludedCount: 3,
        approvedByUserId: user.id,
        approvedAt: daysAgo(10),
        createdByUserId: user.id,
        isDemo: true,
        createdAt: daysAgo(11),
      },
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        templateId: tplAudit.id,
        segmentId: segLekki.id,
        name: 'Island Site Power Audit Push',
        description: 'Inviting opted-in Lekki and Ikoyi homeowners to book complimentary audits.',
        objective: 'demo_booking',
        type: 'broadcast',
        status: 'running',
        messageBody: tplAudit.bodyText,
        audienceCount: 8,
        eligibleCount: 8,
        excludedCount: 0,
        approvedByUserId: user.id,
        approvedAt: daysAgo(3),
        createdByUserId: user.id,
        isDemo: true,
        createdAt: daysAgo(4),
      },
      {
        tenantId: tenant.id,
        whatsappAccountId: waAccount.id,
        templateId: tplFollowup.id,
        segmentId: segHot.id,
        name: '6-Month Instalment Reminder',
        description: 'Awaiting manager approval before scheduling dispatch.',
        objective: 'conversion',
        type: 'broadcast',
        status: 'awaiting_approval',
        messageBody: tplFollowup.bodyText,
        audienceCount: 9,
        eligibleCount: 7,
        excludedCount: 2,
        createdByUserId: user.id,
        isDemo: true,
        createdAt: hoursAgo(6),
      },
    ])
    .returning();

  // Populate campaign recipients & messages for camp1 and camp2
  const eligibleDemo = insertedContacts.filter((c) => c.consentStatus === 'opted_in');
  for (let i = 0; i < eligibleDemo.length; i++) {
    const c = eligibleDemo[i];
    const isRead = i % 3 !== 2;
    const isReplied = i < 7;
    const isFailed = i === eligibleDemo.length - 1;
    const status = isFailed ? 'failed' : isRead ? 'read' : 'delivered';

    await db.insert(campaignRecipients).values({
      tenantId: tenant.id,
      campaignId: camp1.id,
      contactId: c.id,
      status,
      personalizedBody: `Hi ${c.firstName}, businesses and homes in ${c.city} are saving up to 60% on monthly fuel costs with ZuriSolar lithium bundles.`,
      metaMessageId: `wamid.SIM_C1_${i}`,
      sentAt: daysAgo(9),
      deliveredAt: isFailed ? null : daysAgo(9),
      readAt: isRead && !isFailed ? daysAgo(8) : null,
      repliedAt: isReplied && !isFailed ? daysAgo(7) : null,
      failedAt: isFailed ? daysAgo(9) : null,
      failureReason: isFailed ? 'Recipient temporarily unreachable (Simulated)' : null,
    });
  }

  for (let i = 0; i < Math.min(8, eligibleDemo.length); i++) {
    const c = eligibleDemo[i];
    await db.insert(campaignRecipients).values({
      tenantId: tenant.id,
      campaignId: camp2.id,
      contactId: c.id,
      status: i < 5 ? 'read' : 'delivered',
      personalizedBody: `Hello ${c.firstName}, our certified engineering team is scheduling energy audits in ${c.city} this week.`,
      metaMessageId: `wamid.SIM_C2_${i}`,
      sentAt: daysAgo(2),
      deliveredAt: daysAgo(2),
      readAt: i < 5 ? daysAgo(1) : null,
      repliedAt: i < 3 ? hoursAgo(12) : null,
    });
  }

  // Conversations & Messages (Shared Inbox)
  const convSeeds = [
    {
      contact: insertedContacts[0], // Chinedu Okafor
      status: 'awaiting_reply',
      unreadCount: 2,
      assignedMemberId: ownerMember.id,
      windowHoursLeft: 21,
      msgs: [
        { direction: 'outbound', content: 'Hi Chinedu, businesses in Lekki are saving up to 60% on monthly diesel costs with ZuriSolar lithium bundles. Would you like a quote for CrestMed Pharmacy?', status: 'read', hours: 18, campaignId: camp1.id },
        { direction: 'inbound', content: 'Yes please. Our pharmacy fridges run 24/7 and diesel cost us ₦480k last month. How much is the 10kVA Commercial System with installation?', status: 'delivered', hours: 3 },
        { direction: 'inbound', content: 'Also, can we split payment over 6 months?', status: 'delivered', hours: 2 },
      ],
    },
    {
      contact: insertedContacts[1], // Ngozi Nwosu
      status: 'awaiting_reply',
      unreadCount: 1,
      assignedMemberId: salesMember.id,
      windowHoursLeft: 18,
      msgs: [
        { direction: 'outbound', content: 'Hello Ngozi, following up on your 5kVA Family Comfort Bundle quote for Ikoyi (₦2,650,000 installed). Would you like to book a site inspection?', status: 'read', hours: 12 },
        { direction: 'inbound', content: 'Saturday morning around 10am works for me. Can your engineer confirm roof panel clearance?', status: 'delivered', hours: 5 },
      ],
    },
    {
      contact: insertedContacts[4], // Seyi Balogun
      status: 'open',
      unreadCount: 1,
      assignedMemberId: ownerMember.id,
      windowHoursLeft: 15,
      msgs: [
        { direction: 'outbound', content: 'Hi Seyi, thanks for reaching out from Yaba! Our 5kVA bundle comfortably powers editing workstations and lighting.', status: 'read', hours: 14 },
        { direction: 'inbound', content: 'Great, please send the battery warranty terms and instalment schedule.', status: 'delivered', hours: 8 },
      ],
    },
    {
      contact: insertedContacts[2], // Ibrahim Musa
      status: 'awaiting_reply',
      unreadCount: 0,
      assignedMemberId: mktMember.id,
      windowHoursLeft: 9,
      msgs: [
        { direction: 'outbound', content: 'Hello Ibrahim, we handle Abuja commercial audits every Tuesday. Would Northern Logix like a slot?', status: 'delivered', hours: 22, campaignId: camp2.id },
        { direction: 'inbound', content: 'Yes, Tuesday 2pm works for our Gwarinpa warehouse. Please share the checklist.', status: 'delivered', hours: 14 },
      ],
    },
    {
      contact: insertedContacts[6], // Oluwaseun Dada
      status: 'open',
      unreadCount: 0,
      assignedMemberId: null,
      windowHoursLeft: -12, // Outside 24h window -> template required!
      msgs: [
        { direction: 'outbound', content: 'Hi Oluwaseun, here is the 3.5kVA Home Essential breakdown at ₦1,450,000. Let us know any questions!', status: 'delivered', hours: 40 },
      ],
    },
    {
      contact: insertedContacts[12], // Samuel Okonkwo (opted out)
      status: 'resolved',
      unreadCount: 0,
      assignedMemberId: null,
      windowHoursLeft: -48,
      msgs: [
        { direction: 'outbound', content: 'Hi Samuel, would you like solar quote details for Enugu?', status: 'delivered', hours: 300 },
        { direction: 'inbound', content: 'STOP', status: 'delivered', hours: 290 },
      ],
    },
  ];

  const createdConvs: Array<typeof conversations.$inferSelect> = [];
  for (const seed of convSeeds) {
    const lastMsg = seed.msgs[seed.msgs.length - 1];
    const [conv] = await db
      .insert(conversations)
      .values({
        tenantId: tenant.id,
        contactId: seed.contact.id,
        whatsappNumberId: waNumber.id,
        assignedMemberId: seed.assignedMemberId,
        status: seed.status,
        unreadCount: seed.unreadCount,
        lastMessagePreview: lastMsg.content.slice(0, 140),
        lastMessageDirection: lastMsg.direction,
        lastMessageAt: hoursAgo(lastMsg.hours),
        customerWindowExpiresAt: new Date(Date.now() + seed.windowHoursLeft * 60 * 60 * 1000),
        isDemo: true,
      })
      .returning();
    createdConvs.push(conv);

    for (const m of seed.msgs) {
      const t = hoursAgo(m.hours);
      const [insertedMsg] = await db
        .insert(messages)
        .values({
          tenantId: tenant.id,
          conversationId: conv.id,
          contactId: seed.contact.id,
          campaignId: (m as { campaignId?: string }).campaignId ?? null,
          whatsappAccountId: waAccount.id,
          metaMessageId: `wamid.SIM_${conv.id.slice(0, 6)}_${m.hours}`,
          direction: m.direction,
          messageType: 'text',
          content: m.content,
          status: m.status,
          readStatusAvailable: m.status === 'read',
          isSimulated: true,
          isDemo: true,
          sentAt: m.direction === 'outbound' ? t : null,
          deliveredAt: t,
          readAt: m.status === 'read' ? t : null,
          createdAt: t,
        })
        .returning();

      await db.insert(messageEvents).values({
        tenantId: tenant.id,
        messageId: insertedMsg.id,
        eventType: m.status,
        metaEventId: `evt.SIM_${insertedMsg.id}`,
        isSimulated: true,
        payload: { simulated: true, status: m.status },
        eventTimestamp: t,
      });
    }
  }

  // Internal note on Chinedu's conversation
  await db.insert(internalNotes).values({
    tenantId: tenant.id,
    conversationId: createdConvs[0].id,
    contactId: insertedContacts[0].id,
    authorUserId: user.id,
    body: 'High priority pharmacy account — diesel burn is ₦480k/mo. Offer 10kVA commercial package with 6-month instalment plan once approved.',
  });

  // Follow-ups
  await db.insert(followups).values([
    {
      tenantId: tenant.id,
      contactId: insertedContacts[0].id,
      conversationId: createdConvs[0].id,
      assignedMemberId: ownerMember.id,
      reason: 'Pricing enquiry for 10kVA Commercial System & instalment terms',
      recommendedAction: 'Send verified 10kVA quote (₦5,800,000) and confirm 6-month instalment eligibility.',
      aiDraftMessage:
        'Hi Chinedu, thank you for sharing your fuel spend at CrestMed Pharmacy. Our 10kVA Commercial Office System is ₦5,800,000 (including Lagos installation, 5-year panel & 2-year inverter warranty). Yes, verified businesses qualify for our 6-month instalment plan. Would you like us to reserve a free site audit this week?',
      status: 'awaiting_approval',
      priority: 'urgent',
      dueAt: hoursAgo(-2),
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[1].id,
      conversationId: createdConvs[1].id,
      assignedMemberId: salesMember.id,
      reason: 'Site inspection confirmation for Saturday 10am in Ikoyi',
      recommendedAction: 'Confirm engineer dispatch and send pre-audit roof clearance checklist.',
      aiDraftMessage:
        'Hi Ngozi, Saturday at 10:00 AM is confirmed for your Ikoyi site inspection. Our certified engineer will review roof clearance and confirm the exact 5kVA panel layout.',
      status: 'due_today',
      priority: 'high',
      dueAt: hoursAgo(-4),
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[7].id, // Emeka Eze
      assignedMemberId: salesMember.id,
      reason: 'Proposal sent 3 days ago with no response yet',
      recommendedAction: 'Check if clinical team has questions about battery autonomy.',
      status: 'overdue',
      priority: 'high',
      dueAt: daysAgo(1),
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[14].id, // Peter Udo
      assignedMemberId: salesMember.id,
      reason: 'Coldroom load assessment follow-up',
      recommendedAction: 'Schedule call to review peak compressor draw.',
      status: 'overdue',
      priority: 'medium',
      dueAt: daysAgo(2),
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[4].id, // Seyi Balogun
      conversationId: createdConvs[2].id,
      assignedMemberId: ownerMember.id,
      reason: 'Requested battery warranty & instalment breakdown',
      recommendedAction: 'Share verified warranty summary and 6-month schedule.',
      status: 'pending',
      priority: 'medium',
      dueAt: new Date(Date.now() + 18 * 60 * 60 * 1000),
    },
  ]);

  // AI Recommendations
  await db.insert(aiRecommendations).values([
    {
      tenantId: tenant.id,
      contactId: insertedContacts[0].id,
      conversationId: createdConvs[0].id,
      type: 'response_analysis',
      title: 'High-Intent Pricing & Instalment Enquiry',
      reasoning: 'Chinedu disclosed urgent diesel spend (₦480k/month) and explicitly asked for 10kVA pricing and instalment eligibility.',
      suggestedMessage:
        'Hi Chinedu, our 10kVA Commercial System is ₦5,800,000 installed in Lagos, backed by a 5-year panel and 2-year inverter warranty. Verified businesses can spread payment over 6 months. Can we schedule a site audit tomorrow?',
      analysisData: {
        intent: 'Pricing enquiry',
        sentiment: 'Positive',
        interestLevel: 'High',
        productInterest: '10kVA Commercial Office System',
        buyingSignals: ['Shared current fuel spend', 'Asked exact price', 'Asked instalment terms'],
        confidenceScore: 0.94,
      },
      modelVersion: 'gemini-helium',
      promptVersion: 'v1.0',
      status: 'pending',
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[1].id,
      conversationId: createdConvs[1].id,
      type: 'lead_intelligence',
      title: 'Move Ngozi Nwosu to Site Audit Scheduled',
      reasoning: 'Customer proposed a concrete date/time (Saturday 10am) for an engineer inspection in Ikoyi.',
      suggestedMessage: 'Hi Ngozi, confirming Saturday at 10am for our Ikoyi roof clearance inspection!',
      analysisData: {
        recommendedLeadStage: 'proposal',
        interestLevel: 'High',
        intent: 'Wants a demonstration',
      },
      modelVersion: 'gemini-helium',
      promptVersion: 'v1.0',
      status: 'pending',
    },
  ]);

  // Automation Workflows
  const [wf1] = await db
    .insert(automationWorkflows)
    .values([
      {
        tenantId: tenant.id,
        name: 'New Eligible Lead Welcome & Qualification',
        description: 'Drafts a personalized introduction for opted-in leads and stops immediately on opt-out.',
        status: 'active',
        triggerType: 'new_eligible_lead',
        steps: [
          { id: 's1', type: 'trigger', label: 'New eligible lead added' },
          { id: 's2', type: 'condition', label: 'Verify valid marketing consent exists' },
          { id: 's3', type: 'action', label: 'AI prepares personalized intro draft' },
          { id: 's4', type: 'approval', label: 'Team member reviews & approves draft' },
          { id: 's5', type: 'action', label: 'Send approved WhatsApp template' },
          { id: 's6', type: 'delay', label: 'Wait 48 hours for customer reply' },
          { id: 's7', type: 'condition', label: 'Did customer reply? Analyse intent or create follow-up' },
        ],
        exitConditions: ['opted_out', 'converted'],
        executionCount: 14,
        createdByUserId: user.id,
      },
      {
        tenantId: tenant.id,
        name: 'Post-Quote Follow-Up Sequence',
        description: 'Creates a human-reviewed follow-up task 72 hours after sending a solar proposal.',
        status: 'draft',
        triggerType: 'lead_stage_proposal',
        steps: [
          { id: 's1', type: 'trigger', label: 'Contact enters Proposal stage' },
          { id: 's2', type: 'delay', label: 'Wait 72 hours' },
          { id: 's3', type: 'approval', label: 'Generate AI follow-up draft for rep approval' },
        ],
        exitConditions: ['opted_out', 'converted', 'lost'],
        executionCount: 0,
        createdByUserId: user.id,
      },
    ])
    .returning();

  await db.insert(automationExecutions).values([
    {
      tenantId: tenant.id,
      workflowId: wf1.id,
      contactId: insertedContacts[0].id,
      currentStepIndex: 3,
      status: 'awaiting_approval',
      context: { note: 'Draft prepared for Chinedu Okafor' },
    },
    {
      tenantId: tenant.id,
      workflowId: wf1.id,
      contactId: insertedContacts[12].id,
      currentStepIndex: 5,
      status: 'stopped_opt_out',
      context: { reason: 'Inbound STOP keyword detected' },
      completedAt: daysAgo(12),
    },
  ]);

  // Opportunities & Attributed Conversions
  const [opp1] = await db
    .insert(opportunities)
    .values([
      {
        tenantId: tenant.id,
        contactId: insertedContacts[0].id,
        productId: prod10.id,
        campaignId: camp1.id,
        assignedMemberId: ownerMember.id,
        title: 'CrestMed Pharmacy 10kVA Solar',
        valueAmount: '5800000',
        currency: 'NGN',
        stage: 'proposal',
      },
      {
        tenantId: tenant.id,
        contactId: insertedContacts[1].id,
        productId: prod5.id,
        campaignId: camp2.id,
        assignedMemberId: salesMember.id,
        title: 'Ikoyi Residence 5kVA Bundle',
        valueAmount: '2650000',
        currency: 'NGN',
        stage: 'qualified',
      },
      {
        tenantId: tenant.id,
        contactId: insertedContacts[7].id,
        productId: prod10.id,
        campaignId: camp1.id,
        assignedMemberId: salesMember.id,
        title: 'Apex Diagnostics PH 10kVA',
        valueAmount: '5800000',
        currency: 'NGN',
        stage: 'proposal',
      },
    ])
    .returning();

  await db.insert(conversions).values([
    {
      tenantId: tenant.id,
      contactId: insertedContacts[3].id, // Funke Akintola
      productId: prod10.id,
      campaignId: camp1.id,
      assignedMemberId: salesMember.id,
      amount: '5800000',
      currency: 'NGN',
      convertedAt: daysAgo(4),
      notes: 'Attributed to Q4 Diesel Savings campaign (verified invoice).',
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[8].id, // Kemi Adebayo
      productId: prod5.id,
      campaignId: camp1.id,
      assignedMemberId: ownerMember.id,
      amount: '2650000',
      currency: 'NGN',
      convertedAt: daysAgo(6),
      notes: 'Attributed to Q4 Diesel Savings campaign.',
    },
    {
      tenantId: tenant.id,
      contactId: insertedContacts[11].id, // Bisi Olatunji
      productId: prod35.id,
      campaignId: camp2.id,
      assignedMemberId: salesMember.id,
      amount: '1450000',
      currency: 'NGN',
      convertedAt: daysAgo(2),
      notes: 'Referred after Island Site Audit outreach.',
    },
  ]);

  // Notifications
  await db.insert(notifications).values([
    {
      tenantId: tenant.id,
      title: 'Pricing inquiry from Chinedu Okafor',
      body: 'Asked for 10kVA Commercial System pricing & 6-month instalment plan.',
      linkType: 'conversation',
      linkId: createdConvs[0].id,
      read: false,
    },
    {
      tenantId: tenant.id,
      title: 'Campaign awaiting approval',
      body: '"6-Month Instalment Reminder" is ready for manager review.',
      linkType: 'campaign',
      linkId: camp3.id,
      read: false,
    },
    {
      tenantId: tenant.id,
      title: 'Follow-up overdue',
      body: '2 high-priority follow-ups are overdue and need attention.',
      linkType: 'followups',
      linkId: 'overdue',
      read: false,
    },
  ]);

  // Update monthly usage record
  const periodKey = new Date().toISOString().slice(0, 7);
  await db
    .update(usageRecords)
    .set({
      messagesSent: 24,
      messagesDelivered: 23,
      aiCallsCount: 12,
      activeContacts: insertedContacts.length,
      activeUsers: 3,
      updatedAt: new Date(),
    })
    .where(eq(usageRecords.tenantId, tenant.id));

  return tenant;
}
