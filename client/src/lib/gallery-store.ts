import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { isProviderId, type ProviderId } from '../providers/types';

export const GALLERY_DATABASE = 'vexa-gallery-v1';
export const galleryErrors = {
  UNAVAILABLE: 'Local gallery storage is unavailable. Allow browser storage and try again. No cloud or plaintext-settings fallback is used.',
  QUOTA: 'This browser has no room for another saved result. Download a backup, free device/browser storage, then retry saving. Existing results have not been automatically deleted.',
  WRITE_FAILED: 'This result could not be saved on this device. Its temporary copy is still available until you refresh or close the app. Download it or retry saving.',
  DELETE_FAILED: 'The browser could not delete this result. It has not been reported as deleted. Try again.',
  UNREADABLE: 'This saved file could not be read. Try again. Its stored copy has not been deleted or replaced, and no provider link will be used.',
  INVALID_FILE: 'This file could not be added to the local gallery. Download the current studio result before leaving.',
  BUSY: 'Wait for this local save to finish before removing the result.',
} as const;
export type GalleryErrorCode = keyof typeof galleryErrors;
export class GalleryStorageError extends Error {
  constructor(public readonly code: GalleryErrorCode) { super(galleryErrors[code]); this.name = 'GalleryStorageError'; }
}
export function galleryError(error: unknown, fallback: GalleryErrorCode): GalleryStorageError {
  if (error instanceof GalleryStorageError) return error;
  if (error && typeof error === 'object' && 'name' in error && error.name === 'QuotaExceededError') return new GalleryStorageError('QUOTA');
  return new GalleryStorageError(fallback);
}
export type GalleryKind = 'image' | 'video';
export type GalleryMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'video/mp4';
const extensions: Record<GalleryMime, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4' };
const MAX_IMAGE_BYTES = 10 * 1024 * 1024, MAX_VIDEO_BYTES = 64 * 1024 * 1024, MAX_PREVIEW_BYTES = 256 * 1024;
export interface GalleryItem {
  version: 1; id: string; kind: GalleryKind; createdAt: number; provider: ProviderId;
  modelId: string; modelName: string; prompt: string; aspectRatio: string;
  filename: string; mime: GalleryMime; bytes: number; previewBytes: number;
  width?: number; height?: number; duration?: number; requestedDuration?: number; hasStartingImage?: boolean;
}
export interface NewGalleryResult {
  kind: GalleryKind; blob: Blob; provider: ProviderId; modelId: string; modelName: string;
  prompt: string; aspectRatio: string; filename: string;
  width?: number; height?: number; requestedDuration?: number; hasStartingImage?: boolean;
}
export interface GalleryFile { item: GalleryItem; blob: Blob }
export interface GalleryPreview { blob: Blob | null; width?: number; height?: number; duration?: number }
interface GallerySchema extends DBSchema {
  items: { key: string; value: GalleryItem; indexes: { createdAt: number } };
  files: { key: string; value: { id: string; blob: Blob } };
  previews: { key: string; value: { id: string; blob: Blob } };
}
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = (value: unknown, limit: number) => typeof value === 'string' && value.length > 0 && value.length <= limit;
const edge = (value: unknown) => value === undefined || (Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= 8192);
const duration = (value: unknown) => value === undefined || (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 3600);
const itemFields = ['version', 'id', 'kind', 'createdAt', 'provider', 'modelId', 'modelName', 'prompt', 'aspectRatio', 'filename', 'mime', 'bytes', 'previewBytes', 'width', 'height', 'duration', 'requestedDuration', 'hasStartingImage'];
export function isGalleryItem(value: unknown): value is GalleryItem {
  if (!record(value) || Object.keys(value).some((key) => !itemFields.includes(key)) || value.version !== 1
      || typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value.id) || !['image', 'video'].includes(String(value.kind))
      || !Number.isSafeInteger(value.createdAt) || Number(value.createdAt) < 0 || Number(value.createdAt) > 8_640_000_000_000_000
      || !isProviderId(value.provider) || !text(value.modelId, 200) || !text(value.modelName, 128) || !text(value.prompt, 2000)
      || !text(value.aspectRatio, 20) || typeof value.mime !== 'string' || !Object.hasOwn(extensions, value.mime)
      || (value.kind === 'video' ? value.mime !== 'video/mp4' : !value.mime.startsWith('image/'))
      || !Number.isSafeInteger(value.bytes) || Number(value.bytes) <= 0 || Number(value.bytes) > (value.kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)
      || !Number.isSafeInteger(value.previewBytes) || Number(value.previewBytes) < 0 || Number(value.previewBytes) > MAX_PREVIEW_BYTES
      || typeof value.filename !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,127}$/.test(value.filename)
      || !value.filename.endsWith(`.${extensions[value.mime as GalleryMime]}`)
      || !edge(value.width) || !edge(value.height) || !duration(value.duration) || !duration(value.requestedDuration)
      || (value.hasStartingImage !== undefined && typeof value.hasStartingImage !== 'boolean')) return false;
  return true;
}

/** Whitelist only output metadata. Never spread a provider request, result envelope, key, URL, or job into storage. */
export function makeGalleryFile(input: NewGalleryResult): GalleryFile {
  const item: GalleryItem = {
    version: 1, id: crypto.randomUUID(), createdAt: Date.now(), kind: input.kind,
    provider: input.provider, modelId: input.modelId, modelName: input.modelName, prompt: input.prompt, aspectRatio: input.aspectRatio,
    filename: input.filename, mime: input.blob.type as GalleryMime, bytes: input.blob.size, previewBytes: 0,
    ...(input.width !== undefined ? { width: input.width } : {}), ...(input.height !== undefined ? { height: input.height } : {}),
    ...(input.requestedDuration !== undefined ? { requestedDuration: input.requestedDuration } : {}),
    ...(input.hasStartingImage !== undefined ? { hasStartingImage: input.hasStartingImage } : {}),
  };
  if (!isGalleryItem(item)) throw new GalleryStorageError('INVALID_FILE');
  return { item, blob: input.blob };
}
async function validateFile(item: GalleryItem, blob: unknown) {
  if (!(blob instanceof Blob) || blob.size !== item.bytes || blob.type !== item.mime) throw new GalleryStorageError('UNREADABLE');
  const header = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
  const at = (start: number, value: string) => [...value].every((character, index) => header[start + index] === character.charCodeAt(0));
  const valid = item.mime === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => header[index] === byte)
    : item.mime === 'image/jpeg' ? header[0] === 255 && header[1] === 216 && header[2] === 255
      : item.mime === 'image/webp' ? at(0, 'RIFF') && at(8, 'WEBP') : header.length >= 24 && at(4, 'ftyp');
  if (!valid) throw new GalleryStorageError('UNREADABLE');
}

/** Complete-file persistence, separate from the encrypted credential vault. No URL-only records or network access. */
export function createGalleryStore(name = GALLERY_DATABASE) {
  let database: Promise<IDBPDatabase<GallerySchema>> | null = null;
  async function db() {
    if (typeof globalThis.indexedDB === 'undefined') throw new GalleryStorageError('UNAVAILABLE');
    if (!database) {
      let expired = false, timer: ReturnType<typeof setTimeout>;
      const opening = Promise.resolve().then(() => openDB<GallerySchema>(name, 1, {
        upgrade(store) {
          store.createObjectStore('items', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
          store.createObjectStore('files', { keyPath: 'id' });
          store.createObjectStore('previews', { keyPath: 'id' });
        },
        blocking() { void opening.then((store) => store.close()).catch(() => {}); if (database === connection) database = null; },
        terminated() { if (database === connection) database = null; },
      }));
      void opening.then((store) => { if (expired) store.close(); }).catch(() => {});
      // A reload/slow device can delay IndexedDB success events well beyond five seconds.
      // Keep the wait bounded, but don't mistake a busy browser for denied storage.
      const connection: Promise<IDBPDatabase<GallerySchema>> = Promise.race([opening, new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { expired = true; reject(new GalleryStorageError('UNAVAILABLE')); }, 15_000);
      })]).catch(() => { if (database === connection) database = null; throw new GalleryStorageError('UNAVAILABLE'); }).finally(() => clearTimeout(timer));
      database = connection;
    }
    return database;
  }
  async function bounded<T>(transaction: { abort: () => void; done: Promise<unknown> }, work: () => Promise<T>): Promise<T> {
    const timer = setTimeout(() => { try { transaction.abort(); } catch { /* Already committed; done still determines success. */ } }, 15_000);
    try { const result = await work(); await transaction.done; return result; }
    catch (error) { try { transaction.abort(); } catch { /* A completed transaction cannot be aborted. */ } await transaction.done.catch(() => {}); throw error; }
    finally { clearTimeout(timer); }
  }
  return {
    async list(): Promise<{ items: GalleryItem[]; unreadable: number }> {
      try {
        const store = await db(), transaction = store.transaction('items', 'readonly');
        const values = await bounded(transaction, () => transaction.store.getAll());
        const items = values.filter(isGalleryItem).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
        return { items, unreadable: values.length - items.length };
      } catch (error) { throw galleryError(error, 'UNAVAILABLE'); }
    },
    async save(file: GalleryFile): Promise<GalleryItem> {
      try {
        if (!isGalleryItem(file.item) || file.item.previewBytes !== 0) throw new GalleryStorageError('INVALID_FILE');
        await validateFile(file.item, file.blob);
        const store = await db(), transaction = store.transaction(['items', 'files'], 'readwrite');
        return await bounded(transaction, async () => {
          const previous = await transaction.objectStore('items').get(file.item.id);
          if (previous) {
            const asset = await transaction.objectStore('files').get(file.item.id);
            if (!isGalleryItem(previous) || previous.createdAt !== file.item.createdAt || previous.filename !== file.item.filename
                || previous.bytes !== file.item.bytes || previous.mime !== file.item.mime || !asset?.blob) throw new GalleryStorageError('UNREADABLE');
            return previous; // Same local save retried: never create a duplicate or erase an existing preview.
          }
          await transaction.objectStore('items').add(file.item);
          await transaction.objectStore('files').add({ id: file.item.id, blob: file.blob });
          return file.item;
        });
      } catch (error) { throw galleryError(error, 'WRITE_FAILED'); }
    },
    async read(id: string, preview = false): Promise<Blob | null> {
      try {
        const store = await db(), transaction = store.transaction(['items', preview ? 'previews' : 'files'], 'readonly');
        const { item, asset } = await bounded(transaction, async () => ({ item: await transaction.objectStore('items').get(id), asset: await transaction.objectStore(preview ? 'previews' : 'files').get(id) }));
        if (!item) return null;
        if (!isGalleryItem(item)) throw new GalleryStorageError('UNREADABLE');
        if (preview) {
          if (!asset) return null;
          if (!(asset.blob instanceof Blob) || !['image/jpeg', 'image/png'].includes(asset.blob.type) || !asset.blob.size || asset.blob.size !== item.previewBytes || asset.blob.size > MAX_PREVIEW_BYTES) throw new GalleryStorageError('UNREADABLE');
        } else await validateFile(item, asset?.blob);
        return asset!.blob;
      } catch (error) { throw galleryError(error, 'UNREADABLE'); }
    },
    async preview(id: string, preview: GalleryPreview): Promise<boolean> {
      try {
        if (preview.blob && (!(preview.blob instanceof Blob) || !['image/jpeg', 'image/png'].includes(preview.blob.type) || !preview.blob.size || preview.blob.size > MAX_PREVIEW_BYTES)) return false;
        const store = await db(), transaction = store.transaction(['items', 'previews'], 'readwrite');
        return await bounded(transaction, async () => {
          const item = await transaction.objectStore('items').get(id);
          if (!item || !isGalleryItem(item)) return false; // A late preview must never resurrect a deleted result.
          const updated = { ...item, ...(preview.width ? { width: preview.width } : {}), ...(preview.height ? { height: preview.height } : {}), ...(preview.duration ? { duration: preview.duration } : {}), previewBytes: preview.blob?.size ?? 0 };
          if (!isGalleryItem(updated)) return false;
          if (preview.blob) await transaction.objectStore('previews').put({ id, blob: preview.blob });
          else await transaction.objectStore('previews').delete(id);
          await transaction.objectStore('items').put(updated);
          return true;
        });
      } catch { return false; /* Optional preview failure never invalidates or evicts the saved original. */ }
    },
    async remove(id: string): Promise<void> {
      try {
        const store = await db(), transaction = store.transaction(['items', 'files', 'previews'], 'readwrite');
        await bounded(transaction, async () => { await transaction.objectStore('items').delete(id); await transaction.objectStore('files').delete(id); await transaction.objectStore('previews').delete(id); });
      } catch { throw new GalleryStorageError('DELETE_FAILED'); }
    },
    async close() { const closing = database; database = null; try { (await closing)?.close(); } catch { /* No data is logged. */ } },
  };
}
export const deviceGallery = createGalleryStore();
export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}
