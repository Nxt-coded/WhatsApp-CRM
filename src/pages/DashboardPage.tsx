import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatCurrency } from '../lib/format.ts';

interface DashboardData {
  kpis: {
    totalContacts: number;
    newLeadsPeriod: number;
    optedInContacts: number;
    optedOutContacts: number;
    messagesSent: number;
    messagesDelivered: number;
    messagesRead: number;
    messagesFailed: number;
    customerReplies: number;
    qualifiedLeads: number;
    convertedCustomers: number;
    attributedRevenue: number;
    deliveryRate: number | null;
    readRate: number | null;
    replyRate: number | null;
  };
  trendSeries: Array<{ label: string; sent: number; delivered: number; read: number; replies: number; leads: number }>;
  funnel: Array<{ stage: string; count: number }>;
  campaignComparison: Array<{ id: string; name: string; status: string; sent: number; delivered: number; read: number; replied: number }>;
  attentionItems: Array<{ id: string; label: string; count: number; severity: string; href: string }>;
  isDemo: boolean;
}

export function DashboardPage() {
  const { activeWorkspace, theme, toast } = useApp();
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [briefing, setBriefing] = useState<{ briefing: string; topPriorities: string[] } | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', activeWorkspace?.tenantId, days],
    queryFn: async () => {
      const r = await authFetch(`/api/v1/dashboard?days=${days}`);
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to load dashboard');
      }
      return (await r.json()) as DashboardData;
    },
    enabled: Boolean(activeWorkspace),
  });

  const handleGenerateBriefing = async () => {
    setBriefingLoading(true);
    try {
      const r = await authFetch('/api/v1/ai/daily-briefing', { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not generate briefing');
      setBriefing({ briefing: d.briefing, topPriorities: d.topPriorities || [] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to generate AI briefing', 'error');
    } finally {
      setBriefingLoading(false);
    }
  };

  const chartAxisColor = theme === 'dark' ? '#94a3b8' : '#64748b';
  const chartGridColor = theme === 'dark' ? '#1e293b' : '#e2e8f0';

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-6 text-sm text-rose-700 dark:text-rose-300">
        {error instanceof Error ? error.message : 'Unable to load dashboard metrics.'}
      </div>
    );
  }

  const k = data.kpis;
  const currency = activeWorkspace?.currency || 'NGN';

  const kpiCards = [
    { label: 'Total contacts', value: k.totalContacts.toLocaleString(), meta: `${k.optedInContacts} opted in · ${k.optedOutContacts} opted out` },
    { label: `New leads (${days}d)`, value: k.newLeadsPeriod.toLocaleString(), meta: 'Added in selected window' },
    { label: 'Messages sent', value: k.messagesSent.toLocaleString(), meta: `${k.messagesFailed} failed` },
    { label: 'Messages delivered', value: k.messagesDelivered.toLocaleString(), meta: k.deliveryRate !== null ? `${k.deliveryRate}% delivery rate` : 'No dispatches yet' },
    { label: 'Messages read', value: k.messagesRead.toLocaleString(), meta: k.readRate !== null ? `${k.readRate}% where receipt available` : 'Receipt data pending' },
    { label: 'Customer replies', value: k.customerReplies.toLocaleString(), meta: k.replyRate !== null ? `${k.replyRate}% of delivered` : 'No replies yet' },
    { label: 'Qualified leads', value: k.qualifiedLeads.toLocaleString(), meta: `${k.convertedCustomers} converted` },
    { label: 'Attributed revenue', value: formatCurrency(k.attributedRevenue, currency), meta: 'Recorded campaign conversions' },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Date Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Dashboard</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Marketing overview for {activeWorkspace?.tenantName}
            {data.isDemo ? ' · Demo Dataset' : ''}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                days === d
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Last {d} days
            </button>
          ))}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div key={card.label} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</div>
            <div className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {card.value}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{card.meta}</div>
          </div>
        ))}
      </div>

      {/* Action Centre + AI Daily Briefing */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Needs your attention</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Live workspace counts</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.attentionItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.href)}
                className="w-full flex items-center justify-between py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded px-2 -mx-2 transition-colors"
              >
                <span className="text-sm text-slate-700 dark:text-slate-300">{item.label}</span>
                <span className="flex items-center gap-2">
                  <span
                    className={`text-sm font-semibold tabular-nums ${
                      item.count === 0
                        ? 'text-slate-400 dark:text-slate-500'
                        : item.severity === 'crimson'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {item.count}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Your marketing briefing</h2>
              <button
                type="button"
                disabled={briefingLoading}
                onClick={handleGenerateBriefing}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
                <span>{briefing ? 'Refresh Briefing' : 'Generate Briefing'}</span>
              </button>
            </div>
            {briefing ? (
              <div className="space-y-3">
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{briefing.briefing}</p>
                {briefing.topPriorities.length > 0 && (
                  <ul className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {briefing.topPriorities.map((p, idx) => (
                      <li key={idx} className="text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-mono text-emerald-700 dark:text-emerald-400 mr-2">0{idx + 1}.</span>
                        {p}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Click <strong>Generate Briefing</strong> to summarize your actual CRM contacts, overdue follow-ups, unanswered WhatsApp conversations, and pending campaign approvals using Gemini AI. No invented metrics.
              </p>
            )}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Grounded in live PostgreSQL records</span>
            <button type="button" onClick={() => navigate('/ai-assistant')} className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
              Open AI Assistant
            </button>
          </div>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Message delivery & engagement trends</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Sent · Delivered · Read (receipt confirmed) · Replies</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.trendSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartAxisColor }} />
                <YAxis tick={{ fontSize: 11, fill: chartAxisColor }} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#0f172a' : '#fff', borderColor: chartGridColor, fontSize: 12 }} />
                <Area type="monotone" dataKey="sent" stroke="#64748b" fill="#64748b" fillOpacity={0.12} name="Sent" />
                <Area type="monotone" dataKey="delivered" stroke="#059669" fill="#059669" fillOpacity={0.18} name="Delivered" />
                <Area type="monotone" dataKey="read" stroke="#0284c7" fill="#0284c7" fillOpacity={0.12} name="Read" />
                <Area type="monotone" dataKey="replies" stroke="#d97706" fill="#d97706" fillOpacity={0.15} name="Replies" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Lead conversion funnel</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Active contacts progressing to revenue</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.funnel} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                <XAxis type="number" tick={{ fontSize: 11, fill: chartAxisColor }} allowDecimals={false} />
                <YAxis type="category" dataKey="stage" width={115} tick={{ fontSize: 11, fill: chartAxisColor }} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#0f172a' : '#fff', borderColor: chartGridColor, fontSize: 12 }} />
                <Bar dataKey="count" fill="#059669" radius={[0, 4, 4, 0]} name="Contacts" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Campaign performance comparison</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Delivered vs Read vs Replied counts per campaign</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.campaignComparison}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: chartAxisColor }} />
                <YAxis tick={{ fontSize: 11, fill: chartAxisColor }} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#0f172a' : '#fff', borderColor: chartGridColor, fontSize: 12 }} />
                <Bar dataKey="delivered" fill="#059669" name="Delivered" />
                <Bar dataKey="read" fill="#0284c7" name="Read" />
                <Bar dataKey="replied" fill="#d97706" name="Replied" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Lead acquisition trend</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">New contacts added over the past {days} days</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.trendSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartAxisColor }} />
                <YAxis tick={{ fontSize: 11, fill: chartAxisColor }} allowDecimals={false} />
                <Tooltip contentStyle={{ backgroundColor: theme === 'dark' ? '#0f172a' : '#fff', borderColor: chartGridColor, fontSize: 12 }} />
                <Bar dataKey="leads" fill="#0f766e" radius={[4, 4, 0, 0]} name="New Leads" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
