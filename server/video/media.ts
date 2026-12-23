import { imageSize } from 'image-size';
import { VideoGenerationError } from '../../shared/video-errors.js';
import { MAX_START_IMAGE_BYTES, MAX_START_IMAGE_EDGE, MAX_VIDEO_BYTES, MIN_START_IMAGE_EDGE, type VideoProvider } from '../../shared/video-models.js';
import { cancelResponse, fetchVideoUpstream, readVideoBytes } from './http.js';
import type { VideoContext } from './types.js';

/** Inline input only. No caller URL, filesystem upload, or remote image fetch. */
export function validateStartingImage(value: unknown): string {
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_START_IMAGE_BYTES / 3) * 4 + 32) throw new VideoGenerationError('INVALID_START_IMAGE');
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) throw new VideoGenerationError('INVALID_START_IMAGE');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_START_IMAGE_BYTES) throw new VideoGenerationError('INVALID_START_IMAGE');
  const png = bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes.length >= 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!(match[1] === 'image/png' ? png : jpeg)) throw new VideoGenerationError('INVALID_START_IMAGE');
  try {
    const { width, height, type } = imageSize(bytes);
    if (type !== (png ? 'png' : 'jpg') || !width || !height || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)
        || Math.min(width, height) < MIN_START_IMAGE_EDGE || Math.max(width, height) > MAX_START_IMAGE_EDGE || width / height < 0.4 || width / height > 2.5) throw new Error('Invalid dimensions');
  } catch { throw new VideoGenerationError('INVALID_START_IMAGE'); }
  return value;
}

/** Conservative MP4 container check, not a codec decoder. Browser playback is independently checked. */
export function validateMp4(bytes: Buffer): Buffer {
  if (bytes.length > MAX_VIDEO_BYTES) throw new VideoGenerationError('VIDEO_TOO_LARGE');
  let offset = 0, boxes = 0, ftyp = false, moov = false, media = false;
  while (offset + 8 <= bytes.length && boxes < 10_000) {
    let length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    let headerSize = 8;
    if (length === 1) {
      if (offset + 16 > bytes.length) throw new VideoGenerationError('INVALID_VIDEO');
      const large = bytes.readBigUInt64BE(offset + 8);
      if (large > BigInt(MAX_VIDEO_BYTES)) throw new VideoGenerationError('INVALID_VIDEO');
      length = Number(large); headerSize = 16;
    } else if (length === 0) length = bytes.length - offset;
    if (length < headerSize || offset + length > bytes.length) throw new VideoGenerationError('INVALID_VIDEO');
    if (type === 'ftyp') {
      if (offset !== 0 || length < 16) throw new VideoGenerationError('INVALID_VIDEO');
      const brands = bytes.subarray(offset + headerSize, offset + length).toString('ascii');
      ftyp = /isom|iso[2-9]|mp4[12]|avc1|dash/.test(brands);
    }
    if (type === 'moov') moov = bytes.subarray(offset + headerSize, offset + length).includes(Buffer.from('vide'));
    if (type === 'mdat' && length > headerSize) media = true;
    boxes += 1; offset += length;
  }
  if (!ftyp || !moov || !media || offset !== bytes.length) throw new VideoGenerationError('INVALID_VIDEO');
  return bytes;
}

export async function downloadVideo(value: unknown, provider: VideoProvider, context: VideoContext): Promise<Buffer> {
  if (typeof value !== 'string' || value.length > 4096) throw new VideoGenerationError('INVALID_VIDEO');
  let url: URL;
  try { url = new URL(value); } catch { throw new VideoGenerationError('INVALID_VIDEO'); }
  const domain = provider === 'fal' ? 'fal.media' : 'replicate.delivery';
  const ownCdn = url.hostname === domain || url.hostname.endsWith(`.${domain}`);
  // fal's official video examples also use this specific Google Storage bucket, not arbitrary buckets.
  const falBucket = provider === 'fal' && url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/falserverless/');
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !(ownCdn || falBucket)) throw new VideoGenerationError('INVALID_VIDEO');
  const response = await fetchVideoUpstream(url.href, { method: 'GET', headers: { Accept: 'video/mp4' } }, context);
  // Intentionally no API key, cookie, incoming header, or Referer on a media request.
  if (!response.ok) { cancelResponse(response); throw new VideoGenerationError('OUTPUT_UNAVAILABLE'); }
  if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'video/mp4') {
    cancelResponse(response); throw new VideoGenerationError('INVALID_VIDEO');
  }
  return validateMp4(await readVideoBytes(response, context, MAX_VIDEO_BYTES, 'VIDEO_TOO_LARGE'));
}
