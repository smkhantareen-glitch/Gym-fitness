import React, { useCallback, useEffect, useState } from 'react';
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
} from 'lucide-react';
import { BulkImportModal } from '@/components/BulkImportModal';
import { CollectFeeModal, FreezeMemberModal } from '@/components/FeeAndFreezeModals';
import { MemberFormModal } from '@/components/MemberFormModal';
import { MemberStatusBadge, SectionBadge } from '@/components/StatusBadge';
import { ThermalReceiptModal } from '@/components/ThermalReceiptModal';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency, formatDateShort } from '@/lib/dateUtils';
import { buildReminderWhatsAppMessage, buildWhatsAppUrl } from '@/lib/whatsapp';
import { fetchMembersPage } from '@/services/dataService';
import type { Member, MemberStatusFilter, ReceiptData } from '@/types/database';

const PAGE_SIZE = 50;

export const MembersScreen: React.FC = () => {
  const { activeSection } = useAuth();
  const { branding } = useBranding();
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

  // Debounce server-side search input
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 220);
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
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search 4,000+ members by name, phone, or member code..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-4 pl-10 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Excel / CSV Import
            </button>
            <button
              type="button"
              onClick={() => setEditingMember(null)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500"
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
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === key
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-slate-500">
            Showing {startIndex}–{endIndex} of <strong>{totalCount.toLocaleString()}</strong> •{' '}
            {querySource === 'supabase' ? 'Server Paginated (50/pg)' : 'IndexedDB Cache (50/pg)'}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Section & Plan</th>
                <th className="px-4 py-3">Status & Validity</th>
                <th className="px-4 py-3">Fee / Due</th>
                <th className="px-4 py-3 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    Loading members...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    No members match your current filter.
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
                      className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                            {m.photo_url ? (
                              <img
                                src={m.photo_url}
                                alt={m.full_name}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400">
                                <User className="h-5 w-5" />
                              </div>
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">
                              {m.full_name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {m.member_code} • {m.phone}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <SectionBadge section={m.section} />
                          {m.has_pt_addon && (
                            <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold text-purple-500">
                              PT
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {m.plan_name || 'Standard Plan'}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <MemberStatusBadge member={m} />
                        <div className="mt-1 text-[11px] text-slate-500">
                          Ends: <strong>{formatDateShort(m.end_date)}</strong>
                          {m.frozen_days > 0 && ` • Frozen ${m.frozen_days}d`}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        {m.due_amount > 0 ? (
                          <span className="inline-flex rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs font-bold text-rose-600 dark:text-rose-400">
                            Due: {formatCurrency(m.due_amount, cur)}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            Paid Clear
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            title="Collect Fee / Renew"
                            onClick={() => setFeeMember(m)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Fee
                          </button>
                          <button
                            type="button"
                            title={m.status === 'frozen' ? 'Unfreeze' : 'Freeze / Hold'}
                            onClick={() => setFreezeTarget(m)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                              m.status === 'frozen'
                                ? 'bg-sky-600 text-white hover:bg-sky-500'
                                : 'border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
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
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-1.5 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            title="Edit Member"
                            onClick={() => setEditingMember(m)}
                            className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
          <span className="text-slate-500">
            Page <strong>{page}</strong> of <strong>{totalPages}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"
            >
              <ChevronLeft className="h-4 w-4" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Modals */}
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

      <ThermalReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
};
