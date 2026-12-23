import { useCallback, useEffect, useRef, useState } from 'react';
import { VideoGenerationError } from '../../../shared/video-errors';
import { findVideoModel, VIDEO_POLL_INTERVAL_MS, VIDEO_WAIT_LIMIT_MS, type VideoJobUpdate, type VideoModel, type VideoProvider, type VideoRatio } from '../../../shared/video-models';
import { useStudio } from '../context/StudioContext';
import { useGallery } from '../context/GalleryContext';
import { isSecureDevice } from '../lib/device-vault';
import { checkVideo, retrieveVideo, submitVideo, type VideoSubmission } from '../lib/video-api';
import type { ProviderCredentials } from '../providers/types';

export interface VideoJob extends VideoJobUpdate { provider: VideoProvider; model: VideoModel; prompt: string; duration: number; aspectRatio: VideoRatio | 'source'; submittedAt: number; hasStartingImage: boolean }
export interface VideoResult { url: string; filename: string; galleryId: string | null; job: VideoJob }
export type VideoPhase = 'idle' | 'opening' | 'submitting' | 'queued' | 'processing' | 'downloading' | 'paused' | 'ready' | 'failed';
function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
  });
}

export function useVideoGeneration(provider: VideoProvider) {
  const { revisions, vaultState, readCredentials, notify, dismissToast } = useStudio();
  const { capture } = useGallery();
  const [phase, setPhase] = useState<VideoPhase>('idle');
  const [job, setJob] = useState<VideoJob | null>(null);
  const [result, setResult] = useState<VideoResult | null>(null);
  const [error, setError] = useState<VideoGenerationError | null>(null);
  const [errorProvider, setErrorProvider] = useState<VideoProvider>(provider);
  const [notice, setNotice] = useState('');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null), operation = useRef(0);
  const currentJob = useRef<VideoJob | null>(null), resultUrl = useRef<string | null>(null);
  const selectedProvider = useRef(provider);
  const activeConnection = useRef<{ provider: VideoProvider; revision: number } | null>(null);
  const busy = ['opening', 'submitting', 'queued', 'processing', 'downloading'].includes(phase);
  const unresolved = Boolean(job && !['failed', 'canceled'].includes(job.status) && (result?.job.id !== job.id || result.job.provider !== job.provider));
  const updateJob = (value: VideoJob | null) => { currentJob.current = value; setJob(value); };

  const pause = useCallback(() => {
    if (!controller.current) return;
    operation.current += 1; controller.current.abort(); controller.current = null; activeConnection.current = null;
    setPhase(currentJob.current ? 'paused' : 'idle');
    setNotice(currentJob.current ? 'Status checks paused. The provider job keeps running and may be charged. Resume this same job without generating again.' : 'Stopped waiting for submission. It may already have been accepted and charged. Check the provider dashboard before generating again.');
  }, []);
  useEffect(() => {
    const active = activeConnection.current;
    if (selectedProvider.current !== provider || (active && revisions[active.provider] !== active.revision)) { pause(); setError(null); }
    selectedProvider.current = provider;
  }, [provider, revisions, pause]);
  useEffect(() => () => {
    operation.current += 1; controller.current?.abort(); controller.current = null;
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
  }, []);

  async function withCredentials<T>(id: VideoProvider, signal: AbortSignal, work: (credentials: ProviderCredentials) => Promise<T>): Promise<T> {
    let credentials: ProviderCredentials | null = null;
    try {
      if (vaultState !== 'ready' || !isSecureDevice()) throw new VideoGenerationError('VAULT_UNAVAILABLE');
      try { credentials = await readCredentials(id); } catch { throw new VideoGenerationError('VAULT_UNAVAILABLE'); }
      signal.throwIfAborted();
      if (!credentials) throw new VideoGenerationError('MISSING_KEY');
      return await work(credentials);
    } finally { if (credentials) { credentials.apiKey = ''; credentials.accountId = undefined; } }
  }
  async function monitor(initial: VideoJob, abort: AbortController, id: number) {
    let latest = initial;
    const waitingSince = Date.now();
    for (;;) {
      abort.signal.throwIfAborted();
      if (latest.status === 'failed') throw new VideoGenerationError('JOB_FAILED');
      if (latest.status === 'canceled') throw new VideoGenerationError('JOB_CANCELED');
      const reference = { provider: latest.provider, model: latest.model.id, jobId: latest.id };
      if (latest.status === 'succeeded') {
        setPhase('downloading');
        const blob = await withCredentials(latest.provider, abort.signal, (credentials) => retrieveVideo(reference, credentials, abort.signal));
        abort.signal.throwIfAborted();
        const url = URL.createObjectURL(blob);
        if (operation.current !== id) { URL.revokeObjectURL(url); return; }
        if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
        resultUrl.current = url;
        const filename = `vexa-${latest.provider}-${Date.now()}.mp4`;
        const galleryId = capture({ kind: 'video', blob, provider: latest.provider, modelId: latest.model.id, modelName: latest.model.name, prompt: latest.prompt, aspectRatio: latest.aspectRatio, requestedDuration: latest.duration, hasStartingImage: latest.hasStartingImage, filename });
        setResult({ url, filename, job: latest, galleryId });
        setPhase('ready'); setNotice(''); notify('Your video is ready.', 'success');
        return;
      }
      setPhase(latest.status);
      if (Date.now() - waitingSince >= VIDEO_WAIT_LIMIT_MS) {
        setPhase('paused'); setNotice('Paused after 30 minutes of checks. The provider may still be working. Resume the same job or check its dashboard; no new video was submitted.'); return;
      }
      await wait(VIDEO_POLL_INTERVAL_MS, abort.signal);
      const status = await withCredentials(latest.provider, abort.signal, (credentials) => checkVideo(reference, credentials, abort.signal));
      abort.signal.throwIfAborted();
      if (operation.current !== id) return;
      latest = { ...latest, ...status }; updateJob(latest);
    }
  }
  function fail(failure: unknown, abort: AbortController, id: number) {
    if (operation.current !== id || abort.signal.aborted) return;
    const safe = failure instanceof VideoGenerationError ? failure : new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
    setErrorProvider(activeConnection.current?.provider ?? currentJob.current?.provider ?? provider);
    setError(safe);
    setPhase(currentJob.current ? ['failed', 'canceled'].includes(currentJob.current.status) ? 'failed' : 'paused' : 'idle');
  }
  function finish(id: number) { if (operation.current === id) { controller.current = null; activeConnection.current = null; } }

  async function generate(input: Omit<VideoSubmission, 'provider'>) {
    if (controller.current || unresolved) return;
    const abort = new AbortController(), id = ++operation.current;
    controller.current = abort; activeConnection.current = { provider, revision: revisions[provider] };
    dismissToast(); setError(null); setNotice(''); setPhase('opening'); updateJob(null); setStartedAt(Date.now());
    try {
      const model = findVideoModel(provider, input.model);
      if (!model) throw new VideoGenerationError('INVALID_MODEL');
      if (!input.prompt.trim() || input.prompt.length > 2000) throw new VideoGenerationError('INVALID_PROMPT');
      if (!model.durations.includes(input.duration)) throw new VideoGenerationError('INVALID_DURATION');
      const submittedAt = Date.now();
      const status = await withCredentials(provider, abort.signal, (credentials) => { setPhase('submitting'); return submitVideo({ ...input, provider, prompt: input.prompt.trim() }, credentials, abort.signal); });
      abort.signal.throwIfAborted();
      if (operation.current !== id) return;
      const created: VideoJob = { ...status, provider, model, prompt: input.prompt.trim(), duration: input.duration, aspectRatio: input.aspectRatio, submittedAt, hasStartingImage: Boolean(input.startingImage) };
      updateJob(created); await monitor(created, abort, id);
    } catch (failure) { fail(failure, abort, id); }
    finally { finish(id); }
  }
  async function resume() {
    const existing = currentJob.current;
    if (controller.current || !existing || ['failed', 'canceled'].includes(existing.status)) return;
    const abort = new AbortController(), id = ++operation.current;
    controller.current = abort; activeConnection.current = { provider: existing.provider, revision: revisions[existing.provider] };
    dismissToast(); setError(null); setNotice('');
    try { await monitor(existing, abort, id); }
    catch (failure) { fail(failure, abort, id); }
    finally { finish(id); }
  }
  function forgetJob() { pause(); updateJob(null); setPhase('idle'); setStartedAt(null); setError(null); setNotice('Job removed from this page, not canceled at the provider. Check its dashboard before starting another video.'); }
  function clearResult() {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = null; setResult(null);
    if (currentJob.current?.id === result?.job.id && currentJob.current?.provider === result?.job.provider) { updateJob(null); setPhase('idle'); }
  }
  return { phase, job, result, error, errorProvider, notice, startedAt, busy, unresolved, generate, pause, resume, forgetJob, clearResult };
}
