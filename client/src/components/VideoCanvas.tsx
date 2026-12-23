import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Clock3, Download, Expand, Film, LoaderCircle, Play, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import type { VideoJob, VideoPhase, VideoResult } from '../hooks/useVideoGeneration';
import { providers } from '../lib/providers';
import { Dialog } from './Dialog';
import { PreviewPanel } from './PreviewPanel';
import { ResultStorageStatus } from './ResultStorageStatus';

function elapsedLabel(value: number) { return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`; }
export function VideoCanvas({ phase, job, result, busy, unresolved, startedAt, onUsePrompt, onResume, onForget, onClear }: {
  phase: VideoPhase; job: VideoJob | null; result: VideoResult | null; busy: boolean; unresolved: boolean; startedAt: number | null;
  onUsePrompt: (prompt: string) => void; onResume: () => Promise<void>; onForget: () => void; onClear: () => void;
}) {
  const [elapsed, setElapsed] = useState(0), [expanded, setExpanded] = useState(false), [forgetting, setForgetting] = useState(false);
  const [metadata, setMetadata] = useState<{ width: number; height: number; duration: number } | null>(null), [playbackError, setPlaybackError] = useState(false);
  const tracking = busy || unresolved || phase === 'failed';
  useEffect(() => { setMetadata(null); setPlaybackError(false); }, [result?.url]);
  useEffect(() => {
    if (!tracking || !startedAt) return;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - (job?.submittedAt ?? startedAt)) / 1000)));
    tick(); const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer);
  }, [tracking, startedAt, job?.submittedAt]);
  if (!result && !tracking) return <PreviewPanel kind="video" onUsePrompt={onUsePrompt} />;
  const label = phase === 'opening' ? 'Opening your connection' : phase === 'submitting' ? 'Submitting your scene' : phase === 'queued' ? 'Waiting in the provider queue'
    : phase === 'processing' ? 'Your video is rendering' : phase === 'downloading' ? 'Retrieving your video' : phase === 'paused' ? 'Status checks paused'
      : phase === 'failed' ? 'The provider stopped this job' : 'Your video is ready';
  const step = phase === 'downloading' || job?.status === 'succeeded' ? 2 : phase === 'processing' || job?.status === 'processing' ? 1 : 0;
  const dashboard = job?.provider === 'replicate' ? `https://replicate.com/p/${job.id}` : 'https://fal.ai/dashboard/requests';
  return <section className="studio-card video-result-panel" aria-label="Video canvas">
    <div className="preview-heading"><h2><Film size={18} />The canvas</h2><span className={`sample-badge${!busy && result ? ' image-ready-badge' : ''}`}>{busy ? <LoaderCircle size={12} className="spinning" /> : result ? <Check size={12} /> : <Clock3 size={12} />}{busy ? 'In motion' : result ? 'Your video' : 'Job status'}</span></div>
    {tracking && <div className={`video-job-progress${phase === 'paused' ? ' is-paused' : ''}${phase === 'failed' ? ' has-failed' : ''}`}>
      <div className="video-status-copy" role="status" aria-label="Video job progress"><span className="video-status-icon">{busy ? <LoaderCircle size={26} className="spinning" /> : phase === 'failed' ? <TriangleAlert size={26} /> : <Clock3 size={26} />}</span><span className="caption-eyebrow">{job ? `${providers[job.provider].name} · ${job.model.name}` : 'ONE REQUEST. YOUR PROVIDER.'}</span><h3>{label}</h3><p>{phase === 'queued' && job?.queuePosition !== undefined ? `Estimated requests ahead: ${job.queuePosition}. This estimate can change.` : phase === 'paused' ? 'Resume this same job. No new generation is needed.' : phase === 'failed' ? 'Check provider history and billing before starting another video.' : phase === 'downloading' ? 'The provider finished. Bringing the MP4 into this page…' : 'Video generation can take several minutes. We check the same job, never resubmit it.'}</p><span className="video-elapsed"><Clock3 size={12} />{elapsedLabel(elapsed)} since submission</span>{elapsed >= 60 && busy && <p className="video-slow-note">Still working. There’s no reliable percentage from this provider, so we show its real job status instead.</p>}</div>
      <ol className="video-job-steps" aria-label="Video job stages">{['Queued', 'Rendering', 'Retrieving'].map((item, index) => <li key={item} className={index < step ? 'done' : index === step ? 'current' : ''}><span>{index < step ? <Check size={12} /> : index + 1}</span>{item}</li>)}</ol>
      {job && <div className="video-job-reference"><span>Job <code>{job.id}</code></span><a href={dashboard} target="_blank" rel="noopener noreferrer">Provider history<ArrowUpRight size={12} /></a></div>}
      {!busy && job && <div className="video-resume-actions">{!['failed', 'canceled'].includes(job.status) && <button type="button" className="button button-primary" onClick={() => { void onResume(); }}><RotateCcw size={15} />{job.status === 'succeeded' ? 'Retrieve this video' : 'Resume status checks'}</button>}<button type="button" className="button button-secondary" onClick={() => setForgetting(true)}><Trash2 size={14} />Remove job from this page</button></div>}
      <p className="video-job-caution">Pausing, closing, or removing a job here does not cancel provider work or charges. Job details stay in page memory only; check provider history if you leave or refresh.</p>
    </div>}
    {result && <><div className="generated-video-media"><video src={result.url} controls playsInline preload="metadata" aria-label="Generated video" onLoadedMetadata={(event) => { const video = event.currentTarget; if (Number.isFinite(video.duration)) setMetadata({ width: video.videoWidth, height: video.videoHeight, duration: video.duration }); }} onError={() => setPlaybackError(true)} /><button type="button" className="expand-button result-expand" aria-label="Expand generated video" onClick={() => setExpanded(true)}><Expand size={17} /></button></div>
      <div className="image-result-details video-result-details">{tracking && <p className="previous-video-note">Previous result · still available to download</p>}<div className="image-result-meta"><span className={`provider-mark provider-${result.job.provider}`} aria-hidden="true">{providers[result.job.provider].mark}</span><div><h3>{result.job.model.name}</h3><p>{providers[result.job.provider].name} · {result.job.duration}s requested · {result.job.hasStartingImage ? 'From your first frame' : result.job.aspectRatio}{metadata && ` · ${metadata.width} × ${metadata.height}`}</p></div><button type="button" className="icon-button" disabled={busy} aria-label="Clear generated video" title="Clear this canvas; saved Gallery files are kept" onClick={onClear}><Trash2 size={16} /></button></div><p className="result-prompt">{result.job.prompt}</p>{playbackError && <p className="video-playback-note"><Play size={14} />This browser could not play the MP4. You can still download it and open it in a compatible player.</p>}<a className="button button-primary download-image" href={result.url} download={result.filename}><Download size={17} />Download video</a><ResultStorageStatus id={result.galleryId} /><p className="image-result-storage-note">MP4 · {metadata ? `${metadata.duration.toFixed(1)} seconds rendered · ` : ''}Download a backup. Clearing this canvas keeps any saved Gallery copy.</p></div></>}
    <Dialog open={expanded && Boolean(result)} onClose={() => setExpanded(false)} title="Your generated video" className="video-dialog">{expanded && result && <><video controls playsInline preload="metadata" src={result.url} aria-label="Expanded generated video" /><a className="button button-primary" href={result.url} download={result.filename}><Download size={16} />Download full video</a></>}</Dialog>
    <Dialog open={forgetting} onClose={() => setForgetting(false)} title="Remove this job from the page?"><p className="help-intro">This removes the local job reference, not the provider job. It may still finish and be charged. You will need provider history to retrieve it after removing it here.</p><div className="video-forget-actions"><button type="button" className="button button-secondary" onClick={() => setForgetting(false)}>Keep this job</button><button type="button" className="button button-primary" onClick={() => { setForgetting(false); onForget(); }}>Remove local job</button></div></Dialog>
  </section>;
}
