import { GenerationCostNotice } from './GenerationCostNotice';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ArrowUpRight, ChevronDown, ImagePlus, Info, KeyRound, LoaderCircle, RotateCcw, Sparkles, TriangleAlert, WandSparkles, X } from 'lucide-react';
import { videoErrors, type VideoGenerationError } from '../../../shared/video-errors';
import { videoModelsForProvider, videoProviders, videoRatios, type VideoProvider, type VideoRatio } from '../../../shared/video-models';
import { useStudio } from '../context/StudioContext';
import { providers, videoPrompts } from '../lib/providers';
import type { VideoSubmission } from '../lib/video-api';
import { prepareStartingImage, type StartingImage } from '../lib/video-input';

export function VideoGenerationForm({ provider, onProviderChange, prompt, onPromptChange, busy, unresolved, phase, error, errorProvider, notice, onGenerate, onPause }: {
  provider: VideoProvider; onProviderChange: (provider: VideoProvider) => void; prompt: string; onPromptChange: (value: string) => void;
  busy: boolean; unresolved: boolean; phase: string; error: VideoGenerationError | null; errorProvider: VideoProvider; notice: string;
  onGenerate: (input: Omit<VideoSubmission, 'provider'>) => Promise<void>; onPause: () => void;
}) {
  const { savedProviders, vaultState, notify } = useStudio();
  const models = videoModelsForProvider(provider);
  const [modelId, setModelId] = useState(models[0].id), [duration, setDuration] = useState(models[0].defaultDuration);
  const [ratio, setRatio] = useState<VideoRatio>('16:9');
  const [startingImage, setStartingImage] = useState<StartingImage | null>(null);
  const [fileLoading, setFileLoading] = useState(false), [fileError, setFileError] = useState(false);
  const model = models.find((entry) => entry.id === modelId) ?? models[0];
  const fileInput = useRef<HTMLInputElement>(null), fileController = useRef<AbortController | null>(null);
  const idea = useRef(0), id = useId();
  const detail = error ? videoErrors[error.code] : null;
  useEffect(() => () => { fileController.current?.abort(); }, []);
  async function chooseFile(file: File | undefined) {
    fileController.current?.abort();
    const abort = new AbortController(); fileController.current = abort;
    setStartingImage(null); setFileError(false);
    if (!file) { setFileLoading(false); return; }
    setFileLoading(true);
    try { const selected = await prepareStartingImage(file, abort.signal); if (!abort.signal.aborted) setStartingImage(selected); }
    catch { if (!abort.signal.aborted) setFileError(true); }
    finally { if (!abort.signal.aborted) { setFileLoading(false); fileController.current = null; } }
  }
  function removeImage() { fileController.current?.abort(); fileController.current = null; setFileLoading(false); setStartingImage(null); setFileError(false); if (fileInput.current) fileInput.current.value = ''; }
  function reset() { onPromptChange(''); setModelId(models[0].id); setDuration(models[0].defaultDuration); setRatio('16:9'); removeImage(); notify('Video settings reset. Any existing job or download stays on this page.'); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fileLoading || fileError) return;
    if (!prompt.trim()) document.getElementById(`${id}-prompt`)?.focus();
    void onGenerate({ model: model.id, prompt, duration, aspectRatio: startingImage ? 'source' : ratio, ...(startingImage ? { startingImage: startingImage.dataUri } : {}) });
  }
  const dashboard = errorProvider === 'fal' ? 'https://fal.ai/dashboard' : 'https://replicate.com/account';
  return <form method="post" className="studio-card generation-form video-generation-form" onSubmit={submit} noValidate>
    <div className="card-heading"><div><h2>Set your story in motion</h2><p>A scene. A little movement. Your point of view.</p></div><button type="button" className="icon-button reset-button" disabled={busy} onClick={reset} aria-label="Reset video settings" title="Start fresh"><RotateCcw size={17} /></button></div>
    <div className="form-content">
      <div className="field-group image-provider-field"><div className="field-label-row"><label htmlFor={`${id}-provider`}>Provider</label><span className="field-hint">Video-ready connections</span></div><div className="field-select-wrap"><select id={`${id}-provider`} value={provider} onChange={(event) => onProviderChange(event.target.value as VideoProvider)} disabled={vaultState === 'loading'}>{videoProviders.map((entry) => <option key={entry} value={entry}>{providers[entry].name}</option>)}</select><ChevronDown size={15} /></div>
        {vaultState === 'loading' ? <p className="image-key-hint">Opening device settings…</p> : savedProviders.includes(provider) ? <p className="image-key-hint"><KeyRound size={12} />Using this provider’s device-saved key.<a href="#settings">Manage<ArrowUpRight size={11} /></a></p> : <p className="image-key-hint missing"><KeyRound size={12} />No saved video connection.<a href="#settings">Add in Settings<ArrowUpRight size={11} /></a></p>}
        <p className="video-provider-note">Cloudflare stays available for images, not video generation.</p>
      </div>
      <fieldset className="video-inputs" disabled={busy}>
        <div className="field-group"><div className="field-label-row"><label htmlFor={`${id}-model`}>Model</label><a className="model-docs-link" href={startingImage ? model.imageDocsUrl : model.docsUrl} target="_blank" rel="noopener noreferrer">Model details<ArrowUpRight size={11} /></a></div><div className="model-select-wrap"><span className={`provider-mark provider-${provider}`} aria-hidden="true">{providers[provider].mark}</span><select id={`${id}-model`} value={model.id} onChange={(event) => { const next = models.find((entry) => entry.id === event.target.value)!; setModelId(next.id); if (!next.durations.includes(duration)) setDuration(next.defaultDuration); }}>{models.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select><ChevronDown size={16} className="select-chevron" /></div><p className="model-description">{model.description}</p></div>
        <div className="field-group prompt-group"><div className="field-label-row"><label htmlFor={`${id}-prompt`}>Set the scene</label><button type="button" className="prompt-ideas" onClick={() => { onPromptChange(videoPrompts[idea.current % videoPrompts.length]); idea.current += 1; }}><WandSparkles size={13} />Prompt ideas</button></div><div className="textarea-wrap"><textarea id={`${id}-prompt`} value={prompt} onChange={(event) => onPromptChange(event.target.value)} maxLength={2000} rows={5} placeholder="A slow cinematic orbit around a floating chrome sculpture. Sand drifts softly in the morning light…" aria-describedby={`${id}-prompt-help`} /><div className="textarea-footer" id={`${id}-prompt-help`}><span>Describe the scene, motion, and camera.</span><span>{prompt.length.toLocaleString()} / 2,000</span></div></div></div>
        <div className="field-group video-starting-image"><label htmlFor={`${id}-image`}>Starting image <span className="optional-label">(optional)</span></label>
          <div className={`video-file-input${startingImage ? ' has-image' : ''}`}><ImagePlus size={21} /><div><strong>{fileLoading ? 'Checking your image…' : startingImage ? 'First frame selected' : 'Start with a frame. Or just words.'}</strong><p>PNG or JPEG · up to 1 MiB · at least 300 × 300</p></div><input ref={fileInput} id={`${id}-image`} type="file" accept="image/png,image/jpeg" onChange={(event) => { void chooseFile(event.target.files?.[0]); }} aria-describedby={`${id}-image-help`} /></div>
          {startingImage && <div className="video-start-preview"><img src={startingImage.dataUri} alt="Selected starting frame" width={startingImage.width} height={startingImage.height} /><div><strong>{startingImage.name}</strong><span>{startingImage.width} × {startingImage.height} · {Math.max(1, Math.round(startingImage.bytes / 1024))} KiB</span></div><button className="icon-button" type="button" onClick={removeImage} aria-label="Remove starting image"><X size={16} /></button></div>}
          {fileError && <div className="video-file-error" role="alert" aria-label="Starting image error"><TriangleAlert size={16} /><div><p>{videoErrors.INVALID_START_IMAGE.message}</p><button type="button" onClick={removeImage}>Continue without an image</button></div></div>}
          <p className="video-file-privacy" id={`${id}-image-help`}>Stays on this page until Generate. Then it’s sent to your selected provider. Image framing follows the first frame.</p>
        </div>
        {!startingImage && <fieldset className="field-group aspect-fieldset"><legend>Aspect ratio</legend><div className="aspect-options">{videoRatios.filter((entry) => model.ratios.includes(entry.value)).map((entry) => <label key={entry.value} className={`aspect-option${ratio === entry.value ? ' selected' : ''}`}><input type="radio" name={`${id}-ratio`} value={entry.value} checked={ratio === entry.value} onChange={() => setRatio(entry.value)} /><span className={`aspect-shape ${entry.shape}`} aria-hidden="true" /><span className="aspect-value">{entry.value}</span><span className="aspect-name">{entry.label}</span></label>)}</div></fieldset>}
        {startingImage && <p className="video-source-ratio"><Info size={14} />Framing uses your {startingImage.width} × {startingImage.height} starting image; no aspect ratio override is sent.</p>}
        <div className="field-group video-duration"><label htmlFor={`${id}-duration`}>Duration</label><div className="field-select-wrap"><select id={`${id}-duration`} value={duration} onChange={(event) => setDuration(Number(event.target.value))}>{model.durations.map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}</select><ChevronDown size={15} /></div><p className="model-description">One silent clip. Longer clips may cost more.</p></div>
      </fieldset>
      <div className="image-run-summary"><span><Sparkles size={13} />One deliberate video job</span><span>No automatic resubmission</span></div>
      {detail && <div className="image-generation-error" role="alert" aria-label="Video generation error"><TriangleAlert size={19} /><div><strong>{providers[errorProvider].name} · {detail.title}</strong><p>{detail.message}</p>{error?.retryAfter && <p>Wait at least {error.retryAfter} seconds before trying again.</p>}{detail.action === 'settings' && <a href="#settings" onClick={() => onProviderChange(errorProvider)}>Open Settings<ArrowUpRight size={13} /></a>}{detail.action === 'dashboard' && <a href={dashboard} target="_blank" rel="noopener noreferrer">Open provider dashboard<ArrowUpRight size={13} /></a>}</div></div>}
      {notice && <p className="image-generation-notice" role="status" aria-label="Video generation notice"><Info size={15} />{notice}</p>}
      {unresolved && !busy && <p className="video-pending-hint">Resume or remove the current job in the canvas before starting another video.</p>}
      <GenerationCostNotice provider={provider} kind="video" id={`${id}-generation-cost`} />
      <div className="generate-action"><button type="submit" aria-describedby={`${id}-generation-cost`} className="button button-primary generate-button" disabled={busy || unresolved || fileLoading || fileError || vaultState === 'loading'}>{busy ? <LoaderCircle className="spinning" size={18} /> : <Sparkles size={18} />}<span>{busy ? phase === 'opening' ? 'Opening saved connection…' : phase === 'submitting' ? 'Submitting video…' : 'Video job in progress…' : 'Generate video'}</span>{!busy && <ArrowRight size={18} />}</button>
        {busy && <button type="button" className="button button-secondary stop-generation" onClick={onPause}><X size={15} />{phase === 'opening' || phase === 'submitting' ? 'Stop waiting' : 'Pause status checks'}</button>}
        <p className="image-billing-disclaimer"><Info size={13} />Generate sends your prompt, optional first frame, and saved credentials through the proxy to {providers[provider].name}. Your provider bills you directly. Video jobs can take several minutes.</p>
      </div>
    </div>
  </form>;
}
