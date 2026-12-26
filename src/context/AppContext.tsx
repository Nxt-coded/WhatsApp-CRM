import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authFetch, logOut, setActiveTenantId, signInWithGoogle } from '../lib/firebase.ts';
import type { UserProfile, WorkspaceSummary } from '../types/crm.ts';

interface Toast {
  id: string;
  message: string;
  kind: 'success' | 'error' | 'info';
}

interface AppContextValue {
  firebaseUser: FirebaseUser | null;
  authLoading: boolean;
  dbUser: UserProfile | null;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  switchWorkspace: (tenantId: string) => void;
  refreshProfile: () => Promise<void>;
  signIn: () => Promise<void>;
  signOutUser: () => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dbUser, setDbUser] = useState<UserProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeTenant, setActiveTenant] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('crm_theme') : null;
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('crm_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const toast = useCallback((message: string, kind: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) {
      setDbUser(null);
      setWorkspaces([]);
      setActiveTenant(null);
      setActiveTenantId(null);
      return;
    }
    try {
      const resp = await authFetch('/api/v1/auth/me');
      if (!resp.ok) {
        return;
      }
      const data = (await resp.json()) as { user: UserProfile; workspaces: WorkspaceSummary[] };
      setDbUser(data.user);
      setWorkspaces(data.workspaces || []);
      const storedTenant = window.localStorage.getItem('crm_active_tenant');
      const match = data.workspaces.find((w) => w.tenantId === storedTenant) || data.workspaces[0] || null;
      if (match) {
        setActiveTenant(match.tenantId);
        setActiveTenantId(match.tenantId);
        window.localStorage.setItem('crm_active_tenant', match.tenantId);
      } else {
        setActiveTenant(null);
        setActiveTenantId(null);
      }
    } catch (err) {
      console.error('Failed to refresh profile:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        await refreshProfile();
      } else {
        setDbUser(null);
        setWorkspaces([]);
        setActiveTenant(null);
        setActiveTenantId(null);
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, [refreshProfile]);

  const switchWorkspace = useCallback((tenantId: string) => {
    setActiveTenant(tenantId);
    setActiveTenantId(tenantId);
    window.localStorage.setItem('crm_active_tenant', tenantId);
  }, []);

  const signIn = useCallback(async () => {
    try {
      await signInWithGoogle();
      await refreshProfile();
      toast('Signed in successfully', 'success');
    } catch (err) {
      console.error('Google sign-in error:', err);
      toast('Sign-in was cancelled or blocked. Please allow popups and try again.', 'error');
    }
  }, [refreshProfile, toast]);

  const signOutUser = useCallback(async () => {
    await logOut();
    window.localStorage.removeItem('crm_active_tenant');
    setDbUser(null);
    setWorkspaces([]);
    setActiveTenant(null);
    setActiveTenantId(null);
    toast('Signed out', 'info');
  }, [toast]);

  const activeWorkspace = workspaces.find((w) => w.tenantId === activeTenant) || workspaces[0] || null;

  return (
    <AppContext.Provider
      value={{
        firebaseUser,
        authLoading,
        dbUser,
        workspaces,
        activeWorkspace,
        switchWorkspace,
        refreshProfile,
        signIn,
        signOutUser,
        theme,
        toggleTheme,
        toast,
      }}
    >
      {children}
      {/* Accessible toast notification stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto rounded-lg border px-4 py-3 text-sm font-medium shadow-lg transition-all ${
              t.kind === 'success'
                ? 'border-emerald-200 bg-white text-emerald-900 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200'
                : t.kind === 'error'
                ? 'border-rose-200 bg-white text-rose-900 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200'
                : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function hasWorkspacePermission(
  permissions: string[] | undefined | null,
  required: string,
): boolean {
  if (!permissions) return false;
  return permissions.includes('*') || permissions.includes(required);
}
