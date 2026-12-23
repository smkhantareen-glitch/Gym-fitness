import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileSpreadsheet,
  MessageCircle,
  Plus,
  Search,
  Snowflake,
  User,
  Users,
} from 'lucide-react';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency, formatDateShort } from '@/lib/dateUtils';
import { buildReminderWhatsAppMessage, buildWhatsAppUrl } from '@/lib/whatsapp';
import { fetchMembersPage } from '@/services/dataService';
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
const ThermalReceiptModal = lazy(() =>
  import('@/components/ThermalReceiptModal').then((m) => ({ default: m.ThermalReceiptModal }))
);

const PAGE_SIZE = 50;

export const MembersScreen: React.FC = () => {
  const { activeSection } = useAuth();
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

  // Modals
  const [editingMember, setEditingMember] = useState<Member | null | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [feeMember, setFeeMember] = useState<Member | null>(null);
  const [freezeTarget, setFreezeTarget] = useState<Member | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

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

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const startIndex = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(page * PAGE_SIZE, totalCount);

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
                ['all', 'All Members'],
                ['active', 'Active'],
                ['due_soon', 'Due Soon (≤7d)'],
                ['frozen', 'Frozen'],
                ['expired', 'Expired'],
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

      {/* Table */}
      <div className="surface-card overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="hairline-b bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:bg-[#18181B]/70 dark:text-[#A1A1AA]">
              <tr>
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
                    <td colSpan={5} className="px-4 py-3">
                      <div className="shimmer-card h-11 rounded-xl" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Users className="h-8 w-8 text-zinc-500 opacity-50" />
                      <div className="text-xs font-bold text-zinc-800 dark:text-[#F4F4F5]">
                        No members match your current filter
                      </div>
                      <p className="max-w-sm text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                        Register a new member with photo capture or import an Excel/CSV roster.
                      </p>
                      <button
                        type="button"
                        onClick={() => setEditingMember(null)}
                        className="btn-brand mt-1 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Member
                      </button>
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
                  return (
                    <tr
                      key={m.id}
                      className="transition hover:bg-zinc-50 dark:hover:bg-[#18181B]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="hairline-border h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-[#18181B]">
                            {m.photo_url ? (
                              <img
                                src={m.photo_url}
                                alt={m.full_name}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-zinc-500">
                                <User className="h-5 w-5" />
                              </div>
                            )}
                          </div>
                          <div>
                            <div className="font-semibold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                              {m.full_name}
                            </div>
                            <div className="tnum font-mono text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                              {m.member_code} • {m.phone}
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
                        <div className="flex items-center justify-end gap-1.5">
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
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Send WhatsApp Reminder"
                            className="btn-tactile rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-1.5 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            title="Edit Member"
                            onClick={() => setEditingMember(m)}
                            className="surface-elevated rounded-lg p-1.5 text-zinc-600 transition hover:text-amber-500 dark:text-[#A1A1AA]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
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

        {receipt && <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />}
      </Suspense>
    </div>
  );
};
