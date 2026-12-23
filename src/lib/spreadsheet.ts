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

export function sanitizeSpreadsheetRow<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = sanitizeSpreadsheetCell(v);
  }
  return out;
}
