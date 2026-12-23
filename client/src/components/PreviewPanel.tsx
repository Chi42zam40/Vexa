import { useState } from 'react';
import { ArrowUpRight, Expand, Image as ImageIcon, MoveUpRight, Sparkles, Video } from 'lucide-react';
import { inspirationPrompts, videoPrompts, type GenerationKind } from '../lib/providers';
import { Dialog } from './Dialog';

export function PreviewPanel({ kind, onUsePrompt }: { kind: GenerationKind; onUsePrompt: (prompt: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const isImage = kind === 'image';

  return (
    <section className={`studio-card preview-panel${!isImage ? ' video-preview-panel' : ''}`} aria-label={isImage ? 'Image inspiration preview' : 'Video storyboard preview'}>
      <div className="preview-heading"><h2>{isImage ? <ImageIcon size={17} /> : <Video size={18} />}The canvas</h2><span className="sample-badge"><span />{isImage ? 'Example image' : 'Storyboard only'}</span></div>
      <div className="preview-art">
        <img src="/images/chrome-dunes.webp" alt="An example artwork: a polished liquid-chrome loop floats above peach-colored desert dunes under a pastel blue sky." width={1400} height={1050} fetchPriority="high" />
        <div className="art-topline"><span className="art-tag">A LITTLE INSPIRATION</span><button type="button" className="expand-button" onClick={() => setExpanded(true)} aria-label="Expand example image"><Expand size={16} /></button></div>
        {!isImage && <div className="video-storyboard-overlay"><div className="storyboard-icon"><Video size={27} strokeWidth={1.4} /></div><strong>Every frame starts with an idea.</strong><span>Imagine this. In motion.</span></div>}
        <div className="art-bottomline"><span className="art-index">{isImage ? '01 / EXPLORATIONS' : 'STILL FRAME / NOT A VIDEO'}</span><span className="art-sparkle" aria-hidden="true"><Sparkles size={20} strokeWidth={1.2} /></span></div>
      </div>
      <div className="preview-caption">
        <div><span className="caption-eyebrow">{isImage ? 'THINK OUTSIDE THE ORDINARY' : 'A NEW DIMENSION FOR YOUR IDEAS'}</span><h3>{isImage ? 'A different point of view.' : 'Good ideas don’t stand still.'}<MoveUpRight size={22} strokeWidth={1.5} /></h3><p>{isImage ? 'A little surreal. A little unexpected. Entirely your kind of thing.' : 'Set a scene, find a mood, and see where your imagination takes you.'}</p></div>
        <button type="button" className="button button-secondary use-prompt-button" onClick={() => onUsePrompt(isImage ? inspirationPrompts[0] : videoPrompts[0])}><Sparkles size={15} />Use this prompt<ArrowUpRight size={15} /></button>
      </div>
      <p className="sample-footnote">{isImage ? 'Inspiration only. This example wasn’t generated in your session.' : 'Static storyboard example. No video has been rendered.'}</p>
      <Dialog open={expanded} onClose={() => setExpanded(false)} title="A different point of view" className="image-dialog">
        <img src="/images/chrome-dunes.webp" alt="Expanded example of a floating chrome sculpture above pastel desert dunes." width={1400} height={1050} />
        <p className="muted-small">A bundled AI-created example for inspiration, not a generated result from this app.</p>
      </Dialog>
    </section>
  );
}
