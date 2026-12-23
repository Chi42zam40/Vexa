import { imageSize } from 'image-size';
import { ImageGenerationError } from '../../shared/image-errors.js';
import { MAX_IMAGE_BYTES, type ImageProvider } from '../../shared/image-models.js';
import { cancelResponse, fetchUpstream, readBytes } from './http.js';
import type { GeneratedImage, ImageContext } from './types.js';

/** Accept only passive raster formats. Never return SVG/HTML or trust a filename/content-type alone. */
export function rasterImage(bytes: Buffer): GeneratedImage {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new ImageGenerationError(bytes.length ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE');
  let image: GeneratedImage;
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && bytes.toString('ascii', 12, 16) === 'IHDR') image = { bytes, mime: 'image/png', extension: 'png' };
  else if (bytes.length >= 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) image = { bytes, mime: 'image/jpeg', extension: 'jpg' };
  else if (bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') image = { bytes, mime: 'image/webp', extension: 'webp' };
  else throw new ImageGenerationError('INVALID_IMAGE');
  // Read raster metadata only, before browser decoding, to bound compressed dimensions too.
  try {
    const size = imageSize(bytes);
    if (size.type !== image.extension || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height)
        || !size.width || !size.height || size.width < 1 || size.height < 1 || size.width > 8192 || size.height > 8192) throw new Error('Invalid image dimensions');
  } catch { throw new ImageGenerationError('INVALID_IMAGE'); }
  return image;
}

export function base64Image(value: unknown): GeneratedImage {
  if (typeof value !== 'string' || !value.length || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) {
    throw new ImageGenerationError(typeof value === 'string' && value.length ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE');
  }
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new ImageGenerationError('INVALID_IMAGE');
  return rasterImage(Buffer.from(value, 'base64'));
}

/** Only a provider's own allowlisted CDN may supply output; never accept a caller-supplied URL. */
export async function imageSource(value: unknown, provider: ImageProvider, context: ImageContext): Promise<GeneratedImage> {
  if (typeof value !== 'string') throw new ImageGenerationError('INVALID_IMAGE');
  if (value.startsWith('data:')) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(value);
    if (!match) throw new ImageGenerationError('INVALID_IMAGE');
    const image = base64Image(match[2]);
    if (image.mime !== match[1]) throw new ImageGenerationError('INVALID_IMAGE');
    return image;
  }
  if (value.length > 4096) throw new ImageGenerationError('INVALID_IMAGE');
  let url: URL;
  try { url = new URL(value); } catch { throw new ImageGenerationError('INVALID_IMAGE'); }
  const domain = provider === 'fal' ? 'fal.media' : provider === 'replicate' ? 'replicate.delivery' : '';
  if (!domain || url.protocol !== 'https:' || url.username || url.password || url.port || url.hash
      || !(url.hostname === domain || url.hostname.endsWith(`.${domain}`))) throw new ImageGenerationError('INVALID_IMAGE');
  // Do not forward the key, account details, cookies, referer, or any incoming headers to a CDN.
  const response = await fetchUpstream(url.href, { method: 'GET', headers: { Accept: 'image/png,image/jpeg,image/webp' } }, context);
  if (!response.ok) { cancelResponse(response); throw new ImageGenerationError('OUTPUT_UNAVAILABLE'); }
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!mime || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
    cancelResponse(response); throw new ImageGenerationError('INVALID_IMAGE');
  }
  const image = rasterImage(await readBytes(response, MAX_IMAGE_BYTES, context, 'IMAGE_TOO_LARGE'));
  if (image.mime !== mime) throw new ImageGenerationError('INVALID_IMAGE');
  return image;
}
