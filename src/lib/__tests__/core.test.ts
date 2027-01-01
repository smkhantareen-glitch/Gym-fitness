import { describe, expect, it } from 'vitest';
import {
  addDaysISO,
  computeMembershipRenewal,
  computeNextSequentialMemberCode,
  computeRestoredMemberStatus,
  computeUnfreezeExtension,
  diffDaysISO,
  formatCurrency,
  getGymDayKey,
  getGymDayKeyFromTimestamp,
  getGymDayWindow,
  getMemberEffectiveStatus,
  getPktTodayISO,
  getPktTomorrowISO,
  isMemberCheckInBlocked,
  isPermanentDeleteConfirmed,
  normalizeCurrencySymbol,
  parseCleanNumberInput,
} from '@/lib/dateUtils';
import {
  buildExpiringTomorrowWhatsAppMessage,
  buildWhatsAppUrl,
  formatWhatsAppNumber,
  hasValidWhatsAppPhone,
  normalizeWhatsAppPhone,
} from '@/lib/whatsapp';
import { extractMemberPhotoPath, sanitizeSupabaseUrl } from '@/lib/supabase';
import {
  isNativeOAuthCallbackUrl,
  parseOAuthCallbackUrl,
  toFriendlyAuthError,
} from '@/lib/platform';
import {
  DEFAULT_BACKGROUND_SETTINGS,
  normalizeBackgroundSettings,
  selectBackgroundImagesForViewport,
  sortBackgroundUrlsNumerically,
} from '@/lib/backgrounds';
import {
  cleanFatherName,
  cleanOptionalPhone,
  collapseSpaces,
  isSpreadsheetRowEmpty,
  parseImportSection,
  parseOptionalFee,
  parsePakistaniOrExcelDate,
  parsePaymentStatus,
  sanitizeSpreadsheetCell,
  sanitizeSpreadsheetRow,
} from '@/lib/spreadsheet';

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

  it('normalizes duplicate rupee currency prefixes like "Rs. PKR" to "Rs."', () => {
    expect(normalizeCurrencySymbol('Rs. PKR')).toBe('Rs.');
    expect(normalizeCurrencySymbol('  PKR Rs. ')).toBe('Rs.');
    expect(normalizeCurrencySymbol('Rs PKR')).toBe('Rs.');
    expect(normalizeCurrencySymbol('Rs. (PKR)')).toBe('Rs.');
    expect(normalizeCurrencySymbol('PKR / Rs.')).toBe('Rs.');
    expect(normalizeCurrencySymbol('Rs.')).toBe('Rs.');
    expect(normalizeCurrencySymbol('PKR')).toBe('PKR');
    expect(normalizeCurrencySymbol('$')).toBe('$');
    expect(normalizeCurrencySymbol('')).toBe('Rs.');

    expect(formatCurrency(7500, 'Rs. PKR')).toBe('Rs. 7,500');
    expect(formatCurrency(1000, 'Rs. PKR')).toBe('Rs. 1,000');
    expect(formatCurrency(1500, 'PKR')).toBe('PKR 1,500');
    expect(formatCurrency(25.5, '$')).toBe('$ 25.50');
    expect(formatCurrency(-4200, 'Rs.')).toBe('-Rs. 4,200');
    expect(formatCurrency(-4200, 'Rs. PKR')).toBe('-Rs. 4,200');
    expect(formatCurrency(-12.5, '$')).toBe('-$ 12.50');
    expect(formatCurrency(-0, 'Rs.')).toBe('Rs. 0');
  });

  it('strips leading zeros cleanly from numeric fee/amount inputs', () => {
    expect(parseCleanNumberInput('01000')).toEqual({ display: '1000', numeric: 1000 });
    expect(parseCleanNumberInput('000450')).toEqual({ display: '450', numeric: 450 });
    expect(parseCleanNumberInput('0')).toEqual({ display: '0', numeric: 0 });
    expect(parseCleanNumberInput('')).toEqual({ display: '', numeric: 0 });
    expect(parseCleanNumberInput('0.5')).toEqual({ display: '0.5', numeric: 0.5 });
    expect(parseCleanNumberInput('-10')).toEqual({ display: '', numeric: 0 });
  });

  it('rolls over Gym Day accurately at 5:00 AM Asia/Karachi (PKT, UTC+5)', () => {
    // 2026-12-25 04:59:59 PKT === 2026-12-24T23:59:59.000Z -> still Dec 24 Gym Day
    const beforeRollover = new Date('2026-12-24T23:59:59.000Z');
    expect(getGymDayKey(beforeRollover)).toBe('2026-12-24');

    // 2026-12-25 05:00:00 PKT === 2026-12-25T00:00:00.000Z -> flips to Dec 25 Gym Day
    const atRollover = new Date('2026-12-25T00:00:00.000Z');
    expect(getGymDayKey(atRollover)).toBe('2026-12-25');

    // Late-night workout: 2026-12-26 02:30:00 PKT === 2026-12-25T21:30:00.000Z -> still Dec 25 Gym Day
    const lateNight = new Date('2026-12-25T21:30:00.000Z');
    expect(getGymDayKey(lateNight)).toBe('2026-12-25');

    // Window bounds for Dec 25 Gym Day: 5:00 AM PKT Dec 25 -> 4:59:59.999 AM PKT Dec 26
    const oneMinBeforeRollover = new Date('2026-12-25T23:59:00.000Z'); // Dec 26 04:59:00 PKT
    const win = getGymDayWindow('2026-12-25', oneMinBeforeRollover);
    expect(win.gymDayKey).toBe('2026-12-25');
    expect(win.startISO).toBe('2026-12-25T00:00:00.000Z');
    expect(win.endISO).toBe('2026-12-25T23:59:59.999Z');
    expect(win.nextRolloverMs).toBe(60_000);

    // Timestamp bucketing aligns late-night PKT activity with the 5:00 AM Gym Day
    expect(getGymDayKeyFromTimestamp('2026-12-25T20:15:00.000Z')).toBe('2026-12-25'); // 01:15 AM PKT Dec 26 -> Dec 25 Gym Day
    expect(getGymDayKeyFromTimestamp('2026-12-26T00:05:00.000Z')).toBe('2026-12-26'); // 05:05 AM PKT Dec 26 -> Dec 26 Gym Day
  });

  it('renews expired members accurately with or without a catalog plan', () => {
    // Expired member renewed even when no plan is selected (defaults to 30 days)
    const renewedWithoutPlan = computeMembershipRenewal(
      { status: 'expired', start_date: '2026-10-13', end_date: '2026-11-12' },
      { isDueOnlyPayment: false, durationDays: undefined, dueAfter: 0, today: '2026-12-25' }
    );
    expect(renewedWithoutPlan).toEqual({
      status: 'active',
      start_date: '2026-12-25',
      end_date: '2027-01-24',
    });

    // Active member extended from existing end_date
    const extendedActive = computeMembershipRenewal(
      { status: 'active', start_date: '2026-12-01', end_date: '2026-12-31' },
      { isDueOnlyPayment: false, durationDays: 30, dueAfter: 0, today: '2026-12-25' }
    );
    expect(extendedActive).toEqual({
      status: 'active',
      start_date: '2026-12-01',
      end_date: '2027-01-30',
    });

    // Suspended member keeps suspended status on renewal until explicitly restored
    const suspendedRenewal = computeMembershipRenewal(
      { status: 'suspended', start_date: '2026-10-01', end_date: '2026-11-01' },
      { isDueOnlyPayment: false, durationDays: 30, dueAfter: 0, today: '2026-12-25' }
    );
    expect(suspendedRenewal.status).toBe('suspended');
    expect(suspendedRenewal.end_date).toBe('2027-01-24');
  });
});

describe('WhatsApp wa.me Zero-Cost Reminder Links', () => {
  it('formats local phone numbers with configured default country code and rejects invalid lengths', () => {
    expect(formatWhatsAppNumber('0300-1234567', '92')).toBe('923001234567');
    expect(formatWhatsAppNumber('03130267697', '92')).toBe('923130267697');
    expect(formatWhatsAppNumber('3130267697', '92')).toBe('923130267697');
    expect(formatWhatsAppNumber('+92 321 9998877', '92')).toBe('923219998877');
    expect(formatWhatsAppNumber('00923001112233', '92')).toBe('923001112233');

    // Multi-number strings pick first valid candidate
    expect(normalizeWhatsAppPhone('0311-1234567 / 0313-0267697', '92')).toBe('923111234567');
    expect(normalizeWhatsAppPhone('03111245785 03130267697', '92')).toBe('923111245785');
    expect(normalizeWhatsAppPhone('0311-1234567, 0313-0267697', '92')).toBe('923111234567');

    // Concatenated 22-digit junk returns null (never opens broken wa.me link)
    expect(normalizeWhatsAppPhone('9231112457853130267697', '92')).toBeNull();
    expect(buildWhatsAppUrl('9231112457853130267697', 'Hello', '92')).toBeNull();
  });

  it('builds properly single-encoded wa.me URL without double encoding', () => {
    const url = buildWhatsAppUrl('03001234567', '*Yahya Fitness*\nReceipt #FEE-01\nPaid: Rs. 4,500', '92');
    expect(url).not.toBeNull();
    expect(url).toContain('https://wa.me/923001234567?text=');
    expect(url).toContain(encodeURIComponent('Receipt #FEE-01'));
    expect(url).not.toContain('%252A');
    expect(url).not.toContain('%2520');
  });

  it('computes PKT tomorrow date and renders Expiring Tomorrow WhatsApp template cleanly', () => {
    // 2026-12-25 22:00 PKT === 2026-12-25T17:00:00.000Z
    const pktEvening = new Date('2026-12-25T17:00:00.000Z');
    expect(getPktTodayISO(pktEvening)).toBe('2026-12-25');
    expect(getPktTomorrowISO(pktEvening)).toBe('2026-12-26');

    expect(hasValidWhatsAppPhone('03001234567', '92')).toBe(true);
    expect(hasValidWhatsAppPhone('', '92')).toBe(false);
    expect(hasValidWhatsAppPhone('123', '92')).toBe(false);

    const msg = buildExpiringTomorrowWhatsAppMessage(
      {
        id: 'm1',
        member_code: 'GYM-101',
        section: 'gym',
        full_name: 'Hamza Khan',
        phone: '03001234567',
        gender: 'male',
        status: 'active',
        start_date: '2026-11-26',
        end_date: '2026-12-26',
        frozen_days: 0,
        total_fee: 3000,
        paid_amount: 3000,
        due_amount: 0,
        has_pt_addon: false,
        client_sync_id: 'sync-1',
        created_at: '2026-11-26T00:00:00.000Z',
        updated_at: '2026-11-26T00:00:00.000Z',
      },
      {
        id: 1,
        gym_name: 'Yahya Fitness',
        logo_url: null,
        primary_color: '#F59E0B',
        receipt_footer: 'Thank you!',
        address: '',
        phone: '',
        currency_symbol: 'Rs.',
        whatsapp_country_code: '92',
      }
    );

    expect(msg).toContain('Assalam-o-Alaikum Hamza Khan');
    expect(msg).toContain('Yahya Fitness');
    expect(msg).toContain('(Gym)');
    expect(msg).toContain('Dec 26, 2026');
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

describe('Bulk Excel Import Parsers (Pakistani Dates, Placeholders & Optional Phones)', () => {
  it('parses strict Pakistani D/M/YY, D/M/YYYY, ISO, and Excel serial dates accurately', () => {
    expect(parsePakistaniOrExcelDate('30/5/25')).toBe('2025-05-30');
    expect(parsePakistaniOrExcelDate('21/2/25')).toBe('2025-02-21');
    expect(parsePakistaniOrExcelDate('5/12/2024')).toBe('2024-12-05'); // day=5, month=12 (never US M/D/Y)
    expect(parsePakistaniOrExcelDate('01-09-25')).toBe('2025-09-01');
    expect(parsePakistaniOrExcelDate('2025-05-30')).toBe('2025-05-30');
    expect(parsePakistaniOrExcelDate(45807)).toBe('2025-05-30'); // Excel serial for 2025-05-30
    expect(parsePakistaniOrExcelDate('45709')).toBe('2025-02-21'); // Excel serial as string
    expect(parsePakistaniOrExcelDate('31/2/25')).toBeNull(); // invalid calendar date
    expect(parsePakistaniOrExcelDate('')).toBeNull();
  });

  it('cleans father_name placeholders ("F NAME", "N/A", "NA", "-", "") to null', () => {
    expect(cleanFatherName('F NAME')).toBeNull();
    expect(cleanFatherName('  f   name ')).toBeNull();
    expect(cleanFatherName('N/A')).toBeNull();
    expect(cleanFatherName('na')).toBeNull();
    expect(cleanFatherName('-')).toBeNull();
    expect(cleanFatherName('')).toBeNull();
    expect(cleanFatherName('  KHAN   MUHAMMAD  ')).toBe('KHAN MUHAMMAD');
    expect(collapseSpaces('  ATA   BALOCH ')).toBe('ATA BALOCH');
  });

  it('allows blank/placeholder phones cleanly and parses section, fee, paymentStatus, and empty rows', () => {
    expect(cleanOptionalPhone('')).toBeNull();
    expect(cleanOptionalPhone('   ')).toBeNull();
    expect(cleanOptionalPhone('-')).toBeNull();
    expect(cleanOptionalPhone('N/A')).toBeNull();
    expect(cleanOptionalPhone('0')).toBeNull();
    expect(cleanOptionalPhone('0300-1234567')).toBe('0300-1234567');
    expect(cleanOptionalPhone(3001234567)).toBe('3001234567');

    // Section detection with ID prefix fallback
    expect(parseImportSection('Gym', 'GYM-1', 'boxing', true)).toBe('gym');
    expect(parseImportSection('Boxing', 'BOX-2', 'gym', true)).toBe('boxing');
    expect(parseImportSection('KARATE', 'KAR-3', 'gym', true)).toBe('karate');
    expect(parseImportSection('', 'BOX-99', 'gym', true)).toBe('boxing');
    expect(parseImportSection('', 'KAR-12', 'gym', true)).toBe('karate');
    // Staff always locked to their assigned section
    expect(parseImportSection('Boxing', 'BOX-2', 'gym', false)).toBe('gym');

    expect(parseOptionalFee(1000)).toBe(1000);
    expect(parseOptionalFee('1,500')).toBe(1500);
    expect(parseOptionalFee('')).toBeNull();

    expect(parsePaymentStatus('Paid')).toBe('paid');
    expect(parsePaymentStatus('PENDING')).toBe('pending');
    expect(parsePaymentStatus('')).toBeNull();

    expect(isSpreadsheetRowEmpty({ id: '', name: '   ', phone: null })).toBe(true);
    expect(isSpreadsheetRowEmpty({ id: 'GYM-1', name: '' })).toBe(false);
  });
});

describe('Friendly Auth Error Mapping (Zero Tech Jargon)', () => {
  it('maps raw auth errors to clean user-facing copy without technical jargon', () => {
    const cases = [
      toFriendlyAuthError(new Error('Invalid login credentials')),
      toFriendlyAuthError(new Error('over_email_send_rate_limit')),
      toFriendlyAuthError(new Error('Access denied')),
      toFriendlyAuthError(new Error('Unsupported provider: provider is not enabled')),
      toFriendlyAuthError(new Error('Failed to fetch')),
    ];

    for (const msg of cases) {
      expect(msg.toLowerCase()).not.toContain('supabase');
      expect(msg.toLowerCase()).not.toContain('oauth');
      expect(msg.toLowerCase()).not.toContain('rls');
      expect(msg.toLowerCase()).not.toContain('token');
    }
    expect(cases[2]).toBe(
      'Access denied. Only authorized staff and owner accounts can sign in.'
    );
  });

  it('validates and parses Electron and Android PKCE OAuth deep-link callback URLs', () => {
    expect(isNativeOAuthCallbackUrl('yahyafitness://login-callback?code=pkce-123')).toBe(true);
    expect(isNativeOAuthCallbackUrl('com.yahyafitness.app://login-callback?code=pkce-456')).toBe(
      true
    );
    expect(isNativeOAuthCallbackUrl('https://evil.example.com/login-callback?code=bad')).toBe(
      false
    );
    expect(isNativeOAuthCallbackUrl('yahyafitness://other-host?code=bad')).toBe(false);

    const pkce = parseOAuthCallbackUrl('yahyafitness://login-callback?code=abc-999');
    expect(pkce).toEqual({
      code: 'abc-999',
      accessToken: null,
      refreshToken: null,
      error: null,
      errorDescription: null,
      isRecovery: false,
    });

    const hashTokens = parseOAuthCallbackUrl(
      'com.yahyafitness.app://login-callback#access_token=tok1&refresh_token=ref2'
    );
    expect(hashTokens.accessToken).toBe('tok1');
    expect(hashTokens.refreshToken).toBe('ref2');
    expect(hashTokens.code).toBeNull();

    const cancelled = parseOAuthCallbackUrl(
      'com.yahyafitness.app://login-callback?error=access_denied&error_description=User+cancelled'
    );
    expect(cancelled.error).toBe('access_denied');
    expect(cancelled.errorDescription).toBe('User cancelled');
  });

  it('normalizes background collection settings and selects viewport-matched photos', () => {
    expect(normalizeBackgroundSettings(null)).toEqual(DEFAULT_BACKGROUND_SETTINGS);
    expect(
      normalizeBackgroundSettings({
        enabled: false,
        intervalSeconds: 60,
        loginDarkness: 120,
        appDarkness: 40,
      })
    ).toEqual({
      enabled: false,
      intervalSeconds: 60,
      loginDarkness: 90,
      appDarkness: 75,
    });

    const builtIn = {
      desktop: [
        '/backgrounds/pc-bg-10.webp',
        '/backgrounds/pc-bg-02.webp',
        '/backgrounds/pc-bg-01.webp',
      ],
      mobile: [
        '/backgrounds/mobile-bg-10.webp',
        '/backgrounds/mobile-bg-01.webp',
        '/backgrounds/mobile-bg-02.webp',
      ],
    };
    const custom = [
      { target: 'desktop' as const, dataUrl: 'data:image/jpeg;base64,DESKTOP' },
      { target: 'mobile' as const, dataUrl: 'data:image/jpeg;base64,MOBILE' },
      { target: 'both' as const, dataUrl: 'data:image/jpeg;base64,BOTH' },
    ];

    expect(
      sortBackgroundUrlsNumerically([
        'backgrounds/pc-bg-10.webp',
        'backgrounds/pc-bg-2.webp',
        'backgrounds/pc-bg-01.webp',
      ])
    ).toEqual([
      'backgrounds/pc-bg-01.webp',
      'backgrounds/pc-bg-2.webp',
      'backgrounds/pc-bg-10.webp',
    ]);

    expect(selectBackgroundImagesForViewport(true, builtIn, custom)).toEqual([
      '/backgrounds/pc-bg-01.webp',
      '/backgrounds/pc-bg-02.webp',
      '/backgrounds/pc-bg-10.webp',
      'data:image/jpeg;base64,DESKTOP',
      'data:image/jpeg;base64,BOTH',
    ]);
    expect(selectBackgroundImagesForViewport(false, builtIn, custom)).toEqual([
      '/backgrounds/mobile-bg-01.webp',
      '/backgrounds/mobile-bg-02.webp',
      '/backgrounds/mobile-bg-10.webp',
      'data:image/jpeg;base64,MOBILE',
      'data:image/jpeg;base64,BOTH',
    ]);
  });
});

describe('Sequential Locked Member Code Assignment (GYM-2046+)', () => {
  it('starts Gym strictly at GYM-2046 when empty or only legacy IDs 1..2045 exist', () => {
    expect(computeNextSequentialMemberCode('gym', [])).toBe('GYM-2046');
    expect(computeNextSequentialMemberCode('gym', ['GYM-1', 'GYM-1331', 'GYM-2045'])).toBe(
      'GYM-2046'
    );
  });

  it('ignores old stray random 4-digit Gym IDs and increments sequentially from GYM-2046', () => {
    // Even if old random IDs like GYM-5123 / GYM-8472 exist from earlier, Gym starts at GYM-2046
    expect(
      computeNextSequentialMemberCode('gym', ['GYM-1', 'GYM-2045', 'GYM-5123', 'GYM-8472'])
    ).toBe('GYM-2046');

    // Advances sequentially once 2046+ exist
    expect(
      computeNextSequentialMemberCode('gym', [
        'GYM-2045',
        'GYM-2046',
        'GYM-2047',
        'GYM-8472',
      ])
    ).toBe('GYM-2048');

    // Never reuses a deleted middle sequential ID (2047 deleted while 2048 exists -> 2049)
    expect(
      computeNextSequentialMemberCode('gym', ['GYM-2046', 'GYM-2048', 'GYM-8472'])
    ).toBe('GYM-2049');
  });

  it('starts Boxing strictly at BOX-205+ and increments Karate sequentially without random jumps', () => {
    expect(computeNextSequentialMemberCode('boxing', [])).toBe('BOX-205');
    expect(computeNextSequentialMemberCode('boxing', ['BOX-1', 'BOX-204', 'BOX-7392'])).toBe(
      'BOX-205'
    );
    expect(
      computeNextSequentialMemberCode('boxing', ['BOX-204', 'BOX-205', 'BOX-206', 'BOX-7392'])
    ).toBe('BOX-207');
    expect(computeNextSequentialMemberCode('boxing', ['BOX-205', 'BOX-207', 'BOX-7392'])).toBe(
      'BOX-208'
    );
    expect(computeNextSequentialMemberCode('karate', ['KAR-1', 'KAR-2', 'KAR-3'])).toBe('KAR-4');
  });
});
