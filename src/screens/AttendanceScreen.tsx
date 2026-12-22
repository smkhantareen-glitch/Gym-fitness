import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  Search,
  User,
  UserCheck,
  Zap,
} from 'lucide-react';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency, formatDateShort, formatTimeShort, todayISO } from '@/lib/dateUtils';
import {
  fetchTodayAttendance,
  markMemberAttendance,
  searchMembersFastLocal,
} from '@/services/dataService';
import type { AttendanceRecord, Member } from '@/types/database';

export const AttendanceScreen: React.FC = () => {
  const { activeSection, profile } = useAuth();
  const { branding } = useBranding();
  const cur = branding.currency_symbol || 'Rs.';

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

  // Ultra-fast (<200ms, typically <10ms) IndexedDB lookup across thousands of cached members
  useEffect(() => {
    let active = true;
    const t0 = performance.now();
    void searchMembersFastLocal(activeSection, query, 30).then((res) => {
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
    const rec = await markMemberAttendance(member, profile?.id);
    setTodayLogs((prev) => [rec, ...prev]);
    setJustMarkedId(member.id);
    window.setTimeout(() => setJustMarkedId(null), 1600);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && matches.length === 1) {
      e.preventDefault();
      void handleMarkPresent(matches[0]);
      setQuery('');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Fast Check-In Search & Member Cards */}
      <div className="space-y-4 lg:col-span-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Zap className="h-4 w-4 text-amber-500" />
              Instant Front-Desk Check-In
            </span>
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              {searchMs}ms local lookup
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              ref={inputRef}
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type member code, name, or phone (Press Enter on single match)..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pr-4 pl-11 text-base font-medium focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        {/* Member Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {matches.map((m) => {
            const alreadyIn = checkedInTodaySet.has(m.id);
            const justDone = justMarkedId === m.id;
            const hasDue = m.due_amount > 0;

            return (
              <div
                key={m.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 transition dark:bg-slate-900 ${
                  justDone
                    ? 'border-emerald-500 ring-2 ring-emerald-500/30'
                    : hasDue
                      ? 'border-rose-500/40'
                      : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                    {m.photo_url ? (
                      <img
                        src={m.photo_url}
                        alt={m.full_name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-400">
                        <User className="h-8 w-8" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {m.full_name}
                    </div>
                    <div className="font-mono text-xs text-slate-500">
                      {m.member_code} • {m.phone}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <SectionBadge section={m.section} />
                      <MemberStatusBadge member={m} />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      Valid until {formatDateShort(m.end_date)}
                    </div>
                  </div>
                </div>

                {/* Due Amount Warning Banner */}
                {hasDue && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Pending Due Warning: {formatCurrency(m.due_amount, cur)}
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                  {alreadyIn ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" /> Checked in today
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">Not checked in yet</span>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleMarkPresent(m)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white transition ${
                      justDone
                        ? 'bg-emerald-500'
                        : alreadyIn
                          ? 'bg-slate-700 hover:bg-slate-600'
                          : 'bg-indigo-600 hover:bg-indigo-500'
                    }`}
                  >
                    <UserCheck className="h-4 w-4" />
                    {justDone ? 'Marked!' : alreadyIn ? 'Mark Again' : 'Mark Present'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Today's Live Attendance Feed */}
      <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-emerald-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Today's Check-Ins ({todayLogs.length})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">{formatDateShort(todayISO())}</span>
        </div>

        <div className="max-h-[640px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {todayLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No check-ins recorded yet today.
            </div>
          ) : (
            todayLogs.map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                    {log.member_name || 'Member'}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="font-mono">{log.member_code}</span>
                    <SectionBadge section={log.section} />
                    {log.due_snapshot > 0 && (
                      <span className="font-semibold text-rose-500">
                        Due {formatCurrency(log.due_snapshot, cur)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end text-[11px] text-slate-500">
                  <span className="font-mono font-semibold">{formatTimeShort(log.checked_in_at)}</span>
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
