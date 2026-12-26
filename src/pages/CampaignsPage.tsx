import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X, Play, Pause, Check, Ban, Bot, Download } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { downloadCsvFile, formatShortDate, titleCase } from '../lib/format.ts';
import type { Campaign, MessageTemplate, Segment } from '../types/crm.ts';

export function CampaignsPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [showWizard, setShowWizard] = useState(searchParams.get('new') === '1');
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('id'));
  const [step, setStep] = useState(1);

  // Wizard state
  const [name, setName] = useState('');
  const [objective, setObjective] = useState('lead_generation');
  const [description, setDescription] = useState('');
  const [segmentId, setSegmentId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [aiImproving, setAiImproving] = useState(false);

  // Campaign AI analysis
  const [aiAnalysis, setAiAnalysis] = useState<{ summary: string; strengths: string[]; risks: string[]; nextSteps: string[] } | null>(null);
  const [analysing, setAnalysing] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['campaigns', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/campaigns');
      if (!r.ok) throw new Error('Failed to load campaigns');
      return (await r.json()) as { campaigns: Campaign[] };
    },
    enabled: Boolean(activeWorkspace),
  });

  const { data: tplData } = useQuery({
    queryKey: ['templates', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/templates');
      if (!r.ok) return { templates: [] };
      return (await r.json()) as { templates: MessageTemplate[] };
    },
    enabled: Boolean(activeWorkspace && showWizard),
  });

  const { data: segData } = useQuery({
    queryKey: ['segments', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/segments');
      if (!r.ok) return { segments: [] };
      return (await r.json()) as { segments: Segment[] };
    },
    enabled: Boolean(activeWorkspace && showWizard),
  });

  const { data: detail } = useQuery({
    queryKey: ['campaign-detail', activeWorkspace?.tenantId, selectedId],
    queryFn: async () => {
      const r = await authFetch(`/api/v1/campaigns/${selectedId}`);
      if (!r.ok) throw new Error('Failed to load campaign detail');
      return (await r.json()) as {
        campaign: Campaign;
        recipients: Array<{
          recipient: { id: string; status: string; exclusionReason: string | null; failureReason: string | null; sentAt: string | null; readAt: string | null; repliedAt: string | null };
          contactName: string;
          phoneE164: string;
          consentStatus: string;
        }>;
      };
    },
    enabled: Boolean(activeWorkspace && selectedId),
  });

  const approvedTemplates = (tplData?.templates || []).filter((t) => t.status === 'APPROVED');

  const handleAiImprove = async (mode: string) => {
    if (!messageBody.trim()) return;
    setAiImproving(true);
    try {
      const r = await authFetch('/api/v1/ai/improve-message', {
        method: 'POST',
        body: JSON.stringify({ message: messageBody, mode }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not rewrite message');
      setMessageBody(d.improved);
      toast(`Message rewritten (${mode}) — review before submitting`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI rewrite failed', 'error');
    } finally {
      setAiImproving(false);
    }
  };

  const handleCreateCampaign = async () => {
    try {
      const r = await authFetch('/api/v1/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          objective,
          templateId: templateId || null,
          segmentId: segmentId || null,
          messageBody,
          submitForApproval: true,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not create campaign');
      toast('Campaign submitted for manager approval', 'success');
      setShowWizard(false);
      setStep(1);
      setName('');
      setDescription('');
      setMessageBody('');
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Campaign creation failed', 'error');
    }
  };

  const handleAction = async (campaignId: string, action: string) => {
    try {
      const r = await authFetch(`/api/v1/campaigns/${campaignId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Action failed');
      toast(`Campaign action "${action}" completed`, 'success');
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      queryClient.invalidateQueries({ queryKey: ['campaign-detail', activeWorkspace?.tenantId, campaignId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update campaign', 'error');
    }
  };

  const handleAnalyseCampaign = async (campaignId: string) => {
    setAnalysing(true);
    try {
      const r = await authFetch(`/api/v1/ai/analyse-campaign/${campaignId}`, { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Analysis failed');
      setAiAnalysis(d.analysis);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI analysis failed', 'error');
    } finally {
      setAnalysing(false);
    }
  };

  const campaigns = data?.campaigns || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Campaigns</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Approved template broadcasts with consent revalidation & delivery queues</p>
        </div>
        <button
          type="button"
          onClick={() => { setStep(1); setShowWizard(true); }}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Campaign</span>
        </button>
      </div>

      {/* Campaigns Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4">Campaign</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Eligible</th>
              <th className="py-3 px-4 text-right">Excluded</th>
              <th className="py-3 px-4 text-right">Delivered</th>
              <th className="py-3 px-4 text-right">Read Rate</th>
              <th className="py-3 px-4 text-right">Replies</th>
              <th className="py-3 px-4">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr><td colSpan={8} className="py-8 text-center text-slate-500">Loading campaigns...</td></tr>
            ) : campaigns.length === 0 ? (
              <tr><td colSpan={8} className="py-8 text-center text-slate-500">No campaigns created yet.</td></tr>
            ) : (
              campaigns.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => { setSelectedId(c.id); setAiAnalysis(null); }}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {c.name}
                      {c.isDemo && <span className="ml-1.5 text-[11px] font-normal text-amber-700 dark:text-amber-400">· Demo</span>}
                    </div>
                    <div className="text-xs text-slate-500">{titleCase(c.objective)}</div>
                  </td>
                  <td className="py-3 px-4 text-xs font-medium">
                    <span className={
                      c.status === 'completed' || c.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : c.status === 'awaiting_approval' || c.status === 'paused'
                        ? 'text-amber-700 dark:text-amber-400'
                        : c.status === 'cancelled' || c.status === 'rejected'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }>
                      {titleCase(c.status)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-xs">{c.eligibleCount}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-xs text-slate-500">{c.excludedCount}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-xs">{c.metrics?.delivered ?? 0} / {c.metrics?.sent ?? 0}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-xs">
                    {c.metrics?.readRate !== null && c.metrics?.readRate !== undefined ? `${c.metrics.readRate}%` : '—'}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-xs font-medium">{c.metrics?.replied ?? 0}</td>
                  <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">{formatShortDate(c.createdAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Campaign Detail Drawer */}
      {selectedId && detail?.campaign && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={() => setSelectedId(null)}>
          <div className="w-full max-w-2xl h-full overflow-y-auto bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-bold">{detail.campaign.name}</h2>
                <div className="mt-1 text-xs text-slate-500">
                  {titleCase(detail.campaign.status)} · {titleCase(detail.campaign.objective)}
                  {detail.campaign.isDemo ? ' · Simulated Demo Mode' : ''}
                </div>
              </div>
              <button type="button" onClick={() => setSelectedId(null)}><X className="h-5 w-5" /></button>
            </div>

            {/* Action Controls */}
            <div className="flex flex-wrap gap-2">
              {detail.campaign.status === 'awaiting_approval' && (
                <>
                  <button type="button" onClick={() => handleAction(detail.campaign.id, 'approve')} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                    <Check className="h-3.5 w-3.5" /> Approve Campaign
                  </button>
                  <button type="button" onClick={() => handleAction(detail.campaign.id, 'reject')} className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
                    <Ban className="h-3.5 w-3.5" /> Reject
                  </button>
                </>
              )}
              {(detail.campaign.status === 'approved' || detail.campaign.status === 'paused') && (
                <button type="button" onClick={() => handleAction(detail.campaign.id, 'launch')} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                  <Play className="h-3.5 w-3.5" /> Dispatch Queue Now
                </button>
              )}
              {detail.campaign.status === 'running' && (
                <button type="button" onClick={() => handleAction(detail.campaign.id, 'pause')} className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-700">
                  <Pause className="h-3.5 w-3.5" /> Pause
                </button>
              )}
              <button
                type="button"
                disabled={analysing}
                onClick={() => handleAnalyseCampaign(detail.campaign.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Bot className="h-3.5 w-3.5 text-emerald-600" />
                <span>{analysing ? 'Analysing...' : 'AI Campaign Analysis'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile(
                    `campaign-${detail.campaign.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
                    ['Contact', 'Phone', 'Consent', 'Status', 'Exclusion/Failure'],
                    detail.recipients.map((r) => [r.contactName, r.phoneE164, r.consentStatus, r.recipient.status, r.recipient.exclusionReason || r.recipient.failureReason]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" /> Export
              </button>
            </div>

            {aiAnalysis && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-2 text-xs">
                <div className="font-semibold text-emerald-800 dark:text-emerald-300">Gemini Campaign Intelligence</div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{aiAnalysis.summary}</p>
                {aiAnalysis.nextSteps.length > 0 && (
                  <div className="pt-1">
                    <div className="font-medium text-slate-800 dark:text-slate-200">Recommended next steps:</div>
                    <ul className="mt-1 space-y-0.5 text-slate-600 dark:text-slate-300">
                      {aiAnalysis.nextSteps.map((s, i) => <li key={i}>· {s}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="text-xs font-semibold mb-1">Template Message Body</div>
              <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap rounded-md bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
                {detail.campaign.messageBody}
              </p>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="text-xs font-semibold mb-2">Recipients ({detail.recipients.length})</div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-80 overflow-y-auto">
                {detail.recipients.map((r) => (
                  <div key={r.recipient.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">{r.contactName}</div>
                      <div className="text-slate-500 font-mono">{r.phoneE164} · Consent: {r.consentStatus}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-medium">{titleCase(r.recipient.status)}</div>
                      {(r.recipient.exclusionReason || r.recipient.failureReason) && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">{r.recipient.exclusionReason || r.recipient.failureReason}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Step Campaign Creation Wizard */}
      {showWizard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowWizard(false)}>
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold">Campaign Creation Wizard</h3>
                <p className="text-xs text-slate-500">Step {step} of 4 · Approval required before sending</p>
              </div>
              <button type="button" onClick={() => setShowWizard(false)}><X className="h-4 w-4" /></button>
            </div>

            {step === 1 && (
              <div className="space-y-3 text-sm">
                <div>
                  <label className="block text-xs font-medium mb-1">Campaign name *</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. January Lagos SME Outreach" className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Objective</label>
                  <select value={objective} onChange={(e) => setObjective(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                    <option value="lead_generation">Lead Generation</option>
                    <option value="demo_booking">Demo / Site Audit Booking</option>
                    <option value="conversion">Quote Follow-up & Conversion</option>
                    <option value="customer_retention">Customer Retention</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Description</label>
                  <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </div>
                <div className="flex justify-end"><button type="button" disabled={!name.trim()} onClick={() => setStep(2)} className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Next: Audience</button></div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4 text-sm">
                <label className="block text-xs font-medium">Select target segment (opted-out and unconsented contacts are excluded automatically)</label>
                <select value={segmentId} onChange={(e) => setSegmentId(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2">
                  <option value="">All contacts (eligible only will be queued)</option>
                  {(segData?.segments || []).map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.eligibleCount} opted-in / {s.matchCount} matched)</option>
                  ))}
                </select>
                <div className="flex justify-between">
                  <button type="button" onClick={() => setStep(1)} className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">Back</button>
                  <button type="button" onClick={() => setStep(3)} className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Next: Template & Message</button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4 text-sm">
                <div>
                  <label className="block text-xs font-medium mb-1">Approved WhatsApp template</label>
                  <select
                    value={templateId}
                    onChange={(e) => {
                      setTemplateId(e.target.value);
                      const tpl = approvedTemplates.find((t) => t.id === e.target.value);
                      if (tpl) setMessageBody(tpl.bodyText);
                    }}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    <option value="">Choose approved template (unapproved blocked)...</option>
                    {approvedTemplates.map((t) => (
                      <option key={t.id} value={t.id}>{t.name} ({t.category} · {t.language})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Message draft (supports {'{{1}}'} first name, {'{{2}}'} company, {'{{3}}'} city)</label>
                  <textarea value={messageBody} onChange={(e) => setMessageBody(e.target.value)} rows={4} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['shorter', 'persuasive', 'conversational', 'professional'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={aiImproving || !messageBody.trim()}
                      onClick={() => handleAiImprove(mode)}
                      className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      AI: Make {mode}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between">
                  <button type="button" onClick={() => setStep(2)} className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">Back</button>
                  <button type="button" disabled={messageBody.trim().length < 5} onClick={() => setStep(4)} className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Next: Review & Submit</button>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4 text-sm">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2">
                  <div className="text-xs font-semibold">Sample Personalised Preview (Chinedu Okafor · CrestMed Pharmacy · Lekki)</div>
                  <p className="text-sm text-slate-800 dark:text-slate-200">
                    {messageBody
                      .replace(/\{\{\s*1\s*\}\}|\{\{\s*first_name\s*\}\}/gi, 'Chinedu')
                      .replace(/\{\{\s*2\s*\}\}|\{\{\s*company\s*\}\}/gi, 'CrestMed Pharmacy')
                      .replace(/\{\{\s*3\s*\}\}|\{\{\s*city\s*\}\}/gi, 'Lekki')}
                  </p>
                </div>
                <p className="text-xs text-slate-500">
                  Submitting saves this campaign as <strong>Awaiting Approval</strong>. An authorised manager must approve it before the delivery queue runs. Opted-out contacts are automatically excluded.
                </p>
                <div className="flex justify-between">
                  <button type="button" onClick={() => setStep(3)} className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">Back</button>
                  <button type="button" onClick={handleCreateCampaign} className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">Submit for Approval</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
