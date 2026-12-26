import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBranding } from '@/contexts/BrandingContext';
import {
  getBuiltInBackgroundUrls,
  selectBackgroundImagesForViewport,
} from '@/lib/backgrounds';

interface RotatingBackgroundProps {
  variant: 'login' | 'app';
}

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

export const RotatingBackground: React.FC<RotatingBackgroundProps> = ({ variant }) => {
  const { bgSettings, customBackgrounds, theme } = useBranding();

  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqDesktop = window.matchMedia('(min-width: 768px)');
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onDesktopChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    const onMotionChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    setIsDesktop(mqDesktop.matches);
    setReducedMotion(mqMotion.matches);
    mqDesktop.addEventListener('change', onDesktopChange);
    mqMotion.addEventListener('change', onMotionChange);
    return () => {
      mqDesktop.removeEventListener('change', onDesktopChange);
      mqMotion.removeEventListener('change', onMotionChange);
    };
  }, []);

  const builtIn = useMemo(() => getBuiltInBackgroundUrls(), []);
  const images = useMemo(
    () => selectBackgroundImagesForViewport(isDesktop, builtIn, customBackgrounds),
    [isDesktop, builtIn, customBackgrounds]
  );

  // Double-buffered A/B crossfade slots.
  // On startup, ONLY load images[0] for the current viewport — never fetch the rest upfront.
  const [slotA, setSlotA] = useState<string | null>(() => images[0] ?? null);
  const [slotB, setSlotB] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState<'A' | 'B'>('A');
  const indexRef = useRef(0);
  const activeSlotRef = useRef<'A' | 'B'>('A');

  // Reset cleanly whenever the viewport orientation pool changes (always starting at index 0)
  useEffect(() => {
    indexRef.current = 0;
    activeSlotRef.current = 'A';
    setSlotA(images[0] ?? null);
    setSlotB(null);
    setActiveSlot('A');
  }, [images]);

  // Smart lazy rotation: preload ONLY the next single image 10s before the switch
  useEffect(() => {
    if (!bgSettings.enabled || images.length <= 1) return;

    let cancelled = false;
    let preloadTimerId: number | null = null;
    let switchTimerId: number | null = null;
    const intervalMs = bgSettings.intervalSeconds * 1000;
    const preloadLeadMs = Math.min(10_000, Math.floor(intervalMs / 2));
    const preloadDelayMs = Math.max(0, intervalMs - preloadLeadMs);

    const scheduleCycle = () => {
      if (cancelled) return;
      const nextIndex = (indexRef.current + 1) % images.length;
      const nextUrl = images[nextIndex];

      // 1. Silently preload ONLY the single upcoming image 10 seconds before switching
      preloadTimerId = window.setTimeout(() => {
        if (!cancelled && !document.hidden && nextUrl) {
          const preloader = new Image();
          preloader.src = nextUrl;
        }
      }, preloadDelayMs);

      // 2. Crossfade cleanly when the rotation interval completes
      switchTimerId = window.setTimeout(() => {
        void (async () => {
          if (cancelled || document.hidden) {
            scheduleCycle();
            return;
          }

          await preloadImage(nextUrl);
          if (cancelled) return;

          const incomingSlot: 'A' | 'B' = activeSlotRef.current === 'A' ? 'B' : 'A';
          if (incomingSlot === 'A') {
            setSlotA(nextUrl);
          } else {
            setSlotB(nextUrl);
          }

          requestAnimationFrame(() => {
            if (cancelled) return;
            activeSlotRef.current = incomingSlot;
            indexRef.current = nextIndex;
            setActiveSlot(incomingSlot);
            scheduleCycle();
          });
        })();
      }, intervalMs);
    };

    scheduleCycle();

    return () => {
      cancelled = true;
      if (preloadTimerId !== null) window.clearTimeout(preloadTimerId);
      if (switchTimerId !== null) window.clearTimeout(switchTimerId);
    };
  }, [bgSettings.enabled, bgSettings.intervalSeconds, images]);

  if (!bgSettings.enabled || images.length === 0) {
    return null;
  }

  const darknessPct =
    variant === 'login' ? bgSettings.loginDarkness : bgSettings.appDarkness;
  const overlayAlpha = darknessPct / 100;

  // Directional gradient on Login (lighter over athlete, darker behind Login card);
  // uniform ambient veil inside the app so all dashboards/tables stay high-contrast.
  const overlayStyle: React.CSSProperties =
    variant === 'login'
      ? isDesktop
        ? (() => {
            const leftAlpha = Math.min(0.65, Math.max(0.12, (darknessPct - 40) / 100));
            const rightAlpha = Math.min(0.92, Math.max(0.45, (darknessPct + 10) / 100));
            const midAlpha = (leftAlpha + rightAlpha) / 2;
            const edgeAlpha = Math.min(0.95, rightAlpha + 0.08);
            return {
              backgroundImage: `linear-gradient(to right, rgba(9, 9, 11, ${leftAlpha.toFixed(2)}) 0%, rgba(9, 9, 11, ${Math.min(0.7, leftAlpha * 1.15).toFixed(2)}) 32%, rgba(9, 9, 11, ${midAlpha.toFixed(2)}) 56%, rgba(9, 9, 11, ${rightAlpha.toFixed(2)}) 80%, rgba(9, 9, 11, ${edgeAlpha.toFixed(2)}) 100%)`,
            };
          })()
        : (() => {
            const topAlpha = Math.min(0.6, Math.max(0.1, (darknessPct - 45) / 100));
            const bottomAlpha = Math.min(0.92, Math.max(0.45, (darknessPct + 10) / 100));
            const midAlpha = (topAlpha + bottomAlpha) / 2;
            const edgeAlpha = Math.min(0.95, bottomAlpha + 0.08);
            return {
              backgroundImage: `linear-gradient(to bottom, rgba(9, 9, 11, ${topAlpha.toFixed(2)}) 0%, rgba(9, 9, 11, ${Math.min(0.65, topAlpha * 1.2).toFixed(2)}) 30%, rgba(9, 9, 11, ${midAlpha.toFixed(2)}) 54%, rgba(9, 9, 11, ${bottomAlpha.toFixed(2)}) 78%, rgba(9, 9, 11, ${edgeAlpha.toFixed(2)}) 100%)`,
            };
          })()
      : {
          backgroundColor:
            theme === 'light'
              ? `rgba(248, 250, 252, ${overlayAlpha})`
              : `rgba(9, 9, 11, ${overlayAlpha})`,
        };

  const framingClass =
    variant === 'login' ? 'object-cover object-top md:object-[25%_top]' : 'object-cover object-top';

  const imageBaseClass = `pointer-events-none absolute inset-0 h-full w-full select-none ${framingClass} ${
    variant === 'app' ? 'scale-105' : ''
  } ${reducedMotion ? '' : 'transition-opacity duration-[2000ms] ease-in-out'}`;

  const blurStyle: React.CSSProperties | undefined =
    variant === 'app' ? { filter: 'blur(6px)' } : undefined;

  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#09090B]"
    >
      {slotA && (
        <img
          src={slotA}
          alt=""
          decoding="async"
          style={blurStyle}
          className={`${imageBaseClass} ${activeSlot === 'A' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {slotB && (
        <img
          src={slotB}
          alt=""
          decoding="async"
          style={blurStyle}
          className={`${imageBaseClass} ${activeSlot === 'B' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}

      {/* Controlled readability overlay */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={overlayStyle}
      />
    </div>
  );
};
