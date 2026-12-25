import React, { useEffect, useState } from 'react';
import { Check, Palette, RotateCcw, Save } from 'lucide-react';
import { PhotoCapture } from '@/components/PhotoCapture';
import { useBranding } from '@/contexts/BrandingContext';
import { normalizeCurrencySymbol } from '@/lib/dateUtils';
import type { CompressedPhotoResult } from '@/lib/imageCompression';
import { uploadMemberPhoto } from '@/lib/supabase';
import {
  DEFAULT_EXPIRY_TOMORROW_TEMPLATE,
  getWhatsAppExpiryTemplate,
  saveWhatsAppExpiryTemplate,
} from '@/lib/whatsapp';
import type { BrandingSettings } from '@/types/database';

const ACCENT_PRESETS = [
  { hex: '#F59E0B', name: 'Warm Amber' },
  { hex: '#EF4444', name: 'Boxing Crimson' },
  { hex: '#10B981', name: 'Dojo Emerald' },
  { hex: '#38BDF8', name: 'Ice Sky' },
  { hex: '#F97316', name: 'Athletic Orange' },
  { hex: '#E4E4E7', name: 'Titanium' },
];

export const BrandingSettingsScreen: React.FC = () => {
  const { branding, accentColor, updateBranding } = useBranding();
  const [form, setForm] = useState<BrandingSettings>({
    ...branding,
    primary_color: accentColor,
  });
  const [waTemplate, setWaTemplate] = useState<string>(() => getWhatsAppExpiryTemplate());
  const [newLogo, setNewLogo] = useState<CompressedPhotoResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm({ ...branding, primary_color: accentColor });
  }, [branding, accentColor]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      let logoUrl = form.logo_url;
      if (newLogo) {
        logoUrl = await uploadMemberPhoto(newLogo.blob, newLogo.dataUrl, 'branding', 'club-logo');
      }
      await updateBranding({
        ...form,
        logo_url: logoUrl,
        currency_symbol: normalizeCurrencySymbol(form.currency_symbol),
      });
      setWaTemplate(saveWhatsAppExpiryTemplate(waTemplate));
      setNewLogo(null);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="surface-card rounded-2xl p-6">
        <div className="hairline-b mb-5 flex items-center gap-2.5 pb-4">
          <Palette className="h-5 w-5 text-amber-500" />
          <div>
            <h2 className="text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
              Club Branding &amp; Receipt Settings (Owner Only)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
              Customizes club identity, accent color, 58mm/80mm receipts, and WhatsApp reminder
              messages.
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <PhotoCapture
            label="Club Logo"
            helperText="Upload or capture your club logo."
            currentPhotoUrl={form.logo_url}
            onCaptured={(res) => setNewLogo(res)}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                Gym / Club Name
              </label>
              <input
                type="text"
                required
                value={form.gym_name}
                onChange={(e) => setForm((f) => ({ ...f, gym_name: e.target.value }))}
                className="hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                Primary Accent Color
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  type="color"
                  value={form.primary_color}
                  onChange={(e) => setForm((f) => ({ ...f, primary_color: e.target.value }))}
                  className="hairline-border h-10 w-12 cursor-pointer rounded-xl bg-transparent"
                />
                <div className="flex flex-wrap gap-1.5">
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.name}
                      onClick={() => setForm((f) => ({ ...f, primary_color: preset.hex }))}
                      className={`h-7 w-7 rounded-full border-2 transition ${
                        form.primary_color.toLowerCase() === preset.hex.toLowerCase()
                          ? 'scale-110 border-white ring-2 ring-zinc-500'
                          : 'border-transparent opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                Club Address (Printed on Receipts)
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                className="hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                Front Desk Phone
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="tnum hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                Currency Symbol
              </label>
              <input
                type="text"
                value={form.currency_symbol}
                onChange={(e) => setForm((f) => ({ ...f, currency_symbol: e.target.value }))}
                placeholder="Rs. / PKR / $ / AED"
                className="hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
                Default WhatsApp Country Code (Digits only)
              </label>
              <input
                type="text"
                value={form.whatsapp_country_code}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    whatsapp_country_code: e.target.value.replace(/\D/g, ''),
                  }))
                }
                placeholder="92 / 91 / 1 / 44"
                className="tnum hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]">
              Thermal Receipt Footer Message
            </label>
            <textarea
              rows={3}
              value={form.receipt_footer}
              onChange={(e) => setForm((f) => ({ ...f, receipt_footer: e.target.value }))}
              className="hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="wa-expiry-template"
                className="block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]"
              >
                WhatsApp Renewal Reminder Message (Expiring Tomorrow)
              </label>
              <button
                type="button"
                onClick={() => setWaTemplate(DEFAULT_EXPIRY_TOMORROW_TEMPLATE)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 hover:underline dark:text-amber-400"
              >
                <RotateCcw className="h-3 w-3" /> Reset Default
              </button>
            </div>
            <textarea
              id="wa-expiry-template"
              rows={3}
              value={waTemplate}
              onChange={(e) => setWaTemplate(e.target.value)}
              className="hairline-border w-full rounded-xl bg-zinc-50 px-3.5 py-2.5 text-sm dark:bg-[#18181B]"
            />
            <p className="mt-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
              Placeholders: <code>{'{name}'}</code>, <code>{'{clubName}'}</code>,{' '}
              <code>{'{section}'}</code>, <code>{'{endDate}'}</code>, <code>{'{memberCode}'}</code>
            </p>
          </div>

          <div className="hairline-t flex items-center justify-between pt-4">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
                <Check className="h-4 w-4" /> Branding settings saved!
              </span>
            ) : (
              <span />
            )}

            <button
              type="submit"
              disabled={saving}
              className="btn-brand inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold shadow-sm transition disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Branding Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
