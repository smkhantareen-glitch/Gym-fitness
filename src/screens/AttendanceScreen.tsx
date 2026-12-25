import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  CloudOff,
  RotateCcw,
  Search,
  Snowflake,
  User,
  UserCheck,
  Volume2,
  VolumeX,
  X,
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
  getGymDayKey,
  getGymDayWindow,
  getMemberEffectiveStatus,
  isMemberCheckInBlocked,
  normalizeCurrencySymbol,
} from '@/lib/dateUtils';
import {
  isCheckInSoundMuted,
  playCheckInSound,
  setCheckInSoundMuted,
} from '@/lib/soundFeedback';
import {
  fetchTodayAttendance,
  markMemberAttendance,
  refreshMembersCache,
  searchMembersFastLocal,
  undoAttendanceRecord,
} from '@/services/dataService';
import type { AttendanceRecord, Member, ReceiptData } from '@/types/database';

const CollectFeeModal = lazy(() =>
  import('@/components/FeeAndFreezeModals').then((m) => ({ default: m.CollectFeeModal }))
);
const ThermalReceiptModal = lazy(() =>
  import('@/components/ThermalReceiptModal').then((m) => ({ default: m.ThermalReceiptModal }))
);

interface DeskToast {
  id: number;
  tone: 'info' | 'warning' | 'error' | 'success';
  message: string;
}

export const AttendanceScreen: React.FC = () => {
  const { activeSection, isOwner, profile } = useAuth();
  const { branding } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [currentGymDay, setCurrentGymDay] = useState<string>(() => getGymDayKey());
  const [selectedLogDay, setSelectedLogDay] = useState<string>(() => getGymDayKey());

  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Member[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [searchVersion, setSearchVersion] = useState(0);

  const [todayLogs, setTodayLogs] = useState<AttendanceRecord[]>([]);
  const [pastLogs, setPastLogs] = useState<AttendanceRecord[]>([]);
  const [loadingPast, setLoadingPast] = useState(false);

  const [justMarkedId, setJustMarkedId] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [muted, setMuted] = useState<boolean>(() => isCheckInSoundMuted());
  const [toast, setToast] = useState<DeskToast | null>(null);

  // Direct Collect Fee + Thermal Receipt modals (React Portals)
  const [feeMember, setFeeMember] = useState<Member | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const isViewingToday = selectedLogDay === currentGymDay;

  const showToast = useCallback((message: string, tone: DeskToast['tone'] = 'info') => {
    setToast({ id: Date.now(), tone, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Automatic 5:00 AM Asia/Karachi (PKT) Gym Day rollover timer
  useEffect(() => {
    const win = getGymDayWindow(currentGymDay);
    const delay = Math.min(win.nextRolloverMs + 1500, 2_147_483_000);
    const timer = window.setTimeout(() => {
      const nextDay = getGymDayKey();
      if (nextDay !== currentGymDay) {
        setSelectedLogDay((prev) => (prev === currentGymDay ? nextDay : prev));
        setCurrentGymDay(nextDay);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [currentGymDay]);

  // Load current Gym Day live check-ins
  const loadTodayLogs = useCallback(async () => {
    const logs = await fetchTodayAttendance(activeSection, currentGymDay);
    setTodayLogs(logs);
  }, [activeSection, currentGymDay]);

  useEffect(() => {
    void loadTodayLogs();
  }, [loadTodayLogs]);

  // Load read-only past date logs when Owner selects an earlier day
  useEffect(() => {
    if (isViewingToday) {
      setPastLogs([]);
      setLoadingPast(false);
      return;
    }
    let active = true;
    setLoadingPast(true);
    void fetchTodayAttendance(activeSection, selectedLogDay)
      .then((logs) => {
        if (active) setPastLogs(logs);
      })
      .finally(() => {
        if (active) setLoadingPast(false);
      });
    return () => {
      active = false;
    };
  }, [activeSection, selectedLogDay, isViewingToday]);

  // Refresh local member cache in the background on mount / section change so Check-In Desk
  // always reflects fresh fee renewals, status updates, and edits from other tabs or devices.
  useEffect(() => {
    let active = true;
    setMatches([]);
    setLoadingMembers(true);
    void refreshMembersCache(activeSection).then((refreshed) => {
      if (active && refreshed) {
        setSearchVersion((v) => v + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [activeSection]);

  // Ultra-fast (<200ms) local lookup across thousands of cached members
  useEffect(() => {
    let active = true;
    void searchMembersFastLocal(activeSection, query, 30, {
      excludeArchivedWhenEmpty: true,
    })
      .then((res) => {
        if (active) {
          setMatches(res);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingMembers(false);
        }
      });
    return () => {
      active = false;
    };
  }, [activeSection, query, searchVersion]);

  // Keep search box focused for rapid USB QR / barcode scanning on desk load
  useEffect(() => {
    if (!feeMember && !receipt) {
      inputRef.current?.focus();
    }
  }, [feeMember, receipt]);

  const checkedInTodayMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const log of todayLogs) {
      if (!map.has(log.member_id)) {
        map.set(log.member_id, log);
      }
    }
    return map;
  }, [todayLogs]);

  const displayedLogs = isViewingToday ? todayLogs : pastLogs;

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      setCheckInSoundMuted(next);
      return next;
    });
  };

  const handleMarkPresent = async (member: Member) => {
    const effStatus = getMemberEffectiveStatus(member, currentGymDay);
    const blocked = isMemberCheckInBlocked(member);
    const isFrozen = member.status === 'frozen';

    if (blocked || isFrozen) {
      playCheckInSound('blocked');
      showToast(
        isFrozen
          ? `${member.full_name} is Frozen — unfreeze membership before check-in.`
          : member.status === 'suspended'
            ? `Check-in blocked — ${member.full_name} is Suspended.`
            : `Check-in blocked — ${member.full_name} is Archived.`,
        'error'
      );
      inputRef.current?.focus();
      return;
    }

    // Duplicate check-in guard for the active 5:00 AM PKT Gym Day
    const existing = checkedInTodayMap.get(member.id);
    if (existing) {
      playCheckInSound('warning');
      showToast(
        `${member.full_name}: Already checked in at ${formatTimeShort(existing.checked_in_at)}`,
        'warning'
      );
      inputRef.current?.focus();
      return;
    }

    const hasWarning = member.due_amount > 0 || effStatus === 'expired';
    playCheckInSound(hasWarning ? 'warning' : 'active');

    const rec = await markMemberAttendance(member, profile?.id, {
      onSynced: (syncedRecordId) => {
        setTodayLogs((prev) =>
          prev.map((l) => (l.id === syncedRecordId ? { ...l, synced: true } : l))
        );
      },
    });

    setTodayLogs((prev) => [rec, ...prev.filter((l) => l.id !== rec.id)]);
    setJustMarkedId(member.id);
    window.setTimeout(() => setJustMarkedId(null), 1800);
    inputRef.current?.focus();
  };

  const handleUndoCheckIn = async (log: AttendanceRecord) => {
    if (!isViewingToday || undoingId === log.id) return;
    setUndoingId(log.id);
    try {
      await undoAttendanceRecord(log);
      setTodayLogs((prev) => prev.filter((item) => item.id !== log.id));
      showToast(`Removed check-in for ${log.member_name || log.member_code || 'member'}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not undo check-in.', 'error');
    } finally {
      setUndoingId(null);
      inputRef.current?.focus();
    }
  };

  // USB QR / Barcode Scanner Mode: pressing Enter on exact member code (or single match) checks in immediately
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const cleaned = query.trim().toLowerCase();
    if (!cleaned) return;

    const exactCodeMatch = matches.find((m) => m.member_code.trim().toLowerCase() === cleaned);
    const target = exactCodeMatch ?? (matches.length === 1 ? matches[0] : null);
    if (!target) return;

    e.preventDefault();
    void handleMarkPresent(target);
    setQuery('');
    inputRef.current?.focus();
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:h-[calc(100dvh-7rem)] lg:min-h-[460px] lg:grid-cols-12 lg:overflow-hidden">
      {/* Left: Fast Check-In Search (Pinned) & Scrollable Member Cards */}
      <div className="flex min-h-0 min-w-0 flex-col gap-4 lg:col-span-8">
        <div className="surface-card shrink-0 rounded-2xl p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              <Zap className="h-4 w-4 shrink-0 text-amber-500" />
              Instant Front-Desk Check-In
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute check-in sounds' : 'Mute check-in sounds'}
                aria-pressed={muted}
                title={muted ? 'Sound muted — click to enable audio cues' : 'Audio cues enabled — click to mute'}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                  muted
                    ? 'border-zinc-300 bg-zinc-100 text-zinc-500 dark:border-white/[0.08] dark:bg-[#18181B] dark:text-[#A1A1AA]'
                    : 'border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400'
                }`}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound'}</span>
              </button>
            </div>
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

          {/* Non-blocking Status / Duplicate Check-In Toast */}
          {toast && (
            <div
              role="status"
              className={`mt-2.5 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                toast.tone === 'error'
                  ? 'border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-300'
                  : toast.tone === 'warning'
                    ? 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                    : toast.tone === 'success'
                      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'border-zinc-300/70 bg-zinc-100 text-zinc-700 dark:border-white/[0.1] dark:bg-[#18181B] dark:text-zinc-200'
              }`}
            >
              <span className="truncate">{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="shrink-0 rounded p-0.5 opacity-75 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Independently Scrollable Member Cards */}
        <div className="min-h-0 min-w-0 flex-1 lg:overflow-y-auto lg:pr-1">
          {loadingMembers && matches.length === 0 ? (
            <div className="grid grid-cols-1 gap-3 pb-1 md:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="surface-card shimmer-card h-44 rounded-2xl p-4" />
              ))}
            </div>
          ) : matches.length === 0 ? (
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
            <div className="grid grid-cols-1 gap-3 pb-1 md:grid-cols-2">
              {matches.map((m) => {
                const existingCheckIn = checkedInTodayMap.get(m.id);
                const alreadyIn = Boolean(existingCheckIn);
                const justDone = justMarkedId === m.id;
                const effStatus = getMemberEffectiveStatus(m, currentGymDay);
                const hasDue = m.due_amount > 0;
                const isExpired = effStatus === 'expired';
                const blocked = isMemberCheckInBlocked(m);
                const isSuspended = m.status === 'suspended';
                const isFrozen = m.status === 'frozen';
                const showCollectFee = !blocked && !isFrozen && (hasDue || isExpired);

                return (
                  <div
                    key={m.id}
                    className={`relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-white p-4 dark:bg-[#111114] ${
                      blocked
                        ? 'border-rose-500/45 bg-rose-500/[0.03] dark:bg-rose-950/15'
                        : isFrozen
                          ? 'border-sky-500/35 bg-sky-500/[0.03] dark:bg-sky-950/10'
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
                        <div className="tnum mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-[#A1A1AA]">
                          <span className="font-mono">{m.member_code}</span>
                          {m.phone ? (
                            <span className="truncate font-mono">{m.phone}</span>
                          ) : (
                            <span className="text-amber-600/90 dark:text-amber-400/90">No phone</span>
                          )}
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

                    {/* Frozen Notice Banner */}
                    {isFrozen && (
                      <div className="mt-3 flex items-center gap-2 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-600 dark:text-sky-300">
                        <Snowflake className="h-4 w-4 shrink-0" />
                        <span>Membership Frozen — unfreeze before check-in</span>
                      </div>
                    )}

                    {/* Due Amount / Expired Warning Banner with Direct Collect Fee Action */}
                    {hasDue && (
                      <div className="tnum mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/25 bg-red-500/12 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span className="truncate">
                            Pending Due: {formatCurrency(m.due_amount, cur)}
                          </span>
                        </span>
                        {showCollectFee && (
                          <button
                            type="button"
                            onClick={() => setFeeMember(m)}
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Collect Fee
                          </button>
                        )}
                      </div>
                    )}

                    {/* Expired (no due) Direct Collect Fee Strip */}
                    {!hasDue && isExpired && showCollectFee && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        <span className="truncate">Membership Expired</span>
                        <button
                          type="button"
                          onClick={() => setFeeMember(m)}
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          Collect Fee
                        </button>
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
                      {blocked ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-rose-500">
                          <Ban className="h-3.5 w-3.5 shrink-0" />
                          Blocked
                        </span>
                      ) : isFrozen ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-sky-400">
                          <Snowflake className="h-3.5 w-3.5 shrink-0" />
                          Frozen
                        </span>
                      ) : justDone ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          Checked in
                        </span>
                      ) : alreadyIn && existingCheckIn ? (
                        <span className="tnum inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          Checked at {formatTimeShort(existingCheckIn.checked_in_at)}
                        </span>
                      ) : (
                        <span className="whitespace-nowrap text-xs font-medium text-zinc-500 dark:text-[#A1A1AA]">
                          Ready
                        </span>
                      )}

                      {blocked || isFrozen ? (
                        <button
                          type="button"
                          onClick={() => void handleMarkPresent(m)}
                          className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-bold tracking-tight ${
                            isFrozen
                              ? 'border-sky-500/35 bg-sky-500/10 text-sky-400'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-500'
                          }`}
                        >
                          {isFrozen ? (
                            <>
                              <Snowflake className="h-4 w-4 shrink-0" />
                              Frozen
                            </>
                          ) : (
                            <>
                              <Ban className="h-4 w-4 shrink-0" />
                              Blocked
                            </>
                          )}
                        </button>
                      ) : justDone ? (
                        <span className="relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold tracking-tight text-[#09090B] shadow-md shadow-emerald-500/25">
                          <Check className="motion-check-spring h-4 w-4 shrink-0 stroke-[3]" />
                          Marked Present!
                        </span>
                      ) : alreadyIn && existingCheckIn ? (
                        <button
                          type="button"
                          disabled={undoingId === existingCheckIn.id}
                          onClick={() => void handleUndoCheckIn(existingCheckIn)}
                          title={`Undo check-in from ${formatTimeShort(existingCheckIn.checked_in_at)}`}
                          className="relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-zinc-300 bg-zinc-100 px-3 py-1.5 text-xs font-semibold tracking-tight text-zinc-700 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 disabled:opacity-40 dark:border-white/[0.1] dark:bg-[#18181B] dark:text-zinc-300 dark:hover:border-red-500/40 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          {undoingId === existingCheckIn.id ? 'Undoing...' : 'Undo'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleMarkPresent(m)}
                          className="btn-brand relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold tracking-tight shadow-xs"
                        >
                          <UserCheck className="h-4 w-4 shrink-0" />
                          Mark Present
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Today's Live Attendance Feed (Pinned Stacked Header + Independent Scroll) */}
      <div className="surface-card flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl lg:col-span-4">
        <div className="hairline-b shrink-0 space-y-2 px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-emerald-500" />
              <h3 className="tnum truncate text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                {isViewingToday
                  ? `Today's Check-Ins (${displayedLogs.length})`
                  : `Check-Ins (${displayedLogs.length})`}
              </h3>
            </div>
            {!isViewingToday && (
              <button
                type="button"
                onClick={() => setSelectedLogDay(currentGymDay)}
                className="shrink-0 whitespace-nowrap rounded-md border border-amber-500/30 bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-600 transition hover:bg-amber-500/20 dark:text-amber-400"
              >
                Today
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              {isViewingToday ? 'Resets daily at 5:00 AM PKT' : 'Past log (read-only)'}
            </span>

            {isOwner ? (
              <label className="inline-flex items-center">
                <span className="sr-only">Select attendance log date</span>
                <input
                  type="date"
                  aria-label="Attendance log date"
                  max={currentGymDay}
                  value={selectedLogDay}
                  onChange={(e) => {
                    if (e.target.value) setSelectedLogDay(e.target.value);
                  }}
                  className="tnum hairline-border rounded-lg bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 [color-scheme:light] focus:border-amber-500/60 focus:outline-none dark:bg-[#18181B] dark:text-[#F4F4F5] dark:[color-scheme:dark]"
                />
              </label>
            ) : (
              <span className="tnum whitespace-nowrap text-[11px] font-medium text-zinc-500 dark:text-[#A1A1AA]">
                {formatDateShort(currentGymDay)}
              </span>
            )}
          </div>
        </div>

        <div className="max-h-[520px] min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto dark:divide-white/[0.06] lg:max-h-none">
          {loadingPast ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="shimmer-card h-12 rounded-xl" />
              ))}
            </div>
          ) : displayedLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <Clock className="mb-2 h-8 w-8 text-zinc-500 opacity-50" />
              <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                {isViewingToday
                  ? 'No check-ins recorded yet today'
                  : `No check-ins on ${formatDateShort(selectedLogDay)}`}
              </div>
              <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                {isViewingToday
                  ? "Mark a member present on the left to build today's live attendance log."
                  : 'Select another date above or switch back to Today for live check-ins.'}
              </p>
            </div>
          ) : (
            displayedLogs.map((log, idx) => (
              <div
                key={log.id}
                className={`flex items-center justify-between gap-2 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-[#18181B] ${
                  isViewingToday && idx === 0 && justMarkedId === log.member_id
                    ? 'motion-tab-enter'
                    : ''
                }`}
              >
                <div className="min-w-0 flex-1">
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
                <div className="flex shrink-0 items-center gap-2">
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

                  {isViewingToday && (
                    <button
                      type="button"
                      disabled={undoingId === log.id}
                      onClick={() => void handleUndoCheckIn(log)}
                      title="Undo check-in"
                      aria-label={`Undo check-in for ${log.member_name || log.member_code || 'member'}`}
                      className="rounded-lg p-1 text-zinc-400 transition hover:bg-red-500/12 hover:text-red-500 disabled:opacity-40 dark:text-zinc-500 dark:hover:text-red-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Direct Collect Fee & Thermal Receipt Modals (Portaled to document.body) */}
      <Suspense fallback={null}>
        {feeMember && (
          <CollectFeeModal
            member={feeMember}
            onClose={() => setFeeMember(null)}
            onCompleted={(updated, newReceipt) => {
              setFeeMember(null);
              setMatches((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
              setSearchVersion((v) => v + 1);
              setReceipt(newReceipt);
              showToast(`Payment recorded for ${updated.full_name}.`, 'success');
            }}
          />
        )}
        {receipt && <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
      </Suspense>
    </div>
  );
};
