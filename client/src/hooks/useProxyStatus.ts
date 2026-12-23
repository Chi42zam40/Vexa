import { useEffect, useState } from 'react';

export function useProxyStatus() {
  const [status, setStatus] = useState<'checking' | 'ready' | 'offline'>('checking');

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    let active = true;

    fetch('/api/health', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Proxy unavailable');
        const body = await response.json() as { status?: string; mode?: string };
        if (active) setStatus(body.status === 'ok' && body.mode === 'studio' ? 'ready' : 'offline');
      })
      .catch(() => { if (active) setStatus('offline'); })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  return status;
}
