import type { PaymentStatus, Section } from '@/types/database';

/**
 * Neutralizes CSV/Excel formula injection (DDE / spreadsheet macro formulas) by
 * prefixing strings starting with =, +, -, @, tab, or carriage return with a single quote.
 */
export function sanitizeSpreadsheetCell<T>(value: T): T | string {
  if (typeof value !== 'string') return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function sanitizeSpreadsheetRow<T extends Record<string, unknown>>(
  row: T
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = sanitizeSpreadsheetCell(v);
  }
  return out;
}

/**
 * Trims and collapses consecutive whitespace into a single space.
 */
export function collapseSpaces(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().replace(/\s+/g, ' ');
}

/**
 * Checks whether a parsed spreadsheet row is completely empty (e.g. trailing blank rows).
 */
export function isSpreadsheetRowEmpty(row: Record<string, unknown>): boolean {
  return Object.values(row).every((val) => {
    if (val === null || val === undefined) return true;
    return String(val).trim() === '';
  });
}

const FATHER_PLACEHOLDERS = new Set([
  '',
  '-',
  '--',
  'n/a',
  'na',
  'none',
  'null',
  'nil',
  'f name',
  'f.name',
  'fname',
  'father name',
  'father',
]);

/**
 * Cleans father_name values, converting empty cells and legacy placeholders
 * ("F NAME", "N/A", "NA", "-", "") into null.
 */
export function cleanFatherName(value: unknown): string | null {
  const cleaned = collapseSpaces(value);
  if (!cleaned) return null;
  if (FATHER_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return null;
  }
  return cleaned;
}

const PHONE_PLACEHOLDERS = new Set(['', '-', '--', 'n/a', 'na', 'none', 'null', 'nil', '0']);

/**
 * Cleans an optional phone cell into a trimmed string or null if blank/placeholder/no digits.
 */
export function cleanOptionalPhone(value: unknown): string | null {
  const raw = collapseSpaces(value);
  if (!raw) return null;
  if (PHONE_PLACEHOLDERS.has(raw.toLowerCase())) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits)) return null;
  return raw;
}

/**
 * Parses section from the `class` / `section` column (case-insensitive) with
 * automatic fallback to `member_code` prefix (GYM- / BOX- / KAR-) if blank.
 */
export function parseImportSection(
  rawClass: unknown,
  memberCode: string,
  fallbackSection: Section,
  isOwner: boolean
): Section {
  if (!isOwner) return fallbackSection;

  const cls = collapseSpaces(rawClass).toLowerCase();
  if (cls === 'gym' || cls.startsWith('gym')) return 'gym';
  if (cls === 'boxing' || cls.startsWith('box')) return 'boxing';
  if (cls === 'karate' || cls.startsWith('kar')) return 'karate';

  const code = memberCode.trim().toUpperCase();
  if (code.startsWith('GYM-') || code.startsWith('GYM')) return 'gym';
  if (code.startsWith('BOX-') || code.startsWith('BOX')) return 'boxing';
  if (code.startsWith('KAR-') || code.startsWith('KAR')) return 'karate';

  return fallbackSection;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatISODateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Strict Pakistani date parser supporting:
 * - Excel serial date numbers (e.g. 45807 -> "2025-05-30")
 * - D/M/YY and D/M/YYYY (and D-M-YY / D-M-YYYY / D.M.YY / D.M.YYYY):
 *     "30/5/25" -> "2025-05-30"
 *     "21/2/25" -> "2025-02-21"
 *     "5/12/2024" -> "2024-12-05" (always day-first, never US M/D/Y)
 * - ISO YYYY-MM-DD strings (e.g. "2025-05-30")
 * - JS Date instances
 * Returns null for blank or invalid dates.
 */
export function parsePakistaniOrExcelDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatISODateParts(
      value.getFullYear(),
      value.getMonth() + 1,
      value.getDate()
    );
  }

  // Excel serial date (numeric or pure numeric string like "45807")
  const numericVal =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d{4,6}(\.\d+)?$/.test(value.trim())
        ? Number(value.trim())
        : NaN;

  if (Number.isFinite(numericVal) && numericVal >= 61 && numericVal <= 80000) {
    // Excel epoch with 1900 leap-year offset: 1899-12-30 + floor(serial) days
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(numericVal) * 86_400_000;
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    return isValidCalendarDate(y, m, d) ? formatISODateParts(y, m, d) : null;
  }

  const str = collapseSpaces(value);
  if (!str) return null;

  // ISO YYYY-MM-DD (or YYYY/MM/DD), optionally with timestamp suffix
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(year, month, day)
      ? formatISODateParts(year, month, day)
      : null;
  }

  // Strict Pakistani D/M/YY or D/M/YYYY (supports /, -, .)
  const dmyMatch = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const rawYear = Number(dmyMatch[3]);
    const year =
      dmyMatch[3].length === 2 ? (rawYear <= 69 ? 2000 + rawYear : 1900 + rawYear) : rawYear;
    return isValidCalendarDate(year, month, day)
      ? formatISODateParts(year, month, day)
      : null;
  }

  return null;
}

/**
 * Parses an optional numeric monthly fee (e.g. 1000, "1,000", "Rs. 1500").
 * Returns null if blank or invalid.
 */
export function parseOptionalFee(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const cleaned = String(value)
    .replace(/rs\.?/gi, '')
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Parses legacy paymentStatus ("paid" or "pending", case-insensitive).
 */
export function parsePaymentStatus(value: unknown): PaymentStatus | null {
  const norm = collapseSpaces(value).toLowerCase();
  if (!norm) return null;
  if (norm === 'paid' || norm === 'clear' || norm === 'cleared') return 'paid';
  if (norm === 'pending' || norm === 'unpaid' || norm === 'due') return 'pending';
  return null;
}
