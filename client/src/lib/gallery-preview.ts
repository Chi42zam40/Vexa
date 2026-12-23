import type { GalleryKind, GalleryPreview } from './gallery-store';

/** Best-effort, bounded local thumbnail. The full file is committed before this runs. */
export async function createGalleryPreview(blob: Blob, kind: GalleryKind, signal: AbortSignal): Promise<GalleryPreview> {
  signal.throwIfAborted();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  const url = URL.createObjectURL(blob);
  let video: HTMLVideoElement | undefined;
  try {
    const media = kind === 'image' ? new Image() : document.createElement('video');
    if (media instanceof HTMLVideoElement) { video = media; video.muted = true; video.playsInline = true; video.preload = 'auto'; }
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { media.removeEventListener(kind === 'image' ? 'load' : 'loadeddata', loaded); media.removeEventListener('error', failed); deadline.removeEventListener('abort', failed); };
      const loaded = () => { cleanup(); resolve(); }, failed = () => { cleanup(); reject(new Error('Preview unavailable')); };
      media.addEventListener(kind === 'image' ? 'load' : 'loadeddata', loaded, { once: true });
      media.addEventListener('error', failed, { once: true }); deadline.addEventListener('abort', failed, { once: true });
      if (deadline.aborted) { failed(); return; }
      media.src = url; if (video) video.load();
    });
    deadline.throwIfAborted();
    const width = video?.videoWidth ?? (media as HTMLImageElement).naturalWidth, height = video?.videoHeight ?? (media as HTMLImageElement).naturalHeight;
    if (!width || !height || width > 8192 || height > 8192) return { blob: null };
    const scale = Math.min(1, 480 / width, 360 / height), canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d'); if (!context) return { blob: null, width, height };
    context.fillStyle = '#edf2e5'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(media, 0, 0, canvas.width, canvas.height);
    const thumbnail = await new Promise<Blob | null>((resolve) => {
      const aborted = () => { deadline.removeEventListener('abort', aborted); resolve(null); };
      if (deadline.aborted) { resolve(null); return; }
      deadline.addEventListener('abort', aborted, { once: true });
      canvas.toBlob((value) => { deadline.removeEventListener('abort', aborted); resolve(value); }, 'image/jpeg', 0.74);
    });
    deadline.throwIfAborted();
    return { blob: thumbnail && thumbnail.size <= 256 * 1024 ? thumbnail : null, width, height, ...(video && Number.isFinite(video.duration) && video.duration > 0 ? { duration: video.duration } : {}) };
  } catch { return { blob: null }; }
  finally { if (video) { video.pause(); video.removeAttribute('src'); video.load(); } URL.revokeObjectURL(url); }
}
