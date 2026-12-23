import type { RequestHandler } from 'express';

/** Public configuration only. Reject typos without ever echoing an environment value. */
export function parseAppOrigin(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined;
  try {
    const url = new URL(value);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
        || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    return url.origin;
  } catch { throw new Error('APP_ORIGIN must be one HTTPS origin, without credentials, a path, query, or fragment. HTTP is allowed only for local development.'); }
}

/** Browser-origin guard, not authentication. Non-browser callers still need their own provider credentials. */
export function apiOriginGuard(appOrigin?: string): RequestHandler {
  const expected = parseAppOrigin(appOrigin);
  return (request, response, next) => {
    const site = request.get('sec-fetch-site'), origin = request.get('origin');
    // A hostile sibling subdomain is same-site but NOT same-origin. Neither gets to drive this studio.
    if ((site && site !== 'same-origin' && site !== 'none') || (expected && origin !== undefined && origin !== expected)) {
      response.status(403).json({ error: { code: 'CROSS_SITE_REQUEST', message: 'Use the same-origin API.' } });
      return;
    }
    next();
  };
}

// Fetch, not native HTML form submission, is the only intended credential transport.
// Development HTML is served by Vite and remains embeddable in the Arena preview.
export const productionCsp = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
