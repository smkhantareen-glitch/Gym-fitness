import type { BrandingSettings, Member, ReceiptData } from '@/types/database';
import { SECTION_META } from '@/types/database';
import {
  formatCurrency,
  formatDateShort,
  getGymDayKey,
  getMemberEffectiveStatus,
  getPktTomorrowISO,
  normalizeCurrencySymbol,
} from './dateUtils';

const EXPIRY_TEMPLATE_KEY = 'yahya_whatsapp_expiry_template';
const REMINDED_PREFIX = 'yahya_reminded_';

export const DEFAULT_EXPIRY_TOMORROW_TEMPLATE =
  'Assalam-o-Alaikum {name}, your {clubName} membership ({section}) expires tomorrow ({endDate}). Please visit reception to renew. Thank you!';

export function getWhatsAppExpiryTemplate(): string {
  try {
    const saved = localStorage.getItem(EXPIRY_TEMPLATE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage access issues
  }
  return DEFAULT_EXPIRY_TOMORROW_TEMPLATE;
}

export function saveWhatsAppExpiryTemplate(template: string): string {
  const cleaned = template.trim() || DEFAULT_EXPIRY_TOMORROW_TEMPLATE;
  try {
    localStorage.setItem(EXPIRY_TEMPLATE_KEY, cleaned);
  } catch {
    // Ignore storage quota issues
  }
  return cleaned;
}

/**
 * Tracks member IDs reminded on the current PKT Gym Day in localStorage
 * to prevent accidental duplicate WhatsApp messages on the same day.
 */
export function getRemindedMemberIds(gymDayKey = getGymDayKey()): Set<string> {
  try {
    const raw = localStorage.getItem(`${REMINDED_PREFIX}${gymDayKey}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // Ignore malformed storage
  }
  return new Set();
}

export function markMemberReminded(memberId: string, gymDayKey = getGymDayKey()): Set<string> {
  const next = getRemindedMemberIds(gymDayKey);
  next.add(memberId);
  try {
    localStorage.setItem(`${REMINDED_PREFIX}${gymDayKey}`, JSON.stringify(Array.from(next)));
    pruneOldRemindedKeys(gymDayKey);
  } catch {
    // Ignore storage quota issues
  }
  return next;
}

export function pruneOldRemindedKeys(currentGymDayKey = getGymDayKey()): void {
  try {
    const keepKey = `${REMINDED_PREFIX}${currentGymDayKey}`;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(REMINDED_PREFIX) && k !== keepKey) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Formats a phone number for wa.me links using the gym's configured default country code.
 */
export function formatWhatsAppNumber(
  phone?: string | null,
  defaultCountryCode = '92'
): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (phone.trim().startsWith('+')) return digits;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `${defaultCountryCode}${digits.slice(1)}`;
  if (digits.length <= 10) return `${defaultCountryCode}${digits}`;
  return digits;
}

export function hasValidWhatsAppPhone(phone?: string | null, defaultCountryCode = '92'): boolean {
  const intl = formatWhatsAppNumber(phone, defaultCountryCode);
  return intl.length >= 10;
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string,
  defaultCountryCode = '92'
): string {
  const intl = formatWhatsAppNumber(phone, defaultCountryCode);
  const encoded = encodeURIComponent(message);
  return intl ? `https://wa.me/${intl}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildExpiringTomorrowWhatsAppMessage(
  member: Member,
  branding: BrandingSettings,
  templateOverride?: string
): string {
  const cur = normalizeCurrencySymbol(branding.currency_symbol);
  const sectionLabel = SECTION_META[member.section].short;
  const tpl = (templateOverride ?? getWhatsAppExpiryTemplate()).trim() || DEFAULT_EXPIRY_TOMORROW_TEMPLATE;

  return tpl
    .replace(/\{name\}/gi, member.full_name)
    .replace(/\{clubName\}/gi, branding.gym_name)
    .replace(/\{section\}/gi, sectionLabel)
    .replace(/\{endDate\}/gi, formatDateShort(member.end_date))
    .replace(/\{memberCode\}/gi, member.member_code)
    .replace(/\{dueAmount\}/gi, formatCurrency(member.due_amount || 0, cur));
}

export function buildReceiptWhatsAppMessage(
  receipt: ReceiptData,
  branding: BrandingSettings
): string {
  const cur = normalizeCurrencySymbol(branding.currency_symbol);
  const lines = [
    `*${branding.gym_name}*`,
    `Receipt: *${receipt.receipt_no}*`,
    `Section: ${SECTION_META[receipt.section].label}`,
    `Date: ${formatDateShort(receipt.date_iso)}`,
    `Member: *${receipt.customer_name}*${receipt.member_code ? ` (${receipt.member_code})` : ''}`,
    `--------------------------------`,
    ...receipt.items.map(
      (it) =>
        `- ${it.label}${it.qty && it.qty > 1 ? ` x${it.qty}` : ''}: ${formatCurrency(it.amount, cur)}`
    ),
    `--------------------------------`,
    receipt.discount > 0 ? `Discount: -${formatCurrency(receipt.discount, cur)}` : null,
    `Total: *${formatCurrency(receipt.total, cur)}*`,
    `Paid (${receipt.payment_method.replace('_', ' ')}): *${formatCurrency(receipt.amount_paid, cur)}*`,
    receipt.balance_due > 0
      ? `Remaining Due: *${formatCurrency(receipt.balance_due, cur)}*`
      : `Balance Due: ${formatCurrency(0, cur)} (Paid in Full)`,
    receipt.valid_until ? `Membership Valid Until: *${formatDateShort(receipt.valid_until)}*` : null,
    ``,
    branding.receipt_footer,
  ].filter((x): x is string => x !== null);

  return lines.join('\n');
}

export function buildReminderWhatsAppMessage(
  member: Member,
  branding: BrandingSettings
): string {
  const cur = normalizeCurrencySymbol(branding.currency_symbol);
  const eff = getMemberEffectiveStatus(member);
  const sectionLabel = SECTION_META[member.section].label;

  if (member.status === 'active' && member.end_date === getPktTomorrowISO()) {
    return buildExpiringTomorrowWhatsAppMessage(member, branding);
  }

  if (member.due_amount > 0 && eff !== 'expired') {
    return [
      `Assalam-o-Alaikum / Hello *${member.full_name}*,`,
      ``,
      `Friendly reminder from *${branding.gym_name}* (${sectionLabel}).`,
      `Member ID: *${member.member_code}*`,
      `Pending Fee Balance: *${formatCurrency(member.due_amount, cur)}*`,
      `Plan Valid Until: ${formatDateShort(member.end_date)}`,
      ``,
      `Please clear your remaining balance at the front desk. Thank you!`,
    ].join('\n');
  }

  if (eff === 'expired') {
    return [
      `Hello *${member.full_name}*,`,
      ``,
      `Your *${sectionLabel}* membership at *${branding.gym_name}* (${member.member_code}) expired on *${formatDateShort(member.end_date)}*.`,
      member.due_amount > 0
        ? `Pending Balance: *${formatCurrency(member.due_amount, cur)}*`
        : null,
      ``,
      `Renew today at the front desk to keep your streak going!`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Hello *${member.full_name}*,`,
    ``,
    `Your *${sectionLabel}* membership at *${branding.gym_name}* (${member.member_code}) is expiring soon on *${formatDateShort(member.end_date)}*.`,
    member.due_amount > 0
      ? `Current Due Balance: *${formatCurrency(member.due_amount, cur)}*`
      : null,
    ``,
    `Please renew before the expiry date to avoid interruption. See you in training!`,
  ]
    .filter(Boolean)
    .join('\n');
}
