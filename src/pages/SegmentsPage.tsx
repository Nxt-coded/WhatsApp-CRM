import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import type { Segment } from '../types/crm.ts';

export function SegmentsPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('');
  const [minScore, setMinScore] = useState('0');
  const [leadStatus, setLeadStatus] = useState('');
  const [onlyOptedIn, setOnlyOptedIn] = useState(true);

  const { data, isLoading } = useQuery({
    queryKey: ['segments', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/segments');
      if (!r.ok) throw new Error('Failed to load segments');
      return (await r.json()) as { segments: Segment[] };
    },
    enabled: Boolean(activeWorkspace),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const filters: Record<string, unknown> = {};
      if (city.trim()) filters.cities = city.split(',').map((s) => s.trim()).filter(Boolean);
      if (Number(minScore) > 0) filters.minScore = Number(minScore);
      if (leadStatus) filters.leadStatuses = [leadStatus];
      if (onlyOptedIn) filters.consentStatuses = ['opted_in'];

      const r = await authFetch('/api/v1/segments', {
        method: 'POST',
        body: JSON.stringify({ name, description, filters }),
      });
      if (!r.ok) throw new Error('Could not save segment');
      toast('Segment saved for campaign targeting', 'success');
      setShowCreate(false);
      setName('');
      setDescription('');
      setCity('');
      setMinScore('0');
      setLeadStatus('');
      queryClient.invalidateQueries({ queryKey: ['segments'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save segment', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Segments</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Dynamic audiences reused across approved WhatsApp campaigns</p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Create Segment</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {isLoading ? (
          <div className="text-sm text-slate-500">Loading segments...</div>
        ) : (data?.segments || []).length === 0 ? (
          <div className="text-sm text-slate-500">No saved segments yet.</div>
        ) : (
          (data?.segments || []).map((seg) => (
            <div key={seg.id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{seg.name}</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{seg.description || 'Dynamic audience filter'}</p>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Matched contacts</span>
                  <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{seg.matchCount}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Eligible (opted in)</span>
                  <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{seg.eligibleCount}</span>
                </div>
              </div>
              <div className="mt-4 text-[11px] text-slate-500 dark:text-slate-400">
                {seg.filters.cities?.length ? `Cities: ${seg.filters.cities.join(', ')} · ` : ''}
                {seg.filters.minScore ? `Score ≥ ${seg.filters.minScore} · ` : ''}
                {seg.filters.leadStatuses?.length ? `Stage: ${seg.filters.leadStatuses.join(', ')} · ` : ''}
                {seg.filters.consentStatuses?.includes('opted_in') ? 'Opted-in only' : 'All consent states'}
              </div>
            </div>
          ))
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">New Dynamic Segment</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="h-4 w-4" /></button>
            </div>
            <input required placeholder="Segment name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <input placeholder="Cities (comma-separated, e.g. Lekki, Abuja)" value={city} onChange={(e) => setCity(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Lead stage</label>
                <select value={leadStatus} onChange={(e) => setLeadStatus(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2">
                  <option value="">Any stage</option>
                  <option value="new">New</option>
                  <option value="engaged">Engaged</option>
                  <option value="qualified">Qualified</option>
                  <option value="proposal">Proposal</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Minimum lead score</label>
                <input type="number" min="0" value={minScore} onChange={(e) => setMinScore(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={onlyOptedIn} onChange={(e) => setOnlyOptedIn(e.target.checked)} />
              <span>Restrict to opted-in contacts (recommended for marketing)</span>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">Cancel</button>
              <button type="submit" className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Save Segment</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
