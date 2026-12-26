import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useApp } from '../context/AppContext.tsx';
import { formatTimeAgo } from '../lib/format.ts';
import {
  parseVCardFile,
  parseWhatsAppChatExport,
  type ParsedSyncContact,
} from '../lib/whatsappParsers.ts';

type SyncTab = 'meta' | 'vcard' | 'chat_export';
type AlignmentStrategy = 'fill_blank' | 'prefer_whatsapp' | 'keep_crm' | 'skip';

interface SyncStatusResponse {
  account: {
    id: string;
    businessName: string;
    connectionMode: string;
    status: string;
    lastWebhookAt: string | null;
  } | null;
  primaryNumber: {
    displayPhoneNumber: string;
    verifiedName: string;
    coexistenceEligible: boolean;
  } | null;
  totalContacts: number;
  syncedContactsCount: number;
  unnamedContactsCount: number;
  pendingConsentCount: number;
  metaConfiguredOnServer: boolean;
  recentSyncs: Array<{
    id: string;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

interface AlignmentPreviewRow {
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

interface AlignmentPreview {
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

interface SyncCommitResult {
  created: number;
  updated: number;
  skipped: number;
  protectedOptOuts: number;
  invalid: number;
  conversationsLinked: number;
  sourceType: string;
  syncedAt: string;
}

interface WhatsAppSyncModalProps {
  open: boolean;
  onClose: () => void;
  defaultTab?: SyncTab;
}

export function WhatsAppSyncModal({ open, onClose, defaultTab = 'meta' }: WhatsAppSyncModalProps) {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<SyncTab>(defaultTab);
  const [step, setStep] = useState<'select' | 'preview' | 'done'>('select');
  const [pendingSource, setPendingSource] = useState<
    'meta_coexistence' | 'vcard' | 'chat_export' | 'demo_whatsapp'
  >('vcard');
  const [incomingContacts, setIncomingContacts] = useState<ParsedSyncContact[]>([]);
  const [preview, setPreview] = useState<AlignmentPreview | null>(null);
  const [strategy, setStrategy] = useState<AlignmentStrategy>('fill_blank');
  const [createConversations, setCreateConversations] = useState(true);
  const [fileLabel, setFileLabel] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [commitResult, setCommitResult] = useState<SyncCommitResult | null>(null);

  const { data: syncStatus, refetch: refetchSyncStatus } = useQuery({
    queryKey: ['whatsapp-sync-status', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/whatsapp/sync/status');
      if (!resp.ok) throw new Error('Unable to load WhatsApp sync status');
      return (await resp.json()) as SyncStatusResponse;
    },
    enabled: Boolean(open && activeWorkspace?.tenantId),
  });

  if (!open) return null;

  const isLive = syncStatus?.account?.connectionMode === 'live';

  const resetAndClose = () => {
    setStep('select');
    setIncomingContacts([]);
    setPreview(null);
    setCommitResult(null);
    setFileLabel('');
    onClose();
  };

  const runPreview = async (
    parsed: ParsedSyncContact[],
    sourceType: 'vcard' | 'chat_export' | 'demo_whatsapp',
    label: string,
  ) => {
    if (parsed.length === 0) {
      toast('No valid contacts with phone numbers were found in that source.', 'error');
      return;
    }
    setLoading(true);
    try {
      const resp = await authFetch('/api/v1/whatsapp/sync/preview', {
        method: 'POST',
        body: JSON.stringify({ contacts: parsed.slice(0, 1500) }),
      });
      const data = (await resp.json()) as AlignmentPreview & { error?: string };
      if (!resp.ok) {
        toast(data.error || 'Could not generate alignment preview', 'error');
        return;
      }
      setIncomingContacts(parsed.slice(0, 1500));
      setPendingSource(sourceType);
      setFileLabel(label);
      setPreview(data);
      setStep('preview');
    } catch {
      toast('Network error while checking contact alignment', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadDemoSync = async () => {
    setLoading(true);
    try {
      const resp = await authFetch('/api/v1/whatsapp/sync/demo-batch');
      const data = (await resp.json()) as { contacts?: ParsedSyncContact[]; error?: string };
      if (!resp.ok || !data.contacts) {
        toast(data.error || 'Could not load demo WhatsApp sync batch', 'error');
        return;
      }
      await runPreview(data.contacts, 'demo_whatsapp', 'ZuriSolar WhatsApp Business (Demo)');
    } catch {
      toast('Network error while loading demo WhatsApp batch', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleTriggerMetaSync = async () => {
    setLoading(true);
    try {
      const resp = await authFetch('/api/v1/whatsapp/sync/meta', { method: 'POST' });
      const data = (await resp.json()) as { ok?: boolean; error?: string; requestId?: string };
      if (!resp.ok || !data.ok) {
        toast(data.error || 'Meta Coexistence sync could not be started', 'error');
        return;
      }
      toast(
        'Meta WhatsApp contact sync requested. Contacts will align automatically as webhooks arrive.',
        'success',
      );
      await refetchSyncStatus();
    } catch {
      toast('Network error while requesting Meta contact sync', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleVCardUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseVCardFile(text);
      await runPreview(parsed, 'vcard', file.name);
    } catch {
      toast('Unable to read the selected vCard (.vcf) file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleChatExportUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseWhatsAppChatExport(text);
      await runPreview(parsed, 'chat_export', file.name);
    } catch {
      toast('Unable to read the selected WhatsApp chat export (.txt) file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleCommit = async () => {
    if (incomingContacts.length === 0) return;
    setLoading(true);
    try {
      const resp = await authFetch('/api/v1/whatsapp/sync/commit', {
        method: 'POST',
        body: JSON.stringify({
          contacts: incomingContacts,
          sourceType: pendingSource,
          strategy,
          createConversations,
          notes: `Aligned from ${fileLabel || pendingSource}`,
        }),
      });
      const data = (await resp.json()) as SyncCommitResult & { error?: string };
      if (!resp.ok) {
        toast(data.error || 'Unable to commit WhatsApp contact sync', 'error');
        return;
      }
      setCommitResult(data);
      setStep('done');
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['whatsapp-sync-status'] });
      toast(`Synced ${data.created} new and ${data.updated} updated WhatsApp contacts`, 'success');
    } catch {
      toast('Network error while saving aligned contacts', 'error');
    } finally {
      setLoading(false);
    }
  };

  const statusLabel = (s: AlignmentPreviewRow['matchStatus']) => {
    switch (s) {
      case 'new':
        return { text: 'New contact', cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'update_available':
        return { text: 'Update available', cls: 'text-amber-700 dark:text-amber-400' };
      case 'already_aligned':
        return { text: 'Already aligned', cls: 'text-slate-500 dark:text-slate-400' };
      case 'opted_out_protected':
        return { text: 'Opt-out protected', cls: 'text-rose-700 dark:text-rose-400' };
      default:
        return { text: 'Invalid number', cls: 'text-rose-700 dark:text-rose-400' };
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-sync-modal-title"
      onClick={resetAndClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2
              id="wa-sync-modal-title"
              className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white"
            >
              <RefreshCw className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Sync &amp; Align WhatsApp Contacts
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {step === 'select'
                ? 'Pull contacts from Meta WhatsApp Business, a phone vCard (.vcf), or a WhatsApp chat export (.txt).'
                : step === 'preview'
                ? `Review alignment preview for ${fileLabel} before saving to CRM.`
                : 'WhatsApp contacts are now normalized and aligned with your CRM.'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close WhatsApp sync modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {step === 'select' && (
            <>
              {/* Sync Snapshot Bar */}
              {syncStatus && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <span className="font-medium text-slate-900 tabular-nums dark:text-white">
                    {syncStatus.syncedContactsCount} synced from WhatsApp
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    {syncStatus.unnamedContactsCount} number-only names to enrich
                  </span>
                  <span>·</span>
                  <span>
                    Last sync:{' '}
                    {syncStatus.recentSyncs[0]
                      ? formatTimeAgo(syncStatus.recentSyncs[0].createdAt)
                      : 'Never'}
                  </span>
                </div>
              )}

              {/* Mode Tabs */}
              <div className="flex gap-1 border-b border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'meta', label: 'Meta WhatsApp Sync', icon: RefreshCw },
                    { id: 'vcard', label: 'vCard Contacts (.vcf)', icon: Smartphone },
                    { id: 'chat_export', label: 'Chat Export (.txt)', icon: FileText },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-400'
                          : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {tab === 'meta' && (
                <div className="space-y-4">
                  {isLive ? (
                    <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Live WhatsApp Business Account Connected
                          </h3>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                            {syncStatus?.primaryNumber
                              ? `${syncStatus.primaryNumber.verifiedName} (${syncStatus.primaryNumber.displayPhoneNumber})`
                              : syncStatus?.account?.businessName}
                            . Trigger a Meta Coexistence contact state sync (`smb_app_state_sync`) — incoming webhooks automatically normalize and align contacts with your CRM.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleTriggerMetaSync}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                        {loading ? 'Requesting sync…' : 'Request Meta Contact Sync'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        <div className="font-semibold">Demo Mode — Live Meta Coexistence not yet connected</div>
                        <p className="mt-1">
                          Meta does not provide a bulk phone-book dump for standard Cloud API numbers; live automatic sync runs through <strong>WhatsApp Business App Coexistence</strong> (`smb_app_state_sync` webhook) and inbound customer messages once Meta secrets are configured in Settings.
                        </p>
                      </div>

                      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            Preview Demo WhatsApp Contact Sync
                          </h3>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                            Simulate syncing 8 sample Nigerian WhatsApp Business contacts to preview deduplication, name enrichment, invalid-number filtering, and opt-out protection before committing.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={handleLoadDemoSync}
                          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                          {loading ? 'Preparing preview…' : 'Preview Demo Sync'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'vcard' && (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Export your WhatsApp / phone contacts as a <strong>.vcf (vCard)</strong> file from Android Contacts, iPhone Contacts, or Google Contacts. We parse names, phone numbers, companies, emails, and cities locally and align them with existing CRM records.
                  </p>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-10 transition-colors hover:border-emerald-500 dark:border-slate-700">
                    <Upload className="mb-2 h-6 w-6 text-slate-400" />
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {loading ? 'Analyzing contacts…' : 'Choose a .vcf (vCard) file'}
                    </span>
                    <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Supports multi-contact exports · Auto-normalizes to E.164 ({activeWorkspace?.currency === 'NGN' ? '+234 default' : 'workspace default'})
                    </span>
                    <input
                      type="file"
                      accept=".vcf,.vcard,text/vcard"
                      className="hidden"
                      disabled={loading}
                      onChange={handleVCardUpload}
                    />
                  </label>
                </div>
              )}

              {tab === 'chat_export' && (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Upload a WhatsApp exported chat file (<strong>.txt</strong>, Android or iOS format) to extract phone numbers, participant names, and the latest message snippet for alignment with your CRM.
                  </p>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-10 transition-colors hover:border-emerald-500 dark:border-slate-700">
                    <FileText className="mb-2 h-6 w-6 text-slate-400" />
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {loading ? 'Extracting participants…' : 'Choose a WhatsApp chat export (.txt)'}
                    </span>
                    <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Works with individual and group chat exports without media
                    </span>
                    <input
                      type="file"
                      accept=".txt,text/plain"
                      className="hidden"
                      disabled={loading}
                      onChange={handleChatExportUpload}
                    />
                  </label>
                </div>
              )}

              <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  <strong>NDPA 2023 Consent Guardrail:</strong> Newly synced WhatsApp contacts always default to <em>Pending verification</em> and never receive automatic marketing consent. Existing opted-out contacts remain permanently suppressed.
                </span>
              </div>
            </>
          )}

          {step === 'preview' && preview && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  { label: 'New', value: preview.summary.newCount, cls: 'text-emerald-700 dark:text-emerald-400' },
                  { label: 'Updates', value: preview.summary.updateAvailableCount, cls: 'text-amber-700 dark:text-amber-400' },
                  { label: 'Aligned', value: preview.summary.alreadyAlignedCount, cls: 'text-slate-700 dark:text-slate-300' },
                  { label: 'Protected', value: preview.summary.optedOutProtectedCount, cls: 'text-rose-700 dark:text-rose-400' },
                  { label: 'Invalid', value: preview.summary.invalidCount, cls: 'text-rose-700 dark:text-rose-400' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-center dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className={`text-xl font-semibold tabular-nums ${stat.cls}`}>
                      {stat.value}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{stat.label}</div>
                  </div>
                ))}
              </div>

              {/* Alignment Rules */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    When a phone number already exists in CRM
                  </label>
                  <select
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value as AlignmentStrategy)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="fill_blank">Fill blank fields &amp; number-only names (Recommended)</option>
                    <option value="prefer_whatsapp">Update matching fields from WhatsApp</option>
                    <option value="keep_crm">Add new contacts only (keep existing CRM)</option>
                    <option value="skip">Skip all existing phone numbers</option>
                  </select>
                </div>
                <div className="flex items-center sm:pt-5">
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={createConversations}
                      onChange={(e) => setCreateConversations(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600"
                    />
                    <span>
                      Link new contacts in the Shared Inbox so the team can view their WhatsApp context immediately.
                    </span>
                  </label>
                </div>
              </div>

              {/* Row-by-row diff table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <th className="px-4 py-2.5">WhatsApp Contact</th>
                      <th className="px-4 py-2.5">Phone (E.164)</th>
                      <th className="px-4 py-2.5">Alignment Status</th>
                      <th className="px-4 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {preview.rows.slice(0, 60).map((row) => {
                      const lbl = statusLabel(row.matchStatus);
                      return (
                        <tr key={`${row.rowIndex}_${row.phoneRaw}`} className="bg-white dark:bg-slate-900">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {row.incomingName}
                            </div>
                            {row.incomingCompany && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.incomingCompany}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700 tabular-nums whitespace-nowrap dark:text-slate-300">
                            {row.phoneE164 || row.phoneRaw}
                          </td>
                          <td className={`px-4 py-2.5 font-medium whitespace-nowrap ${lbl.cls}`}>
                            {lbl.text}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                            {row.changes.length > 0
                              ? row.changes.join(' · ')
                              : row.reason || 'Already matches CRM'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {preview.rows.length > 60 && (
                  <div className="border-t border-slate-100 px-4 py-2 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Showing first 60 of {preview.rows.length} contacts. All valid contacts will be aligned when you confirm.
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 'done' && commitResult && (
            <div className="space-y-5 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                  WhatsApp Contacts Aligned
                </h3>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Normalized phone numbers and synced records are now live in your CRM.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {commitResult.created}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">New Added</div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                    {commitResult.updated}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Updated</div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xl font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {commitResult.skipped}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Unchanged</div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xl font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                    {commitResult.protectedOptOuts}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Opt-Outs Protected</div>
                </div>
              </div>
              {(commitResult.invalid > 0 || commitResult.conversationsLinked > 0) && (
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {commitResult.conversationsLinked > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                      {commitResult.conversationsLinked} inbox threads linked
                    </span>
                  )}
                  {commitResult.invalid > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {commitResult.invalid} invalid phone rows skipped
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          {step === 'select' && (
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Close
            </button>
          )}
          {step === 'preview' && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={() => setStep('select')}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Back
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleCommit}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {loading ? 'Aligning contacts…' : 'Confirm & Align Contacts'}
              </button>
            </>
          )}
          {step === 'done' && (
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
