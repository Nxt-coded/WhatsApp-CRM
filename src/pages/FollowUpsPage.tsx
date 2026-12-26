import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, Clock, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatShortDate, titleCase } from '../lib/format.ts';
import type { Contact } from '../types/crm.ts';

interface FollowupRow {
  followup: {
    id: string;
    reason: string;
    recommendedAction: string | null;
    aiDraftMessage: string | null;
    status: string;
    priority: string;
    dueAt: string;
  };
  contactName: string;
  company: string | null;
  phoneE164: string;
  leadScore: number;
  consentStatus: string;
}

export function FollowUpsPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('all');
  const [showCreate, setShowCreate] = useState(false);
  const [draftLoadingId, setDraftLoadingId] = useState<string | null>(null);
  const [form, setForm] = useState({ contactId: '', reason: '', priority: 'medium', dueAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16) });

  const { data, isLoading } = useQuery({
    queryKey: ['followups', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/followups');
      if (!r.ok) throw new Error('Failed to load follow-ups');
      return (await r.json()) as { followups: FollowupRow[] };
    },
    enabled: Boolean(activeWorkspace),
  });

  const { data: contactsData } = useQuery({
    queryKey: ['contacts-lite', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/contacts');
      if (!r.ok) return { contacts: [] };
      return (await r.json()) as { contacts: Contact[] };
    },
    enabled: Boolean(activeWorkspace && showCreate),
  });

  const handleGenerateDraft = async (id: string) => {
    setDraftLoadingId(id);
    try {
      const r = await authFetch(`/api/v1/followups/${id}/generate-draft`, { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not generate draft');
      toast('Gemini follow-up draft prepared for review', 'success');
      queryClient.invalidateQueries({ queryKey: ['followups'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Draft failed', 'error');
    } finally {
      setDraftLoadingId(null);
    }
  };

  const handleStatus = async (id: string, status: string) => {
    const r = await authFetch(`/api/v1/followups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (r.ok) {
      toast(`Follow-up marked ${titleCase(status)}`, 'success');
      queryClient.invalidateQueries({ queryKey: ['followups'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await authFetch('/api/v1/followups', {
        method: 'POST',
        body: JSON.stringify({ ...form, dueAt: new Date(form.dueAt).toISOString() }),
      });
      if (!r.ok) throw new Error('Could not create follow-up');
      toast('Follow-up reminder created', 'success');
      setShowCreate(false);
      queryClient.invalidateQueries({ queryKey: ['followups'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save follow-up', 'error');
    }
  };

  const rows = (data?.followups || []).filter((r) => filter === 'all' || r.followup.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Follow-ups</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Daily queue of leads needing attention and AI drafts awaiting human approval</p>
        </div>
        <button type="button" onClick={() => setShowCreate(true)} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
          <Plus className="h-3.5 w-3.5" /> Add Follow-up
        </button>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-fit">
        {(['all', 'overdue', 'awaiting_approval', 'due_today', 'pending', 'completed'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              filter === st ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {titleCase(st)}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {isLoading ? (
          <div className="text-sm text-slate-500">Loading follow-ups...</div>
        ) : rows.length === 0 ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">No follow-ups in this view.</div>
        ) : (
          rows.map(({ followup: f, contactName, company, phoneE164, leadScore }) => (
            <div key={f.id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {contactName} <span className="font-normal text-slate-500">· {company || 'Individual'} · Score {leadScore}</span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">{phoneE164} · Due {formatShortDate(f.dueAt)} · Priority: {titleCase(f.priority)}</div>
                </div>
                <span className={`text-xs font-semibold ${
                  f.status === 'overdue' ? 'text-rose-600 dark:text-rose-400' : f.status === 'awaiting_approval' ? 'text-amber-700 dark:text-amber-400' : f.status === 'completed' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                }`}>
                  {titleCase(f.status)}
                </span>
              </div>
              <div className="text-sm text-slate-700 dark:text-slate-300">{f.reason}</div>
              {f.recommendedAction && (
                <div className="text-xs text-slate-500 dark:text-slate-400">Recommended action: {f.recommendedAction}</div>
              )}
              {f.aiDraftMessage && (
                <div className="rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-700 dark:text-slate-300">
                  <div className="font-medium mb-1 text-emerald-700 dark:text-emerald-400">AI Follow-up Draft</div>
                  {f.aiDraftMessage}
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {f.status !== 'completed' && (
                  <>
                    <button
                      type="button"
                      disabled={draftLoadingId === f.id}
                      onClick={() => handleGenerateDraft(f.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Bot className="h-3.5 w-3.5 text-emerald-600" />
                      <span>{draftLoadingId === f.id ? 'Drafting...' : f.aiDraftMessage ? 'Regenerate Draft' : 'Generate AI Draft'}</span>
                    </button>
                    {f.status === 'awaiting_approval' && (
                      <button type="button" onClick={() => handleStatus(f.id, 'approved')} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                        <Check className="h-3.5 w-3.5" /> Approve Draft
                      </button>
                    )}
                    <button type="button" onClick={() => handleStatus(f.id, 'snoozed')} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium">
                      <Clock className="h-3.5 w-3.5" /> Snooze
                    </button>
                    <button type="button" onClick={() => handleStatus(f.id, 'completed')} className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <Check className="h-3.5 w-3.5" /> Mark Complete
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">New Follow-up Reminder</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="h-4 w-4" /></button>
            </div>
            <select required value={form.contactId} onChange={(e) => setForm({ ...form, contactId: e.target.value })} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
              <option value="">Select contact...</option>
              {(contactsData?.contacts || []).map((c) => <option key={c.id} value={c.id}>{c.fullName} ({c.phoneE164})</option>)}
            </select>
            <textarea required rows={2} placeholder="Reason for follow-up" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-3 text-xs">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <input type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium">Cancel</button>
              <button type="submit" className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Save Reminder</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
