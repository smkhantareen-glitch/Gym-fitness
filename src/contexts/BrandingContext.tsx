import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { DEFAULT_BRANDING } from '@/db/dexie';
import {
  DEFAULT_BACKGROUND_SETTINGS,
  loadBackgroundSettings,
  loadCustomBackgroundPhotos,
  processCustomBackgroundFile,
  removeCustomBackgroundPhoto,
  saveBackgroundSettings,
  saveCustomBackgroundPhoto,
  type BackgroundOrientationTarget,
  type BackgroundSettings,
  type CustomBackgroundPhoto,
} from '@/lib/backgrounds';
import { normalizeCurrencySymbol } from '@/lib/dateUtils';
import { fetchBrandingSettings, saveBrandingSettings } from '@/services/dataService';
import type { BrandingSettings } from '@/types/database';

const THEME_KEY = 'irondojo_theme';

function getReadableForeground(hexColor: string): string {
  const hex = hexColor.replace('#', '');
  if (hex.length !== 6) return '#09090B';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Relative luminance (W3C)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56 ? '#09090B' : '#FAFAFA';
}

function resolveAccentColor(color?: string | null): string {
  if (!color || color.toLowerCase() === '#6366f1') {
    return '#F59E0B';
  }
  return color;
}

interface BrandingContextValue {
  branding: BrandingSettings;
  accentColor: string;
  accentFg: string;
  updateBranding: (next: BrandingSettings) => Promise<void>;
  refreshBranding: () => Promise<void>;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  bgSettings: BackgroundSettings;
  customBackgrounds: CustomBackgroundPhoto[];
  updateBgSettings: (patch: Partial<BackgroundSettings>) => void;
  resetBgSettings: () => void;
  addCustomBackground: (
    file: File,
    target?: BackgroundOrientationTarget | 'auto'
  ) => Promise<CustomBackgroundPhoto>;
  deleteCustomBackground: (id: string) => Promise<void>;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

export const BrandingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, isDemoMode } = useAuth();
  const [branding, setBranding] = useState<BrandingSettings>(DEFAULT_BRANDING);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  });
  const [bgSettings, setBgSettings] = useState<BackgroundSettings>(() => loadBackgroundSettings());
  const [customBackgrounds, setCustomBackgrounds] = useState<CustomBackgroundPhoto[]>([]);

  useEffect(() => {
    let active = true;
    void loadCustomBackgroundPhotos().then((list) => {
      if (active) setCustomBackgrounds(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const updateBgSettings = useCallback((patch: Partial<BackgroundSettings>) => {
    setBgSettings((prev) => saveBackgroundSettings({ ...prev, ...patch }));
  }, []);

  const resetBgSettings = useCallback(() => {
    setBgSettings(saveBackgroundSettings(DEFAULT_BACKGROUND_SETTINGS));
  }, []);

  const addCustomBackground = useCallback(
    async (file: File, target: BackgroundOrientationTarget | 'auto' = 'auto') => {
      const processed = await processCustomBackgroundFile(file, target);
      await saveCustomBackgroundPhoto(processed);
      setCustomBackgrounds((prev) => [processed, ...prev.filter((p) => p.id !== processed.id)]);
      return processed;
    },
    []
  );

  const deleteCustomBackground = useCallback(async (id: string) => {
    await removeCustomBackgroundPhoto(id);
    setCustomBackgrounds((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const accentColor = resolveAccentColor(branding.primary_color);
  const accentFg = getReadableForeground(accentColor);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty('--brand-primary', accentColor);
    document.documentElement.style.setProperty('--brand-fg', accentFg);
    document.title = `${branding.gym_name} — Management`;
  }, [branding.gym_name, accentColor, accentFg]);

  const refreshBranding = async () => {
    const data = await fetchBrandingSettings();
    setBranding({
      ...data,
      primary_color: resolveAccentColor(data.primary_color),
      currency_symbol: normalizeCurrencySymbol(data.currency_symbol),
    });
  };

  useEffect(() => {
    // Only fetch branding_settings after authentication (or in local demo mode)
    // to prevent unauthenticated 401/403 network requests on LoginScreen.
    if (!profile && !isDemoMode) {
      setBranding(DEFAULT_BRANDING);
      return;
    }
    void refreshBranding();
  }, [profile?.id, isDemoMode]);

  const updateBranding = async (next: BrandingSettings) => {
    const sanitized: BrandingSettings = {
      ...next,
      currency_symbol: normalizeCurrencySymbol(next.currency_symbol),
    };
    const saved = await saveBrandingSettings(sanitized);
    setBranding({
      ...saved,
      currency_symbol: normalizeCurrencySymbol(saved.currency_symbol),
    });
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <BrandingContext.Provider
      value={{
        branding,
        accentColor,
        accentFg,
        updateBranding,
        refreshBranding,
        theme,
        toggleTheme,
        bgSettings,
        customBackgrounds,
        updateBgSettings,
        resetBgSettings,
        addCustomBackground,
        deleteCustomBackground,
      }}
    >
      {children}
    </BrandingContext.Provider>
  );
};

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) throw new Error('useBranding must be used inside BrandingProvider');
  return ctx;
}
