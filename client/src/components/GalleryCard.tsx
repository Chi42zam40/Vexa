import { useEffect, useRef, useState } from 'react';
import { Check, Download, Expand, Film, Image as ImageIcon, LoaderCircle, Play, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { useGallery, type GalleryEntry } from '../context/GalleryContext';
import { useGalleryAsset } from '../hooks/useGalleryAsset';
import { formatBytes, galleryError } from '../lib/gallery-store';
import { providers } from '../lib/providers';

export function GalleryDownload({ entry, className = 'gallery-file-action' }: { entry: GalleryEntry; className?: string }) {
  const { read } = useGallery();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(true), locked = useRef(false), urls = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => { alive.current = true; const owned = urls.current; return () => { alive.current = false; for (const [url, timer] of owned) { clearTimeout(timer); URL.revokeObjectURL(url); } owned.clear(); }; }, []);
  async function download() {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try {
      const blob = await read(entry.id);
      if (!alive.current) return;
      if (!blob) throw new Error('Unavailable');
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = entry.filename; link.hidden = true;
      document.body.append(link); link.click(); link.remove();
      const timer = setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); }, 1000); urls.current.set(url, timer);
    } catch (failure) { if (alive.current) setError(galleryError(failure, 'UNREADABLE').message); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  return <><button type="button" className={className} onClick={() => { void download(); }} disabled={busy} aria-label={`Download saved ${entry.kind}`}>{busy ? <LoaderCircle size={15} className="spinning" /> : <Download size={15} />}<span>{busy ? 'Opening file…' : 'Download'}</span></button>{error && <p className="gallery-action-error" role="alert">{error}</p>}</>;
}
function LocalPreview({ entry }: { entry: GalleryEntry }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = ref.current; if (!element) return;
    if (!('IntersectionObserver' in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver(([current]) => setVisible(current.isIntersecting), { rootMargin: '150px' });
    observer.observe(element); return () => observer.disconnect();
  }, []);
  const asset = useGalleryAsset(entry.id, true, visible && entry.previewBytes > 0, entry.previewBytes);
  useEffect(() => setFailed(false), [asset.url]);
  return <span ref={ref} className={`gallery-card-preview is-${entry.kind}`}>
    {asset.url && !failed ? <img src={asset.url} alt={`Preview of saved ${entry.kind}`} loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <span className="gallery-preview-placeholder">{entry.kind === 'video' ? <Film size={38} strokeWidth={1.1} /> : <ImageIcon size={38} strokeWidth={1.1} />}<span>{entry.kind === 'video' ? 'Your story, in motion' : 'Your original image'}</span></span>}
    <span className="gallery-kind-badge">{entry.kind === 'video' ? <Film size={12} /> : <ImageIcon size={12} />}{entry.kind === 'video' ? 'Video' : 'Image'}{entry.duration ? ` · ${entry.duration.toFixed(1)}s` : entry.requestedDuration ? ` · ${entry.requestedDuration}s requested` : ''}</span>
    <span className="gallery-preview-open">{entry.kind === 'video' ? <Play size={20} /> : <Expand size={19} />}</span>
  </span>;
}
export function GalleryCard({ entry, onView, onDelete }: { entry: GalleryEntry; onView: () => void; onDelete: () => void }) {
  const { retrySave } = useGallery();
  return <article className="gallery-result-card" aria-label={`${entry.kind}: ${entry.prompt.slice(0, 80)}`} data-gallery-id={entry.id}>
    <button type="button" className="gallery-open-preview" onClick={onView} aria-label={`View saved ${entry.kind}`}><LocalPreview entry={entry} /></button>
    <div className="gallery-card-copy"><div className="gallery-card-model"><span className={`provider-mark provider-${entry.provider}`} aria-hidden="true">{providers[entry.provider].mark}</span><span><strong>{entry.modelName}</strong><span>{providers[entry.provider].name} · {formatBytes(entry.bytes)}</span></span></div>
      <h2><button type="button" className="gallery-prompt-button" onClick={onView}>{entry.prompt}</button></h2>
      <div className={`gallery-saved-line is-${entry.saveState}`}>{entry.saveState === 'saved' ? <Check size={11} /> : entry.saveState === 'saving' ? <LoaderCircle size={11} className="spinning" /> : <TriangleAlert size={11} />}<span>{entry.saveState === 'saved' ? 'Saved on this device' : entry.saveState === 'saving' ? 'Saving full file…' : 'Not saved · temporary copy'}</span></div>
      <time className="gallery-card-date" dateTime={new Date(entry.createdAt).toISOString()}>{new Date(entry.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time>
      {entry.saveState === 'unsaved' && <div className="gallery-card-save-error"><p>{entry.saveError?.message}</p><button type="button" onClick={() => { void retrySave(entry.id); }}><RotateCcw size={12} />Retry local save</button></div>}
    </div>
    <div className="gallery-card-actions"><GalleryDownload entry={entry} /><button type="button" className="gallery-file-action gallery-delete-action" disabled={entry.saveState === 'saving'} onClick={onDelete} aria-label={entry.saveState === 'unsaved' ? 'Discard temporary result' : `Delete saved ${entry.kind}`}><Trash2 size={14} /><span>{entry.saveState === 'unsaved' ? 'Discard' : 'Delete'}</span></button></div>
  </article>;
}
