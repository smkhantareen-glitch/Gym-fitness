export interface CompressedPhotoResult {
  blob: Blob;
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  qualityUsed: number;
}

const TARGET_SIZE = 300;
const TARGET_MAX_BYTES = 38 * 1024; // ~35KB target ceiling

/**
 * Center-crops any image (File, Blob, HTMLVideoElement, or HTMLImageElement) to 300x300
 * and compresses it to WebP (~25-35KB) using iterative quality tuning.
 */
export async function compressTo300WebP(
  source: File | Blob | HTMLVideoElement | HTMLImageElement | string
): Promise<CompressedPhotoResult> {
  const drawable = await loadDrawable(source);
  const srcWidth =
    drawable instanceof HTMLVideoElement ? drawable.videoWidth : drawable.naturalWidth || drawable.width;
  const srcHeight =
    drawable instanceof HTMLVideoElement ? drawable.videoHeight : drawable.naturalHeight || drawable.height;

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_SIZE;
  canvas.height = TARGET_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  // Center square crop
  const side = Math.min(srcWidth, srcHeight);
  const sx = Math.max(0, (srcWidth - side) / 2);
  const sy = Math.max(0, (srcHeight - side) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawable, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

  // Iteratively tune quality to stay around ~35KB
  let quality = 0.82;
  let blob = await canvasToWebPBlob(canvas, quality);

  while (blob.size > TARGET_MAX_BYTES && quality > 0.42) {
    quality = Number((quality - 0.08).toFixed(2));
    blob = await canvasToWebPBlob(canvas, quality);
  }

  const dataUrl = await blobToDataUrl(blob);
  return {
    blob,
    dataUrl,
    sizeBytes: blob.size,
    width: TARGET_SIZE,
    height: TARGET_SIZE,
    qualityUsed: quality,
  };
}

function canvasToWebPBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode WebP image'));
      },
      'image/webp',
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read compressed photo'));
    reader.readAsDataURL(blob);
  });
}

async function loadDrawable(
  source: File | Blob | HTMLVideoElement | HTMLImageElement | string
): Promise<HTMLVideoElement | HTMLImageElement> {
  if (source instanceof HTMLVideoElement || source instanceof HTMLImageElement) {
    return source;
  }

  const objectUrl = typeof source === 'string' ? source : URL.createObjectURL(source);
  const shouldRevoke = typeof source !== 'string';

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load image for compression'));
      img.src = objectUrl;
    });
    return img;
  } finally {
    if (shouldRevoke) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export function formatBytesKB(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}
