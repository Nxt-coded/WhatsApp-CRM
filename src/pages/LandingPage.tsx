import React, { useState } from 'react';
import { ArrowRight, Check, Moon, ShieldCheck, Sun, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatCurrency } from '../lib/format.ts';

const PLANS = [
  {
    name: 'Starter',
    audience: 'For early-stage teams',
    price: 35000,
    highlights: ['Up to 2 team users', '1 connected WhatsApp number', '2,500 CRM contacts', 'Core campaigns & analytics'],
  },
  {
    name: 'Growth',
    audience: 'For growing marketing teams',
    price: 75000,
    featured: true,
    highlights: ['Up to 5 team users', '1 connected WhatsApp number', '10,000 CRM contacts', 'AI message drafts & follow-ups'],
  },
  {
    name: 'Professional',
    audience: 'For scaling agencies & sales orgs',
    price: 185000,
    highlights: ['Up to 15 team users', 'Up to 3 WhatsApp numbers*', '50,000 CRM contacts', 'Lead scoring, automation & team reports'],
  },
  {
    name: 'Business',
    audience: 'For multi-branch enterprises',
    price: 450000,
    highlights: ['Custom team users', 'Multiple WABA accounts', '250,000+ CRM contacts', 'Custom permissions & priority support'],
  },
];

export function LandingPage() {
  const { signIn, theme, toggleTheme } = useApp();
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          <a href="#top" className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            AI WhatsApp CRM
          </a>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0">Capabilities</a>
            <a href="#compliance" className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0">Compliance</a>
            <a href="#pricing" className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0">Pricing</a>
            <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0">Privacy</button>
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={signIn}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      </header>

      {/* Hero Split */}
      <section id="top" className="mx-auto max-w-6xl px-6 py-14 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mb-4">
              Official Meta Cloud API · Built for Nigeria, Africa & Global Teams
            </p>
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight leading-[1.1] text-slate-900 dark:text-slate-50">
              Never lose track of a WhatsApp lead again.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-xl">
              Manage consented contacts, run approved template campaigns, handle team replies in a shared inbox, and prepare human-reviewed AI follow-ups—all tied to real revenue attribution.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={signIn}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                <span>Start Free Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="#pricing"
                className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                View NGN Pricing
              </a>
            </div>
            <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
              Includes instant Demo Mode with sample Nigerian solar CRM data · No Meta approval required to explore.
            </p>
          </div>
          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-800">
              <img
                src="/src/assets/images/landing_hero_workspace_1798280780994.jpg"
                alt="Marketing and sales team reviewing WhatsApp CRM analytics in a modern workspace"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Proof Strip */}
        <div className="mt-14 grid grid-cols-2 lg:grid-cols-4 gap-6 border-t border-b border-slate-200 dark:border-slate-800 py-8">
          <div>
            <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">100%</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Multi-tenant PostgreSQL isolation</div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">24-Hour</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Customer service window enforcement</div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">Human-First</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Every AI draft requires rep approval</div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">NDPA 2023</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Consent logs & STOP auto-suppression</div>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="capabilities" className="mx-auto max-w-6xl px-6 py-12">
        <div className="max-w-2xl">
          <h2 className="text-2xl lg:text-3xl font-bold tracking-tight">Everything your WhatsApp sales engine needs</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            One connected CRM across lead capture, Meta Cloud API campaigns, shared team inbox, Gemini AI assistance, and attributed revenue reporting.
          </p>
        </div>
        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
          {[
            { num: '01', title: 'Consent-First Contacts & Import', body: 'Upload CSV or Excel lists, map columns, normalize Nigerian & international E.164 phone numbers, catch duplicates, and keep explicit consent history.' },
            { num: '02', title: 'Approved Template Campaigns', body: 'Run multi-step campaigns with manager approval, segment exclusion of opted-out contacts, idempotent job queues, and delivery tracking.' },
            { num: '03', title: 'Three-Column Shared Inbox', body: 'Assign conversations across sales and marketing reps, add private internal notes, and enforce WhatsApp’s 24-hour customer service window.' },
            { num: '04', title: 'Gemini AI Marketing Assistant', body: 'Generate message variations grounded in your business profile, analyse customer buying intent, and prepare follow-up drafts—never autonomous sending.' },
            { num: '05', title: 'Follow-Ups & Lead Scoring', body: 'Explainable rule-based scoring surfaces pricing requests and overdue deals in one daily queue so high-intent leads never slip.' },
            { num: '06', title: 'Revenue Attribution Analytics', body: 'Track real delivery, read (when provided by Meta), reply, and conversion rates alongside Paystack/Flutterwave-ready subscription billing.' },
          ].map((item) => (
            <div key={item.num} className="border-t border-slate-200 dark:border-slate-800 pt-5">
              <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">{item.num}</div>
              <h3 className="mt-2 text-base font-semibold text-slate-900 dark:text-slate-100">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Compliance Band */}
      <section id="compliance" className="mx-auto max-w-6xl px-6 py-12">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 flex flex-col md:flex-row gap-8 items-start md:items-center justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              <span>Built for Real Compliance & Transparent Modes</span>
            </div>
            <h2 className="mt-2 text-xl font-bold text-slate-900 dark:text-slate-100">
              Official Meta Cloud API only. Zero unofficial scraping.
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Every outbound message is re-validated against consent records immediately before dispatch. Opt-out keywords automatically cancel queued campaign messages and halt active automation journeys. Simulated demo events are always clearly labeled.
            </p>
          </div>
          <button
            type="button"
            onClick={signIn}
            className="rounded-md border border-slate-300 dark:border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Explore Demo Workspace
          </button>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-6xl px-6 py-14">
        <div className="max-w-2xl">
          <h2 className="text-2xl lg:text-3xl font-bold tracking-tight">Transparent SaaS plans</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Subscription billing is separated from Meta WhatsApp messaging charges. Designed for Paystack and Flutterwave integration.
          </p>
        </div>
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={`flex flex-col rounded-xl border p-6 bg-white dark:bg-slate-900 ${
                plan.featured
                  ? 'border-emerald-600 dark:border-emerald-500'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{plan.name}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{plan.audience}</div>
              <div className="mt-5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatCurrency(plan.price, 'NGN')}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> / mo</span>
              </div>
              <ul className="mt-6 space-y-2.5 flex-1">
                {plan.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={signIn}
                className={`mt-6 w-full rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                  plan.featured
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Get Started
              </button>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          *Multiple connected WhatsApp numbers are subject to Meta Business Portfolio eligibility.
        </p>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div>© {new Date().getFullYear()} AI WhatsApp Marketing CRM. All rights reserved.</div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-slate-900 dark:hover:text-slate-200">Privacy Policy (NDPA 2023)</button>
            <button type="button" onClick={() => setLegalModal('terms')} className="hover:text-slate-900 dark:hover:text-slate-200">Terms of Service</button>
            <button type="button" onClick={toggleTheme} className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-200">
              {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              <span>{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Privacy / Terms Modal */}
      {legalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setLegalModal(null)}>
          <div className="max-w-xl w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold">
                {legalModal === 'privacy' ? 'Privacy Policy & NDPA 2023 Commitment' : 'Terms of Service'}
              </h3>
              <button type="button" onClick={() => setLegalModal(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-h-[60vh] overflow-y-auto">
              {legalModal === 'privacy' ? (
                <>
                  <p>AI WhatsApp Marketing CRM is architected for multi-tenant data isolation aligned with the Nigeria Data Protection Act (NDPA) 2023.</p>
                  <p>Each business workspace controls its own contacts, consent history, opt-out suppressions, and message logs. Uploading a contact spreadsheet never grants automatic marketing permission.</p>
                  <p>Data exports and manual opt-out workflows are available directly inside Settings & Compliance. AI prompts executed via Google Gemini use stateless processing and never override consent restrictions.</p>
                </>
              ) : (
                <>
                  <p>Use of the platform for WhatsApp communications requires compliance with Meta WhatsApp Business Platform policies, including approved message templates and honoring customer opt-outs.</p>
                  <p>SaaS subscription fees are separate from Meta conversation-based messaging fees billed directly by Meta.</p>
                  <p>Simulated demo events generated inside Demo Workspaces are strictly for evaluation and workflow testing.</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
