import Dexie, { type EntityTable } from 'dexie';
import {
  desktopBackgroundFiles,
  mobileBackgroundFiles,
} from 'virtual:background-collection';
import { uuidv4 } from '@/lib/dateUtils';

export type BackgroundIntervalSeconds = 15 | 30 | 60;
export type BackgroundOrientationTarget = 'desktop' | 'mobile' | 'both';

export interface BackgroundSettings {
  enabled: boolean;
  intervalSeconds: BackgroundIntervalSeconds;
  /** Dark overlay percentage on Login screen (30–90, default 65) */
  loginDarkness: number;
  /** Dark overlay percentage inside the app (75–97, default 90) */
  appDarkness: number;
}

export interface CustomBackgroundPhoto {
  id: string;
  name: string;
  target: BackgroundOrientationTarget;
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
}

export const MAX_CUSTOM_BG_BYTES = 5 * 1024 * 1024; // 5 MB raw upload cap
export const MAX_CUSTOM_BG_WIDTH = 1600;
const BG_SETTINGS_STORAGE_KEY = 'yahya_bg_settings_v1';

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  enabled: true,
  intervalSeconds: 30,
  loginDarkness: 65,
  appDarkness: 90,
};

/**
 * Separate lightweight local database for non-sensitive decorative background photos
 * so club backgrounds remain visible on the Login screen even when signed out,
 * without touching member or accounting data cleanup.
 */
class ClubBackgroundsDB extends Dexie {
  photos!: EntityTable<CustomBackgroundPhoto, 'id'>;

  constructor() {
    super('YahyaClubBackgroundsDB');
    this.version(1).stores({
      photos: 'id, target, createdAt',
    });
  }
}

const bgDb = new ClubBackgroundsDB();

function resolvePublicAssetUrl(relativePath: string): string {
  const base = (import.meta.env.BASE_URL || './').replace(/\/+$/, '');
  const clean = relativePath.replace(/^\/+/, '');
  return `${base}/${clean}`;
}

/**
 * Strictly sorts numbered background filenames (`pc-bg-01`..`pc-bg-10`, `mobile-bg-01`..`mobile-bg-10`)
 * in ascending numeric order so `01` (the captioned Yahya Fitness banner/poster) is always index 0.
 */
export function sortBackgroundUrlsNumerically(urls: string[]): string[] {
  return [...urls].sort((a, b) => {
    const ma = a.match(/(?:pc|mobile)-bg-(\d+)/i);
    const mb = b.match(/(?:pc|mobile)-bg-(\d+)/i);
    if (ma && mb) {
      const diff = Number.parseInt(ma[1], 10) - Number.parseInt(mb[1], 10);
      if (diff !== 0) return diff;
    }
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export function getBuiltInBackgroundUrls(): { desktop: string[]; mobile: string[] } {
  return {
    desktop: sortBackgroundUrlsNumerically(desktopBackgroundFiles.map(resolvePublicAssetUrl)),
    mobile: sortBackgroundUrlsNumerically(mobileBackgroundFiles.map(resolvePublicAssetUrl)),
  };
}

export function normalizeBackgroundSettings(
  raw?: Partial<BackgroundSettings> | null
): BackgroundSettings {
  const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_BACKGROUND_SETTINGS.enabled;
  const intervalRaw = Number(raw?.intervalSeconds);
  const intervalSeconds: BackgroundIntervalSeconds =
    intervalRaw === 15 || intervalRaw === 30 || intervalRaw === 60
      ? intervalRaw
      : DEFAULT_BACKGROUND_SETTINGS.intervalSeconds;

  const loginNum = Number(raw?.loginDarkness);
  const loginDarkness = Number.isFinite(loginNum)
    ? Math.min(90, Math.max(30, Math.round(loginNum)))
    : DEFAULT_BACKGROUND_SETTINGS.loginDarkness;

  const appNum = Number(raw?.appDarkness);
  const appDarkness = Number.isFinite(appNum)
    ? Math.min(97, Math.max(75, Math.round(appNum)))
    : DEFAULT_BACKGROUND_SETTINGS.appDarkness;

  return {
    enabled,
    intervalSeconds,
    loginDarkness,
    appDarkness,
  };
}

export function loadBackgroundSettings(): BackgroundSettings {
  try {
    const raw = localStorage.getItem(BG_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_BACKGROUND_SETTINGS;
    return normalizeBackgroundSettings(JSON.parse(raw) as Partial<BackgroundSettings>);
  } catch {
    return DEFAULT_BACKGROUND_SETTINGS;
  }
}

export function saveBackgroundSettings(next: Partial<BackgroundSettings>): BackgroundSettings {
  const normalized = normalizeBackgroundSettings(next);
  try {
    localStorage.setItem(BG_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
  return normalized;
}

export async function loadCustomBackgroundPhotos(): Promise<CustomBackgroundPhoto[]> {
  try {
    const list = await bgDb.photos.toArray();
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function saveCustomBackgroundPhoto(photo: CustomBackgroundPhoto): Promise<void> {
  await bgDb.photos.put(photo);
}

export async function removeCustomBackgroundPhoto(id: string): Promise<void> {
  await bgDb.photos.delete(id);
}

/**
 * Selects the ordered list of background image URLs for the current viewport
 * (`>= 768px` desktop vs `< 768px` mobile).
 * Built-in photos are numerically sorted first so index 0 is ALWAYS `01`
 * (the captioned Yahya Fitness banner/poster) on app launch, followed by the
 * rest of the collection and any custom uploaded photos.
 */
export function selectBackgroundImagesForViewport(
  isDesktop: boolean,
  builtIn: { desktop: string[]; mobile: string[] },
  customPhotos: Array<Pick<CustomBackgroundPhoto, 'target' | 'dataUrl'>>
): string[] {
  const matchingCustom = customPhotos
    .filter((p) => p.target === 'both' || (isDesktop ? p.target === 'desktop' : p.target === 'mobile'))
    .map((p) => p.dataUrl);

  const primaryBuiltIn = sortBackgroundUrlsNumerically(
    isDesktop ? builtIn.desktop : builtIn.mobile
  );
  const fallbackBuiltIn = sortBackgroundUrlsNumerically(
    isDesktop ? builtIn.mobile : builtIn.desktop
  );

  const combined = [...primaryBuiltIn, ...matchingCustom];
  if (combined.length > 0) return combined;

  const fallbackCustom = customPhotos.map((p) => p.dataUrl);
  return [...fallbackBuiltIn, ...fallbackCustom];
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read that image file. Please try another photo.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Validates and resizes a user-uploaded background photo to at most 1600px wide
 * so desktop and mobile stay fast, lightweight, and 100% offline-capable.
 */
export async function processCustomBackgroundFile(
  file: File,
  targetOverride?: BackgroundOrientationTarget | 'auto'
): Promise<CustomBackgroundPhoto> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG or PNG).');
  }
  if (file.size > MAX_CUSTOM_BG_BYTES) {
    throw new Error('Each background photo must be 5 MB or smaller.');
  }

  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Could not read image dimensions.');
  }

  const maxW = srcW >= srcH ? MAX_CUSTOM_BG_WIDTH : Math.min(1200, MAX_CUSTOM_BG_WIDTH);
  const scale = srcW > maxW ? maxW / srcW : 1;
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to process image on this device.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const estimatedBytes = Math.round(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

  const target: BackgroundOrientationTarget =
    targetOverride && targetOverride !== 'auto'
      ? targetOverride
      : width >= height
        ? 'desktop'
        : 'mobile';

  return {
    id: uuidv4(),
    name: file.name.replace(/\.[^.]+$/, '') || 'Club Photo',
    target,
    dataUrl,
    width,
    height,
    sizeBytes: Math.max(0, estimatedBytes),
    createdAt: new Date().toISOString(),
  };
}
