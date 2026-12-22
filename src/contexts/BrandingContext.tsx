import React, { createContext, useContext, useEffect, useState } from 'react';
import { DEFAULT_BRANDING } from '@/db/dexie';
import { fetchBrandingSettings, saveBrandingSettings } from '@/services/dataService';
import type { BrandingSettings } from '@/types/database';

const THEME_KEY = 'irondojo_theme';

interface BrandingContextValue {
  branding: BrandingSettings;
  updateBranding: (next: BrandingSettings) => Promise<void>;
  refreshBranding: () => Promise<void>;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

export const BrandingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [branding, setBranding] = useState<BrandingSettings>(DEFAULT_BRANDING);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  });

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
    document.documentElement.style.setProperty('--brand-primary', branding.primary_color || '#6366f1');
    document.title = `${branding.gym_name} — Management`;
  }, [branding]);

  const refreshBranding = async () => {
    const data = await fetchBrandingSettings();
    setBranding(data);
  };

  useEffect(() => {
    void refreshBranding();
  }, []);

  const updateBranding = async (next: BrandingSettings) => {
    const saved = await saveBrandingSettings(next);
    setBranding(saved);
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <BrandingContext.Provider
      value={{
        branding,
        updateBranding,
        refreshBranding,
        theme,
        toggleTheme,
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
