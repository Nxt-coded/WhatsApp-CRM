import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { AppShell } from './components/AppShell.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { OnboardingPage } from './pages/OnboardingPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ContactsPage } from './pages/ContactsPage.tsx';
import { LeadFinderPage } from './pages/LeadFinderPage.tsx';
import { SegmentsPage } from './pages/SegmentsPage.tsx';
import { CampaignsPage } from './pages/CampaignsPage.tsx';
import { InboxPage } from './pages/InboxPage.tsx';
import { AIAssistantPage } from './pages/AIAssistantPage.tsx';
import { FollowUpsPage } from './pages/FollowUpsPage.tsx';
import { AutomationPage } from './pages/AutomationPage.tsx';
import { AnalyticsPage } from './pages/AnalyticsPage.tsx';
import { TeamPage } from './pages/TeamPage.tsx';
import { TemplatesPage } from './pages/TemplatesPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function AppRoutes() {
  const { firebaseUser, authLoading, activeWorkspace } = useApp();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400">
        Loading workspace…
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <Routes>
        <Route path="*" element={<LandingPage />} />
      </Routes>
    );
  }

  if (!activeWorkspace) {
    return (
      <Routes>
        <Route path="*" element={<OnboardingPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/onboarding" element={<OnboardingPage />} />
      <Route
        path="/*"
        element={
          <AppShell>
            <Routes>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/contacts" element={<ContactsPage />} />
              <Route path="/lead-finder" element={<LeadFinderPage />} />
              <Route path="/segments" element={<SegmentsPage />} />
              <Route path="/campaigns" element={<CampaignsPage />} />
              <Route path="/inbox" element={<InboxPage />} />
              <Route path="/ai-assistant" element={<AIAssistantPage />} />
              <Route path="/follow-ups" element={<FollowUpsPage />} />
              <Route path="/automation" element={<AutomationPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/team" element={<TeamPage />} />
              <Route path="/templates" element={<TemplatesPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </AppShell>
        }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  );
}
