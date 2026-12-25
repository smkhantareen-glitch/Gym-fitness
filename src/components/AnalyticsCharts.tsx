import React, { useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, BarChart3 } from 'lucide-react';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency } from '@/lib/dateUtils';
import type { DailyTrendPoint, SectionBreakdownPoint } from '@/services/dataService';

interface TrendChartProps {
  data: DailyTrendPoint[];
  currency: string;
}

export const RevenueCheckinTrendChart: React.FC<TrendChartProps> = ({ data, currency }) => {
  const { theme } = useBranding();
  const hasActivity = data.some((d) => d.revenue > 0 || d.checkins > 0);
  const gridColor = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
  const tickColor = theme === 'dark' ? '#71717A' : '#64748B';
  const revenueColor = '#10B981';
  const checkinsColor = '#F59E0B';

  return (
    <div className="surface-card flex flex-col rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            14-Day Revenue &amp; Check-In Trend
          </h3>
          <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
            Daily collections ({currency}) alongside front-desk attendance
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: revenueColor }} />
            Revenue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: checkinsColor }} />
            Check-Ins
          </span>
        </div>
      </div>

      {!hasActivity ? (
        <div className="surface-elevated flex h-56 flex-col items-center justify-center rounded-xl px-4 text-center">
          <Activity className="mb-2 h-7 w-7 text-zinc-500 opacity-60" />
          <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
            No activity logged in the last 14 days
          </div>
          <p className="mt-1 max-w-xs text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
            Record a member check-in, fee receipt, or POS sale to populate your live daily trend.
          </p>
        </div>
      ) : (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="obsidianRevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={revenueColor} stopOpacity={0.32} />
                  <stop offset="95%" stopColor={revenueColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
              <XAxis
                dataKey="label"
                tick={{ fill: tickColor, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                yAxisId="rev"
                orientation="left"
                tick={{ fill: revenueColor, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={46}
                tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
              />
              <YAxis
                yAxisId="att"
                orientation="right"
                tick={{ fill: checkinsColor, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={32}
                allowDecimals={false}
                domain={[0, (dataMax: number) => Math.max(4, Math.ceil(dataMax * 1.2))]}
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                contentStyle={{
                  backgroundColor: theme === 'dark' ? '#18181B' : '#FFFFFF',
                  border:
                    theme === 'dark'
                      ? '1px solid rgba(255,255,255,0.09)'
                      : '1px solid rgba(15,23,42,0.1)',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: theme === 'dark' ? '#F4F4F5' : '#09090B',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.35)',
                }}
                formatter={(value: unknown, name: unknown) => {
                  const num = Number(value ?? 0);
                  if (name === 'revenue') return [formatCurrency(num, currency), 'Revenue'];
                  return [`${num} check-in${num === 1 ? '' : 's'}`, 'Check-Ins'];
                }}
              />
              <Bar
                yAxisId="att"
                dataKey="checkins"
                fill={checkinsColor}
                fillOpacity={0.82}
                radius={[4, 4, 0, 0]}
                maxBarSize={14}
              />
              <Area
                yAxisId="rev"
                type="monotone"
                dataKey="revenue"
                stroke={revenueColor}
                strokeWidth={2}
                fill="url(#obsidianRevGrad)"
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

interface SectionChartProps {
  data: SectionBreakdownPoint[];
  currency: string;
}

export const SectionBreakdownChart: React.FC<SectionChartProps> = ({ data, currency }) => {
  const { theme } = useBranding();
  const [metric, setMetric] = useState<'members' | 'revenue'>('members');
  const hasData = data.some((d) => (metric === 'members' ? d.members > 0 : d.revenue > 0));
  const gridColor = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
  const tickColor = theme === 'dark' ? '#71717A' : '#64748B';

  return (
    <div className="surface-card flex flex-col rounded-2xl p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            Section Breakdown
          </h3>
          <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
            Gym / Boxing / Karate comparison
          </p>
        </div>
        <div className="hairline-border flex rounded-lg bg-zinc-100 p-0.5 text-[11px] font-semibold dark:bg-[#18181B]">
          <button
            type="button"
            onClick={() => setMetric('members')}
            className={`rounded-md px-2.5 py-1 transition ${
              metric === 'members'
                ? 'bg-white text-zinc-900 shadow-2xs dark:bg-[#27272A] dark:text-[#F4F4F5]'
                : 'text-zinc-500 dark:text-[#A1A1AA]'
            }`}
          >
            Members
          </button>
          <button
            type="button"
            onClick={() => setMetric('revenue')}
            className={`rounded-md px-2.5 py-1 transition ${
              metric === 'revenue'
                ? 'bg-white text-zinc-900 shadow-2xs dark:bg-[#27272A] dark:text-[#F4F4F5]'
                : 'text-zinc-500 dark:text-[#A1A1AA]'
            }`}
          >
            Revenue
          </button>
        </div>
      </div>

      {!hasData ? (
        <div className="surface-elevated flex h-56 flex-col items-center justify-center rounded-xl px-4 text-center">
          <BarChart3 className="mb-2 h-7 w-7 text-zinc-500 opacity-60" />
          <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
            No {metric === 'members' ? 'members' : 'monthly revenue'} across sections yet
          </div>
          <p className="mt-1 max-w-xs text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
            Add members or collect payments in Gym, Boxing, or Karate to compare performance.
          </p>
        </div>
      ) : (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
              <XAxis
                dataKey="name"
                tick={{ fill: tickColor, fontSize: 11, fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: tickColor, fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
                tickFormatter={(v) =>
                  metric === 'revenue' && v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
                }
              />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                contentStyle={{
                  backgroundColor: theme === 'dark' ? '#18181B' : '#FFFFFF',
                  border:
                    theme === 'dark'
                      ? '1px solid rgba(255,255,255,0.09)'
                      : '1px solid rgba(15,23,42,0.1)',
                  borderRadius: '12px',
                  fontSize: '12px',
                  color: theme === 'dark' ? '#F4F4F5' : '#09090B',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.35)',
                }}
                formatter={(value: unknown) => {
                  const num = Number(value ?? 0);
                  return metric === 'revenue'
                    ? [formatCurrency(num, currency), 'Monthly Revenue']
                    : [`${num} member${num === 1 ? '' : 's'}`, 'Members'];
                }}
              />
              <Bar dataKey={metric} radius={[8, 8, 0, 0]} maxBarSize={48}>
                {data.map((entry) => (
                  <Cell key={entry.section} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

interface PlSectionChartProps {
  data: Array<{
    name: string;
    revenue: number;
    expenses: number;
    net: number;
    color: string;
  }>;
  currency: string;
}

export const ProfitLossSectionChart: React.FC<PlSectionChartProps> = ({ data, currency }) => {
  const { theme } = useBranding();
  const hasData = data.some((d) => d.revenue > 0 || d.expenses > 0);
  const gridColor = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
  const tickColor = theme === 'dark' ? '#71717A' : '#64748B';

  if (!hasData) {
    return (
      <div className="surface-elevated flex h-52 flex-col items-center justify-center rounded-xl px-4 text-center">
        <BarChart3 className="mb-2 h-7 w-7 text-zinc-500 opacity-60" />
        <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
          No revenue or expenses recorded for this month
        </div>
        <p className="mt-1 max-w-xs text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
          Collect fees, process POS sales, or record expenses to visualize section P&amp;L.
        </p>
      </div>
    );
  }

  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
          <XAxis
            dataKey="name"
            tick={{ fill: tickColor, fontSize: 11, fontWeight: 600 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: tickColor, fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
          />
          <Tooltip
            cursor={{ fill: 'rgba(255,255,255,0.03)' }}
            contentStyle={{
              backgroundColor: theme === 'dark' ? '#18181B' : '#FFFFFF',
              border:
                theme === 'dark'
                  ? '1px solid rgba(255,255,255,0.09)'
                  : '1px solid rgba(15,23,42,0.1)',
              borderRadius: '12px',
              fontSize: '12px',
              color: theme === 'dark' ? '#F4F4F5' : '#09090B',
              boxShadow: '0 10px 25px rgba(0,0,0,0.35)',
            }}
            formatter={(value: unknown, name: unknown) => [
              formatCurrency(Number(value ?? 0), currency),
              name === 'revenue' ? 'Total Revenue' : 'Direct Expenses',
            ]}
          />
          <Bar dataKey="revenue" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={32} />
          <Bar dataKey="expenses" fill="#EF4444" radius={[6, 6, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
