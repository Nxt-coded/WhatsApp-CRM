import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Sparkles, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';

export function OnboardingPage() {
  const { refreshProfile, switchWorkspace, toast, dbUser } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('Nigeria');
  const [defaultCountryCode, setDefaultCountryCode] = useState('+234');
  const [currency, setCurrency] = useState('NGN');
  const [timezone, setTimezone] = useState('Africa/Lagos');
  const [industry, setIndustry] = useState('Retail & E-Commerce');
  const [website, setWebsite] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    try {
      const resp = await authFetch('/api/v1/tenants', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          country,
          defaultCountryCode,
          currency,
          timezone,
          industry,
          website,
          phone,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not create workspace');
      await refreshProfile();
      switchWorkspace(data.tenant.id);
      toast('Business workspace created!', 'success');
      navigate('/settings?tab=whatsapp');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to create workspace', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLaunchDemo = async () => {
    setDemoLoading(true);
    try {
      const resp = await authFetch('/api/v1/tenants/demo', { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not create demo workspace');
      await refreshProfile();
      switchWorkspace(data.tenant.id);
      toast('Demo workspace ready: ZuriSolar & Energy Ltd', 'success');
      navigate('/dashboard');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to seed demo workspace', 'error');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Registration Form */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 lg:p-8 space-y-5"
        >
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Building2 className="h-4 w-4" />
              <span>Workspace Setup</span>
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Set up your business account
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Signed in as {dbUser?.email}. Every business gets an isolated multi-tenant CRM workspace.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Business name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Acme Logistics Nigeria Ltd"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Industry</label>
              <select
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option>Retail & E-Commerce</option>
                <option>Renewable Energy & Solar</option>
                <option>Real Estate & Property</option>
                <option>Healthcare & Clinics</option>
                <option>Education & Training</option>
                <option>Logistics & Supply Chain</option>
                <option>Financial Services</option>
                <option>Agency & Consulting</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Country</label>
              <input
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="NGN">NGN (₦) — Nigerian Naira</option>
                <option value="GHS">GHS — Ghanaian Cedi</option>
                <option value="KES">KES — Kenyan Shilling</option>
                <option value="ZAR">ZAR — South African Rand</option>
                <option value="USD">USD ($) — US Dollar</option>
                <option value="GBP">GBP (£) — British Pound</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Default country code</label>
              <input
                value={defaultCountryCode}
                onChange={(e) => setDefaultCountryCode(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Business phone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+234 803 000 0000"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Timezone</label>
              <input
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Website (optional)</label>
              <input
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://yourbusiness.com"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <span>{loading ? 'Creating workspace...' : 'Create Business Workspace'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {/* Quick Demo Option */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 lg:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
              <Sparkles className="h-4 w-4" />
              <span>Instant Evaluation Mode</span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
              Explore with a complete demo business
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Launch an isolated copy of <strong>ZuriSolar & Energy Ltd (Demo)</strong> pre-loaded with:
            </p>
            <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <li>· 18 realistic Nigerian contacts with consent history</li>
              <li>· 3 campaigns, approved & pending WhatsApp templates</li>
              <li>· 6 shared inbox conversations including a 24h expired window</li>
              <li>· Overdue follow-ups, AI recommendations & automation logs</li>
              <li>· ₦9.9M in attributed demo campaign revenue</li>
            </ul>
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Every simulated delivery or reply is explicitly marked as Demo and stays inside your own tenant.
            </p>
          </div>
          <button
            type="button"
            disabled={demoLoading}
            onClick={handleLaunchDemo}
            className="mt-6 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60"
          >
            {demoLoading ? 'Seeding demo workspace...' : 'Launch Demo Workspace'}
          </button>
        </div>
      </div>
    </div>
  );
}
