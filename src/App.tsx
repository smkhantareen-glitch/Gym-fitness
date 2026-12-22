import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { BrandingProvider } from '@/contexts/BrandingContext';
import { SyncProvider } from '@/contexts/SyncContext';
import { AttendanceScreen } from '@/screens/AttendanceScreen';
import { BrandingSettingsScreen } from '@/screens/BrandingSettingsScreen';
import { DashboardScreen, type NavTab } from '@/screens/DashboardScreen';
import { ExpensesProfitLossScreen } from '@/screens/ExpensesProfitLossScreen';
import { LockersScreen } from '@/screens/LockersScreen';
import { LoginScreen } from '@/screens/LoginScreen';
import { MembersScreen } from '@/screens/MembersScreen';
import { PlansFeesScreen } from '@/screens/PlansFeesScreen';
import { PosSupplementsScreen } from '@/screens/PosSupplementsScreen';

const AuthenticatedApp: React.FC = () => {
  const { profile, loading, isOwner } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');

  // Enforce Owner-only route guard
  useEffect(() => {
    if (!isOwner && (activeTab === 'expenses' || activeTab === 'branding')) {
      setActiveTab('dashboard');
    }
  }, [isOwner, activeTab]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] text-sm font-semibold tracking-tight text-[#A1A1AA]">
        Loading IronDojo Pro...
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen />;
  }

  return (
    <AppShell activeTab={activeTab} onSelectTab={setActiveTab}>
      {activeTab === 'dashboard' && <DashboardScreen onNavigate={setActiveTab} />}
      {activeTab === 'attendance' && <AttendanceScreen />}
      {activeTab === 'members' && <MembersScreen />}
      {activeTab === 'plans' && <PlansFeesScreen onNavigate={setActiveTab} />}
      {activeTab === 'lockers' && <LockersScreen />}
      {activeTab === 'pos' && <PosSupplementsScreen />}
      {activeTab === 'expenses' && isOwner && <ExpensesProfitLossScreen />}
      {activeTab === 'branding' && isOwner && <BrandingSettingsScreen />}
    </AppShell>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <BrandingProvider>
      <SyncProvider>
        <AuthenticatedApp />
      </SyncProvider>
    </BrandingProvider>
  </AuthProvider>
);

export default App;
