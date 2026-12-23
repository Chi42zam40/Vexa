import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Grid2X2, HardDrive, Image as ImageIcon, Layers2, LoaderCircle, RefreshCw, ShieldCheck, Trash2, TriangleAlert, Video } from 'lucide-react';
import { Dialog } from '../components/Dialog';
import { GalleryCard } from '../components/GalleryCard';
import { GalleryViewer } from '../components/GalleryViewer';
import { PageIntro } from '../components/PageIntro';
import { useGallery } from '../context/GalleryContext';
import { useStudio } from '../context/StudioContext';
import { formatBytes, galleryError } from '../lib/gallery-store';

type Filter = 'all' | 'image' | 'video';
const filters = [{ id: 'all', label: 'All creations', icon: Grid2X2 }, { id: 'image', label: 'Images', icon: ImageIcon }, { id: 'video', label: 'Videos', icon: Video }] as const;
const PAGE_SIZE = 24;
export function GalleryPage() {
  const { entries, loading, refreshing, error, unreadable, refresh, remove } = useGallery();
  const { notify } = useStudio();
  const [filter, setFilter] = useState<Filter>('all'), [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [viewId, setViewId] = useState<string | null>(null), [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false), [deleteError, setDeleteError] = useState('');
  const locked = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const filtered = entries.filter((entry) => filter === 'all' || entry.kind === filter);
  const saved = entries.filter((entry) => entry.saveState === 'saved');
  const temporary = entries.length - saved.length, unsaved = entries.filter((entry) => entry.saveState === 'unsaved').length;
  const viewed = entries.find((entry) => entry.id === viewId), deletingEntry = entries.find((entry) => entry.id === deleteId);
  function askDelete(id: string) { setViewId(null); setDeleteError(''); setDeleteId(id); }
  async function confirmDelete() {
    if (locked.current || !deletingEntry) return;
    const entry = deletingEntry; locked.current = true; setDeleting(true); setDeleteError('');
    try { await remove(entry.id); if (alive.current) { setDeleteId(null); notify(entry.saveState === 'unsaved' ? 'Temporary copy discarded. No provider job was canceled.' : 'Result deleted from this device’s Gallery. Other results and API keys are unchanged.'); } }
    catch (failure) { if (alive.current) setDeleteError(galleryError(failure, 'DELETE_FAILED').message); }
    finally { locked.current = false; if (alive.current) setDeleting(false); }
  }
  return <>
    <PageIntro eyebrow="YOUR COLLECTION" title="Good ideas deserve a home." description="Your images. Your stories. Saved right here, on your device." />
    <div className="gallery-device-summary"><div><span className="gallery-device-icon"><HardDrive size={22} strokeWidth={1.6} /></span><span><strong>{saved.length} saved {saved.length === 1 ? 'creation' : 'creations'} <span>· {formatBytes(saved.reduce((total, item) => total + item.bytes + item.previewBytes, 0))}</span></strong><p>Full files, not expiring links.{temporary ? ` ${temporary} temporary ${temporary === 1 ? 'copy is' : 'copies are'} not yet saved.` : ' No API key needed to revisit them.'}</p></span></div><button type="button" className="button button-secondary gallery-refresh" disabled={refreshing} onClick={() => { void refresh(); }}><RefreshCw size={14} className={refreshing ? 'spinning' : ''} />Refresh Gallery</button></div>
    {(error || unreadable > 0) && <div className="gallery-storage-warning" role="alert"><TriangleAlert size={19} /><div><strong>{error ? 'Could not open all device-saved results' : 'Some saved details could not be read'}</strong><p>{error?.message ?? `${unreadable} unreadable ${unreadable === 1 ? 'entry was' : 'entries were'} left untouched. Other results are still available. No data was overwritten.`}</p><button type="button" onClick={() => { void refresh(); }}>Retry loading Gallery</button></div></div>}
    {unsaved > 0 && <div className="gallery-storage-warning" role="alert"><TriangleAlert size={19} /><div><strong>{unsaved} {unsaved === 1 ? 'result is' : 'results are'} not saved yet</strong><p>The temporary files below are available to download or retry saving. They will be lost if you refresh or close this app. Retrying a local save never generates or charges again.</p></div></div>}
    <section className="studio-card gallery-card" aria-label="Device Gallery">
      <div className="gallery-toolbar"><div className="gallery-filters" role="group" aria-label="Filter creations">{filters.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => { setFilter(id); setVisibleCount(PAGE_SIZE); }} aria-pressed={filter === id}><Icon size={15} /><span>{label}</span><span className="filter-count">{id === 'all' ? entries.length : entries.filter((entry) => entry.kind === id).length}</span></button>)}</div><span className="gallery-total">Newest first</span></div>
      {loading && entries.length === 0 ? <div className="gallery-loading" role="status"><LoaderCircle size={25} className="spinning" /><p>Opening this device’s collection…</p></div> : filtered.length ? <><div className="gallery-results-grid">{filtered.slice(0, visibleCount).map((entry) => <GalleryCard key={entry.id} entry={entry} onView={() => setViewId(entry.id)} onDelete={() => askDelete(entry.id)} />)}</div>{filtered.length > visibleCount && <div className="gallery-load-more"><p>Showing {Math.min(visibleCount, filtered.length)} of {filtered.length} creations</p><button type="button" className="button button-secondary" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>Show more results</button></div>}</> : !error && <div className="gallery-empty"><div className="empty-illustration" aria-hidden="true"><span className="empty-card-back" /><span className="empty-card-front"><Layers2 size={35} strokeWidth={1.2} /></span><span className="empty-sparkle">✳</span></div><span className="eyebrow empty-eyebrow">ALL THE POSSIBILITY. NONE OF THE CLUTTER.</span><h2>{filter === 'all' ? 'A blank canvas, for now.' : filter === 'image' ? 'Your next great image belongs here.' : 'Your first story is still unwritten.'}</h2><p>Completed {filter === 'all' ? 'images and videos' : filter === 'image' ? 'images' : 'videos'} save here automatically, on this device.<br className="desktop-break" />Your next idea is a good place to start.</p><a className="button button-primary" href={filter === 'video' ? '#video' : '#image'}>{filter === 'video' ? <Video size={17} /> : <ImageIcon size={17} />}{filter === 'video' ? 'Explore the video studio' : 'Explore the image studio'}<ArrowRight size={17} /></a><p className="empty-storage-note">No provider-history import · no cloud uploads</p></div>}
    </section>
    <div className="gallery-privacy-note"><ShieldCheck size={19} /><div><strong>A collection on your device. Not an online account.</strong><p>Files and prompts stay in this browser’s local storage, separate from your encrypted API keys. They are not encrypted or synced between devices. Clearing site data, private browsing, or browser storage cleanup can remove them. Download important files as backups. Deleting here does not remove provider copies or files you downloaded elsewhere.</p></div></div>
    {viewed && <GalleryViewer key={viewed.id} entry={viewed} onClose={() => setViewId(null)} onDelete={() => askDelete(viewed.id)} />}
    <Dialog open={Boolean(deletingEntry)} onClose={() => { if (!deleting) setDeleteId(null); }} title={deletingEntry?.saveState === 'unsaved' ? 'Discard this temporary result?' : `Delete this ${deletingEntry?.kind ?? 'result'} from your device?`}>
      {deletingEntry && <><p className="help-intro">{deletingEntry.saveState === 'unsaved' ? 'This file has not been saved to Gallery. Discarding removes its temporary in-app copy. Download it first if you want to keep it.' : 'This permanently removes this result’s saved file, preview, and details from this browser. Your other creations and API keys are unchanged. Provider copies and downloads elsewhere are not deleted.'}</p><p className="gallery-delete-prompt">{deletingEntry.prompt}</p>{deleteError && <p className="gallery-action-error" role="alert">{deleteError}</p>}<div className="gallery-delete-confirm"><button type="button" className="button button-secondary" disabled={deleting} onClick={() => setDeleteId(null)}>Keep result</button><button type="button" className="button button-danger" disabled={deleting || deletingEntry.saveState === 'saving'} onClick={() => { void confirmDelete(); }}>{deleting ? <LoaderCircle size={16} className="spinning" /> : <Trash2 size={16} />}{deletingEntry.saveState === 'unsaved' ? 'Discard temporary copy' : 'Delete saved result'}</button></div></>}
    </Dialog>
  </>;
}
