import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, Search, Wrench, X } from 'lucide-react';
import { SectionBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { addDaysISO, formatCurrency, formatDateShort, todayISO, uuidv4 } from '@/lib/dateUtils';
import { fetchLockers, saveLocker, searchMembersFastLocal } from '@/services/dataService';
import type { Locker, LockerStatus, Member, Section } from '@/types/database';

export const LockersScreen: React.FC = () => {
  const { activeSection, isOwner, writableSection } = useAuth();
  const { branding } = useBranding();
  const cur = branding.currency_symbol || 'Rs.';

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
    void searchMembersFastLocal(selected.section, memberSearch, 8).then(setMemberResults);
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['all', `All (${lockers.length})`],
              ['available', `Available (${counts.available})`],
              ['assigned', `Assigned (${counts.assigned})`],
              ['maintenance', `Maintenance (${counts.maintenance})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                statusFilter === key
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setAddingLocker((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" /> Add Locker
        </button>
      </div>

      {addingLocker && (
        <form
          onSubmit={handleAddLocker}
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4"
        >
          <select
            value={newSection}
            disabled={!isOwner}
            onChange={(e) => setNewSection(e.target.value as Section)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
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
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs uppercase dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Create
          </button>
        </form>
      )}

      {/* Visual Locker Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <KeyRound className="mb-3 h-10 w-10 text-slate-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {lockers.length === 0 ? 'No Lockers Found' : `No ${statusFilter} Lockers`}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            {lockers.length === 0
              ? 'Add lockers for this section to start assigning them to members and tracking monthly locker fees.'
              : 'There are currently no lockers matching this status filter.'}
          </p>
          <div className="mt-4 flex gap-2">
            {lockers.length > 0 && statusFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Show All Lockers ({lockers.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddingLocker(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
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
                'border-emerald-500/35 bg-emerald-500/10 hover:border-emerald-500 text-emerald-700 dark:text-emerald-300',
              assigned:
                'border-indigo-500/35 bg-indigo-500/10 hover:border-indigo-500 text-indigo-700 dark:text-indigo-300',
              maintenance:
                'border-amber-500/35 bg-amber-500/10 hover:border-amber-500 text-amber-700 dark:text-amber-300',
            }[l.status];

            return (
              <button
                key={l.id}
                type="button"
                onClick={() => openEditor(l)}
                className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition ${styleMap}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-base font-extrabold">{l.locker_number}</span>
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
                      <div className="truncate font-bold text-slate-900 dark:text-white">
                        {l.member_name || 'Assigned'}
                      </div>
                      <div className="opacity-80">Exp: {formatDateShort(l.expires_at)}</div>
                    </>
                  ) : l.status === 'maintenance' ? (
                    <div className="font-semibold">Under Maintenance</div>
                  ) : (
                    <div className="font-semibold">
                      Available • {formatCurrency(l.monthly_fee, cur)}/mo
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Locker {selected.locker_number} ({selected.section.toUpperCase()})
                </h3>
                <p className="text-xs text-slate-500">Assign member, release, or mark maintenance</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Locker Status
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['available', 'assigned', 'maintenance'] as LockerStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setEditStatus(st)}
                      className={`rounded-xl border py-2 text-xs font-semibold capitalize transition ${
                        editStatus === st
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {editStatus === 'assigned' && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Assign Member
                  </label>
                  {assignedMember && (
                    <div className="flex items-center justify-between rounded-lg bg-indigo-500/15 px-3 py-2 text-xs font-bold text-indigo-600 dark:text-indigo-300">
                      <span>
                        {assignedMember.name} ({assignedMember.code})
                      </span>
                      <button type="button" onClick={() => setAssignedMember(null)}>
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search member by name or code..."
                      className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs dark:border-slate-700 dark:bg-slate-900"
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
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-slate-200/70 dark:hover:bg-slate-700"
                      >
                        <span className="font-medium">{m.full_name}</span>
                        <span className="font-mono text-[11px] text-slate-500">{m.member_code}</span>
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Locker Expiry Date
                    </label>
                    <input
                      type="date"
                      value={editExpires}
                      onChange={(e) => setEditExpires(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Monthly Fee ({cur})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editFee}
                    onChange={(e) => setEditFee(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Notes
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Optional note"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Save Locker
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
