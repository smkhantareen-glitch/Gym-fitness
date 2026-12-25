import { Capacitor } from '@capacitor/core';

const LIVE_WEB_FALLBACK_URL = 'https://smkhantareen-glitch.github.io/Gym-fitness/';

/**
 * Returns true when running inside the Electron Windows/Desktop wrapper.
 */
export function isElectronDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.desktopApp?.isElectron) return true;
  if (window.location.protocol === 'file:') return true;
  if (typeof navigator !== 'undefined' && /\belectron\b/i.test(navigator.userAgent)) return true;
  return false;
}

/**
 * Returns true when running inside Capacitor Android/iOS native WebView.
 */
export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns true ONLY on standard Web / PWA browsers (false on Electron .exe and Android .apk).
 */
export function isStandardWebPlatform(): boolean {
  return !isElectronDesktop() && !isCapacitorNative();
}

/**
 * Returns the redirect URL for password reset links.
 * Uses the active origin+pathname on Web/PWA, and falls back to the hosted HTTPS web URL
 * when triggered from Electron (file://) or Capacitor (https://localhost) so reset links
 * clicked in email clients open cleanly.
 */
export function getPasswordResetRedirectUrl(): string {
  if (typeof window === 'undefined') return LIVE_WEB_FALLBACK_URL;
  if (isStandardWebPlatform() && /^https?:$/i.test(window.location.protocol)) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return LIVE_WEB_FALLBACK_URL;
}

/**
 * Maps raw authentication errors into clear, friendly user-facing messages
 * with zero technical jargon (no Supabase, RLS, OAuth, JWT, or token mentions).
 */
export function toFriendlyAuthError(
  err: unknown,
  fallback = 'Unable to complete sign-in right now. Please try again.'
): string {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : '';
  const msg = raw.toLowerCase();

  if (!msg) return fallback;
  if (msg.includes('access denied')) {
    return 'Access denied. Only authorized staff and owner accounts can sign in.';
  }
  if (msg.includes('invalid login') || msg.includes('invalid credentials') || msg.includes('wrong password')) {
    return 'Incorrect email or password. Please check your details and try again.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Please verify your email address before signing in.';
  }
  if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('over_email_send_rate_limit')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (msg.includes('same password') || msg.includes('different from the old')) {
    return 'Please choose a new password that is different from your previous password.';
  }
  if (msg.includes('at least') && msg.includes('character')) {
    return 'Password must be at least 6 characters long.';
  }
  if (msg.includes('expired') || msg.includes('invalid') && msg.includes('link')) {
    return 'This password reset link has expired or is no longer valid. Please request a new one.';
  }
  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('offline')) {
    return 'Unable to connect right now. Please check your internet connection and try again.';
  }
  if (msg.includes('deactivated')) {
    return 'Access denied. Only authorized staff and owner accounts can sign in.';
  }
  if (msg.includes('provider is not enabled') || msg.includes('unsupported provider')) {
    return 'Google sign-in is not available right now. Please sign in with your email and password.';
  }
  return fallback;
}
