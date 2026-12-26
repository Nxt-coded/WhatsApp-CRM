import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Gauge,
  MessageSquare,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { hasWorkspacePermission, useApp } from '../context/AppContext.tsx';
import { formatCurrency, formatShortDate, formatTimeAgo, titleCase } from '../lib/format.ts';
import { WhatsAppSyncModal } from '../components/WhatsAppSyncModal.tsx';

type SettingsTab = 'business' | 'whatsapp' | 'ai' | 'scoring' | 'compliance' | 'billing';

interface TenantDetail {
  id: string;
  name: string;
  country: string;
  defaultCountryCode: string;
  currency: string;
  timezone: string;
  industry: string;
  website: string | null;
  phone: string | null;
  planTier: string;
  aiProfile: {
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
  } | null;
}

interface WhatsAppStatusPayload {
  metaConfiguredOnServer: boolean;
  metaAppIdPresent: boolean;
  metaConfigIdPresent: boolean;
  verifyTokenPresent: boolean;
  webhookSecretPresent: boolean;
  apiVersion: string;
  accounts: Array<{
    id: string;
    wabaId: string | null;
    businessName: string;
    accountQuality: string;
    messagingLimitTier: string;
    connectionMode: string;
    status: string;
    lastWebhookAt: string | null;
    lastTemplateSyncAt: string | null;
  }>;
  numbers: Array<{
    id: string;
    phoneNumberId: string;
    displayPhoneNumber: string;
    verifiedName: string;
    qualityRating: string;
    status: string;
    isPrimary: boolean;
  }>;
  recentWebhooks: Array<{
    id: string;
    eventType: string;
    verified: boolean;
    status: string;
    receivedAt: string;
  }>;
}

interface LeadRuleRow {
  id: string;
  name: string;
  eventType: string;
  points: number;
  enabled: boolean;
}

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface BillingPayload {
  subscription: {
    planTier: string;
    status: string;
    limits: {
      maxUsers: number;
      maxNumbers: number;
      maxContacts: number;
      maxAiCallsPerMonth: number;
    };
  } | null;
  usage: {
    messagesSent: number;
    messagesDelivered: number;
    aiCallsCount: number;
    activeContacts: number;
    activeUsers: number;
  };
  plans: Array<{
    id: string;
    name: string;
    audience: string;
    monthlyPriceNGN: number;
    maxUsers: number;
    maxNumbers: number;
    maxContacts: number;
    maxAiCalls: number;
  }>;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Building2 }> = [
  { id: 'business', label: 'Business Profile', icon: Building2 },
  { id: 'whatsapp', label: 'WhatsApp Setup', icon: MessageSquare },
  { id: 'ai', label: 'AI Knowledge Base', icon: Sparkles },
  { id: 'scoring', label: 'Lead Scoring', icon: Gauge },
  { id: 'compliance', label: 'Compliance & Logs', icon: ShieldCheck },
  { id: 'billing', label: 'Billing & Usage', icon: CreditCard },
];

export function SettingsPage() {
  const { activeWorkspace, refreshProfile, toast } = useApp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') as SettingsTab | null;
  const activeTab: SettingsTab =
    rawTab && TABS.some((t) => t.id === rawTab) ? rawTab : 'business';

  const setTab = (tab: SettingsTab) => {
    setSearchParams({ tab });
  };

  const canManage = hasWorkspacePermission(activeWorkspace?.permissions, 'settings:manage');
  const canManageWA = hasWorkspacePermission(activeWorkspace?.permissions, 'whatsapp:manage');

  const { data: tenantData } = useQuery({
    queryKey: ['tenant-current', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/tenants/current');
      if (!resp.ok) throw new Error('Failed to load workspace settings');
      return (await resp.json()) as { tenant: TenantDetail };
    },
    enabled: Boolean(activeWorkspace?.tenantId),
  });

  const { data: waStatus } = useQuery({
    queryKey: ['whatsapp-status', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/whatsapp/status');
      if (!resp.ok) throw new Error('Failed to load WhatsApp status');
      return (await resp.json()) as WhatsAppStatusPayload;
    },
    enabled: Boolean(activeWorkspace?.tenantId) && activeTab === 'whatsapp',
  });

  const { data: waSyncStatus } = useQuery({
    queryKey: ['whatsapp-sync-status', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/whatsapp/sync/status');
      if (!resp.ok) throw new Error('Failed to load WhatsApp sync status');
      return (await resp.json()) as {
        totalContacts: number;
        syncedContactsCount: number;
        unnamedContactsCount: number;
        recentSyncs: Array<{ id: string; createdAt: string }>;
      };
    },
    enabled: Boolean(activeWorkspace?.tenantId) && activeTab === 'whatsapp',
  });

  const [syncModalOpen, setSyncModalOpen] = useState(false);

  const { data: leadRulesData } = useQuery({
    queryKey: ['lead-rules', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/settings/lead-rules');
      if (!resp.ok) throw new Error('Failed to load lead scoring rules');
      return (await resp.json()) as { rules: LeadRuleRow[] };
    },
    enabled: Boolean(activeWorkspace?.tenantId) && activeTab === 'scoring',
  });

  const { data: auditData } = useQuery({
    queryKey: ['audit-logs', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/settings/audit-logs');
      if (!resp.ok) throw new Error('Failed to load audit logs');
      return (await resp.json()) as { logs: AuditLogRow[] };
    },
    enabled: Boolean(activeWorkspace?.tenantId) && activeTab === 'compliance',
  });

  const { data: billingData } = useQuery({
    queryKey: ['billing', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/billing');
      if (!resp.ok) throw new Error('Failed to load billing details');
      return (await resp.json()) as BillingPayload;
    },
    enabled: Boolean(activeWorkspace?.tenantId) && activeTab === 'billing',
  });

  // Business Profile local state
  const [bizForm, setBizForm] = useState({
    name: '',
    country: 'Nigeria',
    defaultCountryCode: '+234',
    currency: 'NGN',
    timezone: 'Africa/Lagos',
    industry: '',
    website: '',
    phone: '',
  });
  const [aiForm, setAiForm] = useState({
    description: '',
    productsServices: '',
    pricingInfo: '',
    targetCustomers: '',
    valueProposition: '',
    commonQuestions: '',
    objections: '',
    brandTone: '',
    marketingObjectives: '',
    approvedClaims: '',
  });
  const [savingBiz, setSavingBiz] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [ruleDrafts, setRuleDrafts] = useState<Record<string, { points: number; enabled: boolean }>>({});

  // Embedded signup non-secret routing fields
  const [signupForm, setSignupForm] = useState({
    code: '',
    wabaId: '',
    phoneNumberId: '',
    displayPhoneNumber: '',
    verifiedName: '',
  });
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    const t = tenantData?.tenant;
    if (!t) return;
    setBizForm({
      name: t.name || '',
      country: t.country || 'Nigeria',
      defaultCountryCode: t.defaultCountryCode || '+234',
      currency: t.currency || 'NGN',
      timezone: t.timezone || 'Africa/Lagos',
      industry: t.industry || '',
      website: t.website || '',
      phone: t.phone || '',
    });
    setAiForm({
      description: t.aiProfile?.description || '',
      productsServices: t.aiProfile?.productsServices || '',
      pricingInfo: t.aiProfile?.pricingInfo || '',
      targetCustomers: t.aiProfile?.targetCustomers || '',
      valueProposition: t.aiProfile?.valueProposition || '',
      commonQuestions: t.aiProfile?.commonQuestions || '',
      objections: t.aiProfile?.objections || '',
      brandTone: t.aiProfile?.brandTone || '',
      marketingObjectives: t.aiProfile?.marketingObjectives || '',
      approvedClaims: t.aiProfile?.approvedClaims || '',
    });
  }, [tenantData]);

  useEffect(() => {
    if (!leadRulesData?.rules) return;
    const next: Record<string, { points: number; enabled: boolean }> = {};
    for (const r of leadRulesData.rules) {
      next[r.id] = { points: r.points, enabled: r.enabled };
    }
    setRuleDrafts(next);
  }, [leadRulesData]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBiz(true);
    try {
      const resp = await authFetch('/api/v1/tenants/current', {
        method: 'PATCH',
        body: JSON.stringify({
          name: bizForm.name,
          country: bizForm.country,
          defaultCountryCode: bizForm.defaultCountryCode,
          currency: bizForm.currency,
          timezone: bizForm.timezone,
          industry: bizForm.industry,
          website: bizForm.website || null,
          phone: bizForm.phone || null,
        }),
      });
      const payload = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        toast(payload.error || 'Unable to save business profile', 'error');
        return;
      }
      toast('Business profile saved', 'success');
      await queryClient.invalidateQueries({ queryKey: ['tenant-current', activeWorkspace?.tenantId] });
      await refreshProfile();
    } catch {
      toast('Network error while saving settings', 'error');
    } finally {
      setSavingBiz(false);
    }
  };

  const handleSaveAiProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    try {
      const resp = await authFetch('/api/v1/tenants/current', {
        method: 'PATCH',
        body: JSON.stringify({ aiProfile: aiForm }),
      });
      const payload = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        toast(payload.error || 'Unable to save AI knowledge base', 'error');
        return;
      }
      toast('AI knowledge base updated', 'success');
      await queryClient.invalidateQueries({ queryKey: ['tenant-current', activeWorkspace?.tenantId] });
    } catch {
      toast('Network error while saving AI knowledge base', 'error');
    } finally {
      setSavingAi(false);
    }
  };

  const handleSaveRule = async (ruleId: string) => {
    const draft = ruleDrafts[ruleId];
    if (!draft) return;
    try {
      const resp = await authFetch(`/api/v1/settings/lead-rules/${ruleId}`, {
        method: 'PATCH',
        body: JSON.stringify(draft),
      });
      if (!resp.ok) {
        toast('Unable to update scoring rule', 'error');
        return;
      }
      toast('Lead scoring rule saved', 'success');
      await queryClient.invalidateQueries({ queryKey: ['lead-rules', activeWorkspace?.tenantId] });
    } catch {
      toast('Network error while updating rule', 'error');
    }
  };

  const handleExportContacts = async () => {
    setExporting(true);
    try {
      const resp = await authFetch('/api/v1/settings/export-contacts');
      if (!resp.ok) throw new Error('Export failed');
      const data = await resp.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ndpa-contacts-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('NDPA contact archive exported', 'success');
    } catch {
      toast('Unable to export contact data', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleEmbeddedExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    setExchanging(true);
    try {
      const resp = await authFetch('/api/v1/whatsapp/embedded-signup/exchange', {
        method: 'POST',
        body: JSON.stringify(signupForm),
      });
      const payload = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        toast(payload.error || 'Meta Embedded Signup exchange failed', 'error');
        return;
      }
      toast('WhatsApp Business number connected!', 'success');
      setSignupForm({ code: '', wabaId: '', phoneNumberId: '', displayPhoneNumber: '', verifiedName: '' });
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-status', activeWorkspace?.tenantId] });
    } catch {
      toast('Network error during WhatsApp connection', 'error');
    } finally {
      setExchanging(false);
    }
  };

  const webhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/v1/webhooks/whatsapp` : '';

  const copyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast('Webhook URL copied', 'success');
    } catch {
      toast('Copy failed — please select and copy manually', 'info');
    }
  };

  const currency = activeWorkspace?.currency || 'NGN';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Workspace Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure your business identity, WhatsApp Cloud API connection, AI knowledge base, scoring weights, compliance records, and plan usage.
        </p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-400'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* BUSINESS PROFILE */}
      {activeTab === 'business' && (
        <form
          onSubmit={handleSaveBusiness}
          className="max-w-3xl space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Business Name
              </label>
              <input
                type="text"
                required
                disabled={!canManage}
                value={bizForm.name}
                onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Industry
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={bizForm.industry}
                onChange={(e) => setBizForm({ ...bizForm, industry: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Country
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={bizForm.country}
                onChange={(e) => setBizForm({ ...bizForm, country: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Country Code
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={bizForm.defaultCountryCode}
                onChange={(e) => setBizForm({ ...bizForm, defaultCountryCode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Currency
              </label>
              <select
                disabled={!canManage}
                value={bizForm.currency}
                onChange={(e) => setBizForm({ ...bizForm, currency: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="NGN">NGN (₦)</option>
                <option value="USD">USD ($)</option>
                <option value="GBP">GBP (£)</option>
                <option value="EUR">EUR (€)</option>
                <option value="KES">KES (KSh)</option>
                <option value="GHS">GHS (₵)</option>
                <option value="ZAR">ZAR (R)</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Timezone
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={bizForm.timezone}
                onChange={(e) => setBizForm({ ...bizForm, timezone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Business Phone
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={bizForm.phone}
                onChange={(e) => setBizForm({ ...bizForm, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Website
              </label>
              <input
                type="url"
                disabled={!canManage}
                value={bizForm.website}
                onChange={(e) => setBizForm({ ...bizForm, website: e.target.value })}
                placeholder="https://example.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          {canManage && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingBiz}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Save className="h-4 w-4" />
                {savingBiz ? 'Saving…' : 'Save Business Profile'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* WHATSAPP SETUP */}
      {activeTab === 'whatsapp' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Meta Cloud API Server Readiness
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Credentials are stored exclusively as server-side environment secrets and never entered into the browser UI.
              </p>

              <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {[
                  { label: 'META_APP_ID', ok: waStatus?.metaAppIdPresent },
                  { label: 'META_CONFIG_ID (Embedded Signup)', ok: waStatus?.metaConfigIdPresent },
                  { label: 'META_VERIFY_TOKEN', ok: waStatus?.verifyTokenPresent },
                  { label: 'META_WEBHOOK_SECRET', ok: waStatus?.webhookSecretPresent },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between py-2.5">
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      {item.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        item.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.ok ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Configured
                        </>
                      ) : (
                        <>
                          <XCircle className="h-3.5 w-3.5" /> Not set
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-950">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Meta Webhook Callback URL ({waStatus?.apiVersion || 'v21.0'})
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-xs text-slate-900 dark:text-slate-100">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={copyWebhookUrl}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Complete Embedded Signup Exchange
              </h2>
              {!waStatus?.metaConfiguredOnServer ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  Your workspace is running safely in <span className="font-semibold">Demo Mode</span>. Once Meta Cloud API server secrets are added to the environment, you can exchange an Embedded Signup authorization code here to connect a live WhatsApp Business number.
                </div>
              ) : (
                <form onSubmit={handleEmbeddedExchange} className="space-y-3">
                  <input
                    type="text"
                    required
                    disabled={!canManageWA}
                    value={signupForm.code}
                    onChange={(e) => setSignupForm({ ...signupForm, code: e.target.value })}
                    placeholder="Embedded Signup authorization code"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      disabled={!canManageWA}
                      value={signupForm.wabaId}
                      onChange={(e) => setSignupForm({ ...signupForm, wabaId: e.target.value })}
                      placeholder="WABA ID"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <input
                      type="text"
                      required
                      disabled={!canManageWA}
                      value={signupForm.phoneNumberId}
                      onChange={(e) => setSignupForm({ ...signupForm, phoneNumberId: e.target.value })}
                      placeholder="Phone Number ID"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <input
                      type="text"
                      required
                      disabled={!canManageWA}
                      value={signupForm.displayPhoneNumber}
                      onChange={(e) => setSignupForm({ ...signupForm, displayPhoneNumber: e.target.value })}
                      placeholder="+234 803 000 0000"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <input
                      type="text"
                      required
                      disabled={!canManageWA}
                      value={signupForm.verifiedName}
                      onChange={(e) => setSignupForm({ ...signupForm, verifiedName: e.target.value })}
                      placeholder="Verified Business Name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={exchanging || !canManageWA}
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {exchanging ? 'Connecting…' : 'Connect Live Number'}
                  </button>
                </form>
              )}

              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Connected Accounts &amp; Numbers
                </h3>
                <div className="mt-2 space-y-2 text-sm">
                  {(waStatus?.accounts ?? []).map((acc) => (
                    <div
                      key={acc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-800"
                    >
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {acc.businessName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {titleCase(acc.connectionMode)} mode · {acc.messagingLimitTier} · Quality: {acc.accountQuality}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          acc.status === 'connected'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {titleCase(acc.status)}
                      </span>
                    </div>
                  ))}
                  {(waStatus?.numbers ?? []).map((n) => (
                    <div
                      key={n.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-950"
                    >
                      <span className="font-mono text-slate-800 dark:text-slate-200">
                        {n.displayPhoneNumber} · {n.verifiedName}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {n.qualityRating}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                WhatsApp Contact Sync &amp; Alignment
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Align contacts from Meta Coexistence (<code className="font-mono text-xs">smb_app_state_sync</code>), a phone vCard (<code className="font-mono text-xs">.vcf</code>), or a WhatsApp chat export (<code className="font-mono text-xs">.txt</code>).
              </p>
              {waSyncStatus && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-800 tabular-nums dark:text-slate-200">
                    {waSyncStatus.syncedContactsCount} synced from WhatsApp
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {waSyncStatus.unnamedContactsCount} number-only names
                  </span>
                  <span>·</span>
                  <span>
                    Last sync:{' '}
                    {waSyncStatus.recentSyncs[0]
                      ? formatTimeAgo(waSyncStatus.recentSyncs[0].createdAt)
                      : 'Never'}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-4 w-4" />
              Sync &amp; Align Contacts
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
              Recent Webhook Deliveries
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-3">Event</th>
                    <th className="px-5 py-3">HMAC Signature</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(waStatus?.recentWebhooks ?? []).map((w) => (
                    <tr key={w.id}>
                      <td className="px-5 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                        {w.eventType}
                      </td>
                      <td className="px-5 py-2.5">
                        <span
                          className={
                            w.verified
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }
                        >
                          {w.verified ? 'Verified' : 'Unverified'}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-slate-600 dark:text-slate-400">
                        {titleCase(w.status)}
                      </td>
                      <td className="px-5 py-2.5 text-slate-500 tabular-nums dark:text-slate-400">
                        {formatShortDate(w.receivedAt)}
                      </td>
                    </tr>
                  ))}
                  {(waStatus?.recentWebhooks ?? []).length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-5 py-6 text-center text-slate-500 dark:text-slate-400"
                      >
                        No webhook events received yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* AI KNOWLEDGE BASE */}
      {activeTab === 'ai' && (
        <form
          onSubmit={handleSaveAiProfile}
          className="max-w-3xl space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This context grounds every Gemini draft, message rewrite, follow-up suggestion, and reply analysis for your business. AI output always requires human review before sending.
          </p>
          {(
            [
              { key: 'description', label: 'Business Description', rows: 2 },
              { key: 'productsServices', label: 'Products & Services', rows: 3 },
              { key: 'pricingInfo', label: 'Pricing & Packages', rows: 2 },
              { key: 'targetCustomers', label: 'Target Customers', rows: 2 },
              { key: 'valueProposition', label: 'Value Proposition', rows: 2 },
              { key: 'commonQuestions', label: 'Common Questions (FAQs)', rows: 2 },
              { key: 'objections', label: 'Typical Objections & Responses', rows: 2 },
              { key: 'brandTone', label: 'Brand Tone & Voice', rows: 2 },
              { key: 'marketingObjectives', label: 'Primary Marketing Objectives', rows: 2 },
              { key: 'approvedClaims', label: 'Approved Claims & Disclaimers', rows: 2 },
            ] as const
          ).map((field) => (
            <div key={field.key}>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                {field.label}
              </label>
              <textarea
                rows={field.rows}
                disabled={!canManage}
                value={aiForm[field.key]}
                onChange={(e) => setAiForm({ ...aiForm, [field.key]: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          ))}
          {canManage && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingAi}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Save className="h-4 w-4" />
                {savingAi ? 'Saving…' : 'Save AI Knowledge Base'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* LEAD SCORING */}
      {activeTab === 'scoring' && (
        <div className="max-w-3xl overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
            Lead Scoring Point Weights
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(leadRulesData?.rules ?? []).map((rule) => {
              const draft = ruleDrafts[rule.id] ?? { points: rule.points, enabled: rule.enabled };
              return (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {rule.name}
                    </div>
                    <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {rule.eventType}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={draft.enabled}
                        onChange={(e) =>
                          setRuleDrafts({
                            ...ruleDrafts,
                            [rule.id]: { ...draft, enabled: e.target.checked },
                          })
                        }
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      Active
                    </label>
                    <input
                      type="number"
                      min={-100}
                      max={100}
                      disabled={!canManage}
                      value={draft.points}
                      onChange={(e) =>
                        setRuleDrafts({
                          ...ruleDrafts,
                          [rule.id]: { ...draft, points: Number(e.target.value) },
                        })
                      }
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleSaveRule(rule.id)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        Save
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {(leadRulesData?.rules ?? []).length === 0 && (
              <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No scoring rules configured yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* COMPLIANCE & AUDIT LOGS */}
      {activeTab === 'compliance' && (
        <div className="space-y-6">
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                NDPA 2023 Data Portability Export
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Download a complete JSON archive of active contacts, metadata, and consent statuses for regulatory review or subject access requests.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportContacts}
              disabled={exporting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Exporting…' : 'Export Contact Archive'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
              Security &amp; Action Audit Log
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-3">Action</th>
                    <th className="px-5 py-3">Entity</th>
                    <th className="px-5 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(auditData?.logs ?? []).map((log) => (
                    <tr key={log.id}>
                      <td className="px-5 py-2.5 font-mono text-slate-800 dark:text-slate-200">
                        {log.action}
                      </td>
                      <td className="px-5 py-2.5 text-slate-600 dark:text-slate-400">
                        {titleCase(log.entityType)}
                      </td>
                      <td className="px-5 py-2.5 text-slate-500 tabular-nums dark:text-slate-400">
                        {formatShortDate(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                  {(auditData?.logs ?? []).length === 0 && (
                    <tr>
                      <td
                        colSpan={3}
                        className="px-5 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        No audit events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* BILLING & USAGE */}
      {activeTab === 'billing' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Current Plan: {titleCase(billingData?.subscription?.planTier || activeWorkspace?.planTier || 'growth')}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Status: {titleCase(billingData?.subscription?.status || 'active')} · SaaS subscription fees are separate from Meta WhatsApp Cloud API conversation charges.
                </p>
              </div>
            </div>

            {billingData?.subscription && (
              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: 'Team Seats',
                    used: billingData.usage.activeUsers,
                    max: billingData.subscription.limits.maxUsers,
                  },
                  {
                    label: 'Active Contacts',
                    used: billingData.usage.activeContacts,
                    max: billingData.subscription.limits.maxContacts,
                  },
                  {
                    label: 'AI Calls (This Month)',
                    used: billingData.usage.aiCallsCount,
                    max: billingData.subscription.limits.maxAiCallsPerMonth,
                  },
                  {
                    label: 'Messages Sent',
                    used: billingData.usage.messagesSent,
                    max: 0,
                  },
                ].map((m) => {
                  const pct = m.max > 0 ? Math.min(100, Math.round((m.used / m.max) * 100)) : 0;
                  return (
                    <div
                      key={m.label}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="text-xs text-slate-500 dark:text-slate-400">{m.label}</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                        {m.used.toLocaleString()}
                        {m.max > 0 && (
                          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                            {' '}
                            / {m.max.toLocaleString()}
                          </span>
                        )}
                      </div>
                      {m.max > 0 && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              pct >= 90 ? 'bg-rose-500' : 'bg-emerald-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {(billingData?.plans ?? []).map((plan) => {
              const isCurrent =
                (billingData?.subscription?.planTier || activeWorkspace?.planTier) === plan.id;
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-xl border p-5 ${
                    isCurrent
                      ? 'border-emerald-500 bg-emerald-50/40 dark:border-emerald-500/70 dark:bg-emerald-950/20'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {plan.name}
                    </h3>
                    {isCurrent && (
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        Current
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{plan.audience}</p>
                  <div className="mt-4 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(plan.monthlyPriceNGN, currency === 'NGN' ? 'NGN' : 'NGN')}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      /mo
                    </span>
                  </div>
                  <ul className="mt-4 flex-1 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <li>Up to {plan.maxUsers} team seats</li>
                    <li>{plan.maxNumbers} WhatsApp {plan.maxNumbers === 1 ? 'number' : 'numbers'}</li>
                    <li>{plan.maxContacts.toLocaleString()} active contacts</li>
                    <li>{plan.maxAiCalls.toLocaleString()} AI calls / month</li>
                  </ul>
                  <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Upgrades are confirmed via verified Paystack or Flutterwave server webhooks.
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <WhatsAppSyncModal open={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
    </div>
  );
}
