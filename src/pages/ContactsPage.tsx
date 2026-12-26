import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { Plus, Search, Upload, X, Ban, DollarSign, Download, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { WhatsAppSyncModal } from '../components/WhatsAppSyncModal.tsx';
import { authFetch } from '../lib/firebase.ts';
import {
  downloadCsvFile,
  formatConsentLabel,
  formatCurrency,
  formatShortDate,
  formatTimeAgo,
  leadTemperature,
  titleCase,
} from '../lib/format.ts';
import type { Campaign, Contact } from '../types/crm.ts';

export function ContactsPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [consentFilter, setConsentFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('id'));
  const [showCreate, setShowCreate] = useState(searchParams.get('new') === '1');
  const [showImport, setShowImport] = useState(false);
  const [showWaSync, setShowWaSync] = useState(false);

  // Create contact form state
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    company: '',
    city: 'Lagos',
    industry: '',
    source: 'manual',
    consentStatus: 'pending' as 'opted_in' | 'pending' | 'unknown' | 'opted_out',
    consentNotes: '',
  });

  // Import wizard state
  const [importStep, setImportStep] = useState<1 | 2 | 3>(1);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [colMap, setColMap] = useState({ fullName: '', phone: '', email: '', company: '', city: '', industry: '' });
  const [dupStrategy, setDupStrategy] = useState<'skip' | 'update'>('skip');
  const [defaultConsent, setDefaultConsent] = useState<'pending' | 'unknown' | 'opted_in'>('pending');
  const [consentBasis, setConsentBasis] = useState('');
  const [importResult, setImportResult] = useState<{ imported: number; updated: number; skippedDuplicates: number; invalid: Array<{ row: number; phone: string; reason: string }> } | null>(null);
  const [importing, setImporting] = useState(false);

  // Record conversion modal inside detail
  const [convAmount, setConvAmount] = useState('');
  const [convCampaignId, setConvCampaignId] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['contacts', activeWorkspace?.tenantId, q, statusFilter, consentFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (statusFilter !== 'all') params.set('leadStatus', statusFilter);
      if (consentFilter !== 'all') params.set('consentStatus', consentFilter);
      const r = await authFetch(`/api/v1/contacts?${params.toString()}`);
      if (!r.ok) throw new Error('Failed to load contacts');
      return (await r.json()) as { contacts: Contact[] };
    },
    enabled: Boolean(activeWorkspace),
  });

  const { data: detail } = useQuery({
    queryKey: ['contact-detail', activeWorkspace?.tenantId, selectedId],
    queryFn: async () => {
      const r = await authFetch(`/api/v1/contacts/${selectedId}`);
      if (!r.ok) throw new Error('Failed to load contact');
      return (await r.json()) as {
        contact: Contact;
        consentHistory: Array<{ id: string; status: string; source: string; notes: string; recordedAt: string }>;
        scoreHistory: Array<{ id: string; delta: number; reason: string; createdAt: string }>;
        messages: Array<{ id: string; direction: string; content: string; status: string; isSimulated: boolean; createdAt: string }>;
        campaignHistory: Array<{ campaignName: string; recipient: { status: string; sentAt: string | null } }>;
        followups: Array<{ id: string; reason: string; status: string; dueAt: string }>;
      };
    },
    enabled: Boolean(activeWorkspace && selectedId),
  });

  const { data: campList } = useQuery({
    queryKey: ['campaigns-lite', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/campaigns');
      if (!r.ok) return { campaigns: [] };
      return (await r.json()) as { campaigns: Campaign[] };
    },
    enabled: Boolean(activeWorkspace && selectedId),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await authFetch('/api/v1/contacts', { method: 'POST', body: JSON.stringify(form) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not create contact');
      toast('Contact added to CRM', 'success');
      setShowCreate(false);
      setForm({ fullName: '', phone: '', email: '', company: '', city: 'Lagos', industry: '', source: 'manual', consentStatus: 'pending', consentNotes: '' });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save contact', 'error');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (rows.length === 0) {
        toast('The uploaded file contains no data rows.', 'error');
        return;
      }
      const headers = Object.keys(rows[0]);
      setRawHeaders(headers);
      setRawRows(rows.slice(0, 1500));
      const guess = (candidates: string[]) => headers.find((h) => candidates.some((c) => h.toLowerCase().includes(c))) || '';
      setColMap({
        fullName: guess(['full name', 'name', 'contact']),
        phone: guess(['phone', 'whatsapp', 'mobile', 'tel', 'number']),
        email: guess(['email', 'e-mail']),
        company: guess(['company', 'business', 'org']),
        city: guess(['city', 'location', 'state']),
        industry: guess(['industry', 'sector']),
      });
      setImportStep(2);
    } catch {
      toast('Could not parse spreadsheet. Upload a valid CSV or Excel (.xlsx) file.', 'error');
    }
  };

  const handleRunImport = async () => {
    if (!colMap.fullName || !colMap.phone) {
      toast('Please map both Full Name and Phone Number columns.', 'error');
      return;
    }
    setImporting(true);
    try {
      const payloadRows = rawRows.map((r) => ({
        fullName: String(r[colMap.fullName] || '').trim(),
        phone: String(r[colMap.phone] || '').trim(),
        email: colMap.email ? String(r[colMap.email] || '').trim() : null,
        company: colMap.company ? String(r[colMap.company] || '').trim() : null,
        city: colMap.city ? String(r[colMap.city] || '').trim() : null,
        industry: colMap.industry ? String(r[colMap.industry] || '').trim() : null,
        source: 'Spreadsheet Import',
      })).filter((r) => r.fullName && r.phone);

      const resp = await authFetch('/api/v1/contacts/import', {
        method: 'POST',
        body: JSON.stringify({
          rows: payloadRows,
          duplicateStrategy: dupStrategy,
          defaultConsentStatus: defaultConsent,
          consentBasisNote: consentBasis || 'Uploaded via Contact Import Wizard',
        }),
      });
      const result = await resp.json();
      if (!resp.ok) throw new Error(result.error || 'Import failed');
      setImportResult(result);
      setImportStep(3);
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast(`Imported ${result.imported} contacts`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to import contacts', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleOptOut = async (contactId: string) => {
    try {
      const r = await authFetch(`/api/v1/contacts/${contactId}/opt-out`, {
        method: 'POST',
        body: JSON.stringify({ notes: 'Manual unsubscribe by team member' }),
      });
      if (!r.ok) throw new Error('Opt-out failed');
      toast('Contact opted out. Pending campaign messages cancelled.', 'success');
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['contact-detail', activeWorkspace?.tenantId, contactId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error opting out', 'error');
    }
  };

  const handleRecordConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !convAmount) return;
    try {
      const r = await authFetch(`/api/v1/contacts/${selectedId}/conversions`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(convAmount),
          campaignId: convCampaignId || null,
        }),
      });
      if (!r.ok) throw new Error('Could not record conversion');
      toast('Conversion recorded & attributed!', 'success');
      setConvAmount('');
      setConvCampaignId('');
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['contact-detail', activeWorkspace?.tenantId, selectedId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save conversion', 'error');
    }
  };

  const contacts = data?.contacts || [];

  const exportCsv = () => {
    downloadCsvFile(
      'contacts-export.csv',
      ['Full Name', 'Phone E.164', 'Email', 'Company', 'City', 'Lead Status', 'Lead Score', 'Consent'],
      contacts.map((c) => [c.fullName, c.phoneE164, c.email, c.company, c.city, c.leadStatus, c.leadScore, c.consentStatus]),
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Contacts</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {contacts.length} records shown · Consent verified before marketing dispatch
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowWaSync(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Sync WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportStep(1);
              setImportResult(null);
              setShowImport(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import CSV / Excel</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Contact</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, phone, company, or email..."
            className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-1.5 text-sm outline-none focus:border-emerald-600"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-medium"
        >
          <option value="all">All lead stages</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="engaged">Engaged</option>
          <option value="qualified">Qualified</option>
          <option value="proposal">Proposal</option>
          <option value="converted">Converted</option>
          <option value="unsubscribed">Unsubscribed</option>
        </select>
        <select
          value={consentFilter}
          onChange={(e) => setConsentFilter(e.target.value)}
          className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-medium"
        >
          <option value="all">All consent states</option>
          <option value="opted_in">Opted in</option>
          <option value="pending">Pending verification</option>
          <option value="unknown">Not recorded</option>
          <option value="opted_out">Opted out</option>
        </select>
      </div>

      {/* Contacts Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4">Contact</th>
              <th className="py-3 px-4">WhatsApp Number</th>
              <th className="py-3 px-4">Location</th>
              <th className="py-3 px-4">Stage</th>
              <th className="py-3 px-4 text-right">Score</th>
              <th className="py-3 px-4">Consent</th>
              <th className="py-3 px-4">Last Interaction</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-sm text-slate-500">Loading contacts...</td>
              </tr>
            ) : contacts.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                  No contacts match your filters. Add a contact or import a CSV/Excel spreadsheet to get started.
                </td>
              </tr>
            ) : (
              contacts.map((c) => {
                const temp = leadTemperature(c.leadScore);
                return (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id);
                      setSearchParams({ id: c.id });
                    }}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{c.fullName}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {c.company || 'Individual'}
                        {c.tags && c.tags.length > 0 ? ` · ${c.tags.map((t) => t.name).join(', ')}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {c.phoneE164}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{c.city || '—'}</td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {titleCase(c.leadStatus)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{c.leadScore}</span>
                      <span className={`ml-1.5 ${temp.colorClass}`}>· {temp.label}</span>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          c.consentStatus === 'opted_in'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : c.consentStatus === 'opted_out'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {formatConsentLabel(c.consentStatus)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatTimeAgo(c.lastInteractionAt)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Contact Detail Drawer */}
      {selectedId && detail?.contact && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={() => { setSelectedId(null); setSearchParams({}); }}>
          <div className="w-full max-w-xl h-full overflow-y-auto bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-6 space-y-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{detail.contact.fullName}</h2>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {detail.contact.phoneE164} · {detail.contact.company || 'Individual'} · {detail.contact.city || 'Location unset'}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Stage: {titleCase(detail.contact.leadStatus)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums font-medium">Score: {detail.contact.leadScore} ({leadTemperature(detail.contact.leadScore).label})</span>
                  <span aria-hidden="true">·</span>
                  <span className={detail.contact.consentStatus === 'opted_in' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : detail.contact.consentStatus === 'opted_out' ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-amber-600'}>
                    {formatConsentLabel(detail.contact.consentStatus)}
                  </span>
                </div>
              </div>
              <button type="button" onClick={() => { setSelectedId(null); setSearchParams({}); }} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick Compliance Action */}
            {detail.contact.consentStatus !== 'opted_out' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOptOut(detail.contact.id)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Record Opt-Out & Suppress</span>
                </button>
              </div>
            )}

            {/* Record Attributed Conversion */}
            <form onSubmit={handleRecordConversion} className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
                <span>Record Conversion & Revenue Attribution</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  min="1"
                  required
                  value={convAmount}
                  onChange={(e) => setConvAmount(e.target.value)}
                  placeholder={`Amount (${activeWorkspace?.currency || 'NGN'})`}
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs tabular-nums"
                />
                <select
                  value={convCampaignId}
                  onChange={(e) => setConvCampaignId(e.target.value)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
                >
                  <option value="">No source campaign</option>
                  {(campList?.campaigns || []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button type="submit" className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                  Save Conversion
                </button>
              </div>
              <p className="text-[11px] text-slate-500">Revenue is only attributed to a campaign when explicitly linked here.</p>
            </form>

            {/* Score History */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Explainable lead score history</h3>
              {detail.scoreHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No score adjustments logged yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {detail.scoreHistory.slice(0, 6).map((s) => (
                    <div key={s.id} className="flex items-center justify-between text-xs py-1">
                      <span className="text-slate-600 dark:text-slate-300">{s.reason}</span>
                      <span className={`font-mono font-semibold tabular-nums ${s.delta >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {s.delta >= 0 ? `+${s.delta}` : s.delta}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Consent History */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Consent audit trail</h3>
              <div className="space-y-2">
                {detail.consentHistory.map((cr) => (
                  <div key={cr.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2">
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {formatConsentLabel(cr.status)} · {titleCase(cr.source)}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">{cr.notes} · {formatShortDate(cr.recordedAt)}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Communication Timeline */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Recent WhatsApp timeline</h3>
              {detail.messages.length === 0 ? (
                <p className="text-xs text-slate-500">No messages recorded with this contact.</p>
              ) : (
                <div className="space-y-2">
                  {detail.messages.slice(0, 8).map((m) => (
                    <div key={m.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2">
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                        <span className="font-medium">{m.direction === 'inbound' ? 'Customer' : 'Team'}{m.isSimulated ? ' (Demo)' : ''}</span>
                        <span>{formatTimeAgo(m.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-slate-700 dark:text-slate-300">{m.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Contact Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Add Contact</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <input required placeholder="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <input required placeholder="Phone (e.g. 0803... or +234...)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs" />
              <input placeholder="Email (optional)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <input placeholder="Company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
              <select value={form.consentStatus} onChange={(e) => setForm({ ...form, consentStatus: e.target.value as 'opted_in' | 'pending' | 'unknown' | 'opted_out' })} className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
                <option value="pending">Consent: Pending verification</option>
                <option value="unknown">Consent: Not recorded</option>
                <option value="opted_in">Consent: Explicitly opted in</option>
                <option value="opted_out">Consent: Opted out</option>
              </select>
              <input placeholder="Consent basis / notes" value={form.consentNotes} onChange={(e) => setForm({ ...form, consentNotes: e.target.value })} className="sm:col-span-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">Cancel</button>
              <button type="submit" className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">Save Contact</button>
            </div>
          </form>
        </div>
      )}

      {/* CSV / Excel Import Wizard */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setShowImport(false)}>
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold">Import Contacts Wizard</h3>
                <p className="text-xs text-slate-500">Step {importStep} of 3 · CSV & Excel (.xlsx)</p>
              </div>
              <button type="button" onClick={() => setShowImport(false)}><X className="h-4 w-4" /></button>
            </div>

            {importStep === 1 && (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Upload a spreadsheet with customer names and phone numbers. Uploading a contact list never grants automatic marketing consent.
                </p>
                <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 py-10 cursor-pointer hover:border-emerald-500">
                  <Upload className="h-6 w-6 text-slate-400 mb-2" />
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Select CSV or Excel file</span>
                  <span className="text-xs text-slate-500 mt-1">Normalized to E.164 ({activeWorkspace?.currency === 'NGN' ? '+234 default' : 'default code'})</span>
                  <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleFileUpload} />
                </label>
              </div>
            )}

            {importStep === 2 && (
              <div className="space-y-4">
                <div className="text-xs text-slate-500">Detected {rawRows.length} rows and {rawHeaders.length} columns. Map fields below:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {(['fullName', 'phone', 'email', 'company', 'city', 'industry'] as const).map((field) => (
                    <div key={field}>
                      <label className="block font-medium mb-1">{titleCase(field)}{field === 'fullName' || field === 'phone' ? ' *' : ''}</label>
                      <select
                        value={colMap[field]}
                        onChange={(e) => setColMap({ ...colMap, [field]: e.target.value })}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                      >
                        <option value="">— Skip column —</option>
                        {rawHeaders.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div>
                    <label className="block font-medium mb-1">Duplicate handling</label>
                    <select value={dupStrategy} onChange={(e) => setDupStrategy(e.target.value as 'skip' | 'update')} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
                      <option value="skip">Skip existing phone numbers</option>
                      <option value="update">Update existing contact details</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Default consent status</label>
                    <select value={defaultConsent} onChange={(e) => setDefaultConsent(e.target.value as 'pending' | 'unknown' | 'opted_in')} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
                      <option value="pending">Pending verification (Recommended)</option>
                      <option value="unknown">Not recorded</option>
                      <option value="opted_in">Verified WhatsApp Opt-In (requires proof)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Consent basis note (for NDPA audit trail)</label>
                    <input value={consentBasis} onChange={(e) => setConsentBasis(e.target.value)} placeholder="e.g. Lagos trade fair paper sign-up sheets collected Oct 2026" className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2" />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setImportStep(1)} className="rounded-md border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium">Back</button>
                  <button type="button" disabled={importing} onClick={handleRunImport} className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                    {importing ? 'Importing...' : `Import ${rawRows.length} Rows`}
                  </button>
                </div>
              </div>
            )}

            {importStep === 3 && importResult && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <div className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{importResult.imported}</div>
                    <div className="text-xs text-slate-500">Imported</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <div className="text-xl font-bold tabular-nums">{importResult.updated}</div>
                    <div className="text-xs text-slate-500">Updated</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <div className="text-xl font-bold tabular-nums">{importResult.skippedDuplicates}</div>
                    <div className="text-xs text-slate-500">Duplicates skipped</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <div className="text-xl font-bold tabular-nums text-rose-600">{importResult.invalid.length}</div>
                    <div className="text-xs text-slate-500">Invalid</div>
                  </div>
                </div>
                {importResult.invalid.length > 0 && (
                  <div className="text-xs text-rose-600 dark:text-rose-400 max-h-32 overflow-y-auto space-y-1">
                    {importResult.invalid.map((inv) => (
                      <div key={inv.row}>Row {inv.row}: "{inv.phone}" — {inv.reason}</div>
                    ))}
                  </div>
                )}
                <div className="flex justify-end">
                  <button type="button" onClick={() => setShowImport(false)} className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Done</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <WhatsAppSyncModal open={showWaSync} onClose={() => setShowWaSync(false)} />
    </div>
  );
}
