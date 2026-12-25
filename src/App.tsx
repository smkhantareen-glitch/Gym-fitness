import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { PwaUpdateToast } from '@/components/PwaUpdateToast';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { BrandingProvider } from '@/contexts/BrandingContext';
import { SyncProvider } from '@/contexts/SyncContext';
import { DashboardScreen, type NavTab } from '@/screens/DashboardScreen';
import { LoginScreen } from '@/screens/LoginScreen';
import type { MemberStatusFilter } from '@/types/database';

const AttendanceScreen = lazy(() =>
  import('@/screens/AttendanceScreen').then((m) => ({ default: m.AttendanceScreen }))
);
const MembersScreen = lazy(() =>
  import('@/screens/MembersScreen').then((m) => ({ default: m.MembersScreen }))
);
const PlansFeesScreen = lazy(() =>
  import('@/screens/PlansFeesScreen').then((m) => ({ default: m.PlansFeesScreen }))
);
const LockersScreen = lazy(() =>
  import('@/screens/LockersScreen').then((m) => ({ default: m.LockersScreen }))
);
const PosSupplementsScreen = lazy(() =>
  import('@/screens/PosSupplementsScreen').then((m) => ({ default: m.PosSupplementsScreen }))
);
const ExpensesProfitLossScreen = lazy(() =>
  import('@/screens/ExpensesProfitLossScreen').then((m) => ({
    default: m.ExpensesProfitLossScreen,
  }))
);
const BrandingSettingsScreen = lazy(() =>
  import('@/screens/BrandingSettingsScreen').then((m) => ({ default: m.BrandingSettingsScreen }))
);

const ScreenFallback: React.FC = () => (
  <div className="space-y-4">
    <div className="surface-card shimmer-card h-20 rounded-2xl" />
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="surface-card shimmer-card h-40 rounded-2xl" />
      <div className="surface-card shimmer-card h-40 rounded-2xl" />
      <div className="surface-card shimmer-card h-40 rounded-2xl" />
    </div>
  </div>
);

const AuthenticatedApp: React.FC = () => {
  const { profile, loading, isOwner, isPasswordRecovery } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [membersFilterRequest, setMembersFilterRequest] = useState<{
    filter: MemberStatusFilter;
    nonce: number;
  } | null>(null);

  const handleNavigate = (tab: NavTab, memberFilter?: MemberStatusFilter) => {
    if (tab === 'members' && memberFilter) {
      setMembersFilterRequest({ filter: memberFilter, nonce: Date.now() });
    }
    setActiveTab(tab);
  };

  // Enforce Owner-only route guard
  useEffect(() => {
    if (!isOwner && (activeTab === 'expenses' || activeTab === 'branding')) {
      setActiveTab('dashboard');
    }
  }, [isOwner, activeTab]);

  // Reset viewport scroll position cleanly whenever switching main navigation tabs
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeTab]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] text-sm font-semibold tracking-tight text-[#A1A1AA]">
        Loading Yahya Fitness...
      </div>
    );
  }

  if (!profile || isPasswordRecovery) {
    return <LoginScreen />;
  }

  return (
    <AppShell activeTab={activeTab} onSelectTab={setActiveTab}>
      <Suspense fallback={<ScreenFallback />}>
        {activeTab === 'dashboard' && <DashboardScreen onNavigate={handleNavigate} />}
        {activeTab === 'attendance' && <AttendanceScreen />}
        {activeTab === 'members' && <MembersScreen filterRequest={membersFilterRequest} />}
        {activeTab === 'plans' && <PlansFeesScreen onNavigate={setActiveTab} />}
        {activeTab === 'lockers' && <LockersScreen />}
        {activeTab === 'pos' && <PosSupplementsScreen />}
        {activeTab === 'expenses' && isOwner && <ExpensesProfitLossScreen />}
        {activeTab === 'branding' && isOwner && <BrandingSettingsScreen />}
      </Suspense>
    </AppShell>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <BrandingProvider>
      <SyncProvider>
        <AuthenticatedApp />
        <PwaUpdateToast />
      </SyncProvider>
    </BrandingProvider>
  </AuthProvider>
);

export default App;
