import React, { useState } from 'react';
import { Dumbbell, Eye, EyeOff, Lock, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { SecureImage } from '@/components/SecureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';

export const LoginScreen: React.FC = () => {
  const { signInWithPassword, signInDemo, isDemoMode } = useAuth();
  const { branding, accentColor, accentFg } = useBranding();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="surface-canvas flex min-h-screen items-center justify-center px-4 py-8">
      <div className="surface-card motion-modal w-full max-w-md space-y-6 rounded-3xl p-7 shadow-2xl">
        {/* Brand Logo */}
        <div className="text-center">
          <div
            className="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg"
            style={{ backgroundColor: accentColor, color: accentFg }}
          >
            <SecureImage
              src={branding.logo_url}
              alt={branding.gym_name}
              eager
              className="h-10 w-10 rounded-xl object-contain"
              fallback={<Dumbbell className="h-7 w-7" />}
            />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            {branding.gym_name}
          </h1>
          <div className="mt-1.5 flex items-center justify-center gap-2 text-xs text-zinc-500 dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Gym
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> Boxing
            </span>
            <span>•</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Karate
            </span>
          </div>
        </div>

        {/* Supabase Email / Password Login */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]"
            >
              Staff / Owner Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@yahyafitness.com"
                className="hairline-border w-full rounded-xl bg-zinc-50 py-2.5 pr-3.5 pl-10 text-base text-zinc-900 transition focus:border-amber-500/60 focus:outline-none sm:text-sm dark:bg-[#18181B] dark:text-[#F4F4F5]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="hairline-border w-full rounded-xl bg-zinc-50 py-2.5 pr-11 pl-10 text-base text-zinc-900 transition focus:border-amber-500/60 focus:outline-none sm:text-sm dark:bg-[#18181B] dark:text-[#F4F4F5]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-500 dark:text-red-400"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-brand w-full rounded-xl py-2.5 text-sm font-bold tracking-tight shadow-sm transition disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {/* Role Routing Security Notice */}
        <div className="surface-elevated flex items-start gap-2.5 rounded-xl p-3 text-[11px] text-zinc-600 dark:text-[#A1A1AA]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
          <span>
            Role-based access enforced via Supabase RLS. Section staff are automatically locked to
            their assigned section.
          </span>
        </div>

        {/* Local Preview Mode */}
        {isDemoMode && (
          <div className="hairline-t space-y-3 pt-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-500">
                <Sparkles className="h-3.5 w-3.5" />
                Local Offline Preview (.env not set)
              </span>
              <span className="rounded-md bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-500">
                Demo
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void signInDemo('owner')}
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-600 transition hover:bg-amber-500/20 dark:text-amber-400"
              >
                Owner (All 3)
              </button>
              <button
                type="button"
                onClick={() => void signInDemo('gym')}
                className="surface-elevated rounded-xl px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:brightness-110 dark:text-[#F4F4F5]"
              >
                Gym Staff Only
              </button>
              <button
                type="button"
                onClick={() => void signInDemo('boxing')}
                className="surface-elevated rounded-xl px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:brightness-110 dark:text-[#F4F4F5]"
              >
                Boxing Staff Only
              </button>
              <button
                type="button"
                onClick={() => void signInDemo('karate')}
                className="surface-elevated rounded-xl px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:brightness-110 dark:text-[#F4F4F5]"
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
