import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  Compass,
  Filter,
  Megaphone,
  MessageSquare,
  Bot,
  CalendarClock,
  GitBranch,
  BarChart3,
  UserCog,
  FileText,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Bell,
  Plus,
  Sun,
  Moon,
  LogOut,
  Building2,
  Menu,
  X,
  ChevronDown,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatTimeAgo } from '../lib/format.ts';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/lead-finder', label: 'Lead Finder', icon: Compass },
  { to: '/segments', label: 'Segments', icon: Filter },
  { to: '/campaigns', label: 'Campaigns', icon: Megaphone },
  { to: '/inbox', label: 'WhatsApp Inbox', icon: MessageSquare },
  { to: '/ai-assistant', label: 'AI Assistant', icon: Bot },
  { to: '/follow-ups', label: 'Follow-ups', icon: CalendarClock },
  { to: '/automation', label: 'Automation', icon: GitBranch },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/team', label: 'Team', icon: UserCog },
  { to: '/templates', label: 'Templates', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { dbUser, workspaces, activeWorkspace, switchWorkspace, signOutUser, theme, toggleTheme, toast } = useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);

  const { data: notifData } = useQuery({
    queryKey: ['notifications', activeWorkspace?.tenantId],
    queryFn: async () => {
      const r = await authFetch('/api/v1/notifications');
      if (!r.ok) return { notifications: [] };
      return (await r.json()) as {
        notifications: Array<{ id: string; title: string; body: string; read: boolean; createdAt: string; linkType?: string }>;
      };
    },
    enabled: Boolean(activeWorkspace),
    refetchInterval: 20000,
  });

  const { data: searchResults } = useQuery({
    queryKey: ['global-search', activeWorkspace?.tenantId, searchQuery],
    queryFn: async () => {
      if (!searchQuery.trim()) return { contacts: [], campaigns: [] };
      const r = await authFetch(`/api/v1/search?q=${encodeURIComponent(searchQuery.trim())}`);
      if (!r.ok) return { contacts: [], campaigns: [] };
      return (await r.json()) as {
        contacts: Array<{ id: string; fullName: string; phoneE164: string; company: string | null; leadStatus: string }>;
        campaigns: Array<{ id: string; name: string; status: string }>;
      };
    },
    enabled: Boolean(activeWorkspace && searchOpen && searchQuery.trim().length > 1),
  });

  const unreadCount = (notifData?.notifications || []).filter((n) => !n.read).length;

  const markAllRead = async () => {
    await authFetch('/api/v1/notifications/read-all', { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    toast('Notifications marked as read', 'success');
  };

  const handleWorkspaceSelect = (tenantId: string) => {
    switchWorkspace(tenantId);
    setWsOpen(false);
    queryClient.invalidateQueries();
    toast('Switched business workspace', 'info');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand Header */}
      <div className={`flex h-16 items-center border-b border-slate-200 dark:border-slate-800 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
        {!collapsed && (
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            AI WhatsApp CRM
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label="Toggle sidebar"
          className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              } ${collapsed ? 'justify-center px-2' : ''}`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Bottom Account Summary */}
      <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
        {!collapsed && activeWorkspace && (
          <div className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span>Mode</span>
              <span className={`font-medium ${activeWorkspace.isDemo ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                {activeWorkspace.isDemo ? 'Demo' : 'Live'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Plan</span>
              <span className="font-medium text-slate-700 dark:text-slate-200 capitalize">{activeWorkspace.planTier}</span>
            </div>
          </div>
        )}
        <div className={`flex items-center gap-2.5 px-2 py-1 ${collapsed ? 'justify-center' : ''}`}>
          <img
            src={dbUser?.avatarUrl || '/src/assets/images/avatar_exec_1_1798280783647.jpg'}
            alt={dbUser?.fullName || 'Account'}
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{dbUser?.fullName}</div>
              <div className="truncate text-xs text-slate-500 dark:text-slate-400">{activeWorkspace?.roleName || 'Owner'}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-150 ${collapsed ? 'w-[68px]' : 'w-[248px]'}`}>
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] max-w-[82vw] h-full">{sidebarContent}</div>
          <div className="flex-1 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Business Selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setWsOpen((o) => !o)}
                className="flex items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap max-w-[240px]"
              >
                <Building2 className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="truncate">{activeWorkspace?.tenantName || 'Select Business'}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              </button>
              {wsOpen && (
                <div className="absolute left-0 mt-1.5 w-72 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-40 py-1">
                  {workspaces.map((ws) => (
                    <button
                      key={ws.tenantId}
                      type="button"
                      onClick={() => handleWorkspaceSelect(ws.tenantId)}
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 ${
                        ws.tenantId === activeWorkspace?.tenantId ? 'bg-emerald-50/60 dark:bg-emerald-950/30 font-medium text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="truncate">{ws.tenantName}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {ws.roleName} · {ws.currency} · {ws.isDemo ? 'Demo' : 'Live'}
                      </div>
                    </button>
                  ))}
                  <div className="border-t border-slate-200 dark:border-slate-800 mt-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setWsOpen(false);
                        navigate('/onboarding');
                      }}
                      className="w-full text-left px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      + Create new business workspace
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-sm text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
            >
              <Search className="h-4 w-4" />
              <span>Search CRM</span>
            </button>

            {/* Quick Create */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setQuickOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">Create</span>
              </button>
              {quickOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-40 py-1">
                  <button type="button" onClick={() => { setQuickOpen(false); navigate('/contacts?new=1'); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">New contact</button>
                  <button type="button" onClick={() => { setQuickOpen(false); navigate('/lead-finder'); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">Find business leads (AI)</button>
                  <button type="button" onClick={() => { setQuickOpen(false); navigate('/campaigns?new=1'); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">New campaign</button>
                  <button type="button" onClick={() => { setQuickOpen(false); navigate('/follow-ups?new=1'); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">New follow-up</button>
                  <button type="button" onClick={() => { setQuickOpen(false); navigate('/ai-assistant'); }} className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">Draft message with AI</button>
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-1.5 w-80 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-40">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                    <span className="text-sm font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button type="button" onClick={markAllRead} className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {(notifData?.notifications || []).length === 0 ? (
                      <div className="p-4 text-sm text-slate-500 dark:text-slate-400">No notifications yet.</div>
                    ) : (
                      (notifData?.notifications || []).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            if (n.linkType === 'conversation') navigate('/inbox');
                            else if (n.linkType === 'campaign') navigate('/campaigns');
                            else if (n.linkType === 'followups') navigate('/follow-ups');
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800 ${!n.read ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''}`}
                        >
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{n.title}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.body}</div>
                          <div className="text-[11px] text-slate-400 mt-1">{formatTimeAgo(n.createdAt)}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={signOutUser}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Subtle Demo Workspace Banner */}
        {activeWorkspace?.isDemo && (
          <div className="border-b border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <span>
              <strong>Demo Mode:</strong> Exploring simulated data for {activeWorkspace.tenantName}. Simulated deliveries and replies are explicitly labeled and are not live Meta WhatsApp events.
            </span>
            <button
              type="button"
              onClick={() => navigate('/settings?tab=whatsapp')}
              className="font-semibold underline whitespace-nowrap hover:text-amber-950 dark:hover:text-amber-100"
            >
              Configure Live WhatsApp API
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="mx-auto max-w-[1440px]">{children}</div>
        </main>
      </div>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 pt-20 px-4" onClick={() => setSearchOpen(false)}>
          <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search contacts, phone numbers, companies, or campaigns..."
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
              />
              <button type="button" onClick={() => setSearchOpen(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-2">
              {searchQuery.trim().length <= 1 ? (
                <div className="p-4 text-xs text-slate-500">Type at least 2 characters to search across your workspace.</div>
              ) : (
                <>
                  {(searchResults?.contacts || []).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/contacts?id=${c.id}`);
                      }}
                      className="w-full text-left rounded-md px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="text-sm font-medium">{c.fullName}</div>
                      <div className="text-xs text-slate-500 font-mono">{c.phoneE164} · {c.company || 'No company'} · {c.leadStatus}</div>
                    </button>
                  ))}
                  {(searchResults?.campaigns || []).map((camp) => (
                    <button
                      key={camp.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/campaigns?id=${camp.id}`);
                      }}
                      className="w-full text-left rounded-md px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <div className="text-sm font-medium">Campaign: {camp.name}</div>
                      <div className="text-xs text-slate-500">{camp.status}</div>
                    </button>
                  ))}
                  {(searchResults?.contacts || []).length === 0 && (searchResults?.campaigns || []).length === 0 && (
                    <div className="p-4 text-xs text-slate-500">No matches found for "{searchQuery}".</div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
