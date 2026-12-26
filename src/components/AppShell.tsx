import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Cloud,
  CloudOff,
  CreditCard,
  Dumbbell,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Palette,
  RefreshCw,
  ShoppingBag,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { RotatingBackground } from '@/components/RotatingBackground';
import { SecureImage } from '@/components/SecureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { useSync } from '@/contexts/SyncContext';
import type { NavTab } from '@/screens/DashboardScreen';
import { SECTION_META, type SectionFilter } from '@/types/database';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  children: React.ReactNode;
}

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  ownerOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'attendance', label: 'Check-In Desk', icon: UserCheck },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'plans', label: 'Plans & Fees', icon: CreditCard },
  { id: 'lockers', label: 'Lockers', icon: KeyRound },
  { id: 'pos', label: 'Supplements & Shop', icon: ShoppingBag },
  { id: 'expenses', label: 'Expenses & P&L', icon: BarChart3, ownerOnly: true },
  { id: 'branding', label: 'Branding Settings', icon: Palette, ownerOnly: true },
];

const SECTION_OPTIONS: Array<[SectionFilter, string]> = [
  ['all', 'All'],
  ['gym', 'Gym'],
  ['boxing', 'Boxing'],
  ['karate', 'Karate'],
];

export const AppShell: React.FC<AppShellProps> = ({ activeTab, onSelectTab, children }) => {
  const { profile, isOwner, activeSection, setActiveSection, signOut, isDemoMode } = useAuth();
  const { branding, accentColor, accentFg, theme, toggleTheme, bgSettings } = useBranding();
  const { isOnline, isSyncing, pendingCount, failedCount, triggerSyncNow } = useSync();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signOutWarnOpen, setSignOutWarnOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => !item.ownerOnly || isOwner);
  const totalQueued = pendingCount + failedCount;

  const requestSignOut = async () => {
    if (totalQueued > 0) {
      setSignOutWarnOpen(true);
      return;
    }
    await signOut({ force: true });
  };
  const currentTabTitle = visibleNav.find((n) => n.id === activeTab)?.label || 'Dashboard';
  const activeSectionIdx = Math.max(
    0,
    SECTION_OPTIONS.findIndex(([sec]) => sec === activeSection)
  );

  const handleNavClick = (id: NavTab) => {
    onSelectTab(id);
    setDrawerOpen(false);
  };

  return (
    <div
      className={`relative flex min-h-screen text-zinc-900 dark:text-[#F4F4F5] ${
        bgSettings.enabled ? '' : 'surface-canvas'
      }`}
    >
      <RotatingBackground variant="app" />

      {/* Desktop Obsidian Sidebar (Pinned to Viewport) */}
      <aside className="hairline-r sticky top-0 z-20 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto bg-white dark:bg-[#111114] lg:flex">
        <SidebarContent
          branding={branding}
          accentColor={accentColor}
          accentFg={accentFg}
          visibleNav={visibleNav}
          activeTab={activeTab}
          onSelect={handleNavClick}
          profile={profile}
          isOwner={isOwner}
          onSignOut={requestSignOut}
        />
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="motion-backdrop fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="motion-drawer hairline-r relative z-10 flex h-full w-72 max-w-[82vw] flex-col overflow-hidden bg-white shadow-2xl dark:bg-[#111114]">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-3.5 right-3.5 rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-[#18181B] dark:hover:text-zinc-100"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarContent
              branding={branding}
              accentColor={accentColor}
              accentFg={accentFg}
              visibleNav={visibleNav}
              activeTab={activeTab}
              onSelect={handleNavClick}
              profile={profile}
              isOwner={isOwner}
              onSignOut={requestSignOut}
            />
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="hairline-b sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2.5 bg-white/85 px-4 py-3 backdrop-blur-md dark:bg-[#09090B]/85 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="hairline-border shrink-0 rounded-xl p-2 text-zinc-600 hover:bg-zinc-100 dark:bg-[#111114] dark:text-zinc-300 dark:hover:bg-[#18181B] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                {currentTabTitle}
              </h1>
              {isDemoMode && (
                <span className="block truncate text-[10px] font-medium text-amber-500">
                  Local Preview Mode (Set .env for live Supabase)
                </span>
              )}
            </div>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2">
            {/* Owner Section Switcher with GPU Sliding Spring Pill OR Staff Locked Badge */}
            {isOwner ? (
              <div
                role="tablist"
                aria-label="Section switcher"
                className="hairline-border relative grid grid-cols-4 rounded-xl bg-zinc-100 p-0.5 dark:bg-[#111114]"
              >
                {/* Sliding active pill (transform-only GPU spring) */}
                <span
                  aria-hidden="true"
                  className="motion-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(25%-1px)] rounded-lg shadow-xs"
                  style={{
                    backgroundColor: accentColor,
                    transform: `translate3d(${activeSectionIdx * 100}%, 0, 0)`,
                  }}
                />
                {SECTION_OPTIONS.map(([sec, label]) => {
                  const active = activeSection === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveSection(sec)}
                      className={`relative z-10 inline-flex items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-semibold tracking-tight ${
                        active
                          ? ''
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                      }`}
                      style={active ? { color: accentFg } : undefined}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <Lock className="h-3.5 w-3.5" />
                {activeSection !== 'all' ? SECTION_META[activeSection].label : 'Locked'}
              </span>
            )}

            {/* Online / Offline Sync Indicator Badge */}
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              title={
                isOnline
                  ? totalQueued > 0
                    ? `${totalQueued} actions queued — click to sync now`
                    : 'Online & synced — click to refresh cache'
                  : 'Offline — actions safely queued locally'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium ${
                !isOnline
                  ? 'border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400'
                  : totalQueued > 0
                    ? 'border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-300'
                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isSyncing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : isOnline ? (
                <Cloud className="h-3.5 w-3.5" />
              ) : (
                <CloudOff className="h-3.5 w-3.5" />
              )}
              <span>{!isOnline ? 'Offline' : isSyncing ? 'Syncing' : 'Online'}</span>
              {totalQueued > 0 && (
                <span className="tnum rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-[#09090B]">
                  {totalQueued}
                </span>
              )}
            </button>

            {/* Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="hairline-border rounded-xl bg-white p-2 text-zinc-600 hover:bg-zinc-100 dark:bg-[#111114] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#F4F4F5]"
              aria-label="Toggle theme"
              title="Toggle Dark / Light Theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Main Scrollable Content with Subtle Fade+Slide-Up on Tab Switch */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-20 lg:p-6">
          <div key={activeTab} className="motion-tab-enter">
            {children}
          </div>
        </main>

        {/* Mobile Bottom Quick Nav */}
        <nav className="hairline-t fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around bg-white/95 py-1.5 backdrop-blur-md dark:bg-[#111114]/95 lg:hidden">
          {visibleNav.slice(0, 5).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-semibold ${
                  active ? '' : 'text-zinc-500 dark:text-[#A1A1AA]'
                }`}
                style={active ? { color: accentColor } : undefined}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Unsynced Offline Actions Warning Modal before Sign Out */}
      {signOutWarnOpen && (
        <ModalPortal>
          <div className="surface-card motion-modal max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                  Unsynced Offline Actions ({totalQueued})
                </h3>
                <p className="mt-1 text-xs text-zinc-500 dark:text-[#A1A1AA]">
                  Signing out wipes cached offline data on this device so the next staff member
                  cannot see previous records. Any {totalQueued} unsynced item
                  {totalQueued === 1 ? '' : 's'} will be discarded unless synced first.
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setSignOutWarnOpen(false)}
                className="surface-elevated rounded-xl px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]"
              >
                Cancel
              </button>
              {isOnline && (
                <button
                  type="button"
                  onClick={() => {
                    void triggerSyncNow().then(() => setSignOutWarnOpen(false));
                  }}
                  className="btn-brand rounded-xl px-4 py-2 text-xs font-bold"
                >
                  Sync First
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSignOutWarnOpen(false);
                  void signOut({ force: true });
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500"
              >
                Discard &amp; Sign Out
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

const SidebarContent: React.FC<{
  branding: ReturnType<typeof useBranding>['branding'];
  accentColor: string;
  accentFg: string;
  visibleNav: NavItem[];
  activeTab: NavTab;
  onSelect: (id: NavTab) => void;
  profile: ReturnType<typeof useAuth>['profile'];
  isOwner: boolean;
  onSignOut: () => Promise<void>;
}> = ({
  branding,
  accentColor,
  accentFg,
  visibleNav,
  activeTab,
  onSelect,
  profile,
  isOwner,
  onSignOut,
}) => {
  const activeIdx = Math.max(
    0,
    visibleNav.findIndex((n) => n.id === activeTab)
  );

  return (
    <>
      <div className="hairline-b flex shrink-0 items-center gap-3 px-5 py-4">
        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border-0 bg-transparent p-0">
          <SecureImage
            src={branding.logo_url}
            alt={branding.gym_name}
            className="h-full w-full object-cover"
            eager
            fallback={
              <div
                className="flex h-full w-full items-center justify-center rounded-full"
                style={{ backgroundColor: accentColor, color: accentFg }}
              >
                <Dumbbell className="h-5 w-5" />
              </div>
            }
          />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            {branding.gym_name}
          </div>
          <div className="truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
            Gym / Boxing / Karate
          </div>
        </div>
      </div>

      {/* Sidebar Nav with Smooth GPU Sliding Spring Pill (fixed 40px rows + 4px gap = 44px stride) */}
      <nav className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="relative flex flex-col gap-1">
          <span
            aria-hidden="true"
            className="motion-pill pointer-events-none absolute top-0 right-0 left-0 h-10 rounded-xl shadow-xs"
            style={{
              backgroundColor: accentColor,
              transform: `translate3d(0, ${activeIdx * 44}px, 0)`,
            }}
          />
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`relative z-10 flex h-10 w-full items-center gap-3 rounded-xl px-3.5 text-left text-xs font-semibold tracking-tight ${
                  active
                    ? ''
                    : 'text-zinc-600 hover:bg-zinc-100/80 hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:bg-[#18181B]/70 dark:hover:text-[#F4F4F5]'
                }`}
                style={active ? { color: accentFg } : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <div className="hairline-t shrink-0 p-4">
        <div className="surface-elevated mb-3 rounded-xl p-3">
          <div className="truncate text-xs font-semibold text-zinc-900 dark:text-[#F4F4F5]">
            {profile?.full_name || profile?.email}
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
            <span className="truncate">
              {isOwner
                ? 'All Sections'
                : `${profile?.assigned_section ? SECTION_META[profile.assigned_section].short : ''} Only`}
            </span>
            <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              {isOwner ? 'Owner' : 'Staff'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="hairline-border flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold text-zinc-600 hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 dark:text-[#A1A1AA]"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </>
  );
};
