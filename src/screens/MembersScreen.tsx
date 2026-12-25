import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { MemberActionsMenu } from '@/components/MemberActionsMenu';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';
import { SecureImage } from '@/components/SecureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  formatCurrency,
  formatDateShort,
  generateReceiptNo,
  getGymDayKey,
  getPktTomorrowISO,
  normalizeCurrencySymbol,
} from '@/lib/dateUtils';
import {
  buildExpiringTomorrowWhatsAppMessage,
  buildReminderWhatsAppMessage,
  buildWhatsAppUrl,
  getRemindedMemberIds,
  hasValidWhatsAppPhone,
  markMemberReminded,
} from '@/lib/whatsapp';
import {
  archiveMember,
  archiveMembersBulk,
  fetchLatestMemberPayment,
  fetchMembersPage,
  restoreMember,
  type MemberSortOption,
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

interface MembersScreenProps {
  filterRequest?: { filter: MemberStatusFilter; nonce: number } | null;
}

export const MembersScreen: React.FC<MembersScreenProps> = ({ filterRequest }) => {
  const { activeSection, isOwner } = useAuth();
  const { branding, accentColor, accentFg } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);
  const countryCode = branding.whatsapp_country_code || '92';
  const gymDayKey = getGymDayKey();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MemberStatusFilter>(
    filterRequest?.filter ?? 'all'
  );
  const [sortBy, setSortBy] = useState<MemberSortOption>('newest');
  const [page, setPage] = useState(1);
  const [remindedIds, setRemindedIds] = useState<Set<string>>(() =>
    getRemindedMemberIds(gymDayKey)
  );

  const [rows, setRows] = useState<Member[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [bulkArchiving, setBulkArchiving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'success' | 'warning' } | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);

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

  const showNotice = useCallback((msg: string, tone: 'success' | 'warning' = 'success') => {
    setNotice({ text: msg, tone });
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
    if (filterRequest?.filter) {
      setStatusFilter(filterRequest.filter);
      setPage(1);
    }
  }, [filterRequest?.nonce, filterRequest?.filter]);

  useEffect(() => {
    setPage(1);
  }, [activeSection, statusFilter, sortBy]);

  useEffect(() => {
    setSelectedIds(new Set());
    tableScrollRef.current?.scrollTo({ top: 0 });
  }, [activeSection, statusFilter, sortBy, debouncedSearch, page, isOwner]);

  const loadPage = useCallback(async () => {
    setLoading(true);
    setRows([]);
    try {
      const res = await fetchMembersPage({
        section: activeSection,
        status: statusFilter,
        search: debouncedSearch,
        sort: sortBy,
        page,
        pageSize: PAGE_SIZE,
      });
      setRows(res.rows);
      setTotalCount(res.totalCount);
    } finally {
      setLoading(false);
    }
  }, [activeSection, statusFilter, debouncedSearch, sortBy, page]);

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

  const handlePrintThermalReceipt = async (m: Member) => {
    setBusyRowId(m.id);
    try {
      const latest = await fetchLatestMemberPayment(m.id);
      if (latest) {
        const items: ReceiptData['items'] = [];
        if (latest.plan_fee > 0) {
          items.push({ label: latest.plan_name || 'Membership Plan', amount: latest.plan_fee });
        }
        if (latest.admission_fee > 0) {
          items.push({ label: 'Admission Fee', amount: latest.admission_fee });
        }
        if (latest.pt_addon_fee > 0) {
          items.push({ label: 'Personal Training Add-On', amount: latest.pt_addon_fee });
        }
        if (items.length === 0) {
          items.push({
            label: latest.plan_name || 'Membership Fee Payment',
            amount: latest.net_amount || latest.amount_paid,
          });
        }
        setReceipt({
          type: 'membership',
          receipt_no: latest.receipt_no,
          date_iso: latest.paid_at,
          section: m.section,
          customer_name: m.full_name,
          member_code: m.member_code,
          phone: m.phone || undefined,
          payment_method: latest.payment_method,
          items,
          subtotal: latest.net_amount + latest.discount,
          discount: latest.discount,
          total: latest.net_amount,
          amount_paid: latest.amount_paid,
          balance_due: latest.due_after,
          valid_until: m.end_date,
          notes: latest.notes || undefined,
        });
        return;
      }

      // Fallback summary receipt when no historical payment row exists yet
      const baseFee = m.monthly_fee ?? m.total_fee ?? 0;
      const paid = m.paid_amount ?? (m.payment_status === 'paid' ? baseFee : 0);
      const due = m.due_amount ?? (m.payment_status === 'pending' ? baseFee : 0);
      setReceipt({
        type: 'membership',
        receipt_no: generateReceiptNo('FEE'),
        date_iso: new Date().toISOString(),
        section: m.section,
        customer_name: m.full_name,
        member_code: m.member_code,
        phone: m.phone || undefined,
        payment_method: 'cash',
        items: [{ label: m.plan_name || 'Membership Fee Summary', amount: baseFee }],
        subtotal: baseFee,
        discount: 0,
        total: baseFee,
        amount_paid: paid,
        balance_due: due,
        valid_until: m.end_date,
        notes: 'Membership fee summary',
      });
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

  const isReminderQueue = statusFilter === 'expiring_tomorrow';
  const remindedOnPageCount = useMemo(
    () => (isReminderQueue ? rows.filter((r) => remindedIds.has(r.id)).length : 0),
    [isReminderQueue, rows, remindedIds]
  );

  const handleMarkReminded = (memberId: string) => {
    const updated = markMemberReminded(memberId, getGymDayKey());
    setRemindedIds(new Set(updated));
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const startIndex = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(page * PAGE_SIZE, totalCount);
  const colSpan = (isOwner ? 6 : 5) + (isReminderQueue ? 1 : 0);

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100dvh-7rem)] lg:min-h-[460px] lg:overflow-hidden">
      {/* Fixed Toolbar: Search, Import/Add, Status Filters & Sort */}
      <div className="surface-card flex shrink-0 flex-col gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, phone, or code..."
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

        {/* Status Filter Pills & Sort */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['expiring_tomorrow', 'Expiring Tomorrow'],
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

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
              <span className="sr-only">Sort members</span>
              <select
                aria-label="Sort members"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as MemberSortOption)}
                className="hairline-border rounded-lg bg-zinc-50 px-2 py-1 text-[11px] font-semibold text-zinc-700 focus:border-amber-500/60 focus:outline-none dark:bg-[#18181B] dark:text-[#F4F4F5]"
              >
                <option value="newest">Sort: Newest &amp; Active</option>
                <option value="expiring">Sort: Expiring Soonest</option>
                <option value="code_asc">Sort: Code (A–Z)</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
              </select>
            </label>

            <span className="tnum text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              {loading ? (
                'Loading members...'
              ) : totalCount === 0 ? (
                '0 members'
              ) : (
                <>
                  {startIndex}–{endIndex} of{' '}
                  <strong className="text-zinc-900 dark:text-[#F4F4F5]">
                    {totalCount.toLocaleString()}
                  </strong>{' '}
                  {totalCount === 1 ? 'member' : 'members'}
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Expiring Tomorrow WhatsApp Queue Banner */}
      {isReminderQueue && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.07] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-zinc-800 dark:text-[#F4F4F5]">
            <MessageCircle className="h-4 w-4 shrink-0 text-emerald-500" />
            <span className="font-semibold">
              Expiring Tomorrow ({formatDateShort(getPktTomorrowISO())})
            </span>
            <span className="text-zinc-500 dark:text-[#A1A1AA]">
              Send 1-click renewal reminders via WhatsApp
            </span>
          </div>
          <span className="tnum rounded-lg border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-1 font-semibold text-emerald-600 dark:text-emerald-400">
            {loading ? 'Checking queue...' : `${remindedOnPageCount} of ${rows.length} reminded today`}
          </span>
        </div>
      )}

      {/* Action Confirmation / Validation Notice */}
      {notice && (
        <div
          role={notice.tone === 'warning' ? 'alert' : 'status'}
          className={`flex shrink-0 items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            notice.tone === 'warning'
              ? 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice.text}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Owner-Only Bulk Selection Action Bar */}
      {isOwner && selectedMembers.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/[0.07] px-4 py-3 text-xs">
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

      {/* Table Card: Sticky Header + Independently Scrollable Rows + Pinned Pagination */}
      <div className="surface-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        <div ref={tableScrollRef} className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[740px] border-separate border-spacing-0 text-left text-xs">
            <thead className="sticky top-0 z-20 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-[#A1A1AA]">
              <tr>
                {isOwner && (
                  <th className="w-9 border-b border-zinc-200/80 bg-zinc-50 px-2.5 py-3 text-center dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all members on this page"
                      className="h-4 w-4 cursor-pointer rounded border border-zinc-300 bg-white accent-emerald-500 dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </th>
                )}
                <th className="border-b border-zinc-200/80 bg-zinc-50 px-3 py-3 font-semibold dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                  Member
                </th>
                <th className="w-[140px] border-b border-zinc-200/80 bg-zinc-50 px-2.5 py-3 font-semibold dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                  Section &amp; Plan
                </th>
                <th className="w-[158px] border-b border-zinc-200/80 bg-zinc-50 px-2.5 py-3 font-semibold dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                  Status &amp; Validity
                </th>
                <th className="w-[136px] border-b border-zinc-200/80 bg-zinc-50 px-2.5 py-3 font-semibold dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                  Fee / Due
                </th>
                {isReminderQueue && (
                  <th className="w-[152px] border-b border-zinc-200/80 bg-zinc-50 px-2.5 py-3 font-semibold dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                    WhatsApp
                  </th>
                )}
                <th className="sticky top-0 right-0 z-30 w-[68px] border-b border-l border-zinc-200/80 bg-zinc-50 px-2.5 py-3 text-right font-semibold dark:border-white/[0.08] dark:bg-[#0B0B0F]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr:not(:last-child)>td]:border-b [&>tr:not(:last-child)>td]:border-zinc-100 dark:[&>tr:not(:last-child)>td]:border-white/[0.06]">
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
                        {statusFilter === 'expiring_tomorrow'
                          ? 'No memberships expiring tomorrow'
                          : statusFilter === 'archived'
                            ? 'No archived members'
                            : statusFilter === 'suspended'
                              ? 'No suspended members'
                              : 'No members match your current filter'}
                      </div>
                      <p className="max-w-sm text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        {statusFilter === 'expiring_tomorrow'
                          ? `No active members have an end date of ${formatDateShort(getPktTomorrowISO())}. Check Due Soon (≤7d) for upcoming renewals.`
                          : statusFilter === 'archived'
                            ? 'Archived members appear here so you can restore them anytime while keeping accounting records intact.'
                            : statusFilter === 'suspended'
                              ? 'Suspended members are blocked from Check-In Desk and can be restored from here.'
                              : 'Register a new member with photo capture or import an Excel/CSV roster.'}
                      </p>
                      {statusFilter !== 'archived' &&
                        statusFilter !== 'suspended' &&
                        statusFilter !== 'expiring_tomorrow' && (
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
                  const waMessage = isReminderQueue
                    ? buildExpiringTomorrowWhatsAppMessage(m, branding)
                    : buildReminderWhatsAppMessage(m, branding);
                  const waUrl = buildWhatsAppUrl(m.phone, waMessage, countryCode);
                  const hasPhone = hasValidWhatsAppPhone(m.phone, countryCode);
                  const alreadyReminded = remindedIds.has(m.id);
                  const isSuspended = m.status === 'suspended';
                  const isArchived = m.status === 'archived';
                  const isRowBusy = busyRowId === m.id;
                  const isChecked = isOwner && selectedIds.has(m.id);

                  return (
                    <tr
                      key={m.id}
                      className={`group transition hover:bg-zinc-50 dark:hover:bg-[#18181B] ${
                        isChecked ? 'bg-red-500/[0.04] dark:bg-red-500/[0.06]' : ''
                      }`}
                    >
                      {isOwner && (
                        <td className="w-9 px-2.5 py-3 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectRow(m.id)}
                            aria-label={`Select ${m.full_name} (${m.member_code})`}
                            className="h-4 w-4 cursor-pointer rounded border border-zinc-300 bg-white accent-emerald-500 dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </td>
                      )}

                      <td className="max-w-[290px] px-3 py-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="hairline-border h-9 w-9 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-[#18181B]">
                            <SecureImage
                              src={m.photo_url}
                              alt={m.full_name}
                              className="h-full w-full object-cover"
                              fallback={
                                <div className="flex h-full w-full items-center justify-center text-zinc-500">
                                  <User className="h-4 w-4" />
                                </div>
                              }
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              title={m.full_name}
                              className="truncate font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]"
                            >
                              {m.full_name}
                            </div>
                            {m.father_name && (
                              <div
                                title={`S/O ${m.father_name}`}
                                className="truncate text-[11px] font-normal text-zinc-500 dark:text-[#A1A1AA]"
                              >
                                S/O {m.father_name}
                              </div>
                            )}
                            <div className="tnum mt-0.5 flex items-center gap-2 truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                              <span className="shrink-0 font-mono">{m.member_code}</span>
                              {m.phone ? (
                                <span className="truncate font-mono">{m.phone}</span>
                              ) : (
                                <span className="truncate font-sans text-amber-600/90 dark:text-amber-400/90">
                                  No phone
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="w-[140px] px-2.5 py-3">
                        <div className="flex items-center gap-1.5">
                          <SectionBadge section={m.section} />
                          {m.has_pt_addon && (
                            <span className="rounded border border-amber-500/25 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-bold text-amber-500">
                              PT
                            </span>
                          )}
                        </div>
                        <div
                          title={m.plan_name || 'Standard Plan'}
                          className="mt-1 max-w-[126px] truncate text-[11px] text-zinc-500 dark:text-[#A1A1AA]"
                        >
                          {m.plan_name || 'Standard Plan'}
                        </div>
                      </td>

                      <td className="w-[158px] px-2.5 py-3">
                        <MemberStatusBadge member={m} />
                        <div className="tnum mt-1 whitespace-nowrap text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                          Ends:{' '}
                          <strong className="text-zinc-800 dark:text-zinc-200">
                            {formatDateShort(m.end_date)}
                          </strong>
                        </div>
                        {m.join_date && (
                          <div className="tnum whitespace-nowrap text-[10px] text-zinc-500/85 dark:text-[#A1A1AA]/80">
                            Joined: {formatDateShort(m.join_date)}
                          </div>
                        )}
                        {m.frozen_days > 0 && (
                          <div className="tnum whitespace-nowrap text-[10px] text-sky-500">
                            Frozen {m.frozen_days}d
                          </div>
                        )}
                      </td>

                      <td className="w-[136px] whitespace-nowrap px-2.5 py-3">
                        {m.due_amount > 0 ? (
                          <span className="tnum inline-flex whitespace-nowrap rounded-lg border border-red-500/25 bg-red-500/12 px-2 py-1 text-xs font-semibold text-red-600 dark:text-red-400">
                            Due: {formatCurrency(m.due_amount, cur)}
                          </span>
                        ) : (
                          <span className="whitespace-nowrap text-xs font-semibold text-emerald-500">
                            Paid Clear
                          </span>
                        )}
                        {m.monthly_fee != null && m.monthly_fee > 0 && (
                          <div className="tnum mt-1 whitespace-nowrap text-[10px] text-zinc-500 dark:text-[#A1A1AA]">
                            Fee: {formatCurrency(m.monthly_fee, cur)}
                          </div>
                        )}
                      </td>

                      {isReminderQueue && (
                        <td className="w-[152px] whitespace-nowrap px-2.5 py-3">
                          {hasPhone && waUrl ? (
                            alreadyReminded ? (
                              <span
                                title="Reminder already opened today"
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                Sent
                              </span>
                            ) : (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleMarkReminded(m.id)}
                                className="btn-tactile inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                              >
                                <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                                Send WhatsApp
                              </a>
                            )
                          ) : m.phone && m.phone.trim() ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  showNotice(
                                    "Invalid phone number — please edit this member's phone.",
                                    'warning'
                                  )
                                }
                                title="Invalid phone number"
                                className="inline-flex items-center rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-500 transition hover:bg-amber-500/20"
                                aria-label="Invalid phone number"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMember(m)}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-600 transition hover:bg-amber-500/20 dark:text-amber-400"
                              >
                                <Phone className="h-3 w-3 shrink-0" />
                                Fix Phone
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled
                                title="Add a valid phone number first"
                                className="inline-flex cursor-not-allowed items-center rounded-lg border border-zinc-200 bg-zinc-100 p-1.5 text-zinc-400 dark:border-white/[0.06] dark:bg-zinc-900 dark:text-zinc-600"
                                aria-label="WhatsApp unavailable — no phone number"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMember(m)}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-600 transition hover:bg-amber-500/20 dark:text-amber-400"
                              >
                                <Phone className="h-3 w-3 shrink-0" />
                                Add Phone
                              </button>
                            </div>
                          )}
                        </td>
                      )}

                      <td
                        className={`sticky right-0 z-10 w-[68px] border-l border-zinc-200/70 px-2.5 py-3 text-right transition-colors dark:border-white/[0.06] ${
                          isChecked
                            ? 'bg-red-50 group-hover:bg-red-100/70 dark:bg-[#191114] dark:group-hover:bg-[#221519]'
                            : 'bg-white group-hover:bg-zinc-50 dark:bg-[#09090B] dark:group-hover:bg-[#18181B]'
                        }`}
                      >
                        <MemberActionsMenu
                          member={m}
                          isOwner={isOwner}
                          whatsappUrl={waUrl}
                          busy={isRowBusy}
                          onInvalidPhone={() =>
                            showNotice(
                              "Invalid phone number — please edit this member's phone.",
                              'warning'
                            )
                          }
                          onEdit={() => setEditingMember(m)}
                          onCollectFee={() => setFeeMember(m)}
                          onPrintReceipt={() => void handlePrintThermalReceipt(m)}
                          onFreezeToggle={() => setFreezeTarget(m)}
                          onSuspendOrReactivate={() => {
                            if (isSuspended) {
                              void handleRestore(m);
                            } else {
                              setSuspendTarget(m);
                            }
                          }}
                          onArchiveOrRestore={() => {
                            if (isArchived) {
                              void handleRestore(m);
                            } else {
                              void handleArchive(m);
                            }
                          }}
                          onDeletePermanently={() => setDeleteTargets([m])}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-Side Pagination Footer (Pinned) */}
        <div className="hairline-t flex shrink-0 items-center justify-between px-4 py-3 text-xs">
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
