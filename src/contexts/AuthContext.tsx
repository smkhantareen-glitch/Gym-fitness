import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearSignedPhotoCache,
  isSupabaseConfigured,
  supabase,
} from '@/lib/supabase';
import {
  getPasswordResetRedirectUrl,
  isStandardWebPlatform,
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

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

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

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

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
    if (!isStandardWebPlatform()) {
      throw new Error('Google sign-in is only available in a web browser.');
    }
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Sign-in is currently unavailable right now. Please try again.');
    }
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
