import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe,
  Loader2,
  Phone,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { hasWorkspacePermission, useApp } from '../context/AppContext.tsx';

interface DiscoveredProspectRow {
  companyName: string;
  category: string;
  city: string;
  website: string | null;
  publicPhone: string | null;
  phoneE164: string | null;
  email: string | null;
  summary: string;
  fitReason: string;
  suggestedOptInAngle: string;
  sourceUrl: string | null;
  alreadyInCrm: boolean;
}

interface SearchSource {
  url: string;
  title?: string;
}

interface DiscoveryResponse {
  prospects: DiscoveredProspectRow[];
  sources: SearchSource[];
  summaryNote: string;
  model: string;
  searchedAt: string;
}

export function LeadFinderPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();

  const defaultLocation =
    activeWorkspace?.country === 'Nigeria' || activeWorkspace?.currency === 'NGN'
      ? 'Lagos, Nigeria'
      : activeWorkspace?.country || 'Lagos, Nigeria';

  const [industry, setIndustry] = useState('');
  const [location, setLocation] = useState(defaultLocation);
  const [targetProfile, setTargetProfile] = useState('');
  const [count, setCount] = useState(8);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<DiscoveryResponse | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [addedSummary, setAddedSummary] = useState<{
    added: number;
    skippedDuplicates: number;
    skippedNoPhone: number;
  } | null>(null);

  const canWrite = hasWorkspacePermission(activeWorkspace?.permissions, 'contacts:write');

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!industry.trim() || !location.trim()) {
      toast('Enter both an industry and a target location.', 'error');
      return;
    }
    setSearching(true);
    setSearchError(null);
    setAddedSummary(null);
    setSelected(new Set());
    try {
      const resp = await authFetch('/api/v1/ai/discover-leads', {
        method: 'POST',
        body: JSON.stringify({
          industry: industry.trim(),
          location: location.trim(),
          targetProfile: targetProfile.trim() || undefined,
          count,
        }),
      });
      const data = (await resp.json()) as DiscoveryResponse & { error?: string };
      if (!resp.ok) {
        setSearchError(data.error || 'Unable to discover prospects right now.');
        return;
      }
      setResults(data);
      const preselect = new Set<number>();
      data.prospects.forEach((p, idx) => {
        if (p.phoneE164 && !p.alreadyInCrm) {
          preselect.add(idx);
        }
      });
      setSelected(preselect);
    } catch {
      setSearchError('Network error while searching public business listings.');
    } finally {
      setSearching(false);
    }
  };

  const toggleIndex = (idx: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectAllEligible = () => {
    if (!results) return;
    const next = new Set<number>();
    results.prospects.forEach((p, idx) => {
      if (p.phoneE164 && !p.alreadyInCrm) next.add(idx);
    });
    setSelected(next);
  };

  const handleAddSelected = async () => {
    if (!results || selected.size === 0) return;
    const chosen = Array.from(selected)
      .map((idx) => results.prospects[idx])
      .filter((p): p is DiscoveredProspectRow => Boolean(p && p.phoneE164 && !p.alreadyInCrm));

    if (chosen.length === 0) {
      toast('Select at least one new business with a valid public phone number.', 'info');
      return;
    }

    setAdding(true);
    try {
      const resp = await authFetch('/api/v1/ai/discover-leads/add', {
        method: 'POST',
        body: JSON.stringify({
          prospects: chosen.map((p) => ({
            companyName: p.companyName,
            publicPhone: p.phoneE164 || p.publicPhone,
            email: p.email,
            city: p.city,
            category: p.category,
            website: p.website,
            fitReason: p.fitReason,
            sourceUrl: p.sourceUrl || p.website,
          })),
        }),
      });
      const data = (await resp.json()) as {
        added: number;
        skippedDuplicates: number;
        skippedNoPhone: number;
        error?: string;
      };
      if (!resp.ok) {
        toast(data.error || 'Could not add prospects to CRM', 'error');
        return;
      }
      setAddedSummary(data);
      setResults((prev) =>
        prev
          ? {
              ...prev,
              prospects: prev.prospects.map((p, idx) =>
                selected.has(idx) && p.phoneE164 ? { ...p, alreadyInCrm: true } : p,
              ),
            }
          : prev,
      );
      setSelected(new Set());
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast(`Added ${data.added} prospects as Pending verification`, 'success');
    } catch {
      toast('Network error while adding prospects', 'error');
    } finally {
      setAdding(false);
    }
  };

  const withPhoneCount = results?.prospects.filter((p) => Boolean(p.phoneE164)).length ?? 0;
  const alreadyInCrmCount = results?.prospects.filter((p) => p.alreadyInCrm).length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          <Compass className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          AI Lead Finder
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Discover real, publicly listed B2B businesses using live Google Search grounding and add verified prospects to your CRM.
        </p>
      </div>

      {/* Compliance Guardrail */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <span>
          <strong>Meta WhatsApp Policy &amp; NDPA 2023 Safeguard:</strong> AI Lead Finder only gathers <strong>public business listings</strong> from verified web sources and never invents phone numbers. Imported prospects are always saved as <strong>Pending verification</strong> and remain excluded from promotional WhatsApp campaigns until you invite and record explicit opt-in consent (via phone, email, website form, or Click-to-WhatsApp ad).
        </span>
      </div>

      {/* Search Form */}
      <form
        onSubmit={handleSearch}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Target Industry / Business Type *
            </label>
            <input
              type="text"
              required
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="e.g. Private hospitals, cold storage, boutique hotels"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              City / Region *
            </label>
            <input
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Ikeja, Lagos, Nigeria"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Max Results
            </label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value={5}>5 businesses</option>
              <option value={8}>8 businesses</option>
              <option value={12}>12 businesses</option>
            </select>
          </div>
          <div className="md:col-span-9">
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Ideal Customer Focus (optional)
            </label>
            <input
              type="text"
              value={targetProfile}
              onChange={(e) => setTargetProfile(e.target.value)}
              placeholder="e.g. multi-branch clinics or high-energy-use facilities"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="flex items-end md:col-span-3">
            <button
              type="submit"
              disabled={searching || !canWrite}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {searching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Searching…
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Find Businesses
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-slate-500 dark:text-slate-400">
          <span>Quick searches:</span>
          {[
            { ind: 'Private hospitals and diagnostic labs', loc: 'Ikeja, Lagos, Nigeria' },
            { ind: 'Cold storage and logistics companies', loc: 'Lagos, Nigeria' },
            { ind: 'Boutique hotels and event centres', loc: 'Abuja, Nigeria' },
          ].map((preset) => (
            <button
              key={`${preset.ind}_${preset.loc}`}
              type="button"
              onClick={() => {
                setIndustry(preset.ind);
                setLocation(preset.loc);
              }}
              className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
            >
              {preset.ind} ({preset.loc.split(',')[0]})
            </button>
          ))}
        </div>
      </form>

      {searchError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
          {searchError}
        </div>
      )}

      {addedSummary && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-5 py-4 text-sm text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Added <strong className="tabular-nums">{addedSummary.added}</strong> prospects as Pending verification
              {addedSummary.skippedDuplicates > 0 ? ` · ${addedSummary.skippedDuplicates} duplicates skipped` : ''}
              {addedSummary.skippedNoPhone > 0 ? ` · ${addedSummary.skippedNoPhone} without valid numbers skipped` : ''}.
            </span>
          </div>
          <Link
            to="/contacts"
            className="text-xs font-semibold underline hover:text-emerald-800 dark:hover:text-emerald-100 whitespace-nowrap shrink-0"
          >
            View in Contacts →
          </Link>
        </div>
      )}

      {results && (
        <div className="space-y-5">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-900 tabular-nums dark:text-white">
                {results.prospects.length} businesses found
              </span>
              <span>·</span>
              <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                {withPhoneCount} with public phone
              </span>
              <span>·</span>
              <span className="tabular-nums">{alreadyInCrmCount} already in CRM</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllEligible}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Select eligible
              </button>
              <button
                type="button"
                disabled={selected.size === 0 || adding || !canWrite}
                onClick={handleAddSelected}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {adding ? 'Saving…' : `Add ${selected.size} to CRM (Pending Consent)`}
              </button>
            </div>
          </div>

          {results.summaryNote && (
            <p className="text-xs text-slate-600 dark:text-slate-400">{results.summaryNote}</p>
          )}

          {/* Results Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="w-10 px-4 py-3" aria-label="Select" />
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">Public Phone</th>
                  <th className="px-4 py-3">Why It Fits &amp; Opt-In Angle</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {results.prospects.map((p, idx) => {
                  const selectable = Boolean(p.phoneE164 && !p.alreadyInCrm);
                  const checked = selected.has(idx);
                  return (
                    <tr
                      key={`${p.companyName}_${idx}`}
                      className={
                        checked
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-4 py-3.5 align-top">
                        <input
                          type="checkbox"
                          disabled={!selectable}
                          checked={checked}
                          onChange={() => toggleIndex(idx)}
                          aria-label={`Select ${p.companyName}`}
                          className="mt-1 rounded border-slate-300 text-emerald-600 disabled:opacity-40"
                        />
                      </td>
                      <td className="px-4 py-3.5 align-top max-w-[260px]">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {p.companyName}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {p.category} · {p.city}
                        </div>
                        {p.summary && (
                          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {p.summary}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          {p.website && (
                            <a
                              href={p.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400"
                            >
                              <Globe className="h-3 w-3" /> Website
                            </a>
                          )}
                          {p.sourceUrl && p.sourceUrl !== p.website && (
                            <a
                              href={p.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-slate-600 hover:underline dark:text-slate-400"
                            >
                              <ExternalLink className="h-3 w-3" /> Source
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {p.phoneE164 ? (
                          <div className="space-y-0.5">
                            <div className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                              <Phone className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              {p.phoneE164}
                            </div>
                            {p.email && (
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {p.email}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">No public phone listed</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top max-w-[300px] text-xs">
                        {p.fitReason && (
                          <div className="text-slate-700 dark:text-slate-200">{p.fitReason}</div>
                        )}
                        <div className="mt-1 text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            Opt-in approach:
                          </span>{' '}
                          {p.suggestedOptInAngle}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        {p.alreadyInCrm ? (
                          <span className="font-medium text-slate-500 dark:text-slate-400">
                            Already in CRM
                          </span>
                        ) : p.phoneE164 ? (
                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                            Ready (Pending opt-in)
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            Needs phone lookup
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {results.prospects.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      No publicly listed businesses matched this search. Try broadening your location or industry.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Grounded Web Sources */}
          {results.sources.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Verified Google Search Sources
              </h2>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
                {results.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="max-w-[260px] truncate">{src.title || src.url}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
