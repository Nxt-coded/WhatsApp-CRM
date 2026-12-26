import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatTimeAgo, titleCase } from '../lib/format.ts';

interface RecommendationRow {
  recommendation: {
    id: string;
    type: string;
    title: string;
    reasoning: string;
    suggestedMessage: string | null;
    modelVersion: string;
    promptVersion: string;
    status: string;
    createdAt: string;
  };
  contactName: string | null;
  consentStatus: string | null;
}

export function AIAssistantPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'approvals' | 'generator' | 'improver'>('approvals');

  // Message generator state
  const [genForm, setGenForm] = useState({
    productOrService: '',
    targetAudience: '',
    objective: 'Book a demo or quote',
    tone: 'Warm, clear, professional',
    cta: 'Reply YES to schedule a quick call',
    extraContext: '',
  });
  const [generating, setGenerating] = useState(false);
  const [variations, setVariations] = useState<Array<{ title: string; body: string; approach: string; suggestedCta: string; isRecommended: boolean }>>([]);

  // Improver state
  const [origMsg, setOrigMsg] = useState('');
  const [improveMode, setImproveMode] = useState<'shorter' | 'persuasive' | 'conversational' | 'professional' | 'personalized' | 'different_angle'>('persuasive');
  const [improving, setImproving] = useState(false);
  const [improveResult, setImproveResult] = useState<{ improved: string; explanation: string; alternatives: string[] } | null>(null);

  // Editable draft map for approval queue
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});

  const { data: recData, isLoading } = useQuery({
    queryKey: ['ai-recommendations', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/ai/recommendations');
      if (!r.ok) throw new Error('Failed to load recommendations');
      return (await r.json()) as { recommendations: RecommendationRow[] };
    },
    enabled: Boolean(activeWorkspace),
  });

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const r = await authFetch('/api/v1/ai/generate-messages', {
        method: 'POST',
        body: JSON.stringify(genForm),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not generate messages');
      setVariations(d.variations || []);
      toast('Generated message variations with Gemini', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Generation failed', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleImprove = async (e: React.FormEvent) => {
    e.preventDefault();
    setImproving(true);
    try {
      const r = await authFetch('/api/v1/ai/improve-message', {
        method: 'POST',
        body: JSON.stringify({ message: origMsg, mode: improveMode }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not improve message');
      setImproveResult(d);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Rewrite failed', 'error');
    } finally {
      setImproving(false);
    }
  };

  const handleDecision = async (id: string, decision: 'approve' | 'reject', defaultMsg: string | null) => {
    try {
      const finalMessage = draftEdits[id] ?? defaultMsg ?? '';
      const r = await authFetch(`/api/v1/ai/recommendations/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, finalMessage }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Decision failed');
      toast(decision === 'approve' ? `Approved (${d.sendOutcome})` : 'Recommendation rejected', 'success');
      queryClient.invalidateQueries({ queryKey: ['ai-recommendations'] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save decision', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Marketing Assistant</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Grounded in your business profile · Every outbound AI draft requires human approval before sending
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          {([
            { id: 'approvals', label: 'Approval Queue' },
            { id: 'generator', label: 'Message Generator' },
            { id: 'improver', label: 'Message Improver' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === t.id ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'approvals' && (
        <div className="space-y-4">
          {isLoading ? (
            <div className="text-sm text-slate-500">Loading AI draft queue...</div>
          ) : (recData?.recommendations || []).length === 0 ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              No AI recommendations yet. Analyse a customer reply inside the WhatsApp Inbox to populate the approval queue.
            </div>
          ) : (
            (recData?.recommendations || []).map(({ recommendation: r, contactName, consentStatus }) => {
              const isPending = r.status === 'pending';
              return (
                <div key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{r.title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Recipient: {contactName || 'General'} · Model: {r.modelVersion} ({r.promptVersion}) · {formatTimeAgo(r.createdAt)}
                        {consentStatus === 'opted_out' && <span className="text-rose-600 ml-2">· Opted out (sending blocked)</span>}
                      </div>
                    </div>
                    <span className={`text-xs font-medium ${r.status === 'pending' ? 'text-amber-700 dark:text-amber-400' : r.status === 'rejected' ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {titleCase(r.status)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{r.reasoning}</p>
                  {r.suggestedMessage && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Editable draft message</label>
                      <textarea
                        disabled={!isPending}
                        rows={3}
                        value={draftEdits[r.id] ?? r.suggestedMessage}
                        onChange={(e) => setDraftEdits({ ...draftEdits, [r.id]: e.target.value })}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-75"
                      />
                    </div>
                  )}
                  {isPending && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={consentStatus === 'opted_out'}
                        onClick={() => handleDecision(r.id, 'approve', r.suggestedMessage)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve & Dispatch
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(r.id, 'reject', r.suggestedMessage)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'generator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleGenerate} className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-sm">
            <div className="flex items-center gap-2 font-semibold text-base">
              <Bot className="h-4 w-4 text-emerald-600" />
              <span>Generate Campaign Drafts</span>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Product or service *</label>
              <input required value={genForm.productOrService} onChange={(e) => setGenForm({ ...genForm, productOrService: e.target.value })} placeholder="e.g. 5kVA Family Solar Bundle" className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Target audience *</label>
              <input required value={genForm.targetAudience} onChange={(e) => setGenForm({ ...genForm, targetAudience: e.target.value })} placeholder="e.g. Homeowners in Lekki & Ikoyi" className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Objective</label>
              <input value={genForm.objective} onChange={(e) => setGenForm({ ...genForm, objective: e.target.value })} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tone</label>
              <input value={genForm.tone} onChange={(e) => setGenForm({ ...genForm, tone: e.target.value })} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Call to action</label>
              <input value={genForm.cta} onChange={(e) => setGenForm({ ...genForm, cta: e.target.value })} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Additional context (optional)</label>
              <textarea rows={2} value={genForm.extraContext} onChange={(e) => setGenForm({ ...genForm, extraContext: e.target.value })} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            </div>
            <button type="submit" disabled={generating} className="w-full rounded-md bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
              {generating ? 'Generating with Gemini...' : 'Generate 4 Variations'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {variations.length === 0 ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500 text-center">
                Generated variations will appear here grounded in your verified business knowledge base.
              </div>
            ) : (
              variations.map((v, i) => (
                <div key={i} className={`rounded-lg border p-4 bg-white dark:bg-slate-900 space-y-2 ${v.isRecommended ? 'border-emerald-600' : 'border-slate-200 dark:border-slate-800'}`}>
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold">{v.title}</div>
                    {v.isRecommended && <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Recommended</span>}
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{v.body}</p>
                  <div className="text-xs text-slate-500">Approach: {v.approach} · CTA: {v.suggestedCta}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'improver' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleImprove} className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-sm">
            <h2 className="text-base font-semibold">Rewrite Existing Message</h2>
            <textarea required rows={5} value={origMsg} onChange={(e) => setOrigMsg(e.target.value)} placeholder="Paste your existing WhatsApp draft..." className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
            <select value={improveMode} onChange={(e) => setImproveMode(e.target.value as typeof improveMode)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
              <option value="shorter">Shorter & punchier</option>
              <option value="persuasive">More persuasive</option>
              <option value="conversational">More conversational</option>
              <option value="professional">More professional</option>
              <option value="personalized">More personalised</option>
              <option value="different_angle">Different marketing angle</option>
            </select>
            <button type="submit" disabled={improving} className="w-full rounded-md bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
              {improving ? 'Rewriting...' : 'Improve Message'}
            </button>
          </form>
          <div className="lg:col-span-7">
            {improveResult ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div>
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Improved Version</div>
                  <p className="mt-1 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap">{improveResult.improved}</p>
                  <p className="mt-2 text-xs text-slate-500">{improveResult.explanation}</p>
                </div>
                {improveResult.alternatives?.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                    <div className="text-xs font-semibold">Alternative angles</div>
                    {improveResult.alternatives.map((alt, i) => (
                      <p key={i} className="text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 pb-2">{alt}</p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500 text-center">
                Paste a message on the left to generate an improved version and 3 alternative angles.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
