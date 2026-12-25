import React, { useEffect, useRef, useState } from 'react';
import { Camera as CapCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { Camera, Check, RefreshCw, Upload, User, X } from 'lucide-react';
import { ModalPortal } from '@/components/ModalPortal';
import { SecureImage } from '@/components/SecureImage';
import { compressTo300WebP, formatBytesKB, type CompressedPhotoResult } from '@/lib/imageCompression';

const MAX_RAW_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB pre-decode cap

interface PhotoCaptureProps {
  currentPhotoUrl?: string | null;
  onCaptured: (result: CompressedPhotoResult) => void;
  label?: string;
  helperText?: string;
}

export const PhotoCapture: React.FC<PhotoCaptureProps> = ({
  currentPhotoUrl,
  onCaptured,
  label = 'Member Photo',
  helperText = 'Upload or capture a clear square photo.',
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(currentPhotoUrl || null);
  const [sizeInfo, setSizeInfo] = useState<string | null>(null);
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPreviewUrl(currentPhotoUrl || null);
  }, [currentPhotoUrl]);

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, []);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const handleOpenCamera = async () => {
    setError(null);

    // Native Android Capacitor Camera path
    if (Capacitor.isNativePlatform()) {
      try {
        setProcessing(true);
        const photo = await CapCamera.getPhoto({
          quality: 85,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Camera,
          width: 600,
        });
        if (photo.dataUrl) {
          const compressed = await compressTo300WebP(photo.dataUrl);
          setPreviewUrl(compressed.dataUrl);
          setSizeInfo(`Photo ready (${formatBytesKB(compressed.sizeBytes)})`);
          onCaptured(compressed);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Camera capture cancelled';
        if (!msg.toLowerCase().includes('cancel')) setError(msg);
      } finally {
        setProcessing(false);
      }
      return;
    }

    // PC / Mobile Browser Webcam path via getUserMedia
    if (!navigator.mediaDevices?.getUserMedia) {
      fileInputRef.current?.click();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false,
      });
      streamRef.current = stream;
      setWebcamOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setError('Camera permission denied or webcam not found. You can upload an image file instead.');
    }
  };

  const handleSnapWebcam = async () => {
    if (!videoRef.current) return;
    setProcessing(true);
    setError(null);
    try {
      const compressed = await compressTo300WebP(videoRef.current);
      setPreviewUrl(compressed.dataUrl);
      setSizeInfo(`300×300 WebP • ${formatBytesKB(compressed.sizeBytes)}`);
      onCaptured(compressed);
      stopStream();
      setWebcamOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compress snapshot');
    } finally {
      setProcessing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type || !file.type.startsWith('image/')) {
      setError('Invalid file type. Please select an image file (JPG, PNG, or WebP).');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_RAW_PHOTO_BYTES) {
      setError('Image file is too large (max 10 MB allowed before compression).');
      e.target.value = '';
      return;
    }

    setProcessing(true);
    setError(null);
    try {
      const compressed = await compressTo300WebP(file);
      setPreviewUrl(compressed.dataUrl);
      setSizeInfo(`300×300 WebP • ${formatBytesKB(compressed.sizeBytes)}`);
      onCaptured(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process image');
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-2.5">
      <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </label>

      <div className="flex flex-wrap items-center gap-4">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
          <SecureImage
            src={previewUrl}
            alt="Member preview"
            eager
            className="h-full w-full object-cover"
            fallback={
              <div className="flex h-full w-full items-center justify-center text-slate-400">
                <User className="h-10 w-10" />
              </div>
            }
          />
          {processing && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/70">
              <RefreshCw className="h-5 w-5 animate-spin text-white" />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleOpenCamera}
              className="btn-brand inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition"
            >
              <Camera className="h-3.5 w-3.5" />
              Webcam / Camera
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="surface-elevated inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:brightness-110 dark:text-[#F4F4F5]"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload File
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{helperText}</p>
          {sizeInfo && (
            <span className="inline-flex w-fit items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-3 w-3" /> {sizeInfo}
            </span>
          )}
          {error && <p className="text-xs text-rose-500">{error}</p>}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="user"
        onChange={handleFileChange}
        className="hidden"
      />

      {webcamOpen && (
        <ModalPortal zIndexClass="z-[60]" backdropClassName="bg-black/80 backdrop-blur-sm">
          <div className="motion-modal max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-white/10 bg-[#111114] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-sm font-semibold text-white">Capture Member Photo</h4>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  setWebcamOpen(false);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black">
              <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-white/40" />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  setWebcamOpen(false);
                }}
                className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSnapWebcam}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Camera className="h-3.5 w-3.5" /> Capture Photo
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
