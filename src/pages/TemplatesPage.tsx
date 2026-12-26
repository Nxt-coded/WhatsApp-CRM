import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, RefreshCw, ShieldAlert } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useApp } from '../context/AppContext.tsx';
import { formatShortDate, titleCase } from '../lib/format.ts';
import type { MessageTemplate } from '../types/crm.ts';

export function TemplatesPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [syncing, setSyncing] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['templates', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/templates');
      if (!resp.ok) throw new Error('Unable to load WhatsApp templates');
      return (await resp.json()) as { templates: MessageTemplate[] };
    },
    enabled: Boolean(activeWorkspace?.tenantId),
  });

  const templates = data?.templates ?? [];
  const filtered = templates.filter((t) =>
    statusFilter === 'all' ? true : t.status === statusFilter,
  );
  const selected =
    filtered.find((t) => t.id === selectedId) || filtered[0] || null;

  const approvedCount = templates.filter((t) => t.status === 'APPROVED').length;
  const pendingCount = templates.filter((t) => t.status === 'PENDING').length;

  const handleSync = async () => {
    setSyncing(true);
    try {
      const resp = await authFetch('/api/v1/templates/sync', { method: 'POST' });
      const payload = (await resp.json()) as { message?: string; error?: string };
      if (!resp.ok) {
        toast(payload.error || 'Template sync failed', 'error');
        return;
      }
      toast(payload.message || 'Templates refreshed', 'success');
      await queryClient.invalidateQueries({ queryKey: ['templates', activeWorkspace?.tenantId] });
    } catch {
      toast('Network error while syncing templates', 'error');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Message Templates
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Meta WhatsApp Business templates. Only approved templates can launch campaigns or reopen conversations outside the 24-hour window.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSync}
          disabled={syncing}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing…' : 'Sync Templates'}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
          <span className="font-medium text-slate-900 tabular-nums dark:text-white">
            {templates.length} total
          </span>
          <span>·</span>
          <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
            {approvedCount} approved
          </span>
          <span>·</span>
          <span className="tabular-nums text-amber-700 dark:text-amber-400">
            {pendingCount} pending review
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {(['all', 'APPROVED', 'PENDING', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              {st === 'all' ? 'All' : titleCase(st.toLowerCase())}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Loading templates…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          Unable to load message templates right now.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((tpl) => {
                const isSelected = selected?.id === tpl.id;
                const statusColor =
                  tpl.status === 'APPROVED'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : tpl.status === 'PENDING'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-rose-700 dark:text-rose-400';

                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedId(tpl.id)}
                    className={`block w-full px-5 py-4 text-left transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/20'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate font-mono text-sm font-medium text-slate-900 dark:text-white">
                          {tpl.name}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                          <span>{titleCase(tpl.category.toLowerCase())}</span>
                          <span>·</span>
                          <span>{tpl.language}</span>
                          <span>·</span>
                          <span>Synced {formatShortDate(tpl.syncedAt)}</span>
                          {tpl.isDemo && (
                            <>
                              <span>·</span>
                              <span className="text-amber-700 dark:text-amber-400">Demo</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className={`text-xs font-semibold whitespace-nowrap shrink-0 ${statusColor}`}>
                        {titleCase(tpl.status.toLowerCase())}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">
                      {tpl.bodyText}
                    </p>
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No templates match the selected status filter.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            {selected ? (
              <div className="sticky top-6 space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <FileCheck2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Template Preview
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {selected.name}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      selected.status === 'APPROVED'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : selected.status === 'PENDING'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {selected.status}
                  </span>
                </div>

                {selected.status !== 'APPROVED' && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      This template is not approved by Meta yet and cannot be selected when launching campaigns or reopening expired 24-hour chats.
                    </span>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-[#efeae2] p-4 dark:border-slate-700 dark:bg-slate-950">
                  <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-white p-3.5 text-sm shadow-sm dark:bg-slate-800">
                    {selected.headerText && (
                      <div className="mb-1.5 font-semibold text-slate-900 dark:text-white">
                        {selected.headerText}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-slate-100">
                      {selected.bodyText}
                    </div>
                    {selected.footerText && (
                      <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        {selected.footerText}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Category</span>
                    <span className="font-medium text-slate-900 dark:text-white">
                      {titleCase(selected.category.toLowerCase())}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Language</span>
                    <span className="font-medium text-slate-900 dark:text-white">
                      {selected.language}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Variables</span>
                    <span className="font-mono text-slate-900 dark:text-white">
                      {selected.variables && selected.variables.length > 0
                        ? selected.variables.join(', ')
                        : 'None'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                Select a template to preview its WhatsApp message layout.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
