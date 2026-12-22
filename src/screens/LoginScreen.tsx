import React, { useState } from 'react';
import { Dumbbell, Lock, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';

export const LoginScreen: React.FC = () => {
  const { signInWithPassword, signInDemo, isDemoMode } = useAuth();
  const { branding } = useBranding();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signInWithPassword(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8 dark:bg-slate-950">
      <div className="w-full max-w-md space-y-6 rounded-3xl border border-slate-200 bg-white p-7 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Brand Logo */}
        <div className="text-center">
          <div
            className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg"
            style={{ backgroundColor: branding.primary_color }}
          >
            {branding.logo_url ? (
              <img
                src={branding.logo_url}
                alt={branding.gym_name}
                className="h-10 w-10 rounded-xl object-contain"
              />
            ) : (
              <Dumbbell className="h-7 w-7" />
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {branding.gym_name}
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Gym • Boxing • Karate — Staff & Owner Console
          </p>
        </div>

        {/* Supabase Email / Password Login */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Staff / Owner Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@irondojo.com"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3.5 pl-10 text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3.5 pl-10 text-sm text-slate-900 transition focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl py-2.5 text-sm font-semibold text-white shadow-md transition hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: branding.primary_color }}
          >
            {loading ? 'Signing in...' : 'Sign In with Supabase Auth'}
          </button>
        </form>

        {/* Role Routing Security Notice */}
        <div className="flex items-start gap-2.5 rounded-xl bg-slate-100 p-3 text-[11px] text-slate-600 dark:bg-slate-800/70 dark:text-slate-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
          <span>
            Role-based access enforced via Supabase RLS. Section staff are automatically locked to
            their assigned section (Gym, Boxing, or Karate).
          </span>
        </div>

        {/* Local Preview Mode (only shown when VITE_SUPABASE_URL is not configured yet) */}
        {isDemoMode && (
          <div className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <Sparkles className="h-3.5 w-3.5" />
                Local Offline Preview (.env not set)
              </span>
              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                IndexedDB
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Test Owner vs Section Staff role locking immediately, or configure{' '}
              <code className="rounded bg-slate-200 px-1 py-0.5 dark:bg-slate-800">.env</code> to
              connect live Supabase.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void signInDemo('owner')}
                className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-500/20 dark:text-indigo-300"
              >
                Owner (All 3)
              </button>
              <button
                type="button"
                onClick={() => void signInDemo('gym')}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Gym Staff Only
              </button>
              <button
                type="button"
                onClick={() => void signInDemo('boxing')}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Boxing Staff Only
              </button>
              <button
                type="button"
                onClick={() => void signInDemo('karate')}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Karate Staff Only
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
