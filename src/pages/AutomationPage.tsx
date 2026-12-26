import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatTimeAgo, titleCase } from '../lib/format.ts';

interface WorkflowData {
  workflows: Array<{
    id: string;
    name: string;
    description: string | null;
    status: string;
    triggerType: string;
    steps: Array<{ id: string; type: string; label: string }>;
    exitConditions: string[];
    executionCount: number;
  }>;
  executions: Array<{
    execution: { id: string; status: string; currentStepIndex: number; startedAt: string; completedAt: string | null };
    workflowName: string;
    contactName: string;
  }>;
}

export function AutomationPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['automation', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/automation');
      if (!r.ok) throw new Error('Failed to load workflows');
      return (await r.json()) as WorkflowData;
    },
    enabled: Boolean(activeWorkspace),
  });

  const handleToggle = async (id: string, current: string) => {
    const next = current === 'active' ? 'paused' : 'active';
    const r = await authFetch(`/api/v1/automation/${id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
    if (r.ok) {
      toast(`Workflow ${next}`, 'success');
      queryClient.invalidateQueries({ queryKey: ['automation'] });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Automation</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Rule-based lead workflows with mandatory human approval steps and automatic opt-out exit rules
        </p>
      </div>

      <div className="space-y-4">
        {isLoading ? (
          <div className="text-sm text-slate-500">Loading workflows...</div>
        ) : (
          (data?.workflows || []).map((wf) => (
            <div key={wf.id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">{wf.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{wf.description}</p>
                  <div className="mt-1 text-xs text-slate-500">
                    Trigger: {titleCase(wf.triggerType)} · Exit on: {wf.exitConditions.map(titleCase).join(', ')} · {wf.executionCount} runs
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-semibold ${wf.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}>
                    {titleCase(wf.status)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggle(wf.id, wf.status)}
                    className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {wf.status === 'active' ? 'Pause' : 'Activate'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {wf.steps.map((s, idx) => (
                  <React.Fragment key={s.id}>
                    <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs">
                      <div className="text-[10px] font-mono text-slate-400">{titleCase(s.type)}</div>
                      <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">{s.label}</div>
                    </div>
                    {idx < wf.steps.length - 1 && <span className="text-slate-400 text-xs">→</span>}
                  </React.Fragment>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Execution History */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold">Recent workflow executions</h3>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2.5 px-4">Workflow</th>
              <th className="py-2.5 px-4">Contact</th>
              <th className="py-2.5 px-4">Step</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4">Started</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.executions || []).map((ex) => (
              <tr key={ex.execution.id}>
                <td className="py-2.5 px-4 font-medium">{ex.workflowName}</td>
                <td className="py-2.5 px-4">{ex.contactName}</td>
                <td className="py-2.5 px-4 tabular-nums">Step {ex.execution.currentStepIndex + 1}</td>
                <td className={`py-2.5 px-4 font-medium ${ex.execution.status === 'stopped_opt_out' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {titleCase(ex.execution.status)}
                </td>
                <td className="py-2.5 px-4 text-slate-500">{formatTimeAgo(ex.execution.startedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
