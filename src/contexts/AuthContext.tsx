import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser as CapBrowser } from '@capacitor/browser';
import {
  clearSignedPhotoCache,
  isSupabaseConfigured,
  supabase,
} from '@/lib/supabase';
import {
  ANDROID_OAUTH_REDIRECT_URL,
  ELECTRON_OAUTH_REDIRECT_URL,
  getPasswordResetRedirectUrl,
  isCapacitorNative,
  isElectronDesktop,
  isNativeOAuthCallbackUrl,
  parseOAuthCallbackUrl,
  toFriendlyAuthError,
} from '@/lib/platform';
import {
  clearAllOfflineData,
  countUnsyncedActions,
  seedDemoDatabaseIfEmpty,
} from '@/db/dexie';
import { flushSyncQueue, syncRemoteCacheToDexie } from '@/services/syncEngine';
import type { Section, SectionFilter, UserProfile } from '@/types/database';

const LOCAL_SESSION_KEY = 'irondojo_local_demo_profile';
const LAST_AUTH_UID_KEY = 'irondojo_last_auth_uid';
const ACCESS_DENIED_MESSAGE =
  'Access denied. Only authorized staff and owner accounts can sign in.';

export const DEMO_PROFILES: Record<string, UserProfile> = {
  owner: {
    id: 'demo-owner-01',
    email: 'owner@irondojo.com',
    full_name: 'Club Owner (All Sections)',
    role: 'owner',
    assigned_section: null,
    is_active: true,
  },
  gym: {
    id: 'demo-staff-gym',
    email: 'gym.staff@irondojo.com',
    full_name: 'Gym Front Desk',
    role: 'staff',
    assigned_section: 'gym',
    is_active: true,
  },
  boxing: {
    id: 'demo-staff-boxing',
    email: 'boxing.staff@irondojo.com',
    full_name: 'Boxing Desk Staff',
    role: 'staff',
    assigned_section: 'boxing',
    is_active: true,
  },
  karate: {
    id: 'demo-staff-karate',
    email: 'karate.staff@irondojo.com',
    full_name: 'Karate Dojo Desk',
    role: 'staff',
    assigned_section: 'karate',
    is_active: true,
  },
};

function hasRecoveryUrlHint(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  return /(?:^|[#&?])type=recovery(?:&|$)/i.test(hash) || /(?:^|[?&])type=recovery(?:&|$)/i.test(search);
}

function cleanAuthUrlParams(): void {
  if (typeof window === 'undefined') return;
  const hasAuthHash = /access_token=|refresh_token=|type=recovery|error=/i.test(window.location.hash || '');
  const hasAuthQuery = /(?:^|[?&])(code|error|error_description|type)=/i.test(window.location.search || '');
  if (hasAuthHash || hasAuthQuery) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}

/**
 * Ensures cached offline IndexedDB tables never leak across different authenticated users
 * on a shared reception computer/tablet.
 */
async function ensureIsolatedUserCache(nextUserId: string): Promise<void> {
  const prevUserId = localStorage.getItem(LAST_AUTH_UID_KEY);
  if (prevUserId && prevUserId !== nextUserId) {
    await clearAllOfflineData();
    clearSignedPhotoCache();
  }
  localStorage.setItem(LAST_AUTH_UID_KEY, nextUserId);
}

async function purgeUnauthorizedSession(): Promise<void> {
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  await clearAllOfflineData().catch(() => {});
  clearSignedPhotoCache();
  localStorage.removeItem(LOCAL_SESSION_KEY);
  localStorage.removeItem(LAST_AUTH_UID_KEY);
  cleanAuthUrlParams();
}

interface AuthContextValue {
  profile: UserProfile | null;
  loading: boolean;
  isDemoMode: boolean;
  isOwner: boolean;
  isPasswordRecovery: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  oauthResetTick: number;
  activeSection: SectionFilter;
  setActiveSection: (sec: SectionFilter) => void;
  writableSection: Section;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  completePasswordReset: (newPassword: string) => Promise<void>;
  cancelPasswordRecovery: () => Promise<void>;
  signInDemo: (preset: keyof typeof DEMO_PROFILES) => Promise<void>;
  signOut: (options?: { force?: boolean }) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [ownerSection, setOwnerSection] = useState<SectionFilter>('all');
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => hasRecoveryUrlHint());
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [oauthResetTick, setOauthResetTick] = useState(0);
  const handledOAuthKeysRef = useRef<Set<string>>(new Set());

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);
  const bumpOAuthReset = useCallback(() => setOauthResetTick((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    let recoveryActive = hasRecoveryUrlHint();

    async function loadRemoteProfile(userId: string, email: string) {
      if (!supabase) return;

      // Never auto-enter the dashboard while the user is resetting their password
      if (recoveryActive) {
        if (active) {
          setProfile(null);
          setIsPasswordRecovery(true);
        }
        return;
      }

      await ensureIsolatedUserCache(userId);

      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, role, assigned_section, is_active')
        .eq('id', userId)
        .maybeSingle();

      // Strict whitelist enforcement: user MUST have an active profile row
      if (error || !data || data.is_active !== true) {
        await purgeUnauthorizedSession();
        if (active) {
          setProfile(null);
          setAuthNotice(ACCESS_DENIED_MESSAGE);
        }
        return;
      }

      const userProfile: UserProfile = {
        id: data.id,
        email: data.email || email,
        full_name: data.full_name || email,
        role: data.role,
        assigned_section: data.assigned_section,
        is_active: data.is_active,
      };
      cleanAuthUrlParams();

      if (active) {
        setAuthNotice(null);
        setProfile(userProfile);
      }

      const secScope: SectionFilter =
        userProfile.role === 'owner' ? 'all' : (userProfile.assigned_section ?? 'gym');
      void flushSyncQueue().then(() => syncRemoteCacheToDexie(secScope));
    }

    async function init() {
      if (!isSupabaseConfigured || !supabase) {
        await seedDemoDatabaseIfEmpty();
        const saved = localStorage.getItem(LOCAL_SESSION_KEY);
        if (saved && active) {
          try {
            setProfile(JSON.parse(saved) as UserProfile);
          } catch {
            localStorage.removeItem(LOCAL_SESSION_KEY);
          }
        }
        if (active) setLoading(false);
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user && active) {
        await loadRemoteProfile(session.user.id, session.user.email || '');
      }
      if (active) setLoading(false);
    }

    void init();

    if (!isSupabaseConfigured || !supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        recoveryActive = true;
        if (active) {
          setAuthNotice(null);
          setProfile(null);
          setIsPasswordRecovery(true);
          setLoading(false);
        }
        return;
      }

      if (event === 'SIGNED_OUT') {
        recoveryActive = false;
        if (active) {
          setIsPasswordRecovery(false);
          setProfile(null);
        }
        return;
      }

      if (session?.user) {
        void loadRemoteProfile(session.user.id, session.user.email || '');
      } else if (active) {
        setProfile(null);
      }
    });

    // Complete PKCE or hash-token OAuth callback delivered via Electron protocol or Android deep link
    const handleNativeOAuthCallback = async (rawUrl: string) => {
      if (!supabase || !isNativeOAuthCallbackUrl(rawUrl)) return;
      const parsed = parseOAuthCallbackUrl(rawUrl);

      const dedupeKey = parsed.code || parsed.accessToken || rawUrl;
      if (handledOAuthKeysRef.current.has(dedupeKey)) {
        return;
      }
      handledOAuthKeysRef.current.add(dedupeKey);

      try {
        if (parsed.error || parsed.errorDescription) {
          const desc = (parsed.errorDescription || parsed.error || '').toLowerCase();
          if (active && !desc.includes('access_denied') && !desc.includes('cancel')) {
            setAuthNotice(
              toFriendlyAuthError(
                parsed.errorDescription || parsed.error,
                'Unable to complete Google sign-in. Please try again.'
              )
            );
          }
          return;
        }

        if (parsed.code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(parsed.code);
          if (error) {
            if (active) {
              setAuthNotice(
                toFriendlyAuthError(error, 'Unable to complete Google sign-in. Please try again.')
              );
            }
            return;
          }
          if (data.session?.user && active) {
            await loadRemoteProfile(data.session.user.id, data.session.user.email || '');
          }
          return;
        }

        if (parsed.accessToken && parsed.refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: parsed.accessToken,
            refresh_token: parsed.refreshToken,
          });
          if (error) {
            if (active) {
              setAuthNotice(
                toFriendlyAuthError(error, 'Unable to complete Google sign-in. Please try again.')
              );
            }
            return;
          }
          if (data.session?.user && active) {
            await loadRemoteProfile(data.session.user.id, data.session.user.email || '');
          }
        }
      } catch (err) {
        if (active) {
          setAuthNotice(
            toFriendlyAuthError(err, 'Unable to complete Google sign-in. Please try again.')
          );
        }
      } finally {
        if (active) {
          bumpOAuthReset();
        }
      }
    };

    // 1. Electron Windows (.exe) custom protocol callback listener (yahyafitness://login-callback)
    let unsubscribeElectron: (() => void) | undefined;
    if (isElectronDesktop() && window.desktopApp?.onAuthCallback) {
      unsubscribeElectron = window.desktopApp.onAuthCallback((url) => {
        void handleNativeOAuthCallback(url);
      });
      if (window.desktopApp.consumePendingAuthCallback) {
        void window.desktopApp.consumePendingAuthCallback().then((pendingUrl) => {
          if (pendingUrl && active) {
            void handleNativeOAuthCallback(pendingUrl);
          }
        });
      }
    }

    // 2. Capacitor Android (.apk) deep-link & Custom Tab listeners (com.yahyafitness.app://login-callback)
    let appUrlHandle: { remove: () => Promise<void> } | null = null;
    let browserFinishHandle: { remove: () => Promise<void> } | null = null;
    if (isCapacitorNative()) {
      void CapApp.addListener('appUrlOpen', ({ url }) => {
        if (!url || !isNativeOAuthCallbackUrl(url)) return;
        void CapBrowser.close().catch(() => {});
        void handleNativeOAuthCallback(url);
      }).then((handle) => {
        if (active) {
          appUrlHandle = handle;
        } else {
          void handle.remove();
        }
      });

      void CapBrowser.addListener('browserFinished', () => {
        if (active) {
          bumpOAuthReset();
        }
      }).then((handle) => {
        if (active) {
          browserFinishHandle = handle;
        } else {
          void handle.remove();
        }
      });
    }

    return () => {
      active = false;
      subscription.unsubscribe();
      unsubscribeElectron?.();
      void appUrlHandle?.remove();
      void browserFinishHandle?.remove();
    };
  }, [bumpOAuthReset]);

  const isOwner = profile?.role === 'owner';

  // Section Staff are strictly locked to their assigned section; Owner can switch freely
  const activeSection: SectionFilter = useMemo(() => {
    if (!profile) return 'gym';
    if (profile.role === 'owner') return ownerSection;
    return profile.assigned_section ?? 'gym';
  }, [profile, ownerSection]);

  const setActiveSection = (sec: SectionFilter) => {
    if (!isOwner) return; // Staff cannot override section
    setOwnerSection(sec);
  };

  const writableSection: Section = activeSection === 'all' ? 'gym' : activeSection;

  const signInWithPassword = async (email: string, password: string) => {
    setAuthNotice(null);
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Sign-in is currently unavailable. Please use Local Preview below.');
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error(toFriendlyAuthError(error));
    }
    if (!data.user) {
      throw new Error('Unable to sign in right now. Please try again.');
    }

    // Wipe previous user's IndexedDB cache immediately if switching accounts
    await ensureIsolatedUserCache(data.user.id);

    const { data: prof, error: profErr } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, assigned_section, is_active')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profErr || !prof || prof.is_active !== true) {
      await purgeUnauthorizedSession();
      throw new Error(ACCESS_DENIED_MESSAGE);
    }

    setProfile(prof as UserProfile);
    if (prof.role === 'owner') setOwnerSection('all');
    const scope: SectionFilter = prof.role === 'owner' ? 'all' : (prof.assigned_section ?? 'gym');
    void syncRemoteCacheToDexie(scope);
  };

  const signInWithGoogle = async () => {
    setAuthNotice(null);
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Sign-in is currently unavailable right now. Please try again.');
    }

    // Electron Windows (.exe): system browser + yahyafitness://login-callback
    if (isElectronDesktop()) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: ELECTRON_OAUTH_REDIRECT_URL,
          skipBrowserRedirect: true,
        },
      });
      if (error || !data?.url) {
        throw new Error(toFriendlyAuthError(error, 'Unable to open Google sign-in right now.'));
      }
      const opened = await window.desktopApp?.openExternalAuthUrl?.(data.url);
      if (!opened) {
        throw new Error('Unable to open Google sign-in in your browser. Please try again.');
      }
      return;
    }

    // Capacitor Android (.apk): Custom Tab + com.yahyafitness.app://login-callback
    if (isCapacitorNative()) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: ANDROID_OAUTH_REDIRECT_URL,
          skipBrowserRedirect: true,
        },
      });
      if (error || !data?.url) {
        throw new Error(toFriendlyAuthError(error, 'Unable to open Google sign-in right now.'));
      }
      await CapBrowser.open({ url: data.url });
      return;
    }

    // Standard Web / PWA
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error || !data?.url) {
      throw new Error(toFriendlyAuthError(error, 'Unable to open Google sign-in right now.'));
    }
  };

  const requestPasswordReset = async (email: string) => {
    setAuthNotice(null);
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Password reset is unavailable in offline preview mode.');
    }
    const redirectTo = getPasswordResetRedirectUrl();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) {
      throw new Error(
        toFriendlyAuthError(error, 'Unable to send the reset email right now. Please try again.')
      );
    }
  };

  const completePasswordReset = async (newPassword: string) => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Password update is unavailable right now.');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(
        toFriendlyAuthError(error, 'Unable to update your password. Please request a new reset link.')
      );
    }

    // End the temporary recovery session cleanly so the user signs in fresh with their new password
    await supabase.auth.signOut().catch(() => {});
    await clearAllOfflineData().catch(() => {});
    clearSignedPhotoCache();
    localStorage.removeItem(LAST_AUTH_UID_KEY);
    cleanAuthUrlParams();
    setProfile(null);
    setIsPasswordRecovery(false);
  };

  const cancelPasswordRecovery = async () => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    cleanAuthUrlParams();
    setProfile(null);
    setIsPasswordRecovery(false);
  };

  const signInDemo = async (preset: keyof typeof DEMO_PROFILES) => {
    setAuthNotice(null);
    const chosen = DEMO_PROFILES[preset];
    await ensureIsolatedUserCache(chosen.id);
    await seedDemoDatabaseIfEmpty();
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(chosen));
    setProfile(chosen);
    if (chosen.role === 'owner') setOwnerSection('all');
  };

  const signOut = async (options?: { force?: boolean }): Promise<boolean> => {
    const unsynced = await countUnsyncedActions();
    if (unsynced > 0 && !options?.force) {
      const proceed = window.confirm(
        `You have ${unsynced} unsynced offline action${unsynced === 1 ? '' : 's'} queued. Signing out will clear local offline data and discard unsynced items. Continue and sign out?`
      );
      if (!proceed) return false;
    }

    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }

    await clearAllOfflineData();
    clearSignedPhotoCache();
    localStorage.removeItem(LOCAL_SESSION_KEY);
    localStorage.removeItem(LAST_AUTH_UID_KEY);
    setOwnerSection('all');
    setIsPasswordRecovery(false);
    setAuthNotice(null);
    setProfile(null);
    return true;
  };

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        isDemoMode: !isSupabaseConfigured,
        isOwner,
        isPasswordRecovery,
        authNotice,
        clearAuthNotice,
        oauthResetTick,
        activeSection,
        setActiveSection,
        writableSection,
        signInWithPassword,
        signInWithGoogle,
        requestPasswordReset,
        completePasswordReset,
        cancelPasswordRecovery,
        signInDemo,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
