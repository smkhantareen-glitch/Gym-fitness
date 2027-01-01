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

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Asia/Karachi = UTC+5 (no DST)
const GYM_DAY_ROLLOVER_MS = 5 * 60 * 60 * 1000; // 5:00 AM PKT daily rollover

export interface GymDayWindow {
  gymDayKey: string;
  /** Inclusive UTC ISO timestamp for 05:00:00.000 PKT on gymDayKey */
  startISO: string;
  /** Inclusive UTC ISO timestamp for 04:59:59.999 PKT the next day */
  endISO: string;
  /** Milliseconds from `now` until the next 5:00 AM PKT rollover */
  nextRolloverMs: number;
}

/**
 * Computes the "Gym Day" key (YYYY-MM-DD) in Asia/Karachi (PKT, UTC+5),
 * shifted back by 5 hours so each operational gym day runs
 * 5:00 AM PKT through 4:59:59.999 AM PKT the next morning.
 */
export function getGymDayKey(date: Date = new Date()): string {
  const shiftedMs = date.getTime() + PKT_OFFSET_MS - GYM_DAY_ROLLOVER_MS;
  const d = new Date(shiftedMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Maps an ISO timestamp string (e.g. paid_at, sold_at, checked_in_at) to its
 * Asia/Karachi (PKT) 5:00 AM Gym Day key (YYYY-MM-DD).
 * Falls back cleanly if given a plain YYYY-MM-DD date string.
 */
export function getGymDayKeyFromTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return getGymDayKey(parsed);
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Karachi (PKT, UTC+5).
 */
export function getPktTodayISO(date: Date = new Date()): string {
  const d = new Date(date.getTime() + PKT_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Returns tomorrow's calendar date (YYYY-MM-DD) in Asia/Karachi (PKT, UTC+5).
 */
export function getPktTomorrowISO(date: Date = new Date()): string {
  return addDaysISO(getPktTodayISO(date), 1);
}

/**
 * Returns the UTC start/end ISO timestamps covering a 5:00 AM PKT -> 4:59:59.999 AM PKT
 * Gym Day window, plus milliseconds remaining until the next 5:00 AM PKT rollover.
 */
export function getGymDayWindow(gymDayKey?: string, now: Date = new Date()): GymDayWindow {
  const key = gymDayKey || getGymDayKey(now);
  const [y, m, d] = key.split('-').map(Number);
  // 05:00:00.000 PKT on YYYY-MM-DD expressed in UTC ms
  const startMs = Date.UTC(y, m - 1, d, 5, 0, 0, 0) - PKT_OFFSET_MS;
  const endMs = startMs + 24 * 60 * 60 * 1000 - 1;

  // Compute ms until next 5:00 AM PKT relative to `now`
  const currentKey = getGymDayKey(now);
  const [cy, cm, cd] = currentKey.split('-').map(Number);
  const currentStartMs = Date.UTC(cy, cm - 1, cd, 5, 0, 0, 0) - PKT_OFFSET_MS;
  const nextRolloverAt = currentStartMs + 24 * 60 * 60 * 1000;
  const nextRolloverMs = Math.max(1000, nextRolloverAt - now.getTime());

  return {
    gymDayKey: key,
    startISO: new Date(startMs).toISOString(),
    endISO: new Date(endMs).toISOString(),
    nextRolloverMs,
  };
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
): Exclude<MemberStatusFilter, 'all' | 'expiring_tomorrow'> {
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
 * Computes updated start_date, end_date, and status when collecting a fee payment.
 * Works both when a catalog plan is chosen AND when renewing with a custom duration
 * (e.g., when a section has no plans configured yet, defaulting to 30 days).
 */
export function computeMembershipRenewal(
  member: Pick<Member, 'status' | 'start_date' | 'end_date'>,
  options: {
    isDueOnlyPayment: boolean;
    durationDays?: number | null;
    dueAfter: number;
    today?: string;
  }
): { start_date: string; end_date: string; status: Member['status'] } {
  const today = options.today || getPktTodayISO();
  let start_date = member.start_date;
  let end_date = member.end_date;
  let status = member.status;

  if (!options.isDueOnlyPayment) {
    const safeDuration = Math.max(1, Math.round(options.durationDays || 30));
    const extendFromCurrent = Boolean(
      member.end_date && member.end_date >= today && member.status === 'active'
    );
    const baseDate = extendFromCurrent ? member.end_date : today;
    start_date = extendFromCurrent ? member.start_date : today;
    end_date = addDaysISO(baseDate, safeDuration);
    // Preserve suspension/archive state until explicitly restored
    status =
      member.status === 'suspended' || member.status === 'archived' ? member.status : 'active';
  } else if (options.dueAfter === 0 && member.status === 'expired' && member.end_date >= today) {
    status = 'active';
  }

  return { start_date, end_date, status };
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

/**
 * Minimum sequential starting IDs per section.
 * - Gym starts strictly at GYM-2046 (continuing from legacy IDs 1..2045).
 * - Boxing starts strictly at BOX-205 (continuing from legacy IDs 1..204).
 * Both always increment sequentially without ever dropping below their floor.
 */
export const SECTION_MEMBER_CODE_FLOORS: Record<Section, number> = {
  gym: 2046,
  boxing: 205,
  karate: 1,
};

const MAX_SEQUENTIAL_GAP = 50;

/**
 * Computes the next sequential member code for a section given all existing codes.
 *
 * - Gym is anchored at floor 2046 (`GYM-2046`, `GYM-2047`, `GYM-2048`, ...).
 * - Walks forward through the active sequential run (tolerating small gaps from
 *   deleted records up to `MAX_SEQUENTIAL_GAP`, so deleted IDs are never reused
 *   once higher sequential IDs exist, while stray legacy random 4-digit codes like
 *   `GYM-8472` do not hijack the sequence from 2046).
 * - Always guarantees the returned code is not already in `existingCodes`.
 */
export function computeNextSequentialMemberCode(
  section: Section,
  existingCodes: Iterable<string>
): string {
  const prefix = SECTION_META[section].prefix;
  const floor = SECTION_MEMBER_CODE_FLOORS[section];
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i');

  const usedNumbers = new Set<number>();
  for (const raw of existingCodes) {
    if (!raw) continue;
    const match = raw.trim().match(pattern);
    if (!match) continue;
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      usedNumbers.add(parsed);
    }
  }

  const sortedAtOrAboveFloor = Array.from(usedNumbers)
    .filter((n) => n >= floor)
    .sort((a, b) => a - b);

  let nextNumber = floor;

  if (sortedAtOrAboveFloor.length > 0) {
    // For sections with floor=1 (Boxing/Karate) that start at e.g. 1001 in demo/custom rosters,
    // follow the lowest existing cluster if nothing exists near 1.
    // For Gym (floor=2046), ALWAYS anchor strictly at 2046 so old random IDs like 8472 never hijack it.
    let anchor = floor;
    if (floor === 1 && sortedAtOrAboveFloor[0] > floor + MAX_SEQUENTIAL_GAP) {
      anchor = sortedAtOrAboveFloor[0];
    }

    let frontier = anchor - 1;
    for (const num of sortedAtOrAboveFloor) {
      if (num < anchor) continue;
      if (num <= frontier + MAX_SEQUENTIAL_GAP) {
        frontier = num;
      } else {
        break;
      }
    }

    nextNumber = Math.max(floor, frontier + 1);
  }

  // Final collision guarantee (even if sequence eventually reaches an old stray random ID)
  while (usedNumbers.has(nextNumber)) {
    nextNumber++;
  }

  return `${prefix}-${nextNumber}`;
}

export function generateMemberCode(section: Section, seqHint?: number): string {
  const prefix = SECTION_META[section].prefix;
  const num = seqHint ?? SECTION_MEMBER_CODE_FLOORS[section];
  return `${prefix}-${num}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}

/**
 * Strips leading zeros from numeric input strings (e.g. "01000" -> "1000", "0.5" -> "0.5")
 * while cleanly allowing empty string -> 0 for calculations.
 */
export function parseCleanNumberInput(raw: string): { display: string; numeric: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { display: '', numeric: 0 };
  const cleaned = trimmed.replace(/^0+(?=\d)/, '');
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { display: '', numeric: 0 };
  }
  return { display: cleaned, numeric: parsed };
}
