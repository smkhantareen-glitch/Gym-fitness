import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, Search, Wrench, X } from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { SectionBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import {
  addDaysISO,
  formatCurrency,
  formatDateShort,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
  todayISO,
  uuidv4,
} from '@/lib/dateUtils';
import { fetchLockers, saveLocker, searchMembersFastLocal } from '@/services/dataService';
import type { Locker, LockerStatus, Member, Section } from '@/types/database';

export const LockersScreen: React.FC = () => {
  const { activeSection, isOwner, writableSection } = useAuth();
  const { branding, accentColor, accentFg } = useBranding();
  const cur = normalizeCurrencySymbol(branding.currency_symbol);

  const [lockers, setLockers] = useState<Locker[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | LockerStatus>('all');
  const [selected, setSelected] = useState<Locker | null>(null);
  const [addingLocker, setAddingLocker] = useState(false);

  // Modal state for editing locker
  const [editStatus, setEditStatus] = useState<LockerStatus>('available');
  const [editFee, setEditFee] = useState(500);
  const [editExpires, setEditExpires] = useState(addDaysISO(todayISO(), 30));
  const [editNotes, setEditNotes] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberResults, setMemberResults] = useState<Member[]>([]);
  const [assignedMember, setAssignedMember] = useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);

  // New locker form
  const [newNumber, setNewNumber] = useState('');
  const [newSection, setNewSection] = useState<Section>(writableSection);

  const loadLockers = async () => {
    setLoading(true);
    try {
      const list = await fetchLockers(activeSection);
      setLockers(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLockers();
    setNewSection(writableSection);
  }, [activeSection, writableSection]);

  useEffect(() => {
    if (!selected) return;
    void searchMembersFastLocal(selected.section, memberSearch, 8, {
      excludeStatuses: ['archived', 'suspended'],
    }).then(setMemberResults);
  }, [selected, memberSearch]);

  const openEditor = (l: Locker) => {
    setSelected(l);
    setEditStatus(l.status);
    setEditFee(l.monthly_fee);
    setEditExpires(l.expires_at || addDaysISO(todayISO(), 30));
    setEditNotes(l.notes || '');
    setMemberSearch('');
    setAssignedMember(
      l.member_id
        ? { id: l.member_id, name: l.member_name || 'Assigned Member', code: l.member_code || '' }
        : null
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const isAssigned = editStatus === 'assigned' && assignedMember;
    await saveLocker({
      ...selected,
      status: editStatus,
      monthly_fee: Number(editFee) || 0,
      member_id: isAssigned ? assignedMember.id : null,
      member_name: isAssigned ? assignedMember.name : null,
      member_code: isAssigned ? assignedMember.code : null,
      assigned_at: isAssigned ? selected.assigned_at || todayISO() : null,
      expires_at: isAssigned ? editExpires : null,
      notes: editNotes.trim() || null,
    });
    setSelected(null);
    await loadLockers();
  };

  const handleAddLocker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNumber.trim()) return;
    await saveLocker({
      id: uuidv4(),
      locker_number: newNumber.trim().toUpperCase(),
      section: isOwner ? newSection : writableSection,
      status: 'available',
      monthly_fee: 500,
    });
    setNewNumber('');
    setAddingLocker(false);
    await loadLockers();
  };

  const filtered = lockers.filter((l) => statusFilter === 'all' || l.status === statusFilter);
  const counts = {
    available: lockers.filter((l) => l.status === 'available').length,
    assigned: lockers.filter((l) => l.status === 'assigned').length,
    maintenance: lockers.filter((l) => l.status === 'maintenance').length,
  };

  return (
    <div className="space-y-4">
      {/* Header & Legend */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `All (${lockers.length})`],
              ['available', `Available (${counts.available})`],
              ['assigned', `Assigned (${counts.assigned})`],
              ['maintenance', `Maintenance (${counts.maintenance})`],
            ] as const
          ).map(([key, label]) => {
            const active = statusFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`tnum rounded-lg px-3 py-1.5 text-xs font-semibold tracking-tight transition ${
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

        <button
          type="button"
          onClick={() => setAddingLocker((v) => !v)}
          className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold tracking-tight"
        >
          <Plus className="h-4 w-4" /> Add Locker
        </button>
      </div>

      {addingLocker && (
        <form
          onSubmit={handleAddLocker}
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4"
        >
          <select
            value={newSection}
            disabled={!isOwner}
            onChange={(e) => setNewSection(e.target.value as Section)}
            className="hairline-border rounded-xl bg-white px-3 py-2 text-xs dark:bg-[#18181B]"
          >
            <option value="gym">Gym</option>
            <option value="boxing">Boxing</option>
            <option value="karate">Karate</option>
          </select>
          <input
            type="text"
            required
            value={newNumber}
            onChange={(e) => setNewNumber(e.target.value)}
            placeholder="Locker # (e.g. G-13)"
            className="hairline-border rounded-xl bg-white px-3 py-2 font-mono text-xs uppercase dark:bg-[#18181B]"
          />
          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            Create
          </button>
        </form>
      )}

      {/* Visual Locker Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="surface-card shimmer-card h-28 rounded-2xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl px-6 py-14 text-center">
          <KeyRound className="mb-3 h-10 w-10 text-zinc-500 opacity-50" />
          <h3 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            {lockers.length === 0 ? 'No Lockers Found' : `No ${statusFilter} Lockers`}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-[#A1A1AA]">
            {lockers.length === 0
              ? 'Add lockers for this section to start assigning them to members and tracking monthly locker fees.'
              : 'There are currently no lockers matching this status filter.'}
          </p>
          <div className="mt-4 flex gap-2">
            {lockers.length > 0 && statusFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="surface-elevated rounded-xl px-4 py-2 text-xs font-semibold text-zinc-700 transition hover:brightness-110 dark:text-[#F4F4F5]"
              >
                Show All Lockers ({lockers.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddingLocker(true)}
              className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            >
              <Plus className="h-4 w-4" /> Add Locker
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {filtered.map((l) => {
            const styleMap = {
              available:
                'border-emerald-500/25 bg-emerald-500/[0.07] hover:border-emerald-500/55 text-emerald-600 dark:text-emerald-400',
              assigned:
                'border-amber-500/30 bg-amber-500/[0.08] hover:border-amber-500/60 text-amber-600 dark:text-amber-400',
              maintenance:
                'border-red-500/25 bg-red-500/[0.07] hover:border-red-500/55 text-red-600 dark:text-red-400',
            }[l.status];

            return (
              <button
                key={l.id}
                type="button"
                onClick={() => openEditor(l)}
                className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition hover:-translate-y-0.5 ${styleMap}`}
              >
                <div className="flex items-center justify-between">
                  <span className="tnum font-mono text-base font-bold">{l.locker_number}</span>
                  {l.status === 'maintenance' ? (
                    <Wrench className="h-4 w-4" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                </div>

                <div className="mt-2">
                  <SectionBadge section={l.section} />
                </div>

                <div className="mt-2.5 text-[11px]">
                  {l.status === 'assigned' ? (
                    <>
                      <div
                        title={
                          l.member_name
                            ? l.member_code
                              ? `${l.member_name} (${l.member_code})`
                              : l.member_name
                            : 'Assigned (tap to link member)'
                        }
                        className="truncate font-bold text-zinc-900 dark:text-[#F4F4F5]"
                      >
                        {l.member_name || (l.member_id ? 'Assigned Member' : 'Tap to link member')}
                      </div>
                      {l.member_code && (
                        <div className="tnum truncate font-mono text-[10px] text-zinc-600 dark:text-[#A1A1AA]">
                          {l.member_code}
                        </div>
                      )}
                      {l.expires_at ? (
                        <div className="tnum mt-0.5 opacity-80">
                          Exp: {formatDateShort(l.expires_at)}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[10px] text-zinc-500 dark:text-[#A1A1AA]/75">
                          No expiry set
                        </div>
                      )}
                    </>
                  ) : l.status === 'maintenance' ? (
                    <div className="font-semibold">Maintenance</div>
                  ) : (
                    <div className="tnum font-semibold">
                      Available — {formatCurrency(l.monthly_fee, cur)}/mo
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Locker Assignment / Edit Modal */}
      {selected && (
        <ModalPortal>
          <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl shadow-2xl">
            <div className="hairline-b flex shrink-0 items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                  Locker {selected.locker_number} ({selected.section.toUpperCase()})
                </h3>
                <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
                  Assign member, release, or mark maintenance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close modal"
                className="shrink-0 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#18181B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                  Locker Status
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['available', 'assigned', 'maintenance'] as LockerStatus[]).map((st) => {
                    const active = editStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setEditStatus(st)}
                        className={`rounded-xl border py-2 text-xs font-semibold capitalize transition ${
                          active
                            ? 'border-transparent'
                            : 'surface-elevated text-zinc-600 dark:text-[#A1A1AA]'
                        }`}
                        style={
                          active ? { backgroundColor: accentColor, color: accentFg } : undefined
                        }
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

              {editStatus === 'assigned' && (
                <div className="surface-elevated space-y-2.5 rounded-xl p-3">
                  <label className="block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                    Assign Member
                  </label>
                  {assignedMember && (
                    <div className="flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/12 px-3 py-2 text-xs font-bold text-amber-600 dark:text-amber-400">
                      <span>
                        {assignedMember.name} ({assignedMember.code})
                      </span>
                      <button type="button" onClick={() => setAssignedMember(null)}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search member by name or code..."
                      className="hairline-border w-full rounded-lg bg-white py-1.5 pr-3 pl-8 text-xs dark:bg-[#111114]"
                    />
                  </div>
                  <div className="max-h-28 space-y-1 overflow-y-auto">
                    {memberResults.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setAssignedMember({ id: m.id, name: m.full_name, code: m.member_code })
                        }
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-zinc-200/70 dark:hover:bg-[#111114]"
                      >
                        <span className="font-medium">{m.full_name}</span>
                        <span className="tnum font-mono text-[11px] text-zinc-500">
                          {m.member_code}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                      Locker Expiry Date
                    </label>
                    <input
                      type="date"
                      value={editExpires}
                      onChange={(e) => setEditExpires(e.target.value)}
                      className="tnum hairline-border w-full rounded-lg bg-white px-2.5 py-1.5 text-xs [color-scheme:light] dark:bg-[#111114] dark:[color-scheme:dark]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                    Monthly Fee ({cur})
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="0"
                    value={editFee === 0 ? '' : editFee}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const { display, numeric } = parseCleanNumberInput(e.target.value);
                      e.currentTarget.value = display;
                      setEditFee(numeric);
                    }}
                    className="tnum hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-[#18181B]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                    Notes
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Optional note"
                    className="hairline-border w-full rounded-xl bg-zinc-50 px-3 py-2 text-xs dark:bg-[#18181B]"
                  />
                </div>
              </div>

              <div className="hairline-t flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="surface-elevated rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-brand rounded-xl px-5 py-2 text-xs font-bold"
                >
                  Save Locker
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
