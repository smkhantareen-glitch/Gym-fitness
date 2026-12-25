import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  KeyRound,
  MessageCircle,
  Package,
  Snowflake,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';

const RevenueCheckinTrendChart = lazy(() =>
  import('@/components/AnalyticsCharts').then((m) => ({ default: m.RevenueCheckinTrendChart }))
);
const SectionBreakdownChart = lazy(() =>
  import('@/components/AnalyticsCharts').then((m) => ({ default: m.SectionBreakdownChart }))
);
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  formatCurrency,
  formatDateShort,
  getGymDayKey,
  getGymDayWindow,
  normalizeCurrencySymbol,
} from '@/lib/dateUtils';
import { buildReminderWhatsAppMessage, buildWhatsAppUrl } from '@/lib/whatsapp';
import { fetchDashboardStats, type DashboardStats } from '@/services/dataService';
import type { MemberStatusFilter } from '@/types/database';

export type NavTab =
  | 'dashboard'
  | 'attendance'
  | 'members'
  | 'plans'
  | 'lockers'
  | 'pos'
  | 'expenses'
  | 'branding';

interface DashboardScreenProps {
  onNavigate: (tab: NavTab, memberFilter?: MemberStatusFilter) => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({ onNavigate }) => {
  const { activeSection, isOwner } = useAuth();
  const { branding } = useBranding();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [gymDay, setGymDay] = useState<string>(() => getGymDayKey());
  const [phoneNotice, setPhoneNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!phoneNotice) return;
    const t = window.setTimeout(() => setPhoneNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [phoneNotice]);

  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  // Automatic 5:00 AM PKT Gym Day rollover refresh for Today's Check-Ins KPI
  useEffect(() => {
    const win = getGymDayWindow(gymDay);
    const delay = Math.min(win.nextRolloverMs + 1500, 2_147_483_000);
    const timer = window.setTimeout(() => {
      const nextDay = getGymDayKey();
      if (nextDay !== gymDay) setGymDay(nextDay);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [gymDay]);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    void fetchDashboardStats(activeSection).then((data) => {
      if (mounted) {
        setStats(data);
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [activeSection, gymDay]);

  if (loading || !stats) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="surface-card shimmer-card h-32 rounded-2xl p-5" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="surface-card shimmer-card h-20 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="surface-card shimmer-card h-72 rounded-2xl lg:col-span-7" />
          <div className="surface-card shimmer-card h-72 rounded-2xl lg:col-span-5" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Primary KPI Grid (Staggered Reveal: 50ms intervals) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Active Members"
          value={stats.activeMembers.toLocaleString()}
          subtitle={`${stats.totalMembers} total, ${stats.dueSoonMembers} expiring in 7d`}
          icon={Users}
          accent="text-amber-500 bg-amber-500/12 border border-amber-500/20"
          delayMs={0}
          onClick={() => onNavigate('members')}
        />
        <KpiCard
          title="Today's Check-Ins"
          value={stats.todayCheckins.toLocaleString()}
          subtitle="Resets daily at 5:00 AM PKT"
          icon={UserCheck}
          accent="text-emerald-500 bg-emerald-500/12 border border-emerald-500/20"
          delayMs={50}
          onClick={() => onNavigate('attendance')}
        />
        <KpiCard
          title="Monthly Revenue"
          value={formatCurrency(stats.monthlyFeeRevenue + stats.monthlyPosRevenue, cur)}
          subtitle={`Fees ${formatCurrency(stats.monthlyFeeRevenue, cur)} + POS ${formatCurrency(stats.monthlyPosRevenue, cur)}`}
          icon={TrendingUp}
          accent="text-sky-400 bg-sky-500/12 border border-sky-500/20"
          delayMs={100}
          onClick={() => onNavigate(isOwner ? 'expenses' : 'plans')}
        />
        <KpiCard
          title="Pending Dues"
          value={formatCurrency(stats.totalDueAmount, cur)}
          subtitle={`${stats.expiredMembers} expired, ${stats.frozenMembers} frozen`}
          icon={AlertTriangle}
          accent="text-red-500 bg-red-500/12 border border-red-500/20"
          delayMs={150}
          onClick={() => onNavigate('members')}
        />
      </div>

      {/* Expiring Tomorrow (1 Day) WhatsApp Reminder Alert Card */}
      {stats.expiringTomorrowMembers > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('members', 'expiring_tomorrow')}
          className="motion-card-lift flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] px-5 py-4 text-left transition hover:border-amber-500/60 hover:bg-amber-500/[0.12]"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="tnum text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                {stats.expiringTomorrowMembers}{' '}
                {stats.expiringTomorrowMembers === 1 ? 'Member' : 'Members'} Expiring Tomorrow
              </div>
              <div className="mt-0.5 text-xs text-zinc-600 dark:text-[#A1A1AA]">
                Open the 1-click WhatsApp reminder queue to notify them before expiry.
              </div>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs">
            Send Reminders
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {/* Quick Operational Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          style={{ '--stagger-delay': '140ms' } as React.CSSProperties}
          className="surface-card motion-stagger motion-card-lift group flex items-center gap-3 rounded-2xl p-4 text-left hover:border-amber-500/35 dark:hover:bg-[#18181B]"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-500">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Fast Check-In
            </div>
            <div className="truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Quick attendance
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('plans')}
          style={{ '--stagger-delay': '190ms' } as React.CSSProperties}
          className="surface-card motion-stagger motion-card-lift group flex items-center gap-3 rounded-2xl p-4 text-left hover:border-amber-500/35 dark:hover:bg-[#18181B]"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-500">
            <Banknote className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Plans &amp; Fees
            </div>
            <div className="truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Packages &amp; dues
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lockers')}
          style={{ '--stagger-delay': '240ms' } as React.CSSProperties}
          className="surface-card motion-stagger motion-card-lift group flex items-center gap-3 rounded-2xl p-4 text-left hover:border-amber-500/35 dark:hover:bg-[#18181B]"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-400">
            <KeyRound className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="tnum text-xs font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Lockers ({stats.assignedLockers}/{stats.totalLockers})
            </div>
            <div className="truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              {stats.totalLockers === 0
                ? 'No lockers yet — add lockers'
                : `${stats.availableLockers} available${
                    stats.maintenanceLockers > 0 ? `, ${stats.maintenanceLockers} maint.` : ''
                  }`}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('pos')}
          style={{ '--stagger-delay': '290ms' } as React.CSSProperties}
          className="surface-card motion-stagger motion-card-lift group flex items-center gap-3 rounded-2xl p-4 text-left hover:border-amber-500/35 dark:hover:bg-[#18181B]"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-500">
            <Package className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Supplements &amp; Shop
            </div>
            <div className="tnum truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              {stats.totalProducts === 0
                ? 'No products yet — add items'
                : stats.lowStockCount > 0
                  ? `${stats.lowStockCount} low stock (${stats.totalProducts} items)`
                  : `${stats.totalProducts} items in stock`}
            </div>
          </div>
        </button>
      </div>

      {/* Analytics Charts Row (Lazy-loaded Recharts chunk) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          className="motion-stagger lg:col-span-7"
          style={{ '--stagger-delay': '220ms' } as React.CSSProperties}
        >
          <Suspense fallback={<div className="surface-card shimmer-card h-72 rounded-2xl" />}>
            <RevenueCheckinTrendChart data={stats.dailyTrend} currency={cur} />
          </Suspense>
        </div>
        <div
          className="motion-stagger lg:col-span-5"
          style={{ '--stagger-delay': '280ms' } as React.CSSProperties}
        >
          <Suspense fallback={<div className="surface-card shimmer-card h-72 rounded-2xl" />}>
            <SectionBreakdownChart data={stats.sectionBreakdown} currency={cur} />
          </Suspense>
        </div>
      </div>

      {/* Actionable Due & Expiring Soon List with One-Click WhatsApp Reminders */}
      <div className="surface-card rounded-2xl">
        <div className="hairline-b flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Fee Dues &amp; Renewal Alerts
            </h2>
          </div>
          <span className="tnum inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-[#A1A1AA]">
            <Snowflake className="h-3.5 w-3.5 text-sky-400" /> {stats.frozenMembers} Frozen
          </span>
        </div>

        {phoneNotice && (
          <div
            role="alert"
            className="border-b border-amber-500/25 bg-amber-500/10 px-5 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
          >
            {phoneNotice}
          </div>
        )}

        {stats.dueAlertMembers.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500/80" />
            <div className="text-xs font-semibold text-zinc-800 dark:text-[#F4F4F5]">
              All clear — no pending dues or urgent renewals
            </div>
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Members with overdue fees or expiring memberships will appear here for one-click
              WhatsApp follow-up.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
            {stats.dueAlertMembers.map((m) => {
              const waUrl = buildWhatsAppUrl(
                m.phone,
                buildReminderWhatsAppMessage(m, branding),
                branding.whatsapp_country_code || '92'
              );
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-zinc-50 dark:hover:bg-[#18181B]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                        {m.full_name}
                      </span>
                      <span className="tnum font-mono text-xs text-zinc-500 dark:text-[#A1A1AA]">
                        {m.member_code}
                      </span>
                      <SectionBadge section={m.section} />
                      <MemberStatusBadge member={m} />
                    </div>
                    <div className="tnum mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs text-zinc-500 dark:text-[#A1A1AA]">
                      {m.phone && <span>{m.phone}</span>}
                      <span>Valid until {formatDateShort(m.end_date)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {m.due_amount > 0 && (
                      <span className="tnum rounded-lg border border-red-500/25 bg-red-500/12 px-2.5 py-1 text-xs font-semibold text-red-600 dark:text-red-400">
                        Due: {formatCurrency(m.due_amount, cur)}
                      </span>
                    )}
                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-tactile inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    ) : m.phone ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPhoneNotice("Invalid phone number — please edit this member's phone.")
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 hover:bg-amber-500/20 dark:text-amber-300"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Invalid Phone
                      </button>
                    ) : (
                      <span className="rounded-lg border border-zinc-300/60 px-2.5 py-1 text-xs text-zinc-400 dark:border-white/[0.08] dark:text-zinc-500">
                        No phone
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const KpiCard: React.FC<{
  title: string;
  value: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  delayMs?: number;
  onClick?: () => void;
}> = ({ title, value, subtitle, icon: Icon, accent, delayMs = 0, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    style={{ '--stagger-delay': `${delayMs}ms` } as React.CSSProperties}
    className="surface-card motion-stagger motion-card-lift flex flex-col justify-between rounded-2xl p-5 text-left hover:border-amber-500/35 dark:hover:bg-[#18181B]"
  >
    <div className="flex w-full items-start justify-between gap-2.5">
      <div className="min-w-0">
        <div className="text-xs font-medium text-zinc-500 dark:text-[#A1A1AA]">{title}</div>
        <div className="tnum mt-1.5 whitespace-nowrap text-xl font-bold tracking-tight text-zinc-900 2xl:text-2xl dark:text-[#F4F4F5]">
          {value}
        </div>
      </div>
      <div className={`shrink-0 rounded-xl p-2.5 ${accent}`}>
        <Icon className="h-5 w-5" />
      </div>
    </div>
    <div className="tnum mt-3 text-xs text-zinc-500 dark:text-[#A1A1AA]">{subtitle}</div>
  </button>
);
