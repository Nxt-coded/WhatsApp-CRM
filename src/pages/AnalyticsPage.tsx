import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatCurrency, titleCase } from '../lib/format.ts';

interface AnalyticsPayload {
  campaignAnalytics: Array<{
    id: string;
    name: string;
    status: string;
    totalAudience: number;
    eligible: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    replies: number;
    conversions: number;
    revenueAttributed: number;
    deliveryRate: number | null;
    readRate: number | null;
    replyRate: number | null;
    conversionRate: number | null;
  }>;
  contactSources: Array<{ source: string; count: number }>;
  leadStages: Array<{ stage: string; count: number }>;
  teamAnalytics: Array<{
    id: string;
    name: string;
    title: string;
    contactsManaged: number;
    conversationsHandled: number;
    followupsCompleted: number;
    qualifiedLeads: number;
    revenueAttributed: number;
  }>;
  totalAttributedRevenue: number;
  totalConversions: number;
}

export function AnalyticsPage() {
  const { activeWorkspace, theme } = useApp();
  const currency = activeWorkspace?.currency || 'NGN';
  const axisColor = theme === 'dark' ? '#94a3b8' : '#64748b';
  const gridColor = theme === 'dark' ? '#1e293b' : '#e2e8f0';

  const { data, isLoading } = useQuery({
    queryKey: ['analytics', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/analytics');
      if (!r.ok) throw new Error('Failed to load analytics');
      return (await r.json()) as AnalyticsPayload;
    },
    enabled: Boolean(activeWorkspace),
  });

  if (isLoading || !data) {
    return <div className="text-sm text-slate-500">Loading analytics...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Analytics & Revenue Attribution</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Delivery = Delivered ÷ Sent · Read = Read ÷ Delivered (when receipt provided) · Reply = Replies ÷ Delivered · Conversion = Converted ÷ Eligible
          </p>
        </div>
        <div className="text-right">
          <div className="text-xs text-slate-500">Total Attributed Revenue</div>
          <div className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatCurrency(data.totalAttributedRevenue, currency)}
          </div>
          <div className="text-xs text-slate-500">{data.totalConversions} recorded conversions</div>
        </div>
      </div>

      {/* Campaign Analytics Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold">Campaign performance</h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-3 px-4">Campaign</th>
              <th className="py-3 px-3 text-right">Eligible</th>
              <th className="py-3 px-3 text-right">Sent</th>
              <th className="py-3 px-3 text-right">Delivery %</th>
              <th className="py-3 px-3 text-right">Read %</th>
              <th className="py-3 px-3 text-right">Reply %</th>
              <th className="py-3 px-3 text-right">Conversions</th>
              <th className="py-3 px-4 text-right">Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.campaignAnalytics.map((c) => (
              <tr key={c.id}>
                <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{c.name}</td>
                <td className="py-3 px-3 text-right tabular-nums">{c.eligible}</td>
                <td className="py-3 px-3 text-right tabular-nums">{c.sent}</td>
                <td className="py-3 px-3 text-right tabular-nums">{c.deliveryRate !== null ? `${c.deliveryRate}%` : '—'}</td>
                <td className="py-3 px-3 text-right tabular-nums">{c.readRate !== null ? `${c.readRate}%` : 'Unavailable'}</td>
                <td className="py-3 px-3 text-right tabular-nums">{c.replyRate !== null ? `${c.replyRate}%` : '—'}</td>
                <td className="py-3 px-3 text-right tabular-nums">{c.conversions}</td>
                <td className="py-3 px-4 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(c.revenueAttributed, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Contact Sources & Lead Stages Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold mb-3">Contacts by source</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.contactSources}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="source" tick={{ fontSize: 10, fill: axisColor }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: axisColor }} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#0f172a' : '#fff', borderColor: gridColor, fontSize: 12 }} />
                <Bar dataKey="count" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold mb-3">Lead stage distribution</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.leadStages.map((s) => ({ ...s, stage: titleCase(s.stage) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="stage" tick={{ fontSize: 10, fill: axisColor }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: axisColor }} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#0f172a' : '#fff', borderColor: gridColor, fontSize: 12 }} />
                <Bar dataKey="count" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Team Performance */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold">Team outcomes (focusing on qualified leads & revenue, not message volume alone)</h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-3 px-4">Team Member</th>
              <th className="py-3 px-4 text-right">Contacts Managed</th>
              <th className="py-3 px-4 text-right">Conversations</th>
              <th className="py-3 px-4 text-right">Follow-ups Completed</th>
              <th className="py-3 px-4 text-right">Qualified Leads</th>
              <th className="py-3 px-4 text-right">Attributed Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.teamAnalytics.map((m) => (
              <tr key={m.id}>
                <td className="py-3 px-4">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{m.name}</div>
                  <div className="text-slate-500">{m.title}</div>
                </td>
                <td className="py-3 px-4 text-right tabular-nums">{m.contactsManaged}</td>
                <td className="py-3 px-4 text-right tabular-nums">{m.conversationsHandled}</td>
                <td className="py-3 px-4 text-right tabular-nums">{m.followupsCompleted}</td>
                <td className="py-3 px-4 text-right tabular-nums font-medium">{m.qualifiedLeads}</td>
                <td className="py-3 px-4 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(m.revenueAttributed, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
