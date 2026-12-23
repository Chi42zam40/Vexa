import { useEffect, useState } from 'react';
import { Check, Download, Expand, Image as ImageIcon, LoaderCircle, Sparkles, Trash2 } from 'lucide-react';
import type { ImageResult } from '../hooks/useImageGeneration';
import { providers } from '../lib/providers';
import { Dialog } from './Dialog';
import { PreviewPanel } from './PreviewPanel';
import { ResultStorageStatus } from './ResultStorageStatus';

export function ImageCanvas({ result, busy, startedAt, onUsePrompt, onClear }: {
  result: ImageResult | null; busy: boolean; startedAt: number | null;
  onUsePrompt: (prompt: string) => void; onClear: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    setElapsed(0);
    if (!startedAt) return;
    const timer = window.setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  if (!result && !busy) return <PreviewPanel kind="image" onUsePrompt={onUsePrompt} />;

  return (
    <section className={`studio-card image-result-panel${busy ? ' is-generating' : ''}`} aria-label="Image canvas" aria-busy={busy}>
      <div className="preview-heading"><h2><ImageIcon size={17} />The canvas</h2><span className={`sample-badge${!busy ? ' image-ready-badge' : ''}`}>{busy ? <LoaderCircle size={12} className="spinning" /> : <Check size={12} />}{busy ? 'Creating' : 'Your image'}</span></div>
      <div className={`generated-art${!result ? ' empty-generated-art' : ''}`}>
        {result ? <img src={result.url} alt={`Generated image: ${result.prompt}`} width={result.width} height={result.height} /> : <div className="waiting-canvas-symbol" aria-hidden="true"><Sparkles size={40} strokeWidth={1} /></div>}
        {result && <button type="button" className="expand-button result-expand" onClick={() => setExpanded(true)} aria-label="Expand generated image"><Expand size={17} /></button>}
        {busy && <div className="image-progress" role="status" aria-label="Image generation progress"><LoaderCircle size={25} className="spinning" /><strong>Your idea is taking shape.</strong><p>{startedAt ? 'Waiting for your provider’s image…' : 'Opening your saved connection…'}</p><span>{elapsed > 0 ? `${elapsed}s elapsed · ` : ''}We’ll wait up to 2 minutes.</span>{result && <small>The image behind this message is your previous result.</small>}</div>}
      </div>
      {result ? <div className="image-result-details"><div className="image-result-meta"><span className={`provider-mark provider-${result.provider}`} aria-hidden="true">{providers[result.provider].mark}</span><div><h3>{result.model.name}</h3><p>{providers[result.provider].name} · {result.aspectRatio} · {result.width.toLocaleString()} × {result.height.toLocaleString()}</p></div><button type="button" className="icon-button" onClick={onClear} disabled={busy} aria-label="Clear generated image" title="Clear this canvas; saved Gallery files are kept"><Trash2 size={16} /></button></div><p className="result-prompt">{result.prompt}</p><a href={result.url} download={result.filename} className="button button-primary download-image"><Download size={17} />Download image</a><ResultStorageStatus id={result.galleryId} /><p className="image-result-storage-note">Download a backup of important files. Clearing this canvas does not delete a saved Gallery copy.</p></div> : <p className="pending-image-note">One request. Your own provider account. No app credits.</p>}
      <Dialog open={expanded && Boolean(result)} onClose={() => setExpanded(false)} title="Your generated image" className="image-dialog">
        {result && <><img src={result.url} alt={`Expanded generated image: ${result.prompt}`} width={result.width} height={result.height} /><a className="button button-primary" href={result.url} download={result.filename}><Download size={16} />Download full image</a></>}
      </Dialog>
    </section>
  );
}
