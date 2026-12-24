import { describe, expect, it } from 'vitest';
import {
  addDaysISO,
  computeRestoredMemberStatus,
  computeUnfreezeExtension,
  diffDaysISO,
  getMemberEffectiveStatus,
  isMemberCheckInBlocked,
  isPermanentDeleteConfirmed,
} from '@/lib/dateUtils';
import { buildWhatsAppUrl, formatWhatsAppNumber } from '@/lib/whatsapp';
import { extractMemberPhotoPath, sanitizeSupabaseUrl } from '@/lib/supabase';
import { sanitizeSpreadsheetCell, sanitizeSpreadsheetRow } from '@/lib/spreadsheet';

describe('Membership Freeze/Unfreeze & Status Logic', () => {
  it('computes accurate end_date extension and cumulative frozen_days on unfreeze', () => {
    const res = computeUnfreezeExtension(
      {
        end_date: '2026-12-30',
        frozen_at: '2026-12-10',
        frozen_days: 5,
      },
      '2026-12-22'
    );

    expect(res.daysFrozenNow).toBe(12);
    expect(res.newEndDate).toBe('2027-01-11');
    expect(res.totalFrozenDays).toBe(17);
  });

  it('classifies active, due_soon (<=7d), frozen, expired, suspended, and archived statuses accurately', () => {
    const today = '2026-12-22';
    expect(getMemberEffectiveStatus({ status: 'active', end_date: '2027-01-15' }, today)).toBe(
      'active'
    );
    expect(getMemberEffectiveStatus({ status: 'active', end_date: '2026-12-27' }, today)).toBe(
      'due_soon'
    );
    expect(getMemberEffectiveStatus({ status: 'active', end_date: '2026-12-20' }, today)).toBe(
      'expired'
    );
    expect(getMemberEffectiveStatus({ status: 'frozen', end_date: '2026-12-15' }, today)).toBe(
      'frozen'
    );
    expect(getMemberEffectiveStatus({ status: 'suspended', end_date: '2026-12-01' }, today)).toBe(
      'suspended'
    );
    expect(getMemberEffectiveStatus({ status: 'archived', end_date: '2027-06-01' }, today)).toBe(
      'archived'
    );
  });

  it('blocks check-in for suspended and archived members and restores status accurately', () => {
    expect(isMemberCheckInBlocked({ status: 'active' })).toBe(false);
    expect(isMemberCheckInBlocked({ status: 'frozen' })).toBe(false);
    expect(isMemberCheckInBlocked({ status: 'expired' })).toBe(false);
    expect(isMemberCheckInBlocked({ status: 'suspended' })).toBe(true);
    expect(isMemberCheckInBlocked({ status: 'archived' })).toBe(true);

    expect(computeRestoredMemberStatus({ end_date: '2027-01-10' }, '2026-12-22')).toBe('active');
    expect(computeRestoredMemberStatus({ end_date: '2026-12-22' }, '2026-12-22')).toBe('active');
    expect(computeRestoredMemberStatus({ end_date: '2026-12-10' }, '2026-12-22')).toBe('expired');
  });

  it('enforces strong confirmation for single and bulk permanent member deletion', () => {
    // Single member accepts exact member code (case-insensitive) or DELETE
    expect(isPermanentDeleteConfirmed('GYM-1001', 'GYM-1001')).toBe(true);
    expect(isPermanentDeleteConfirmed('  gym-1001  ', 'GYM-1001')).toBe(true);
    expect(isPermanentDeleteConfirmed('delete', 'GYM-1001')).toBe(true);
    expect(isPermanentDeleteConfirmed('GYM-9999', 'GYM-1001')).toBe(false);
    expect(isPermanentDeleteConfirmed('', 'GYM-1001')).toBe(false);

    // Bulk deletion requires typing DELETE
    expect(isPermanentDeleteConfirmed('DELETE', null)).toBe(true);
    expect(isPermanentDeleteConfirmed('delete', null)).toBe(true);
    expect(isPermanentDeleteConfirmed('GYM-1001', null)).toBe(false);
  });

  it('handles date arithmetic across year boundaries', () => {
    expect(addDaysISO('2026-12-25', 10)).toBe('2027-01-04');
    expect(diffDaysISO('2026-12-25', '2027-01-04')).toBe(10);
  });
});

describe('WhatsApp wa.me Zero-Cost Reminder Links', () => {
  it('formats local phone numbers with configured default country code', () => {
    expect(formatWhatsAppNumber('0300-1234567', '92')).toBe('923001234567');
    expect(formatWhatsAppNumber('+92 321 9998877', '92')).toBe('923219998877');
    expect(formatWhatsAppNumber('00923001112233', '92')).toBe('923001112233');
  });

  it('builds properly encoded wa.me URL', () => {
    const url = buildWhatsAppUrl('03001234567', 'Receipt #FEE-01\nPaid: Rs. 4,500', '92');
    expect(url).toContain('https://wa.me/923001234567?text=');
    expect(url).toContain(encodeURIComponent('Receipt #FEE-01'));
  });
});

describe('Supabase URL Sanitization', () => {
  it('strips whitespace, trailing slashes, and /rest/v1 or /auth/v1 suffixes', () => {
    const base = 'https://mzzbbrvodvwiqpbduxbx.supabase.co';
    expect(sanitizeSupabaseUrl(`  ${base}/rest/v1/  `)).toBe(base);
    expect(sanitizeSupabaseUrl(`${base}/rest/v1`)).toBe(base);
    expect(sanitizeSupabaseUrl(`${base}/auth/v1/`)).toBe(base);
    expect(sanitizeSupabaseUrl(`${base}/storage/v1/object`)).toBe(base);
    expect(sanitizeSupabaseUrl(`${base}///`)).toBe(base);
    expect(sanitizeSupabaseUrl(base)).toBe(base);
    expect(sanitizeSupabaseUrl('')).toBe('');
  });

  it('extracts bucket-relative paths from stored paths and legacy storage URLs', () => {
    expect(extractMemberPhotoPath('gym/GYM-1001-123.webp')).toBe('gym/GYM-1001-123.webp');
    expect(
      extractMemberPhotoPath(
        'https://mzzbbrvodvwiqpbduxbx.supabase.co/storage/v1/object/public/member-photos/gym/GYM-1001-123.webp'
      )
    ).toBe('gym/GYM-1001-123.webp');
    expect(extractMemberPhotoPath('data:image/webp;base64,AAA')).toBeNull();
  });
});

describe('Spreadsheet Formula Injection Sanitization', () => {
  it('prefixes strings starting with formula triggers (=, +, -, @, tab, cr)', () => {
    expect(sanitizeSpreadsheetCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(sanitizeSpreadsheetCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@HYPERLINK("http://evil")')).toBe('\'@HYPERLINK("http://evil")');
    expect(sanitizeSpreadsheetCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeSpreadsheetCell('Monthly Rent')).toBe('Monthly Rent');
    expect(sanitizeSpreadsheetCell(4500)).toBe(4500);
    expect(sanitizeSpreadsheetRow({ Title: '=1+1', Amount: 500 })).toEqual({
      Title: "'=1+1",
      Amount: 500,
    });
  });
});
