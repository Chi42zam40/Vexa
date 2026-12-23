import { useEffect, useRef, useState } from 'react';
import { Download, HardDrive, LoaderCircle, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import type { GalleryEntry } from '../context/GalleryContext';
import { useGalleryAsset } from '../hooks/useGalleryAsset';
import { formatBytes } from '../lib/gallery-store';
import { providers } from '../lib/providers';
import { Dialog } from './Dialog';

export function GalleryViewer({ entry, onClose, onDelete }: { entry: GalleryEntry; onClose: () => void; onDelete: () => void }) {
  const asset = useGalleryAsset(entry.id);
  const [playbackError, setPlaybackError] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = player.current;
    return () => { if (video) { video.pause(); video.removeAttribute('src'); video.load(); } };
  }, [asset.url]);
  return <Dialog open onClose={onClose} title={`Saved ${entry.kind}`} className="gallery-viewer">
    <div className="gallery-viewer-media">
      {asset.loading && <p className="gallery-file-loading" role="status"><LoaderCircle size={23} className="spinning" />Opening your device-saved file…</p>}
      {asset.error && <div className="gallery-read-error" role="alert"><TriangleAlert size={23} /><p>{asset.error.message}</p><button type="button" className="button button-secondary" onClick={asset.retry}><RotateCcw size={14} />Retry reading file</button></div>}
      {asset.url && (entry.kind === 'image' ? <img src={asset.url} alt={`Saved image: ${entry.prompt}`} onError={() => setPlaybackError(true)} /> : <video ref={player} controls playsInline preload="metadata" src={asset.url} aria-label="Saved video playback" onError={() => setPlaybackError(true)} />)}
    </div>
    {playbackError && <p className="gallery-viewer-note">This browser could not display the saved file. Its original bytes are still available to download and open in a compatible viewer.</p>}
    <div className="gallery-viewer-details"><div className="gallery-viewer-model"><span className={`provider-mark provider-${entry.provider}`} aria-hidden="true">{providers[entry.provider].mark}</span><div><h3>{entry.modelName}</h3><p>{providers[entry.provider].name} · <time dateTime={new Date(entry.createdAt).toISOString()}>{new Date(entry.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time></p></div></div>
      <p className="gallery-file-facts">{entry.mime} · {formatBytes(entry.bytes)}{entry.width && entry.height ? ` · ${entry.width} × ${entry.height}` : ''}{entry.duration ? ` · ${entry.duration.toFixed(1)}s rendered` : ''}{entry.requestedDuration ? ` · ${entry.requestedDuration}s requested` : ''} · {entry.aspectRatio === 'source' ? 'Starting-image framing' : entry.aspectRatio}</p>
      <h3 className="gallery-prompt-label">Prompt</h3><p className="gallery-full-prompt">{entry.prompt}</p>
      <p className="gallery-viewer-note"><HardDrive size={14} />{entry.saveState === 'saved' ? 'Read from this browser’s saved file. No API key or provider link is needed.' : 'This is a temporary in-app copy, not yet saved to device storage. Download or retry saving before refreshing.'}</p>
      <div className="gallery-viewer-actions">{asset.url && <a className="button button-primary" href={asset.url} download={entry.filename}><Download size={16} />Download saved {entry.kind}</a>}<button type="button" className="button button-secondary gallery-delete-action" disabled={entry.saveState === 'saving'} onClick={onDelete}><Trash2 size={15} />{entry.saveState === 'unsaved' ? 'Discard temporary result' : 'Delete from Gallery'}</button></div>
    </div>
  </Dialog>;
}
