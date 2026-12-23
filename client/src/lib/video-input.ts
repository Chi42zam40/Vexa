import { imageSize } from 'image-size';
import { VideoGenerationError } from '../../../shared/video-errors';
import { MAX_START_IMAGE_BYTES, MAX_START_IMAGE_EDGE, MIN_START_IMAGE_EDGE } from '../../../shared/video-models';
import { abortableVideo } from './video-api';
export interface StartingImage { dataUri: string; name: string; width: number; height: number; bytes: number }

/** Selection is local only. The upload is sent to a provider only after explicit Generate. */
export async function prepareStartingImage(file: File, signal: AbortSignal): Promise<StartingImage> {
  if (!['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > MAX_START_IMAGE_BYTES) throw new VideoGenerationError('INVALID_START_IMAGE');
  const bytes = new Uint8Array(await abortableVideo(file.arrayBuffer(), signal));
  let width = 0, height = 0;
  try {
    const signature = file.type === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
    if (!signature.every((value, index) => bytes[index] === value)) throw new Error('Invalid raster');
    const size = imageSize(bytes);
    width = size.width ?? 0; height = size.height ?? 0;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || Math.min(width, height) < MIN_START_IMAGE_EDGE
        || Math.max(width, height) > MAX_START_IMAGE_EDGE || width / height < 0.4 || width / height > 2.5) throw new Error('Invalid geometry');
    const url = URL.createObjectURL(file);
    try { const image = new Image(); image.src = url; await abortableVideo(image.decode(), signal); }
    finally { URL.revokeObjectURL(url); }
  } catch { signal.throwIfAborted(); throw new VideoGenerationError('INVALID_START_IMAGE'); }
  const dataUri = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal.removeEventListener('abort', abort);
    const abort = () => { reader.abort(); cleanup(); reject(signal.reason); };
    reader.onload = () => { cleanup(); resolve(String(reader.result)); };
    reader.onerror = () => { cleanup(); reject(new VideoGenerationError('INVALID_START_IMAGE')); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    reader.readAsDataURL(file);
  });
  signal.throwIfAborted();
  return { dataUri, name: file.name.slice(0, 160), width, height, bytes: file.size };
}
