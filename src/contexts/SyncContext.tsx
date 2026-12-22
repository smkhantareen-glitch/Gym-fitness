import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Network } from '@capacitor/network';
import { Capacitor } from '@capacitor/core';
import { db } from '@/db/dexie';
import { flushSyncQueue, syncRemoteCacheToDexie } from '@/services/syncEngine';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

interface SyncContextValue {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  triggerSyncNow: () => Promise<void>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeSection, profile } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const queueStats = useLiveQuery(async () => {
    const [pending, failed] = await Promise.all([
      db.syncQueue.where('status').equals('pending').count(),
      db.syncQueue.where('status').equals('failed').count(),
    ]);
    return { pending, failed };
  }, []) ?? { pending: 0, failed: 0 };

  const triggerSyncNow = async () => {
    if (!isSupabaseConfigured || !navigator.onLine) return;
    setIsSyncing(true);
    try {
      await flushSyncQueue();
      if (profile) {
        await syncRemoteCacheToDexie(activeSection);
      }
      setLastSyncedAt(new Date().toISOString());
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void triggerSyncNow();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    let removeCapListener: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      void Network.getStatus().then((st) => setIsOnline(st.connected));
      void Network.addListener('networkStatusChange', (st) => {
        setIsOnline(st.connected);
        if (st.connected) void triggerSyncNow();
      }).then((handle) => {
        removeCapListener = () => void handle.remove();
      });
    }

    // Periodic background flush every 45s when online with pending queue items
    const timer = window.setInterval(() => {
      if (navigator.onLine && isSupabaseConfigured) {
        void flushSyncQueue().then((res) => {
          if (res.synced > 0) setLastSyncedAt(new Date().toISOString());
        });
      }
    }, 45_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      removeCapListener?.();
      window.clearInterval(timer);
    };
  }, [activeSection, profile]);

  return (
    <SyncContext.Provider
      value={{
        isOnline,
        isSyncing,
        pendingCount: queueStats.pending,
        failedCount: queueStats.failed,
        lastSyncedAt,
        triggerSyncNow,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
};

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used inside SyncProvider');
  return ctx;
}
