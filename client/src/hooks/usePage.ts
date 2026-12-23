import { useEffect, useState } from 'react';
import type { Page } from '../lib/providers';

const pages = new Set<Page>(['image', 'video', 'gallery', 'settings']);
function readPage(): Page {
  const hash = window.location.hash.slice(1) as Page;
  return pages.has(hash) ? hash : 'image';
}

export function usePage() {
  const [page, setPage] = useState<Page>(readPage);
  useEffect(() => {
    const onHashChange = () => setPage(readPage());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => {
    const name = page.charAt(0).toUpperCase() + page.slice(1);
    document.title = `${name} studio — Vexa`;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [page]);
  return page;
}
