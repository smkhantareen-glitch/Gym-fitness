import React, { useEffect, useState } from 'react';
import { Check, Palette, Save } from 'lucide-react';
import { PhotoCapture } from '@/components/PhotoCapture';
import { useBranding } from '@/contexts/BrandingContext';
import type { CompressedPhotoResult } from '@/lib/imageCompression';
import { uploadMemberPhoto } from '@/lib/supabase';
import type { BrandingSettings } from '@/types/database';

const ACCENT_PRESETS = ['#6366f1', '#10b981', '#e11d48', '#f59e0b', '#0ea5e9', '#8b5cf6'];

export const BrandingSettingsScreen: React.FC = () => {
  const { branding, updateBranding } = useBranding();
  const [form, setForm] = useState<BrandingSettings>(branding);
  const [newLogo, setNewLogo] = useState<CompressedPhotoResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(branding);
  }, [branding]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      let logoUrl = form.logo_url;
      if (newLogo) {
        logoUrl = await uploadMemberPhoto(newLogo.blob, newLogo.dataUrl, 'branding', 'club-logo');
      }
      await updateBranding({ ...form, logo_url: logoUrl });
      setNewLogo(null);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5 flex items-center gap-2.5 border-b border-slate-200 pb-4 dark:border-slate-800">
          <Palette className="h-5 w-5 text-indigo-500" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Club Branding & Receipt Settings (Owner Only)
            </h2>
            <p className="text-xs text-slate-500">
              Customizes dashboard identity, accent theme color, 58mm/80mm thermal receipts, and
              WhatsApp country code.
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <PhotoCapture
            label="Club Logo (300×300 WebP)"
            currentPhotoUrl={form.logo_url}
            onCaptured={(res) => setNewLogo(res)}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Gym / Club Name
              </label>
              <input
                type="text"
                required
                value={form.gym_name}
                onChange={(e) => setForm((f) => ({ ...f, gym_name: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Primary Accent Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.primary_color}
                  onChange={(e) => setForm((f) => ({ ...f, primary_color: e.target.value }))}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-slate-300 bg-transparent dark:border-slate-700"
                />
                <div className="flex flex-wrap gap-1.5">
                  {ACCENT_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, primary_color: hex }))}
                      className={`h-7 w-7 rounded-full border-2 transition ${
                        form.primary_color === hex ? 'scale-110 border-white ring-2 ring-slate-400' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Club Address (Printed on Receipts)
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Front Desk Phone
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Currency Symbol
              </label>
              <input
                type="text"
                value={form.currency_symbol}
                onChange={(e) => setForm((f) => ({ ...f, currency_symbol: e.target.value }))}
                placeholder="Rs. / $ / AED"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Thermal Receipt Footer Message
            </label>
            <textarea
              rows={3}
              value={form.receipt_footer}
              onChange={(e) => setForm((f) => ({ ...f, receipt_footer: e.target.value }))}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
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
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: form.primary_color }}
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
