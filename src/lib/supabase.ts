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
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export const MEMBER_PHOTOS_BUCKET = 'member-photos';

/**
 * Uploads a 300x300 compressed WebP Blob to Supabase Storage bucket `member-photos`.
 * Falls back to the compressed base64 dataUrl when running offline or in local preview mode.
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

  const { data } = supabase.storage.from(MEMBER_PHOTOS_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}
