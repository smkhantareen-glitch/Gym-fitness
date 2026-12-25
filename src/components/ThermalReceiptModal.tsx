import React, { useState } from 'react';
import { MessageCircle, Printer, X } from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { SecureImage } from '@/components/SecureImage';
import { useBranding } from '@/contexts/BrandingContext';
import {
  formatCurrency,
  formatDateShort,
  formatTimeShort,
  normalizeCurrencySymbol,
} from '@/lib/dateUtils';
import { buildReceiptWhatsAppMessage, buildWhatsAppShareUrl, buildWhatsAppUrl } from '@/lib/whatsapp';
import { SECTION_META, type ReceiptData } from '@/types/database';

interface ThermalReceiptModalProps {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export const ThermalReceiptModal: React.FC<ThermalReceiptModalProps> = ({ receipt, onClose }) => {
  const { branding } = useBranding();
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm'>('80mm');
  const [phoneError, setPhoneError] = useState<string | null>(null);

  if (!receipt) return null;

  const cur = normalizeCurrencySymbol(branding.currency_symbol);
  const whatsappMessage = buildReceiptWhatsAppMessage(receipt, branding);
  const hasRawPhone = Boolean(receipt.phone && receipt.phone.trim());
  const whatsappUrl = hasRawPhone
    ? buildWhatsAppUrl(receipt.phone, whatsappMessage, branding.whatsapp_country_code || '92')
    : buildWhatsAppShareUrl(whatsappMessage);

  const handlePrint = () => {
    // Inject dynamic @page width for thermal roll printers
    const styleId = 'dynamic-thermal-page-size';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: ${paperSize} auto; margin: 0; } }`;
    window.print();
  };

  return (
    <ModalPortal>
      <div className="surface-card motion-modal flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Header (hidden on print) */}
        <div className="no-print hairline-b flex shrink-0 items-center justify-between gap-3 px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Thermal Receipt Preview
            </h3>
            <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
              Optimized for 58mm &amp; 80mm POS thermal printers
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="surface-elevated flex rounded-lg p-0.5">
              {(['58mm', '80mm'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPaperSize(sz)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    paperSize === sz
                      ? 'btn-brand'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Thermal Paper Preview */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-5 dark:bg-slate-950">
          <div className="flex justify-center">
          <div
            id="thermal-receipt-print-area"
            className={`${
              paperSize === '58mm' ? 'thermal-paper-58' : 'thermal-paper-80'
            } rounded-md border border-slate-300 bg-white p-4 text-black shadow-md`}
          >
            {/* Brand Header */}
            <div className="text-center">
              {branding.logo_url && (
                <SecureImage
                  src={branding.logo_url}
                  alt={branding.gym_name}
                  eager
                  className="mx-auto mb-1.5 h-11 w-11 rounded-md object-contain"
                />
              )}
              <div className="text-sm font-bold uppercase tracking-wide">{branding.gym_name}</div>
              {branding.address && <div className="text-[10px] leading-tight">{branding.address}</div>}
              {branding.phone && <div className="text-[10px]">Tel: {branding.phone}</div>}
              <div className="mt-1 inline-block border border-black px-2 py-0.5 text-[10px] font-bold uppercase">
                {SECTION_META[receipt.section].label} • {receipt.type === 'pos' ? 'POS' : 'FEE'}
              </div>
            </div>

            <div className="my-2 border-t border-dashed border-black" />

            {/* Meta Info */}
            <div className="space-y-0.5 text-[11px]">
              <div className="flex justify-between">
                <span>Receipt #:</span>
                <span className="font-bold">{receipt.receipt_no}</span>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>
                  {formatDateShort(receipt.date_iso)} {formatTimeShort(receipt.date_iso)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Customer:</span>
                <span className="font-bold">{receipt.customer_name}</span>
              </div>
              {receipt.member_code && (
                <div className="flex justify-between">
                  <span>Member ID:</span>
                  <span>{receipt.member_code}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Method:</span>
                <span className="uppercase">{receipt.payment_method.replace('_', ' ')}</span>
              </div>
            </div>

            <div className="my-2 border-t border-dashed border-black" />

            {/* Line Items */}
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] font-bold uppercase">
                <span>Description</span>
                <span>Amount</span>
              </div>
              {receipt.items.map((item, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <span className="break-words">
                    {item.label}
                    {item.qty && item.qty > 1 ? ` x${item.qty}` : ''}
                  </span>
                  <span className="shrink-0 font-semibold">{formatCurrency(item.amount, cur)}</span>
                </div>
              ))}
            </div>

            <div className="my-2 border-t border-dashed border-black" />

            {/* Totals */}
            <div className="space-y-0.5">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatCurrency(receipt.subtotal, cur)}</span>
              </div>
              {receipt.discount > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>-{formatCurrency(receipt.discount, cur)}</span>
                </div>
              )}
              <div className="flex justify-between text-xs font-bold">
                <span>NET TOTAL</span>
                <span>{formatCurrency(receipt.total, cur)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>PAID</span>
                <span>{formatCurrency(receipt.amount_paid, cur)}</span>
              </div>
              <div className="flex justify-between">
                <span>BALANCE DUE</span>
                <span className="font-bold">{formatCurrency(receipt.balance_due, cur)}</span>
              </div>
            </div>

            {receipt.valid_until && (
              <>
                <div className="my-2 border-t border-dashed border-black" />
                <div className="text-center text-[11px] font-bold">
                  VALID UNTIL: {formatDateShort(receipt.valid_until)}
                </div>
              </>
            )}

            {receipt.notes && (
              <div className="mt-1.5 text-[10px]">Note: {receipt.notes}</div>
            )}

            <div className="my-2 border-t border-dashed border-black" />
            <div className="text-center text-[10px] leading-snug">{branding.receipt_footer}</div>
            <div className="mt-1 text-center text-[9px]">*** COMPUTER GENERATED RECEIPT ***</div>
          </div>
          </div>
        </div>

        {/* Actions (hidden on print) */}
        {phoneError && (
          <div
            role="alert"
            className="no-print border-t border-amber-500/30 bg-amber-500/10 px-5 py-2 text-xs font-semibold text-amber-600 dark:text-amber-300"
          >
            {phoneError}
          </div>
        )}
        <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-tactile inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <MessageCircle className="h-4 w-4" />
              Send on WhatsApp
            </a>
          ) : (
            <button
              type="button"
              onClick={() =>
                setPhoneError("Invalid phone number — please edit this member's phone.")
              }
              className="inline-flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/12 px-4 py-2.5 text-xs font-semibold text-amber-600 hover:bg-amber-500/20 dark:text-amber-300"
            >
              <MessageCircle className="h-4 w-4" />
              Send on WhatsApp
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="btn-brand inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition"
            >
              <Printer className="h-4 w-4" />
              Print ({paperSize})
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
