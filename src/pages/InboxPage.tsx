import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Bot, Clock, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatConsentLabel, formatMessageStatus, formatTimeAgo, leadTemperature, titleCase } from '../lib/format.ts';
import type { Contact, MessageTemplate } from '../types/crm.ts';

interface ConvSummary {
  conversation: {
    id: string;
    status: string;
    unreadCount: number;
    lastMessagePreview: string | null;
    lastMessageDirection: string | null;
    lastMessageAt: string | null;
    customerWindowExpiresAt: string | null;
    isDemo: boolean;
  };
  contact: {
    id: string;
    fullName: string;
    phoneE164: string;
    company: string | null;
    city: string | null;
    leadStatus: string;
    leadScore: number;
    consentStatus: string;
  };
}

export function InboxPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [composer, setComposer] = useState('');
  const [selectedTplId, setSelectedTplId] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [simInput, setSimInput] = useState('');
  const [analysing, setAnalysing] = useState(false);
  const [aiResult, setAiResult] = useState<{
    intent: string;
    sentiment: string;
    interestLevel: string;
    recommendedAction: string;
    suggestedReply: string;
    confidenceScore: number;
  } | null>(null);

  const { data: listData } = useQuery({
    queryKey: ['conversations', activeWorkspace?.tenantId, filter],
    queryFn: async () => {
      const r = await authFetch(`/api/v1/conversations?filter=${filter}`);
      if (!r.ok) throw new Error('Failed to load conversations');
      return (await r.json()) as { conversations: ConvSummary[] };
    },
    enabled: Boolean(activeWorkspace),
    refetchInterval: 8000,
  });

  const conversations = listData?.conversations || [];
  const activeConvId = selectedId || conversations[0]?.conversation.id || null;

  const { data: detail } = useQuery({
    queryKey: ['conversation-detail', activeWorkspace?.tenantId, activeConvId],
    queryFn: async () => {
      const r = await authFetch(`/api/v1/conversations/${activeConvId}`);
      if (!r.ok) throw new Error('Failed to load conversation');
      return (await r.json()) as {
        conversation: ConvSummary['conversation'] & { windowOpen: boolean };
        contact: Contact;
        messages: Array<{ id: string; direction: string; messageType: string; content: string; status: string; readStatusAvailable: boolean; isSimulated: boolean; createdAt: string }>;
        notes: Array<{ id: string; body: string; createdAt: string }>;
        campaigns: Array<{ campaignName: string; status: string; sentAt: string | null }>;
      };
    },
    enabled: Boolean(activeWorkspace && activeConvId),
  });

  const { data: tplData } = useQuery({
    queryKey: ['templates', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/templates');
      if (!r.ok) return { templates: [] };
      return (await r.json()) as { templates: MessageTemplate[] };
    },
    enabled: Boolean(activeWorkspace),
  });

  const approvedTemplates = (tplData?.templates || []).filter((t) => t.status === 'APPROVED');

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !detail) return;
    const isWindowOpen = detail.conversation.windowOpen;
    try {
      const payload = isWindowOpen
        ? { content: composer, messageType: 'text' }
        : { content: 'Template dispatch', messageType: 'template', templateId: selectedTplId };
      const r = await authFetch(`/api/v1/conversations/${activeConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not send message');
      setComposer('');
      setSelectedTplId('');
      queryClient.invalidateQueries({ queryKey: ['conversation-detail', activeWorkspace?.tenantId, activeConvId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      toast(d.mode === 'demo' ? 'Reply sent (Simulated Demo)' : 'Message sent via Meta Cloud API', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Message send failed', 'error');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !noteInput.trim()) return;
    const r = await authFetch(`/api/v1/conversations/${activeConvId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body: noteInput }),
    });
    if (r.ok) {
      setNoteInput('');
      queryClient.invalidateQueries({ queryKey: ['conversation-detail', activeWorkspace?.tenantId, activeConvId] });
      toast('Private internal note added', 'success');
    }
  };

  const handleAnalyse = async () => {
    if (!activeConvId) return;
    setAnalysing(true);
    try {
      const r = await authFetch('/api/v1/ai/analyse-response', {
        method: 'POST',
        body: JSON.stringify({ conversationId: activeConvId }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'AI analysis failed');
      setAiResult(d.analysis);
      toast('Analysis saved to AI Assistant approval queue', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to analyse message', 'error');
    } finally {
      setAnalysing(false);
    }
  };

  const handleSimulateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !simInput.trim()) return;
    const r = await authFetch(`/api/v1/conversations/${activeConvId}/simulate-inbound`, {
      method: 'POST',
      body: JSON.stringify({ content: simInput }),
    });
    const d = await r.json();
    if (r.ok) {
      setSimInput('');
      queryClient.invalidateQueries({ queryKey: ['conversation-detail', activeWorkspace?.tenantId, activeConvId] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      toast(
        d.optedOut
          ? 'Opt-out keyword detected! Contact suppressed & queued messages cancelled.'
          : 'Simulated inbound reply recorded (Demo Mode)',
        d.optedOut ? 'info' : 'success',
      );
    }
  };

  const handleResolve = async () => {
    if (!activeConvId || !detail) return;
    const nextStatus = detail.conversation.status === 'resolved' ? 'open' : 'resolved';
    await authFetch(`/api/v1/conversations/${activeConvId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    queryClient.invalidateQueries({ queryKey: ['conversation-detail', activeWorkspace?.tenantId, activeConvId] });
    queryClient.invalidateQueries({ queryKey: ['conversations'] });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">WhatsApp Shared Inbox</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Team conversations with 24-hour customer service window enforcement</p>
        </div>
      </div>

      {/* Three-Column Desktop Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-h-[640px]">
        {/* LEFT: Conversation Filters & List */}
        <div className="lg:col-span-3 border-r border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1">
            {(['all', 'awaiting_reply', 'unread', 'unassigned', 'resolved'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  filter === f
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {titleCase(f)}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {conversations.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No conversations in this queue.</div>
            ) : (
              conversations.map(({ conversation: c, contact }) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => { setSelectedId(c.id); setAiResult(null); }}
                  className={`w-full text-left p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                    c.id === activeConvId ? 'bg-emerald-50/60 dark:bg-emerald-950/30' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">{contact.fullName}</span>
                    <span className="text-[11px] text-slate-400 shrink-0">{formatTimeAgo(c.lastMessageAt)}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                    {c.lastMessagePreview || 'No messages yet'}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px]">
                    <span className={contact.consentStatus === 'opted_out' ? 'text-rose-600' : 'text-slate-500'}>
                      {titleCase(c.status)}{c.isDemo ? ' · Demo' : ''}
                    </span>
                    {c.unreadCount > 0 && (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{c.unreadCount} unread</span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* CENTRE: Thread & Composer */}
        <div className="lg:col-span-6 border-r border-slate-200 dark:border-slate-800 flex flex-col">
          {detail ? (
            <>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">{detail.contact.fullName}</div>
                  <div className="text-xs text-slate-500 font-mono">
                    {detail.contact.phoneE164} · {formatConsentLabel(detail.contact.consentStatus)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1 text-xs font-medium ${detail.conversation.windowOpen ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    <Clock className="h-3.5 w-3.5" />
                    {detail.conversation.windowOpen ? '24h window open' : 'Template required (>24h)'}
                  </span>
                  <button
                    type="button"
                    onClick={handleResolve}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{detail.conversation.status === 'resolved' ? 'Reopen' : 'Resolve'}</span>
                  </button>
                </div>
              </div>

              {/* Message History */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70 dark:bg-slate-950/60 max-h-[420px]">
                {detail.messages.map((m) => (
                  <div key={m.id} className={`flex flex-col ${m.direction === 'outbound' ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed border ${
                        m.direction === 'outbound'
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {m.content}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {formatTimeAgo(m.createdAt)} · {formatMessageStatus(m.status, m.readStatusAvailable, m.isSimulated)}
                    </div>
                  </div>
                ))}
              </div>

              {/* Composer */}
              <form onSubmit={handleSend} className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                {detail.contact.consentStatus === 'opted_out' ? (
                  <div className="text-xs text-rose-700 dark:text-rose-400 p-2">
                    Messaging disabled: this contact opted out of WhatsApp communications.
                  </div>
                ) : detail.conversation.windowOpen ? (
                  <div className="flex gap-2">
                    <input
                      value={composer}
                      onChange={(e) => setComposer(e.target.value)}
                      placeholder="Write a WhatsApp reply..."
                      className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                    <button type="submit" disabled={!composer.trim()} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                      <Send className="h-3.5 w-3.5" /> Send
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={selectedTplId}
                      onChange={(e) => setSelectedTplId(e.target.value)}
                      className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    >
                      <option value="">Select approved template to reopen conversation...</option>
                      {approvedTemplates.map((t) => (
                        <option key={t.id} value={t.id}>{t.name} ({t.category})</option>
                      ))}
                    </select>
                    <button type="submit" disabled={!selectedTplId} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                      Send Template
                    </button>
                  </div>
                )}
              </form>

              {/* Demo Mode Inbound Simulator */}
              {activeWorkspace?.isDemo && (
                <form onSubmit={handleSimulateInbound} className="px-3 py-2 border-t border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 flex items-center gap-2">
                  <input
                    value={simInput}
                    onChange={(e) => setSimInput(e.target.value)}
                    placeholder="Demo simulator: type customer reply (or STOP to test opt-out)..."
                    className="flex-1 rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs outline-none"
                  />
                  <button type="submit" className="rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700 whitespace-nowrap">
                    Simulate Reply
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-6 text-sm text-slate-500">
              Select a conversation to view messages.
            </div>
          )}
        </div>

        {/* RIGHT: Contact Context, AI Insights & Notes */}
        <div className="lg:col-span-3 p-4 space-y-5 overflow-y-auto">
          {detail && (
            <>
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Lead summary</h3>
                <div className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <div>Stage: <span className="font-medium text-slate-900 dark:text-slate-100">{titleCase(detail.contact.leadStatus)}</span></div>
                  <div className="tabular-nums">Score: <span className="font-medium">{detail.contact.leadScore}</span> · <span className={leadTemperature(detail.contact.leadScore).colorClass}>{leadTemperature(detail.contact.leadScore).label}</span></div>
                  <div>Company: {detail.contact.company || 'Individual'}</div>
                  <div>City: {detail.contact.city || '—'}</div>
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">AI response analyser</h3>
                  <button
                    type="button"
                    disabled={analysing}
                    onClick={handleAnalyse}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>{analysing ? 'Analysing...' : 'Analyse'}</span>
                  </button>
                </div>
                {aiResult ? (
                  <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    <div><strong>Intent:</strong> {aiResult.intent}</div>
                    <div><strong>Interest:</strong> {aiResult.interestLevel} · {aiResult.sentiment}</div>
                    <div><strong>Next action:</strong> {aiResult.recommendedAction}</div>
                    <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="font-medium mb-1">Draft reply (approval required)</div>
                      <p>{aiResult.suggestedReply}</p>
                      <button
                        type="button"
                        onClick={() => setComposer(aiResult.suggestedReply)}
                        className="mt-2 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                      >
                        Load into composer to review
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Click Analyse to classify intent, buying signals, and draft a reply for approval.</p>
                )}
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Private internal notes</h3>
                <form onSubmit={handleAddNote} className="space-y-2">
                  <textarea
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add team-only context..."
                    rows={2}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  />
                  <button type="submit" className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                    Save Note
                  </button>
                </form>
                <div className="space-y-2 pt-1">
                  {detail.notes.map((n) => (
                    <div key={n.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2">
                      <p className="text-slate-700 dark:text-slate-300">{n.body}</p>
                      <div className="text-[11px] text-slate-400 mt-0.5">{formatTimeAgo(n.createdAt)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
