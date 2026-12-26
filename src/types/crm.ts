export interface WorkspaceSummary {
  memberId: string;
  tenantId: string;
  tenantName: string;
  slug: string;
  country: string;
  currency: string;
  timezone: string;
  industry: string;
  planTier: string;
  isDemo: boolean;
  onboardingCompleted: boolean;
  onboardingStep: number;
  roleName: string;
  permissions: string[];
}

export interface UserProfile {
  id: string;
  firebaseUid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  isPlatformAdmin: boolean;
}

export interface ContactTag {
  id: string;
  name: string;
  color: string;
}

export interface Contact {
  id: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  phoneRaw: string;
  phoneE164: string;
  email: string | null;
  company: string | null;
  jobTitle: string | null;
  industry: string | null;
  country: string | null;
  city: string | null;
  source: string | null;
  assignedMemberId: string | null;
  leadStatus: string;
  leadScore: number;
  interests: string[];
  productsOfInterest: string[];
  consentStatus: 'opted_in' | 'pending' | 'opted_out' | 'unknown';
  isDemo: boolean;
  lastInteractionAt: string | null;
  lastContactedAt: string | null;
  lastReplyAt: string | null;
  createdAt: string;
  tags?: ContactTag[];
}

export interface MessageTemplate {
  id: string;
  metaTemplateId: string | null;
  name: string;
  category: string;
  language: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED';
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  variables: string[];
  isDemo: boolean;
  syncedAt: string;
}

export interface CampaignMetrics {
  totalRecipients: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  replied: number;
  excluded: number;
  deliveryRate: number | null;
  readRate: number | null;
  replyRate: number | null;
}

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  objective: string;
  type: string;
  status: string;
  messageBody: string;
  templateId: string | null;
  segmentId: string | null;
  audienceCount: number;
  eligibleCount: number;
  excludedCount: number;
  approvalComment: string | null;
  scheduledAt: string | null;
  isDemo: boolean;
  createdAt: string;
  metrics?: CampaignMetrics;
}

export interface Segment {
  id: string;
  name: string;
  description: string | null;
  filters: {
    leadStatuses?: string[];
    consentStatuses?: string[];
    cities?: string[];
    minScore?: number;
    maxScore?: number;
    hasReplied?: boolean;
  };
  matchCount: number;
  eligibleCount: number;
  createdAt: string;
}
