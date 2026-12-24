import type { BrandingSettings, Member, ReceiptData } from '@/types/database';
import { SECTION_META } from '@/types/database';
import {
  formatCurrency,
  formatDateShort,
  getMemberEffectiveStatus,
  normalizeCurrencySymbol,
} from './dateUtils';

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

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string,
  defaultCountryCode = '92'
): string {
  const intl = formatWhatsAppNumber(phone, defaultCountryCode);
  const encoded = encodeURIComponent(message);
  return intl ? `https://wa.me/${intl}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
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
        `• ${it.label}${it.qty && it.qty > 1 ? ` x${it.qty}` : ''}: ${formatCurrency(it.amount, cur)}`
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
