import { useEffect, useState } from 'react';
import { useGallery } from '../context/GalleryContext';
import { galleryError, GalleryStorageError } from '../lib/gallery-store';

/** Read local bytes only when needed; never retain an old item's URL or leak a URL on unmount. */
export function useGalleryAsset(id: string, preview = false, enabled = true, version = 0) {
  const { read } = useGallery();
  const [attempt, setAttempt] = useState(0);
  const key = `${id}:${preview}:${enabled}:${version}:${attempt}`;
  const [asset, setAsset] = useState<{ key: string; url: string | null; loading: boolean; error: GalleryStorageError | null }>({ key: '', url: null, loading: false, error: null });
  useEffect(() => {
    let active = true, url: string | null = null;
    if (!enabled) return;
    setAsset({ key, url: null, loading: true, error: null });
    void read(id, preview).then((blob) => {
      if (!active) return;
      if (!blob && !preview) throw new GalleryStorageError('UNREADABLE');
      url = blob ? URL.createObjectURL(blob) : null;
      setAsset({ key, url, loading: false, error: null });
    }).catch((failure: unknown) => { if (active) setAsset({ key, url: null, loading: false, error: galleryError(failure, 'UNREADABLE') }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [id, preview, enabled, key, read]);
  return { ...(asset.key === key ? asset : { url: null, loading: enabled, error: null }), retry: () => setAttempt((value) => value + 1) };
}
