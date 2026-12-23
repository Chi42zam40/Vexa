import { useCallback, useEffect, useRef, useState } from 'react';
import { ImageGenerationError } from '../../../shared/image-errors';
import { findImageModel, type ImageModel, type ImageRatio } from '../../../shared/image-models';
import { useStudio } from '../context/StudioContext';
import { useGallery } from '../context/GalleryContext';
import { isSecureDevice } from '../lib/device-vault';
import { requestImage } from '../lib/image-api';
import type { ProviderCredentials, ProviderId } from '../providers/types';

export interface ImageResult {
  url: string; filename: string; galleryId: string | null; width: number; height: number; model: ImageModel;
  provider: ProviderId; aspectRatio: ImageRatio; prompt: string; createdAt: string;
}

async function decodeImage(blob: Blob, signal: AbortSignal) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason); };
      image.decode().then(() => { signal.removeEventListener('abort', abort); resolve(); }, () => { signal.removeEventListener('abort', abort); reject(new ImageGenerationError('INVALID_IMAGE')); });
      if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
    });
    signal.throwIfAborted();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 8192 || image.naturalHeight > 8192) throw new ImageGenerationError('INVALID_IMAGE');
    return { url, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}

export function useImageGeneration() {
  const { provider, revisions, vaultState, readCredentials, notify, dismissToast } = useStudio();
  const { capture } = useGallery();
  const [phase, setPhase] = useState<'idle' | 'opening' | 'generating'>('idle');
  const [error, setError] = useState<ImageGenerationError | null>(null);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<ImageResult | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const operation = useRef(0);
  const resultUrl = useRef<string | null>(null);
  const connection = useRef({ provider, revision: revisions[provider] });

  const stop = useCallback(() => {
    if (!controller.current) return;
    operation.current += 1;
    controller.current.abort(); controller.current = null;
    setPhase('idle'); setStartedAt(null);
    setNotice('Stopped waiting. The provider may still finish and charge for this request. Check its dashboard before generating again.');
  }, []);

  useEffect(() => {
    if (connection.current.provider !== provider || connection.current.revision !== revisions[provider]) {
      stop(); setError(null);
      connection.current = { provider, revision: revisions[provider] };
    }
  }, [provider, revisions, stop]);

  useEffect(() => () => {
    operation.current += 1; controller.current?.abort(); controller.current = null;
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
  }, []);

  const clearResult = useCallback(() => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = null; setResult(null);
  }, []);

  async function generate({ model, prompt, aspectRatio }: { model: string; prompt: string; aspectRatio: ImageRatio }) {
    // Ref lock also prevents rapid double-clicks before React has rendered the disabled button.
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    const id = ++operation.current;
    let credentials: ProviderCredentials | null = null;
    dismissToast();
    setError(null); setNotice(''); setPhase('opening');
    try {
      const selectedModel = findImageModel(provider, model);
      if (!selectedModel) throw new ImageGenerationError('INVALID_MODEL');
      if (!prompt.trim() || prompt.length > 2000) throw new ImageGenerationError('INVALID_PROMPT');
      if (!selectedModel.ratios.includes(aspectRatio)) throw new ImageGenerationError('INVALID_ASPECT_RATIO');
      if (vaultState !== 'ready' || !isSecureDevice()) throw new ImageGenerationError('VAULT_UNAVAILABLE');
      try { credentials = await readCredentials(provider); }
      catch { throw new ImageGenerationError('VAULT_UNAVAILABLE'); }
      abort.signal.throwIfAborted();
      if (!credentials) throw new ImageGenerationError('MISSING_KEY');
      setPhase('generating'); setStartedAt(Date.now());
      const blob = await requestImage({ provider, model, prompt: prompt.trim(), aspectRatio }, credentials, abort.signal);
      const decoded = await decodeImage(blob, abort.signal);
      if (operation.current !== id || abort.signal.aborted) { URL.revokeObjectURL(decoded.url); return; }
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
      resultUrl.current = decoded.url;
      const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
      const filename = `vexa-${provider}-${Date.now()}.${extension}`;
      const galleryId = capture({ kind: 'image', blob, provider, modelId: selectedModel.id, modelName: selectedModel.name, prompt: prompt.trim(), aspectRatio, filename, width: decoded.width, height: decoded.height });
      setResult({ ...decoded, model: selectedModel, provider, aspectRatio, prompt: prompt.trim(), createdAt: new Date().toISOString(), filename, galleryId });
      notify('Your image is ready.', 'success');
    } catch (failure) {
      if (operation.current === id && !abort.signal.aborted) setError(failure instanceof ImageGenerationError ? failure : new ImageGenerationError('GENERATION_FAILED'));
    } finally {
      if (credentials) { credentials.apiKey = ''; credentials.accountId = undefined; }
      if (operation.current === id) { controller.current = null; setPhase('idle'); setStartedAt(null); }
    }
  }

  return { phase, busy: phase !== 'idle', error, notice, result, startedAt, generate, stop, clearResult };
}
