import type { Member, MemberStatusFilter, Section } from '@/types/database';
import { SECTION_META } from '@/types/database';

export function uuidv4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function todayISO(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthISO(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function addDaysISO(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function diffDaysISO(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

export function getMonthDateBounds(yearMonth: string): { start: string; end: string } {
  const [y, m] = yearMonth.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(y, m, 0).getDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

/**
 * Computes effective display status for a member including 'due_soon' (expiring in <= 7 days),
 * while preserving explicit 'suspended', 'archived', and 'frozen' lifecycle states.
 */
export function getMemberEffectiveStatus(
  member: Pick<Member, 'status' | 'end_date'>,
  today = todayISO()
): Exclude<MemberStatusFilter, 'all'> {
  if (member.status === 'suspended') return 'suspended';
  if (member.status === 'archived') return 'archived';
  if (member.status === 'frozen') return 'frozen';
  const daysLeft = diffDaysISO(today, member.end_date);
  if (member.status === 'expired' || daysLeft < 0) return 'expired';
  if (daysLeft <= 7) return 'due_soon';
  return 'active';
}

/**
 * Suspended and archived members are strictly blocked from Check-In Desk entry.
 */
export function isMemberCheckInBlocked(member: Pick<Member, 'status'>): boolean {
  return member.status === 'suspended' || member.status === 'archived';
}

/**
 * Computes the restored status when reactivating a suspended or archived member.
 */
export function computeRestoredMemberStatus(
  member: Pick<Member, 'end_date'>,
  today = todayISO()
): 'active' | 'expired' {
  return member.end_date >= today ? 'active' : 'expired';
}

/**
 * Validates the strong confirmation text required before permanent deletion.
 * For single-member deletion, either the member's code or "DELETE" matches.
 * For bulk deletion (no memberCode provided), "DELETE" is required.
 */
export function isPermanentDeleteConfirmed(
  typedValue: string,
  memberCode?: string | null
): boolean {
  const normalized = typedValue.trim().toUpperCase();
  if (!normalized) return false;
  if (normalized === 'DELETE') return true;
  if (memberCode && normalized === memberCode.trim().toUpperCase()) return true;
  return false;
}

export function computeUnfreezeExtension(
  member: Pick<Member, 'end_date' | 'frozen_at' | 'frozen_days'>,
  unfreezeDate = todayISO()
): { daysFrozenNow: number; newEndDate: string; totalFrozenDays: number } {
  const startFreeze = member.frozen_at || unfreezeDate;
  const daysFrozenNow = Math.max(0, diffDaysISO(startFreeze, unfreezeDate));
  const newEndDate = addDaysISO(member.end_date, daysFrozenNow);
  const totalFrozenDays = (member.frozen_days || 0) + daysFrozenNow;
  return { daysFrozenNow, newEndDate, totalFrozenDays };
}

export function normalizeCurrencySymbol(symbol?: string | null): string {
  const trimmed = (symbol ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'Rs.';
  // Collapse accidental duplicate or combined rupee prefixes like "Rs. PKR", "Rs (PKR)", "PKR / Rs.", "Rs. Rs."
  const tokens = trimmed
    .replace(/[()]/g, ' ')
    .split(/[\s/-]+/)
    .filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => /^(?:rs\.?|pkr)$/i.test(t))) {
    return 'Rs.';
  }
  return trimmed;
}

export function formatCurrency(amount: number, symbol = 'Rs.'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const cleanSymbol = normalizeCurrencySymbol(symbol);
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${isNegative ? '-' : ''}${cleanSymbol} ${formatted}`;
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') ? iso : `${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateReceiptNo(prefix: 'FEE' | 'POS' = 'FEE'): string {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}-${ym}-${rand}`;
}

export function generateMemberCode(section: Section, seqHint?: number): string {
  const prefix = SECTION_META[section].prefix;
  const num = seqHint ?? Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}
