import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';

export const PwaUpdateToast: React.FC = () => {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    // Skip service worker registration inside Electron desktop file:// shell
    if (
      typeof window === 'undefined' ||
      window.location.protocol === 'file:' ||
      window.desktopApp?.isElectron ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    let cancelled = false;
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return;
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            setNeedRefresh(true);
          },
          onRegisteredSW(_swUrl, registration) {
            if (!registration) return;
            // Check periodically for updates without interrupting the desk workflow
            window.setInterval(() => {
              void registration.update();
            }, 30 * 60 * 1000);
          },
        });
        updateSwRef.current = updateSW;
      })
      .catch(() => {
        // Ignore in environments where virtual:pwa-register is unavailable
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="surface-card motion-modal fixed right-4 bottom-20 z-50 flex max-w-sm items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl lg:bottom-5"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
        <Sparkles className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
          New version available
        </div>
        <div className="text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
          Reload to get the latest updates.
        </div>
      </div>
      <button
        type="button"
        onClick={() => void updateSwRef.current?.(true)}
        className="btn-brand inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Reload
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label="Dismiss update notification"
        className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-100 dark:hover:bg-[#18181B]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
