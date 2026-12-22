import React from 'react';
import { SECTION_META, type Member, type Section } from '@/types/database';
import { getMemberEffectiveStatus } from '@/lib/dateUtils';

export const MemberStatusBadge: React.FC<{
  member: Pick<Member, 'status' | 'end_date'>;
  size?: 'sm' | 'md';
}> = ({ member, size = 'sm' }) => {
  const eff = getMemberEffectiveStatus(member);

  const styles = {
    active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    due_soon: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    frozen: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    expired: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  }[eff];

  const label = {
    active: 'Active',
    due_soon: 'Due Soon',
    frozen: 'Frozen',
    expired: 'Expired',
  }[eff];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${
        size === 'md' ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]'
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
      <span className="inline-flex items-center rounded-md border border-slate-500/30 bg-slate-500/15 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
        Shared
      </span>
    );
  }
  const meta = SECTION_META[section];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
    >
      {meta.short}
    </span>
  );
};
