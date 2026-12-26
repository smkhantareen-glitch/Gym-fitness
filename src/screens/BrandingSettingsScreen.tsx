import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Monitor, Palette, RotateCcw, Save, Smartphone, Trash2, Upload } from 'lucide-react';
import { PhotoCapture } from '@/components/PhotoCapture';
import { useBranding } from '@/contexts/BrandingContext';
import {
  getBuiltInBackgroundUrls,
  type BackgroundIntervalSeconds,
  type BackgroundOrientationTarget,
} from '@/lib/backgrounds';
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
  const {
    branding,
    accentColor,
    updateBranding,
    bgSettings,
    customBackgrounds,
    updateBgSettings,
    resetBgSettings,
    addCustomBackground,
    deleteCustomBackground,
  } = useBranding();
  const [form, setForm] = useState<BrandingSettings>({
    ...branding,
    primary_color: accentColor,
  });
  const [waTemplate, setWaTemplate] = useState<string>(() => getWhatsAppExpiryTemplate());
  const [newLogo, setNewLogo] = useState<CompressedPhotoResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Background collection upload state
  const [uploadTarget, setUploadTarget] = useState<BackgroundOrientationTarget | 'auto'>('auto');
  const [uploadingBg, setUploadingBg] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);
  const [bgNotice, setBgNotice] = useState<string | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const builtInBackgrounds = useMemo(() => getBuiltInBackgroundUrls(), []);

  const handleUploadBackgrounds = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    setUploadingBg(true);
    setBgError(null);
    setBgNotice(null);

    let added = 0;
    let firstErr: string | null = null;
    try {
      for (const file of files) {
        try {
          await addCustomBackground(file, uploadTarget);
          added++;
        } catch (err) {
          if (!firstErr) {
            firstErr = err instanceof Error ? err.message : 'Could not add one of the photos.';
          }
        }
      }
      if (added > 0) {
        setBgNotice(
          `Added ${added} background photo${added === 1 ? '' : 's'} to your rotating collection.`
        );
        window.setTimeout(() => setBgNotice(null), 3500);
      }
      if (firstErr) {
        setBgError(firstErr);
      }
    } finally {
      setUploadingBg(false);
      e.target.value = '';
    }
  };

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

      {/* Rotating Club Background Collection (Owner Only) */}
      <div className="surface-card rounded-2xl p-6">
        <div className="hairline-b mb-5 flex flex-wrap items-center justify-between gap-3 pb-4">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="h-5 w-5 text-amber-500" />
            <div>
              <h2 className="text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                Background Collection
              </h2>
              <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
                Rotating club photos for the Login screen and ambient dashboard backdrop.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={bgSettings.enabled}
            onClick={() => updateBgSettings({ enabled: !bgSettings.enabled })}
            className="inline-flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]"
          >
            <span>{bgSettings.enabled ? 'Enabled' : 'Disabled'}</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                bgSettings.enabled ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                  bgSettings.enabled ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>

        <div className="space-y-5">
          {/* Rotation Interval & Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                Rotation Interval
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                How often the background gently crossfades to the next photo
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="hairline-border inline-flex rounded-xl bg-zinc-100 p-1 dark:bg-[#18181B]">
                {([15, 30, 60] as BackgroundIntervalSeconds[]).map((sec) => {
                  const active = bgSettings.intervalSeconds === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => updateBgSettings({ intervalSeconds: sec })}
                      className={`tnum rounded-lg px-3 py-1 text-xs font-bold transition ${
                        active
                          ? 'bg-amber-500 text-[#09090B] shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]'
                      }`}
                    >
                      {sec}s
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={resetBgSettings}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-amber-600 hover:underline dark:text-amber-400"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
          </div>

          {/* Background Darkness Sliders */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="surface-elevated rounded-xl p-4">
              <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="bg-login-darkness"
                  className="font-semibold text-zinc-700 dark:text-[#F4F4F5]"
                >
                  Login Screen Darkness
                </label>
                <span className="tnum font-mono font-bold text-amber-500">
                  {bgSettings.loginDarkness}%
                </span>
              </div>
              <input
                id="bg-login-darkness"
                type="range"
                min={30}
                max={90}
                step={1}
                value={bgSettings.loginDarkness}
                onChange={(e) => updateBgSettings({ loginDarkness: Number(e.target.value) })}
                className="w-full cursor-pointer accent-amber-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-zinc-500 dark:text-[#A1A1AA]">
                <span>Brighter (30%)</span>
                <span>Default: 65%</span>
                <span>Darker (90%)</span>
              </div>
            </div>

            <div className="surface-elevated rounded-xl p-4">
              <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="bg-app-darkness"
                  className="font-semibold text-zinc-700 dark:text-[#F4F4F5]"
                >
                  Inside App Darkness
                </label>
                <span className="tnum font-mono font-bold text-amber-500">
                  {bgSettings.appDarkness}%
                </span>
              </div>
              <input
                id="bg-app-darkness"
                type="range"
                min={75}
                max={97}
                step={1}
                value={bgSettings.appDarkness}
                onChange={(e) => updateBgSettings({ appDarkness: Number(e.target.value) })}
                className="w-full cursor-pointer accent-amber-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-zinc-500 dark:text-[#A1A1AA]">
                <span>Subtle (75%)</span>
                <span>Default: 90%</span>
                <span>Deep (97%)</span>
              </div>
            </div>
          </div>

          {/* Upload Extra Custom Photos */}
          <div className="surface-elevated space-y-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-zinc-800 dark:text-[#F4F4F5]">
                  Custom Club Photos ({customBackgrounds.length})
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                  Upload extra photos (up to 5 MB each). Photos are automatically resized for smooth
                  offline playback.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Target screen for uploaded background"
                  value={uploadTarget}
                  onChange={(e) =>
                    setUploadTarget(e.target.value as BackgroundOrientationTarget | 'auto')
                  }
                  className="hairline-border rounded-xl bg-white px-2.5 py-2 text-xs font-medium text-zinc-700 dark:bg-[#111114] dark:text-[#F4F4F5]"
                >
                  <option value="auto">Auto (Desktop / Mobile)</option>
                  <option value="desktop">Desktop Only</option>
                  <option value="mobile">Mobile Only</option>
                  <option value="both">Both Screens</option>
                </select>

                <button
                  type="button"
                  disabled={uploadingBg}
                  onClick={() => bgFileInputRef.current?.click()}
                  className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold shadow-xs transition disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingBg ? 'Adding...' : 'Upload Photos'}
                </button>

                <input
                  ref={bgFileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => void handleUploadBackgrounds(e)}
                  className="hidden"
                />
              </div>
            </div>

            {bgNotice && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
                <Check className="h-4 w-4" /> {bgNotice}
              </div>
            )}
            {bgError && (
              <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-500 dark:text-red-400">
                {bgError}
              </div>
            )}

            {customBackgrounds.length > 0 && (
              <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3 md:grid-cols-4">
                {customBackgrounds.map((photo) => (
                  <div
                    key={photo.id}
                    className="group relative overflow-hidden rounded-xl border border-zinc-200 bg-zinc-900 dark:border-white/[0.08]"
                  >
                    <img
                      src={photo.dataUrl}
                      alt={photo.name}
                      className="h-24 w-full object-cover object-top"
                    />
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-black/75 px-2 py-1 text-[10px] text-white">
                      <span className="truncate font-medium capitalize">{photo.target}</span>
                      <button
                        type="button"
                        onClick={() => void deleteCustomBackground(photo.id)}
                        aria-label={`Delete ${photo.name}`}
                        title="Delete custom photo"
                        className="rounded p-1 text-red-400 transition hover:bg-red-500/20 hover:text-red-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Built-In Collection Summary */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-zinc-700 dark:text-[#F4F4F5]">
                Built-In Club Collection
              </span>
              <div className="tnum flex items-center gap-3 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                <span className="inline-flex items-center gap-1">
                  <Monitor className="h-3.5 w-3.5 text-amber-500" />
                  {builtInBackgrounds.desktop.length} Desktop
                </span>
                <span className="inline-flex items-center gap-1">
                  <Smartphone className="h-3.5 w-3.5 text-emerald-500" />
                  {builtInBackgrounds.mobile.length} Mobile
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {builtInBackgrounds.desktop.slice(0, 6).map((url, idx) => (
                <div
                  key={url}
                  className="overflow-hidden rounded-lg border border-zinc-200/80 bg-zinc-900 dark:border-white/[0.08]"
                >
                  <img
                    src={url}
                    alt={`Desktop background ${idx + 1}`}
                    loading="lazy"
                    className="h-14 w-full object-cover object-top"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
