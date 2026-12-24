import React from 'react';
import { SECTION_META, type Member, type Section } from '@/types/database';
import { getMemberEffectiveStatus } from '@/lib/dateUtils';

export const MemberStatusBadge: React.FC<{
  member: Pick<Member, 'status' | 'end_date'>;
  size?: 'sm' | 'md';
}> = ({ member, size = 'sm' }) => {
  const eff = getMemberEffectiveStatus(member);

  const styles = {
    active: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
    due_soon: 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25',
    frozen: 'bg-sky-500/12 text-sky-600 dark:text-sky-400 border-sky-500/25',
    expired: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
    suspended: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35',
    archived: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 border-zinc-500/30',
  }[eff];

  const label = {
    active: 'Active',
    due_soon: 'Due Soon',
    frozen: 'Frozen',
    expired: 'Expired',
    suspended: 'Suspended',
    archived: 'Archived',
  }[eff];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium tracking-tight ${
        size === 'md' ? 'px-2.5 py-0.5 text-xs' : 'px-2 py-0.5 text-[11px]'
      } ${styles}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
};

export const SectionBadge: React.FC<{ section: Section | 'shared' }> = ({ section }) => {
  if (section === 'shared') {
    return (
      <span className="inline-flex items-center rounded-md border border-zinc-500/25 bg-zinc-500/10 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
        Shared
      </span>
    );
  }
  const meta = SECTION_META[section];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${meta.badgeClass}`}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.colorHex }} />
      {meta.short}
    </span>
  );
};
