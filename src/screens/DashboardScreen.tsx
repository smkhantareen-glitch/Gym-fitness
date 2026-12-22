import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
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
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { fetchDashboardStats, type DashboardStats } from '@/services/dataService';
import { formatCurrency, formatDateShort } from '@/lib/dateUtils';
import { buildReminderWhatsAppMessage, buildWhatsAppUrl } from '@/lib/whatsapp';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';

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
  onNavigate: (tab: NavTab) => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({ onNavigate }) => {
  const { activeSection, isOwner } = useAuth();
  const { branding } = useBranding();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  const cur = branding.currency_symbol || 'Rs.';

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
  }, [activeSection]);

  if (loading || !stats) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          title="Active Members"
          value={String(stats.activeMembers)}
          subtitle={`${stats.totalMembers} total • ${stats.dueSoonMembers} expiring in 7d`}
          icon={Users}
          accent="text-indigo-500 bg-indigo-500/10"
          onClick={() => onNavigate('members')}
        />
        <KpiCard
          title="Today's Check-Ins"
          value={String(stats.todayCheckins)}
          subtitle="Offline-first manual desk log"
          icon={UserCheck}
          accent="text-emerald-500 bg-emerald-500/10"
          onClick={() => onNavigate('attendance')}
        />
        <KpiCard
          title="Monthly Revenue"
          value={formatCurrency(stats.monthlyFeeRevenue + stats.monthlyPosRevenue, cur)}
          subtitle={`Fees ${formatCurrency(stats.monthlyFeeRevenue, cur)} + POS ${formatCurrency(stats.monthlyPosRevenue, cur)}`}
          icon={TrendingUp}
          accent="text-sky-500 bg-sky-500/10"
          onClick={() => onNavigate(isOwner ? 'expenses' : 'plans')}
        />
        <KpiCard
          title="Pending Dues"
          value={formatCurrency(stats.totalDueAmount, cur)}
          subtitle={`${stats.expiredMembers} expired • ${stats.frozenMembers} frozen`}
          icon={AlertTriangle}
          accent="text-rose-500 bg-rose-500/10"
          onClick={() => onNavigate('members')}
        />
      </div>

      {/* Quick Operational Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-500/50 dark:border-slate-800 dark:bg-slate-900"
        >
          <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white">Fast Check-In</div>
            <div className="text-[11px] text-slate-500">&lt;200ms offline search</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('plans')}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-500/50 dark:border-slate-800 dark:bg-slate-900"
        >
          <Banknote className="h-5 w-5 text-indigo-500" />
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white">Plans & Fees</div>
            <div className="text-[11px] text-slate-500">Renewals & receipts</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lockers')}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-500/50 dark:border-slate-800 dark:bg-slate-900"
        >
          <KeyRound className="h-5 w-5 text-amber-500" />
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Lockers ({stats.assignedLockers}/{stats.totalLockers})
            </div>
            <div className="text-[11px] text-slate-500">
              {stats.totalLockers === 0
                ? 'No lockers yet — add lockers'
                : `${stats.availableLockers} available${
                    stats.maintenanceLockers > 0 ? ` • ${stats.maintenanceLockers} maint.` : ''
                  }`}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('pos')}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-500/50 dark:border-slate-800 dark:bg-slate-900"
        >
          <Package className="h-5 w-5 text-rose-500" />
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white">Supplements POS</div>
            <div className="text-[11px] text-slate-500">
              {stats.totalProducts === 0
                ? 'No products yet — add items'
                : stats.lowStockCount > 0
                  ? `${stats.lowStockCount} low stock • ${stats.totalProducts} items`
                  : `${stats.totalProducts} items in stock`}
            </div>
          </div>
        </button>
      </div>

      {/* Actionable Due & Expiring Soon List with One-Click WhatsApp Reminders */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Fee Dues & Renewal Alerts — One-Click WhatsApp Follow-Up
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Snowflake className="h-3.5 w-3.5 text-sky-400" /> {stats.frozenMembers} Frozen
            </span>
          </div>
        </div>

        {stats.dueAlertMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            All members are paid up and active!
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {stats.dueAlertMembers.map((m) => {
              const waUrl = buildWhatsAppUrl(
                m.phone,
                buildReminderWhatsAppMessage(m, branding),
                branding.whatsapp_country_code || '92'
              );
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {m.full_name}
                      </span>
                      <span className="font-mono text-xs text-slate-500">{m.member_code}</span>
                      <SectionBadge section={m.section} />
                      <MemberStatusBadge member={m} />
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {m.phone} • Valid until {formatDateShort(m.end_date)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {m.due_amount > 0 && (
                      <span className="rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs font-bold text-rose-600 dark:text-rose-400">
                        Due: {formatCurrency(m.due_amount, cur)}
                      </span>
                    )}
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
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
  onClick?: () => void;
}> = ({ title, value, subtitle, icon: Icon, accent, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-indigo-500/50 dark:border-slate-800 dark:bg-slate-900"
  >
    <div className="flex w-full items-start justify-between gap-3">
      <div>
        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</div>
        <div className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          {value}
        </div>
      </div>
      <div className={`rounded-xl p-2.5 ${accent}`}>
        <Icon className="h-5 w-5" />
      </div>
    </div>
    <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>
  </button>
);
