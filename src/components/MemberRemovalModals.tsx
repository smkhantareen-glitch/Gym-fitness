import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { SectionBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { isPermanentDeleteConfirmed } from '@/lib/dateUtils';
import {
  archiveMember,
  archiveMembersBulk,
  getMemberRelatedRecordsSummary,
  permanentlyDeleteMembers,
  suspendMember,
  type MemberRelatedRecordsSummary,
} from '@/services/dataService';
import type { Member } from '@/types/database';

/* ============================================================================
   SUSPEND / BAN (SOFT KICK) MODAL — Available to Owner & Section Staff
   ============================================================================ */
interface SuspendMemberModalProps {
  member: Member;
  onClose: () => void;
  onSuspended: (updated: Member) => void;
}

export const SuspendMemberModal: React.FC<SuspendMemberModalProps> = ({
  member,
  onClose,
  onSuspended,
}) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const updated = await suspendMember(member, reason);
      onSuspended(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to suspend member.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPortal>
      <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="hairline-b flex shrink-0 items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2">
            <Ban className="h-5 w-5 shrink-0 text-rose-500" />
            <h3 className="truncate text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Suspend / Ban Member
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div className="surface-elevated rounded-xl p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-zinc-900 dark:text-[#F4F4F5]">
                {member.full_name}
              </span>
              <SectionBadge section={member.section} />
            </div>
            <div className="tnum mt-1 flex items-center gap-2 font-mono text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              <span>{member.member_code}</span>
              <span className="font-sans">{member.phone || 'No phone'}</span>
            </div>
          </div>

          <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
            <div className="font-semibold">What suspending does:</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
              <li>Immediately blocks this member at the Check-In Desk.</li>
              <li>Preserves all payment receipts, POS sales, and attendance logs.</li>
              <li>You can restore / reactivate this member at any time.</li>
            </ul>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-[#A1A1AA]">
              Reason (Optional — saved to member notes)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Code of conduct violation, unpaid balance"
              className="hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-900 focus:border-rose-500/60 focus:outline-none dark:bg-[#18181B] dark:text-[#F4F4F5]"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-2.5 text-xs text-red-500">
              {error}
            </div>
          )}

          <div className="hairline-t flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="surface-elevated rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-60"
            >
              <Ban className="h-3.5 w-3.5" />
              {busy ? 'Suspending...' : 'Confirm Suspend'}
            </button>
          </div>
        </form>
      </div>
    </ModalPortal>
  );
};

/* ============================================================================
   PERMANENT DELETE MODAL — STRICTLY OWNER ONLY (Single & Bulk Cleanup)
   ============================================================================ */
interface PermanentDeleteMemberModalProps {
  members: Member[];
  onClose: () => void;
  onDeleted: (result: { deletedCount: number; photosRemoved: number }) => void;
  onArchivedInstead: (count: number) => void;
}

export const PermanentDeleteMemberModal: React.FC<PermanentDeleteMemberModalProps> = ({
  members,
  onClose,
  onDeleted,
  onArchivedInstead,
}) => {
  const { isOwner } = useAuth();
  const [summary, setSummary] = useState<MemberRelatedRecordsSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [confirmText, setConfirmText] = useState('');
  const [overrideAccounting, setOverrideAccounting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isBulk = members.length > 1;
  const singleMember = members.length === 1 ? members[0] : null;

  useEffect(() => {
    let active = true;
    setLoadingSummary(true);
    void getMemberRelatedRecordsSummary(members.map((m) => m.id))
      .then((res) => {
        if (active) setSummary(res);
      })
      .finally(() => {
        if (active) setLoadingSummary(false);
      });
    return () => {
      active = false;
    };
  }, [members]);

  // Hard UI guard: never render destructive modal for non-owners
  if (!isOwner || members.length === 0) return null;

  const hasAccountingHistory = Boolean(
    summary && (summary.paymentCount > 0 || summary.posSaleCount > 0)
  );
  const textMatches = isPermanentDeleteConfirmed(
    confirmText,
    singleMember ? singleMember.member_code : null
  );
  const canDelete =
    !loadingSummary &&
    !busy &&
    !archiving &&
    textMatches &&
    (!hasAccountingHistory || overrideAccounting);

  const handleArchiveInstead = async () => {
    setError(null);
    setArchiving(true);
    try {
      if (singleMember) {
        await archiveMember(singleMember);
      } else {
        await archiveMembersBulk(members);
      }
      onArchivedInstead(members.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive member(s).');
    } finally {
      setArchiving(false);
    }
  };

  const handlePermanentDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canDelete) return;
    setError(null);
    setBusy(true);
    try {
      const res = await permanentlyDeleteMembers(members, { isOwner });
      onDeleted({ deletedCount: res.deletedCount, photosRemoved: res.photosRemoved });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Permanent deletion failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPortal backdropClassName="bg-black/75 backdrop-blur-sm">
      <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-red-500/35 shadow-2xl">
        <div className="hairline-b flex shrink-0 items-center justify-between gap-3 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldAlert className="h-5 w-5 shrink-0 text-red-500" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold tracking-tight text-red-600 dark:text-red-400">
                {isBulk
                  ? `Permanently Delete ${members.length} Members (Owner Only)`
                  : 'Permanently Delete Member (Owner Only)'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                Irreversible action — removes records from Supabase, private photos, and offline cache.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handlePermanentDelete}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
        >
          {/* Target Summary */}
          {singleMember ? (
            <div className="surface-elevated rounded-xl p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-zinc-900 dark:text-[#F4F4F5]">
                  {singleMember.full_name}
                </span>
                <SectionBadge section={singleMember.section} />
              </div>
              <div className="tnum mt-1 flex items-center gap-2 font-mono text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                <span>{singleMember.member_code}</span>
                <span className="font-sans">{singleMember.phone || 'No phone'}</span>
              </div>
            </div>
          ) : (
            <div className="surface-elevated rounded-xl p-3.5 text-xs">
              <div className="font-bold text-zinc-900 dark:text-[#F4F4F5]">
                Selected for permanent deletion ({members.length} members):
              </div>
              <div className="mt-2 max-h-28 space-y-1 overflow-y-auto pr-1 text-[11px]">
                {members.slice(0, 12).map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg bg-white/60 px-2.5 py-1 dark:bg-[#111114]/70"
                  >
                    <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                      {m.full_name}
                    </span>
                    <span className="tnum font-mono text-zinc-500">{m.member_code}</span>
                  </div>
                ))}
                {members.length > 12 && (
                  <div className="px-2 py-1 text-zinc-500">
                    + {members.length - 12} more member(s)
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Accounting / Related Records Audit */}
          {loadingSummary ? (
            <div className="surface-elevated flex items-center gap-2 rounded-xl p-3.5 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
              Checking linked payment, POS, attendance, and locker records...
            </div>
          ) : hasAccountingHistory && summary ? (
            <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
              <div className="flex items-start gap-2.5 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-bold">Accounting History Detected — Archive Recommended</div>
                  <p className="mt-1 text-[11px] leading-relaxed">
                    Found{' '}
                    <strong>{summary.paymentCount.toLocaleString()} fee payment record(s)</strong>{' '}
                    and <strong>{summary.posSaleCount.toLocaleString()} POS sale(s)</strong> linked
                    to {isBulk ? 'these members' : 'this member'}. Permanent deletion will cascade
                    and erase linked fee payment receipts from P&amp;L reports. Use{' '}
                    <strong>Archive</strong> instead to keep accounting history intact.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={archiving || busy}
                onClick={() => void handleArchiveInstead()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-500/30 disabled:opacity-50 dark:text-amber-200"
              >
                <Archive className="h-3.5 w-3.5" />
                {archiving
                  ? 'Archiving...'
                  : isBulk
                    ? `Archive All ${members.length} Members Instead (Recommended)`
                    : 'Archive Member Instead (Recommended)'}
              </button>

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-red-500/25 bg-red-500/10 p-2.5 text-[11px] text-red-700 dark:text-red-300">
                <input
                  type="checkbox"
                  checked={overrideAccounting}
                  onChange={(e) => setOverrideAccounting(e.target.checked)}
                  className="mt-0.5 rounded border-red-500"
                />
                <span>
                  <strong>Owner Override:</strong> I am cleaning up test or accidental import data
                  and explicitly accept permanently deleting these fee payment records.
                </span>
              </label>
            </div>
          ) : (
            summary && (
              <div className="surface-elevated rounded-xl p-3 text-[11px] text-zinc-600 dark:text-[#A1A1AA]">
                No linked fee payments or POS sales found.
                {summary.attendanceCount > 0 && (
                  <>
                    {' '}
                    <strong>{summary.attendanceCount}</strong> attendance log(s) will be removed.
                  </>
                )}
                {summary.assignedLockerCount > 0 && (
                  <>
                    {' '}
                    <strong>{summary.assignedLockerCount}</strong> assigned locker(s) will be
                    released back to Available.
                  </>
                )}
              </div>
            )
          )}

          {/* Cleanup Scope Notice */}
          <div className="rounded-xl border border-red-500/25 bg-red-500/[0.07] p-3 text-[11px] text-red-600 dark:text-red-300">
            This will permanently delete the selected row(s) from Supabase, remove any private
            photos from <code>member-photos</code>, release assigned lockers, and purge local
            offline Dexie cache.
          </div>

          {/* Strong Confirmation Input */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              {singleMember ? (
                <>
                  Type <code className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono text-red-500">{singleMember.member_code}</code> or{' '}
                  <code className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono text-red-500">DELETE</code> to confirm:
                </>
              ) : (
                <>
                  Type <code className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono text-red-500">DELETE</code> to permanently remove{' '}
                  <strong>{members.length}</strong> selected members:
                </>
              )}
            </label>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={singleMember ? `${singleMember.member_code} or DELETE` : 'DELETE'}
              className="hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2.5 font-mono text-xs uppercase text-zinc-900 focus:border-red-500 focus:outline-none dark:bg-[#18181B] dark:text-[#F4F4F5]"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/12 p-3 text-xs text-red-500">
              {error}
            </div>
          )}

          <div className="hairline-t flex items-center justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="surface-elevated rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canDelete}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {busy
                ? 'Deleting...'
                : isBulk
                  ? `Permanently Delete ${members.length} Members`
                  : 'Permanently Delete'}
            </button>
          </div>
        </form>
      </div>
    </ModalPortal>
  );
};
