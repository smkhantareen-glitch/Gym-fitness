import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Ban,
  Banknote,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileSpreadsheet,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Snowflake,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';
import { SecureImage } from '@/components/SecureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency, formatDateShort } from '@/lib/dateUtils';
import { buildReminderWhatsAppMessage, buildWhatsAppUrl } from '@/lib/whatsapp';
import {
  archiveMember,
  archiveMembersBulk,
  fetchMembersPage,
  restoreMember,
} from '@/services/dataService';
import type { Member, MemberStatusFilter, ReceiptData } from '@/types/database';

const BulkImportModal = lazy(() =>
  import('@/components/BulkImportModal').then((m) => ({ default: m.BulkImportModal }))
);
const MemberFormModal = lazy(() =>
  import('@/components/MemberFormModal').then((m) => ({ default: m.MemberFormModal }))
);
const CollectFeeModal = lazy(() =>
  import('@/components/FeeAndFreezeModals').then((m) => ({ default: m.CollectFeeModal }))
);
const FreezeMemberModal = lazy(() =>
  import('@/components/FeeAndFreezeModals').then((m) => ({ default: m.FreezeMemberModal }))
);
const SuspendMemberModal = lazy(() =>
  import('@/components/MemberRemovalModals').then((m) => ({ default: m.SuspendMemberModal }))
);
const PermanentDeleteMemberModal = lazy(() =>
  import('@/components/MemberRemovalModals').then((m) => ({
    default: m.PermanentDeleteMemberModal,
  }))
);
const ThermalReceiptModal = lazy(() =>
  import('@/components/ThermalReceiptModal').then((m) => ({ default: m.ThermalReceiptModal }))
);

const PAGE_SIZE = 50;

export const MembersScreen: React.FC = () => {
  const { activeSection, isOwner } = useAuth();
  const { branding, accentColor, accentFg } = useBranding();
  const cur = branding.currency_symbol || 'Rs.';

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MemberStatusFilter>('all');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<Member[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [querySource, setQuerySource] = useState<'supabase' | 'dexie'>('dexie');
  const [loading, setLoading] = useState(true);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [bulkArchiving, setBulkArchiving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Owner-only bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals
  const [editingMember, setEditingMember] = useState<Member | null | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [feeMember, setFeeMember] = useState<Member | null>(null);
  const [freezeTarget, setFreezeTarget] = useState<Member | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<Member | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<Member[] | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [activeSection, statusFilter]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [activeSection, statusFilter, debouncedSearch, page, isOwner]);

  const loadPage = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMembersPage({
        section: activeSection,
        status: statusFilter,
        search: debouncedSearch,
        page,
        pageSize: PAGE_SIZE,
      });
      setRows(res.rows);
      setTotalCount(res.totalCount);
      setQuerySource(res.source);
    } finally {
      setLoading(false);
    }
  }, [activeSection, statusFilter, debouncedSearch, page]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const selectedMembers = useMemo(
    () => (isOwner ? rows.filter((r) => selectedIds.has(r.id)) : []),
    [isOwner, rows, selectedIds]
  );

  const allVisibleSelected = isOwner && rows.length > 0 && selectedMembers.length === rows.length;

  const toggleSelectAll = () => {
    if (!isOwner) return;
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(rows.map((r) => r.id)));
    }
  };

  const toggleSelectRow = (id: string) => {
    if (!isOwner) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleArchive = async (m: Member) => {
    setBusyRowId(m.id);
    try {
      await archiveMember(m);
      showNotice(
        `${m.full_name} (${m.member_code}) archived — hidden from active list with accounting history preserved.`
      );
      await loadPage();
    } finally {
      setBusyRowId(null);
    }
  };

  const handleRestore = async (m: Member) => {
    setBusyRowId(m.id);
    try {
      const restored = await restoreMember(m);
      showNotice(
        `${restored.full_name} (${restored.member_code}) restored as ${restored.status === 'active' ? 'Active' : 'Expired'}.`
      );
      await loadPage();
    } finally {
      setBusyRowId(null);
    }
  };

  const handleBulkArchive = async () => {
    if (!isOwner || selectedMembers.length === 0) return;
    setBulkArchiving(true);
    try {
      const targets = selectedMembers.filter((m) => m.status !== 'archived');
      if (targets.length === 0) {
        setSelectedIds(new Set());
        return;
      }
      await archiveMembersBulk(targets);
      setSelectedIds(new Set());
      showNotice(
        `Archived ${targets.length} selected member${targets.length === 1 ? '' : 's'} without deleting accounting history.`
      );
      await loadPage();
    } finally {
      setBulkArchiving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const startIndex = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(page * PAGE_SIZE, totalCount);
  const colSpan = isOwner ? 6 : 5;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="surface-card flex flex-col gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search members by name, phone, or member code..."
              className="hairline-border w-full rounded-xl bg-zinc-50 py-2.5 pr-4 pl-10 text-sm text-zinc-900 transition focus:border-amber-500/60 focus:outline-none dark:bg-[#18181B] dark:text-[#F4F4F5]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-600 transition hover:bg-emerald-500/20 dark:text-emerald-400"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Excel / CSV Import
            </button>
            <button
              type="button"
              onClick={() => setEditingMember(null)}
              className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold tracking-tight shadow-xs transition"
            >
              <Plus className="h-4 w-4" />
              Add Member
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All Active'],
                ['active', 'Active'],
                ['due_soon', 'Due Soon (≤7d)'],
                ['frozen', 'Frozen'],
                ['expired', 'Expired'],
                ['suspended', 'Suspended'],
                ['archived', 'Archived'],
              ] as Array<[MemberStatusFilter, string]>
            ).map(([key, label]) => {
              const active = statusFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold tracking-tight transition ${
                    active
                      ? 'shadow-2xs'
                      : 'surface-elevated text-zinc-600 hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  }`}
                  style={active ? { backgroundColor: accentColor, color: accentFg } : undefined}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <span className="tnum text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
            Showing {startIndex}–{endIndex} of{' '}
            <strong className="text-zinc-900 dark:text-[#F4F4F5]">
              {totalCount.toLocaleString()}
            </strong>{' '}
            • {querySource === 'supabase' ? 'Live • 50/page' : 'Offline Cache • 50/page'}
          </span>
        </div>
      </div>

      {/* Action Confirmation Notice */}
      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded p-0.5 hover:bg-emerald-500/20"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Owner-Only Bulk Selection Action Bar */}
      {isOwner && selectedMembers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/[0.07] px-4 py-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-[#F4F4F5]">
            <span className="tnum inline-flex h-6 min-w-6 items-center justify-center rounded-lg bg-red-500/20 px-2 font-mono text-xs font-bold text-red-600 dark:text-red-300">
              {selectedMembers.length}
            </span>
            <span>
              member{selectedMembers.length === 1 ? '' : 's'} selected (Owner Bulk Cleanup)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {statusFilter !== 'archived' && (
              <button
                type="button"
                disabled={bulkArchiving}
                onClick={() => void handleBulkArchive()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-400/30 bg-zinc-500/10 px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-500/20 disabled:opacity-50 dark:text-zinc-200"
              >
                <Archive className="h-3.5 w-3.5" />
                {bulkArchiving ? 'Archiving...' : 'Archive Selected'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setDeleteTargets(selectedMembers)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedMembers.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="surface-elevated rounded-xl px-3 py-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="surface-card overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead className="hairline-b bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:bg-[#18181B]/70 dark:text-[#A1A1AA]">
              <tr>
                {isOwner && (
                  <th className="w-10 px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all members on this page"
                      className="h-4 w-4 cursor-pointer rounded border-zinc-400 accent-amber-500"
                    />
                  </th>
                )}
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Section &amp; Plan</th>
                <th className="px-4 py-3 font-semibold">Status &amp; Validity</th>
                <th className="px-4 py-3 font-semibold">Fee / Due</th>
                <th className="px-4 py-3 text-right font-semibold">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {loading ? (
                [1, 2, 3, 4].map((n) => (
                  <tr key={n}>
                    <td colSpan={colSpan} className="px-4 py-3">
                      <div className="shimmer-card h-11 rounded-xl" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Users className="h-8 w-8 text-zinc-500 opacity-50" />
                      <div className="text-xs font-bold text-zinc-800 dark:text-[#F4F4F5]">
                        {statusFilter === 'archived'
                          ? 'No archived members'
                          : statusFilter === 'suspended'
                            ? 'No suspended members'
                            : 'No members match your current filter'}
                      </div>
                      <p className="max-w-sm text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        {statusFilter === 'archived'
                          ? 'Archived members appear here so you can restore them anytime while keeping accounting records intact.'
                          : statusFilter === 'suspended'
                            ? 'Suspended members are blocked from Check-In Desk and can be restored from here.'
                            : 'Register a new member with photo capture or import an Excel/CSV roster.'}
                      </p>
                      {statusFilter !== 'archived' && statusFilter !== 'suspended' && (
                        <button
                          type="button"
                          onClick={() => setEditingMember(null)}
                          className="btn-brand mt-1 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Member
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((m) => {
                  const waUrl = buildWhatsAppUrl(
                    m.phone,
                    buildReminderWhatsAppMessage(m, branding),
                    branding.whatsapp_country_code || '92'
                  );
                  const isSuspended = m.status === 'suspended';
                  const isArchived = m.status === 'archived';
                  const isRowBusy = busyRowId === m.id;
                  const isChecked = isOwner && selectedIds.has(m.id);

                  return (
                    <tr
                      key={m.id}
                      className={`transition hover:bg-zinc-50 dark:hover:bg-[#18181B] ${
                        isChecked ? 'bg-red-500/[0.04] dark:bg-red-500/[0.06]' : ''
                      }`}
                    >
                      {isOwner && (
                        <td className="w-10 px-3 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectRow(m.id)}
                            aria-label={`Select ${m.full_name} (${m.member_code})`}
                            className="h-4 w-4 cursor-pointer rounded border-zinc-400 accent-amber-500"
                          />
                        </td>
                      )}

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="hairline-border h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-[#18181B]">
                            <SecureImage
                              src={m.photo_url}
                              alt={m.full_name}
                              className="h-full w-full object-cover"
                              fallback={
                                <div className="flex h-full w-full items-center justify-center text-zinc-500">
                                  <User className="h-5 w-5" />
                                </div>
                              }
                            />
                          </div>
                          <div>
                            <div className="font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                              {m.full_name}
                              {m.father_name && (
                                <span className="ml-1.5 text-[11px] font-normal text-zinc-500 dark:text-[#A1A1AA]">
                                  S/O {m.father_name}
                                </span>
                              )}
                            </div>
                            <div className="tnum font-mono text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                              {m.member_code} •{' '}
                              {m.phone ? (
                                m.phone
                              ) : (
                                <span className="font-sans text-amber-600 dark:text-amber-400">
                                  No phone
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <SectionBadge section={m.section} />
                          {m.has_pt_addon && (
                            <span className="rounded border border-amber-500/25 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-bold text-amber-500">
                              PT
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                          {m.plan_name || 'Standard Plan'}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <MemberStatusBadge member={m} />
                        <div className="tnum mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                          Ends:{' '}
                          <strong className="text-zinc-800 dark:text-zinc-200">
                            {formatDateShort(m.end_date)}
                          </strong>
                          {m.frozen_days > 0 && ` • Frozen ${m.frozen_days}d`}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        {m.due_amount > 0 ? (
                          <span className="tnum inline-flex rounded-lg border border-red-500/25 bg-red-500/12 px-2.5 py-1 text-xs font-semibold text-red-600 dark:text-red-400">
                            Due: {formatCurrency(m.due_amount, cur)}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-500">Paid Clear</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {isSuspended || isArchived ? (
                            <button
                              type="button"
                              disabled={isRowBusy}
                              title={
                                isSuspended
                                  ? 'Restore / Reactivate Member'
                                  : 'Restore Member to Active List'
                              }
                              onClick={() => void handleRestore(m)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                            >
                              {isArchived ? (
                                <ArchiveRestore className="h-3.5 w-3.5" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              {isRowBusy ? 'Restoring...' : isSuspended ? 'Reactivate' : 'Restore'}
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                title="Collect Fee / Renew"
                                onClick={() => setFeeMember(m)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
                              >
                                <Banknote className="h-3.5 w-3.5" />
                                Fee
                              </button>
                              <button
                                type="button"
                                title={m.status === 'frozen' ? 'Unfreeze' : 'Freeze / Hold'}
                                onClick={() => setFreezeTarget(m)}
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                                  m.status === 'frozen'
                                    ? 'bg-sky-600 text-white hover:bg-sky-500'
                                    : 'surface-elevated text-zinc-700 hover:brightness-110 dark:text-zinc-200'
                                }`}
                              >
                                <Snowflake className="h-3.5 w-3.5" />
                                {m.status === 'frozen' ? 'Unfreeze' : 'Freeze'}
                              </button>
                              {m.phone ? (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Send WhatsApp Reminder"
                                  className="btn-tactile rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-1.5 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </a>
                              ) : (
                                <span
                                  title="No phone number on file"
                                  className="cursor-not-allowed rounded-lg border border-zinc-400/20 bg-zinc-500/5 p-1.5 text-zinc-400 opacity-45"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </span>
                              )}
                            </>
                          )}

                          {!isSuspended && !isArchived && (
                            <button
                              type="button"
                              title="Suspend / Ban Member (Blocks Check-In)"
                              onClick={() => setSuspendTarget(m)}
                              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-600 transition hover:bg-rose-500/20 dark:text-rose-400"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {!isArchived && (
                            <button
                              type="button"
                              disabled={isRowBusy}
                              title="Archive Member (Hides from active list, preserves history)"
                              onClick={() => void handleArchive(m)}
                              className="surface-elevated rounded-lg p-1.5 text-zinc-600 transition hover:text-zinc-900 disabled:opacity-50 dark:text-[#A1A1AA] dark:hover:text-white"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            title="Edit Member"
                            onClick={() => setEditingMember(m)}
                            className="surface-elevated rounded-lg p-1.5 text-zinc-600 transition hover:text-amber-500 dark:text-[#A1A1AA]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>

                          {/* Owner-Only Permanent Delete */}
                          {isOwner && (
                            <button
                              type="button"
                              title="Permanently Delete Member (Owner Only)"
                              onClick={() => setDeleteTargets([m])}
                              className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-600 transition hover:bg-red-500/20 dark:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Side Pagination Footer */}
        <div className="hairline-t flex items-center justify-between px-4 py-3 text-xs">
          <span className="tnum text-zinc-500 dark:text-[#A1A1AA]">
            Page <strong className="text-zinc-900 dark:text-[#F4F4F5]">{page}</strong> of{' '}
            <strong className="text-zinc-900 dark:text-[#F4F4F5]">{totalPages}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="surface-elevated inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="surface-elevated inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition disabled:opacity-40"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Lazy-Loaded Modals (xlsx & forms load on demand) */}
      <Suspense fallback={null}>
        {editingMember !== undefined && (
          <MemberFormModal
            member={editingMember}
            onClose={() => setEditingMember(undefined)}
            onSaved={() => {
              setEditingMember(undefined);
              void loadPage();
            }}
          />
        )}

        {importOpen && (
          <BulkImportModal
            onClose={() => setImportOpen(false)}
            onImported={() => void loadPage()}
          />
        )}

        {feeMember && (
          <CollectFeeModal
            member={feeMember}
            onClose={() => setFeeMember(null)}
            onCompleted={(_updated, newReceipt) => {
              setFeeMember(null);
              setReceipt(newReceipt);
              void loadPage();
            }}
          />
        )}

        {freezeTarget && (
          <FreezeMemberModal
            member={freezeTarget}
            onClose={() => setFreezeTarget(null)}
            onUpdated={() => {
              setFreezeTarget(null);
              void loadPage();
            }}
          />
        )}

        {suspendTarget && (
          <SuspendMemberModal
            member={suspendTarget}
            onClose={() => setSuspendTarget(null)}
            onSuspended={(updated) => {
              setSuspendTarget(null);
              showNotice(
                `${updated.full_name} (${updated.member_code}) suspended — Check-In Desk is now blocked.`
              );
              void loadPage();
            }}
          />
        )}

        {isOwner && deleteTargets && deleteTargets.length > 0 && (
          <PermanentDeleteMemberModal
            members={deleteTargets}
            onClose={() => setDeleteTargets(null)}
            onDeleted={({ deletedCount, photosRemoved }) => {
              setDeleteTargets(null);
              setSelectedIds(new Set());
              showNotice(
                `Permanently deleted ${deletedCount} member${deletedCount === 1 ? '' : 's'}${
                  photosRemoved > 0
                    ? ` and removed ${photosRemoved} private photo${photosRemoved === 1 ? '' : 's'}`
                    : ''
                }.`
              );
              void loadPage();
            }}
            onArchivedInstead={(count) => {
              setDeleteTargets(null);
              setSelectedIds(new Set());
              showNotice(
                `Archived ${count} member${count === 1 ? '' : 's'} instead — all accounting history preserved.`
              );
              void loadPage();
            }}
          />
        )}

        {receipt && <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
      </Suspense>
    </div>
  );
};
