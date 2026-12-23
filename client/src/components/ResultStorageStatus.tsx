import { Check, HardDrive, LoaderCircle, RotateCcw, TriangleAlert } from 'lucide-react';
import { useGallery } from '../context/GalleryContext';

export function ResultStorageStatus({ id }: { id: string | null }) {
  const { entries, retrySave } = useGallery();
  const entry = entries.find((item) => item.id === id);
  if (!entry) return <p className="result-save-status is-unsaved" role="status" aria-label="Gallery save status"><HardDrive size={14} /><span>{id ? 'No longer in Gallery. This studio preview is still downloadable.' : 'Not saved to Gallery. Download this result before leaving or refreshing.'}</span></p>;
  if (entry.saveState === 'saving') return <p className="result-save-status" role="status" aria-label="Gallery save status"><LoaderCircle size={14} className="spinning" /><span>Saving the full file on this device… You can already download it.</span></p>;
  if (entry.saveState === 'unsaved') return <div className="result-save-error" role="alert" aria-label="Gallery save failed"><TriangleAlert size={16} /><div><strong>Not saved to Gallery</strong><p>{entry.saveError?.message}</p><button type="button" onClick={() => { void retrySave(entry.id); }}><RotateCcw size={12} />Retry saving to Gallery</button></div></div>;
  return <p className="result-save-status is-saved" role="status" aria-label="Gallery save status"><Check size={14} /><span>Full file saved on this device. <a href="#gallery">Open Gallery</a></span></p>;
}
