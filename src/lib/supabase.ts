import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Section } from '@/types/database';

/**
 * Sanitizes VITE_SUPABASE_URL so only the base project URL (e.g. https://xxxx.supabase.co)
 * is passed to createClient — stripping whitespace, trailing slashes, and accidental
 * /rest/v1, /auth/v1, /storage/v1, /realtime/v1, or /functions/v1 suffixes.
 */
export function sanitizeSupabaseUrl(raw?: string): string {
  if (!raw) return '';
  let cleaned = raw.trim().replace(/\/+$/, '');
  cleaned = cleaned.replace(/\/(rest|auth|storage|realtime|functions)\/v1(\/.*)?$/i, '');
  return cleaned.replace(/\/+$/, '');
}

const supabaseUrl = sanitizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured =
  Boolean(supabaseUrl && supabaseAnonKey) &&
  !supabaseUrl.includes('YOUR_PROJECT_REF') &&
  !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const MEMBER_PHOTOS_BUCKET = 'member-photos';

// In-memory cache of short-lived signed URLs (50 min TTL for 60 min signed URLs)
interface SignedCacheEntry {
  url: string;
  expiresAt: number;
}
const signedPhotoCache = new Map<string, SignedCacheEntry>();
const SIGNED_URL_TTL_SECONDS = 3600;
const CACHE_TTL_MS = 50 * 60 * 1000;

export function clearSignedPhotoCache(): void {
  signedPhotoCache.clear();
}

/**
 * Extracts a private storage object path (e.g. "gym/GYM-1001-123.webp") from either
 * a stored relative path or a legacy Supabase Storage public/signed URL.
 * Returns null for inline data:/blob: URLs or non-bucket external URLs.
 */
export function extractMemberPhotoPath(stored?: string | null): string | null {
  if (!stored) return null;
  const trimmed = stored.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null;
  }

  // Legacy full Supabase storage URL: .../storage/v1/object/(public|sign)/member-photos/<path>
  const markerMatch = trimmed.match(/\/storage\/v1\/object\/(?:public|sign)\/member-photos\/([^?#]+)/i);
  if (markerMatch && markerMatch[1]) {
    try {
      return decodeURIComponent(markerMatch[1]);
    } catch {
      return markerMatch[1];
    }
  }

  // Already a relative storage object path (e.g., "gym/GYM-1001-17349000.webp")
  if (!/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^\/+/, '');
  }

  return null;
}

/**
 * Resolves a stored member photo path or legacy URL into a short-lived signed URL
 * from the private `member-photos` bucket (with in-memory caching & offline dataUrl support).
 */
export async function resolveMemberPhotoUrl(stored?: string | null): Promise<string | null> {
  if (!stored) return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;

  // Offline / local compressed WebP data URLs render directly without network
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  const objectPath = extractMemberPhotoPath(trimmed);
  if (!objectPath) {
    // Non-bucket external HTTPS URL
    return trimmed;
  }

  const cached = signedPhotoCache.get(objectPath);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  if (!supabase || !navigator.onLine) {
    // Return stale cached URL if available (browser HTTP cache may still hold it offline)
    return cached?.url ?? null;
  }

  const { data, error } = await supabase.storage
    .from(MEMBER_PHOTOS_BUCKET)
    .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return cached?.url ?? null;
  }

  signedPhotoCache.set(objectPath, {
    url: data.signedUrl,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  return data.signedUrl;
}

/**
 * Uploads a 300x300 compressed WebP Blob to the private Supabase Storage bucket `member-photos`.
 * Returns the bucket object path (e.g. `gym/GYM-1001-123.webp`) and pre-warms the local
 * preview cache with `dataUrlFallback` so instant & offline display stays intact.
 */
export async function uploadMemberPhoto(
  blob: Blob,
  dataUrlFallback: string,
  section: Section | 'branding',
  identifier: string
): Promise<string> {
  if (!supabase || !navigator.onLine) {
    return dataUrlFallback;
  }

  const safeId = identifier.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = `${section}/${safeId}-${Date.now()}.webp`;

  const { error } = await supabase.storage.from(MEMBER_PHOTOS_BUCKET).upload(filePath, blob, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  });

  if (error) {
    console.warn('Supabase Storage upload failed, falling back to local WebP:', error.message);
    return dataUrlFallback;
  }

  // Pre-warm cache with the local compressed WebP dataUrl for instant zero-latency rendering
  signedPhotoCache.set(filePath, {
    url: dataUrlFallback,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return filePath;
}

const MEMBER_PHOTO_SECTION_PREFIX = /^(gym|boxing|karate)\//i;

/**
 * Removes private member photos from the `member-photos` bucket when the Owner
 * permanently deletes member records. Strictly limits deletion to section folders
 * (`gym/`, `boxing/`, `karate/`) so branding assets can never be removed.
 */
export async function deleteMemberPhotos(
  storedUrls: Array<string | null | undefined>
): Promise<{ removed: string[]; failed: boolean }> {
  const uniquePaths = Array.from(
    new Set(
      storedUrls
        .map((url) => extractMemberPhotoPath(url))
        .filter((p): p is string => Boolean(p && MEMBER_PHOTO_SECTION_PREFIX.test(p)))
    )
  );

  for (const path of uniquePaths) {
    signedPhotoCache.delete(path);
  }

  if (uniquePaths.length === 0 || !supabase || !navigator.onLine) {
    return { removed: [], failed: false };
  }

  const removed: string[] = [];
  let failed = false;

  for (let i = 0; i < uniquePaths.length; i += 100) {
    const chunk = uniquePaths.slice(i, i + 100);
    const { error } = await supabase.storage.from(MEMBER_PHOTOS_BUCKET).remove(chunk);
    if (error) {
      console.warn('Failed to remove one or more member photos from storage:', error.message);
      failed = true;
    } else {
      removed.push(...chunk);
    }
  }

  return { removed, failed };
}
