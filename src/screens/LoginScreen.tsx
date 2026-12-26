import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Dumbbell,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { RotatingBackground } from '@/components/RotatingBackground';
import { SecureImage } from '@/components/SecureImage';
import { useAuth } from '@/contexts/AuthContext';
import { useBranding } from '@/contexts/BrandingContext';
import { toFriendlyAuthError } from '@/lib/platform';

type AuthView = 'signin' | 'forgot';

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29A11.996 11.996 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
    />
  </svg>
);

export const LoginScreen: React.FC = () => {
  const {
    signInWithPassword,
    signInWithGoogle,
    requestPasswordReset,
    completePasswordReset,
    cancelPasswordRecovery,
    signInDemo,
    isDemoMode,
    isPasswordRecovery,
    authNotice,
    clearAuthNotice,
    oauthResetTick,
  } = useAuth();
  const { branding, accentColor, accentFg, bgSettings } = useBranding();

  const [view, setView] = useState<AuthView>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Set new password (recovery) fields
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const googleTimeoutRef = useRef<number | null>(null);

  const clearGoogleLoading = () => {
    if (googleTimeoutRef.current !== null) {
      window.clearTimeout(googleTimeoutRef.current);
      googleTimeoutRef.current = null;
    }
    setGoogleLoading(false);
  };

  // Reset Google redirecting state if user navigates back (pageshow), returns focus from system browser, or cancels
  useEffect(() => {
    const handleReset = () => {
      clearGoogleLoading();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        clearGoogleLoading();
      }
    };
    window.addEventListener('pageshow', handleReset);
    window.addEventListener('focus', handleReset);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pageshow', handleReset);
      window.removeEventListener('focus', handleReset);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (googleTimeoutRef.current !== null) {
        window.clearTimeout(googleTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (oauthResetTick > 0) {
      clearGoogleLoading();
    }
  }, [oauthResetTick]);

  // Show Continue with Google across Web/PWA, Electron Windows (.exe), and Android (.apk)
  const showGoogleButton = !isDemoMode;

  const displayError = error || authNotice;

  const switchToView = (next: AuthView) => {
    setView(next);
    setError(null);
    setSuccessMessage(null);
    setResetSent(false);
    clearAuthNotice();
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    clearGoogleLoading();
    setError(null);
    setSuccessMessage(null);
    clearAuthNotice();
    setLoading(true);
    try {
      await signInWithPassword(email.trim(), password);
    } catch (err) {
      setError(toFriendlyAuthError(err, 'Unable to sign in right now. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSuccessMessage(null);
    clearAuthNotice();
    setGoogleLoading(true);

    // Fallback reset in case the browser blocks or cancels the redirect
    if (googleTimeoutRef.current !== null) {
      window.clearTimeout(googleTimeoutRef.current);
    }
    googleTimeoutRef.current = window.setTimeout(() => {
      googleTimeoutRef.current = null;
      setGoogleLoading(false);
    }, 10_000);

    try {
      await signInWithGoogle();
    } catch (err) {
      clearGoogleLoading();
      setError(toFriendlyAuthError(err, 'Unable to sign in with Google right now.'));
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    clearAuthNotice();

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }

    setLoading(true);
    try {
      await requestPasswordReset(trimmedEmail);
      setResetSent(true);
      setSuccessMessage(
        'If an authorized account exists for this email, a password reset link has been sent. Please check your inbox.'
      );
    } catch (err) {
      setError(
        toFriendlyAuthError(err, 'Unable to send the reset email right now. Please try again.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);
    clearAuthNotice();

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter both fields.');
      return;
    }

    setLoading(true);
    try {
      await completePasswordReset(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPassword('');
      setView('signin');
      setSuccessMessage(
        'Your password has been updated. Please sign in with your new password.'
      );
    } catch (err) {
      setError(
        toFriendlyAuthError(
          err,
          'Unable to update your password. Please request a new reset link and try again.'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`relative flex min-h-screen px-4 ${
        bgSettings.enabled
          ? 'items-end justify-center bg-[#09090B] pt-40 pb-6 sm:pt-48 md:items-center md:justify-end md:py-8 md:pr-16 lg:pr-24'
          : 'surface-canvas items-center justify-center py-8'
      }`}
    >
      <RotatingBackground variant="login" />
      <div
        className={`motion-modal relative z-10 w-full max-w-md rounded-3xl shadow-2xl ${
          bgSettings.enabled
            ? 'dark space-y-4 border border-zinc-800/80 bg-zinc-950/75 p-5 text-[#F4F4F5] backdrop-blur-md md:space-y-6 md:bg-zinc-950/80 md:p-7'
            : 'surface-card space-y-6 p-7'
        }`}
      >
        {/* Brand Logo */}
        <div className="text-center">
          <div
            className={`mx-auto overflow-hidden rounded-full border-0 bg-transparent p-0 ${
              bgSettings.enabled ? 'mb-2.5 h-12 w-12 md:mb-3.5 md:h-14 md:w-14' : 'mb-3.5 h-14 w-14'
            }`}
          >
            <SecureImage
              src={branding.logo_url}
              alt={branding.gym_name}
              eager
              className="h-full w-full object-cover"
              fallback={
                <div
                  className="flex h-full w-full items-center justify-center rounded-full shadow-lg"
                  style={{ backgroundColor: accentColor, color: accentFg }}
                >
                  <Dumbbell className="h-7 w-7" />
                </div>
              }
            />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
            {branding.gym_name}
          </h1>
          <div className="mt-1.5 text-xs text-zinc-500 dark:text-[#A1A1AA]">
            Gym / Boxing / Karate
          </div>
        </div>

        {/* VIEW 1: SET NEW PASSWORD (AFTER RECOVERY LINK) */}
        {isPasswordRecovery ? (
          <form onSubmit={handleSetNewPassword} className="space-y-4">
            <div className="text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/12 text-amber-500">
                <KeyRound className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                Set new password
              </h2>
              <p className="mt-1 text-xs text-zinc-500 dark:text-[#A1A1AA]">
                Enter and confirm your new password below.
              </p>
            </div>

            <div>
              <label
                htmlFor="recovery-new-password"
                className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]"
              >
                New Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="recovery-new-password"
                  name="new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="hairline-border w-full rounded-xl bg-zinc-50 py-2.5 pr-11 pl-10 text-base text-zinc-900 transition focus:border-amber-500/60 focus:outline-none sm:text-sm dark:bg-[#18181B] dark:text-[#F4F4F5]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  aria-pressed={showNewPassword}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="recovery-confirm-password"
                className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="recovery-confirm-password"
                  name="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="hairline-border w-full rounded-xl bg-zinc-50 py-2.5 pr-11 pl-10 text-base text-zinc-900 transition focus:border-amber-500/60 focus:outline-none sm:text-sm dark:bg-[#18181B] dark:text-[#F4F4F5]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  aria-pressed={showConfirmPassword}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 dark:text-[#A1A1AA] dark:hover:bg-[#27272A] dark:hover:text-[#F4F4F5]"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {displayError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-500 dark:text-red-400"
              >
                {displayError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-brand w-full rounded-xl py-2.5 text-sm font-bold tracking-tight shadow-sm transition disabled:opacity-60"
            >
              {loading ? 'Updating password...' : 'Update Password'}
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                void cancelPasswordRecovery();
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 py-1 text-xs font-medium text-zinc-500 transition hover:text-zinc-800 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </button>
          </form>
        ) : view === 'forgot' ? (
          /* VIEW 2: FORGOT PASSWORD REQUEST */
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div className="text-center">
              <h2 className="text-base font-bold tracking-tight text-zinc-900 dark:text-[#F4F4F5]">
                Reset your password
              </h2>
              <p className="mt-1 text-xs text-zinc-500 dark:text-[#A1A1AA]">
                Enter your account email and we will send you a password reset link.
              </p>
            </div>

            <div>
              <label
                htmlFor="forgot-email"
                className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-[#A1A1AA]"
              >
                Staff / Owner Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="forgot-email"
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

            {displayError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-500 dark:text-red-400"
              >
                {displayError}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                <span>{successMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || resetSent}
              className="btn-brand w-full rounded-xl py-2.5 text-sm font-bold tracking-tight shadow-sm transition disabled:opacity-60"
            >
              {loading ? 'Sending reset link...' : resetSent ? 'Reset Link Sent' : 'Send Reset Link'}
            </button>

            <button
              type="button"
              onClick={() => switchToView('signin')}
              className="inline-flex w-full items-center justify-center gap-1.5 py-1 text-xs font-medium text-zinc-500 transition hover:text-zinc-800 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Sign In
            </button>
          </form>
        ) : (
          /* VIEW 3: STANDARD SIGN IN */
          <div className="space-y-4">
            <form onSubmit={handleSignIn} className="space-y-4">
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

                {!isDemoMode && (
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => switchToView('forgot')}
                      className="text-xs font-medium text-zinc-500 transition hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5]"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
              </div>

              {successMessage && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  <span>{successMessage}</span>
                </div>
              )}

              {displayError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-500 dark:text-red-400"
                >
                  {displayError}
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

            {/* Continue with Google across Web/PWA, Electron Windows (.exe), and Android (.apk) */}
            {showGoogleButton && (
              <>
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-zinc-200 dark:bg-white/[0.08]" />
                  <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                    or
                  </span>
                  <div className="h-px flex-1 bg-zinc-200 dark:bg-white/[0.08]" />
                </div>

                <button
                  type="button"
                  disabled={loading || googleLoading}
                  onClick={() => void handleGoogleSignIn()}
                  className="hairline-border flex w-full items-center justify-center gap-2.5 rounded-xl bg-white py-2.5 text-sm font-semibold text-zinc-800 shadow-2xs transition hover:bg-zinc-50 disabled:opacity-60 dark:bg-[#18181B] dark:text-[#F4F4F5] dark:hover:bg-[#202026]"
                >
                  <GoogleMark className="h-4 w-4 shrink-0" />
                  <span>{googleLoading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Access Notice */}
        <div className="surface-elevated flex items-center gap-2.5 rounded-xl p-3 text-[11px] text-zinc-600 dark:text-[#A1A1AA]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          <span>Authorized staff &amp; owner access only.</span>
        </div>

        {/* Local Preview Mode */}
        {isDemoMode && (
          <div className="hairline-t space-y-3 pt-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-500">
                <Sparkles className="h-3.5 w-3.5" />
                Local Offline Preview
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
