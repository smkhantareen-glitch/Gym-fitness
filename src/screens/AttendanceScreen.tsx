import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  CloudOff,
  Search,
  User,
  UserCheck,
  Zap,
} from 'lucide-react';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';
import { SecureImage } from '@/components/SecureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  formatCurrency,
  formatDateShort,
  formatTimeShort,
  isMemberCheckInBlocked,
  normalizeCurrencySymbol,
  todayISO,
} from '@/lib/dateUtils';
import {
  fetchTodayAttendance,
  markMemberAttendance,
  searchMembersFastLocal,
} from '@/services/dataService';
import type { AttendanceRecord, Member } from '@/types/database';

export const AttendanceScreen: React.FC = () => {
  const { activeSection, profile } = useAuth();
  const { branding } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Member[]>([]);
  const [searchMs, setSearchMs] = useState(0);
  const [todayLogs, setTodayLogs] = useState<AttendanceRecord[]>([]);
  const [justMarkedId, setJustMarkedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadTodayLogs = useCallback(async () => {
    const logs = await fetchTodayAttendance(activeSection, todayISO());
    setTodayLogs(logs);
  }, [activeSection]);

  useEffect(() => {
    void loadTodayLogs();
  }, [loadTodayLogs]);

  // Ultra-fast (<200ms) local lookup across thousands of cached members
  useEffect(() => {
    let active = true;
    const t0 = performance.now();
    void searchMembersFastLocal(activeSection, query, 30, {
      excludeArchivedWhenEmpty: true,
    }).then((res) => {
      if (active) {
        setMatches(res);
        setSearchMs(Math.max(1, Math.round(performance.now() - t0)));
      }
    });
    return () => {
      active = false;
    };
  }, [activeSection, query]);

  const checkedInTodaySet = useMemo(
    () => new Set(todayLogs.map((l) => l.member_id)),
    [todayLogs]
  );

  const handleMarkPresent = async (member: Member) => {
    if (isMemberCheckInBlocked(member)) return;
    const rec = await markMemberAttendance(member, profile?.id);
    setTodayLogs((prev) => [rec, ...prev]);
    setJustMarkedId(member.id);
    window.setTimeout(() => setJustMarkedId(null), 1800);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && matches.length === 1) {
      e.preventDefault();
      if (isMemberCheckInBlocked(matches[0])) return;
      void handleMarkPresent(matches[0]);
      setQuery('');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:h-[calc(100dvh-7rem)] lg:min-h-[460px] lg:grid-cols-12 lg:overflow-hidden">
      {/* Left: Fast Check-In Search (Pinned) & Scrollable Member Cards */}
      <div className="flex min-h-0 flex-col gap-4 lg:col-span-8">
        <div className="surface-card shrink-0 rounded-2xl p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              <Zap className="h-4 w-4 shrink-0 text-amber-500" />
              Instant Front-Desk Check-In
            </span>
            <span className="tnum shrink-0 whitespace-nowrap rounded-md border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              {searchMs}ms search
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-zinc-500" />
            <input
              ref={inputRef}
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search code, name, or phone (Enter to check in)"
              className="hairline-border w-full rounded-xl bg-zinc-50 py-3 pr-4 pl-11 text-sm font-medium text-zinc-900 transition focus:border-amber-500/60 focus:outline-none dark:bg-[#18181B] dark:text-[#F4F4F5]"
            />
          </div>
        </div>

        {/* Independently Scrollable Member Cards */}
        <div className="min-h-0 flex-1 lg:overflow-y-auto lg:pr-1">
          {matches.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
              <UserCheck className="mb-3 h-10 w-10 text-zinc-500 opacity-50" />
              <div className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                {query.trim() ? 'No matching members found' : 'No members in this section yet'}
              </div>
              <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-[#A1A1AA]">
                {query.trim()
                  ? 'Try searching by a different name, phone number, or member code.'
                  : 'Add members from the Members tab to start marking fast daily check-ins.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 pb-1 sm:grid-cols-2">
            {matches.map((m) => {
              const alreadyIn = checkedInTodaySet.has(m.id);
              const justDone = justMarkedId === m.id;
              const hasDue = m.due_amount > 0;
              const blocked = isMemberCheckInBlocked(m);
              const isSuspended = m.status === 'suspended';

              return (
                <div
                  key={m.id}
                  className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-white p-4 dark:bg-[#111114] ${
                    blocked
                      ? 'border-rose-500/45 bg-rose-500/[0.03] dark:bg-rose-950/15'
                      : justDone
                        ? 'border-emerald-500/70'
                        : hasDue
                          ? 'border-red-500/35 hover:border-red-500/55'
                          : 'border-zinc-200/80 hover:border-amber-500/35 dark:border-white/[0.07] dark:hover:bg-[#18181B]'
                  }`}
                >
                  {/* Brief soft emerald GPU highlight overlay on Mark Present */}
                  {justDone && (
                    <div
                      aria-hidden="true"
                      className="motion-emerald-flash pointer-events-none absolute inset-0 rounded-2xl bg-emerald-500/12 ring-1 ring-inset ring-emerald-400/50"
                    />
                  )}
                  <div className="flex items-start gap-3.5">
                    <div className="hairline-border h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-[#18181B]">
                      <SecureImage
                        src={m.photo_url}
                        alt={m.full_name}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center text-zinc-500">
                            <User className="h-8 w-8" />
                          </div>
                        }
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                        {m.full_name}
                      </div>
                      <div className="tnum font-mono text-xs text-zinc-500 dark:text-[#A1A1AA]">
                        {m.member_code} • {m.phone || 'No phone'}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <SectionBadge section={m.section} />
                        <MemberStatusBadge member={m} />
                      </div>
                      <div className="tnum mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        Valid until {formatDateShort(m.end_date)}
                      </div>
                    </div>
                  </div>

                  {/* Suspended / Archived Check-In Block Banner */}
                  {blocked && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                      <Ban className="h-4 w-4 shrink-0" />
                      <span>
                        {isSuspended
                          ? `Access Blocked — Member Suspended${m.freeze_reason ? ` (${m.freeze_reason})` : ''}`
                          : 'Access Blocked — Member Archived (Restore in Members)'}
                      </span>
                    </div>
                  )}

                  {/* Due Amount Warning Banner */}
                  {hasDue && (
                    <div className="tnum mt-3 flex items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/12 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      Pending Due Warning: {formatCurrency(m.due_amount, cur)}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                    {blocked ? (
                      <span className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-semibold text-rose-500">
                        <Ban className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Check-in disabled</span>
                      </span>
                    ) : alreadyIn ? (
                      <span className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-semibold text-emerald-500">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span className="truncate">Checked in today</span>
                      </span>
                    ) : (
                      <span className="min-w-0 truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        Ready for check-in
                      </span>
                    )}

                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => void handleMarkPresent(m)}
                      className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold tracking-tight ${
                        blocked
                          ? 'cursor-not-allowed border border-rose-500/30 bg-rose-500/10 text-rose-500 opacity-75'
                          : justDone
                            ? 'bg-emerald-500 text-[#09090B] shadow-md shadow-emerald-500/25'
                            : alreadyIn
                              ? 'surface-elevated text-zinc-700 hover:brightness-110 dark:text-[#F4F4F5]'
                              : 'btn-brand shadow-xs'
                      }`}
                    >
                      {blocked ? (
                        <>
                          <Ban className="h-4 w-4 shrink-0" />
                          Blocked
                        </>
                      ) : justDone ? (
                        <>
                          <Check className="motion-check-spring h-4 w-4 shrink-0 stroke-[3]" />
                          Marked Present!
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-4 w-4 shrink-0" />
                          {alreadyIn ? 'Mark Again' : 'Mark Present'}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Today's Live Attendance Feed (Pinned Header + Independent Scroll) */}
      <div className="surface-card flex min-h-0 flex-col overflow-hidden rounded-2xl lg:col-span-4">
        <div className="hairline-b flex shrink-0 items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-emerald-500" />
            <h3 className="tnum whitespace-nowrap text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Today&apos;s Check-Ins ({todayLogs.length})
            </h3>
          </div>
          <span className="tnum shrink-0 whitespace-nowrap text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
            {formatDateShort(todayISO())}
          </span>
        </div>

        <div className="max-h-[520px] min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto dark:divide-white/[0.06] lg:max-h-none">
          {todayLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <Clock className="mb-2 h-8 w-8 text-zinc-500 opacity-50" />
              <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                No check-ins recorded yet today
              </div>
              <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                Mark a member present on the left to build today&apos;s live attendance log.
              </p>
            </div>
          ) : (
            todayLogs.map((log, idx) => (
              <div
                key={log.id}
                className={`flex items-center justify-between gap-2 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-[#18181B] ${
                  idx === 0 && justMarkedId === log.member_id ? 'motion-tab-enter' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-zinc-900 dark:text-[#F4F4F5]">
                    {log.member_name || 'Member'}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                    <span className="tnum font-mono">{log.member_code}</span>
                    <SectionBadge section={log.section} />
                    {log.due_snapshot > 0 && (
                      <span className="tnum font-semibold text-red-500">
                        Due {formatCurrency(log.due_snapshot, cur)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                  <span className="tnum font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                    {formatTimeShort(log.checked_in_at)}
                  </span>
                  {log.synced === false ? (
                    <span className="inline-flex items-center gap-1 text-[10px] text-amber-500">
                      <CloudOff className="h-3 w-3" /> Queued
                    </span>
                  ) : (
                    <span className="text-[10px] text-emerald-500">Synced</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
