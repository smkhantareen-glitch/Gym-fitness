import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { seedDemoDatabaseIfEmpty } from '@/db/dexie';
import { flushSyncQueue, syncRemoteCacheToDexie } from '@/services/syncEngine';
import type { Section, SectionFilter, UserProfile } from '@/types/database';

const LOCAL_SESSION_KEY = 'irondojo_local_demo_profile';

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

interface AuthContextValue {
  profile: UserProfile | null;
  loading: boolean;
  isDemoMode: boolean;
  isOwner: boolean;
  activeSection: SectionFilter;
  setActiveSection: (sec: SectionFilter) => void;
  writableSection: Section;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInDemo: (preset: keyof typeof DEMO_PROFILES) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [ownerSection, setOwnerSection] = useState<SectionFilter>('all');

  useEffect(() => {
    let active = true;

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

    async function loadRemoteProfile(userId: string, email: string) {
      if (!supabase) return;
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error || !data) {
        console.error('Failed to load profile from Supabase:', error?.message);
        setProfile(null);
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
      setProfile(userProfile);

      const secScope: SectionFilter =
        userProfile.role === 'owner' ? 'all' : (userProfile.assigned_section ?? 'gym');
      void flushSyncQueue().then(() => syncRemoteCacheToDexie(secScope));
    }

    void init();

    if (!isSupabaseConfigured || !supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        void loadRemoteProfile(session.user.id, session.user.email || '');
      } else {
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

  const writableSection: Section =
    activeSection === 'all' ? 'gym' : activeSection;

  const signInWithPassword = async (email: string, password: string) => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error(
        'Supabase environment variables (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured. Use Local Preview Login below or configure .env.'
      );
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data.user) throw new Error('Authentication succeeded without a user record');

    const { data: prof, error: profErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profErr || !prof) {
      await supabase.auth.signOut();
      throw new Error(
        'No staff/owner profile found for this account. Ask the Owner to add your profile row in Supabase.'
      );
    }
    if (!prof.is_active) {
      await supabase.auth.signOut();
      throw new Error('This staff account is deactivated.');
    }

    setProfile(prof as UserProfile);
    const scope: SectionFilter = prof.role === 'owner' ? 'all' : (prof.assigned_section ?? 'gym');
    void syncRemoteCacheToDexie(scope);
  };

  const signInDemo = async (preset: keyof typeof DEMO_PROFILES) => {
    await seedDemoDatabaseIfEmpty();
    const chosen = DEMO_PROFILES[preset];
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(chosen));
    setProfile(chosen);
    if (chosen.role === 'owner') setOwnerSection('all');
  };

  const signOut = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    localStorage.removeItem(LOCAL_SESSION_KEY);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        isDemoMode: !isSupabaseConfigured,
        isOwner,
        activeSection,
        setActiveSection,
        writableSection,
        signInWithPassword,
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
