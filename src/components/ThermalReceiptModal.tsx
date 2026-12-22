import React, { useState } from 'react';
import { MessageCircle, Printer, X } from 'lucide-react';
import { useBranding } from '@/contexts/BrandingContext';
import { formatCurrency, formatDateShort, formatTimeShort } from '@/lib/dateUtils';
import { buildReceiptWhatsAppMessage, buildWhatsAppUrl } from '@/lib/whatsapp';
import { SECTION_META, type ReceiptData } from '@/types/database';

interface ThermalReceiptModalProps {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export const ThermalReceiptModal: React.FC<ThermalReceiptModalProps> = ({ receipt, onClose }) => {
  const { branding } = useBranding();
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm'>('80mm');

  if (!receipt) return null;

  const cur = branding.currency_symbol || 'Rs.';
  const whatsappMessage = buildReceiptWhatsAppMessage(receipt, branding);
  const whatsappUrl = buildWhatsAppUrl(
    receipt.phone || '',
    whatsappMessage,
    branding.whatsapp_country_code || '92'
  );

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header (hidden on print) */}
        <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Thermal Receipt Preview
            </h3>
            <p className="text-xs text-slate-500">
              Optimized for 58mm & 80mm POS thermal printers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
              {(['58mm', '80mm'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPaperSize(sz)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    paperSize === sz
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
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
        <div className="flex flex-1 justify-center overflow-y-auto bg-slate-100 p-5 dark:bg-slate-950">
          <div
            id="thermal-receipt-print-area"
            className={`${
              paperSize === '58mm' ? 'thermal-paper-58' : 'thermal-paper-80'
            } rounded-md border border-slate-300 bg-white p-4 text-black shadow-md`}
          >
            {/* Brand Header */}
            <div className="text-center">
              {branding.logo_url && (
                <img
                  src={branding.logo_url}
                  alt={branding.gym_name}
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

        {/* Actions (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            <MessageCircle className="h-4 w-4" />
            Send on WhatsApp
          </a>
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
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              <Printer className="h-4 w-4" />
              Print ({paperSize})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
