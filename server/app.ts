import express, { type ErrorRequestHandler } from 'express';
import { resolve } from 'node:path';
import { createApiRouter, type ApiOptions } from './routes.js';
import { apiOriginGuard, productionCsp } from './security.js';

export function createApp(options: ApiOptions & { clientDirectory?: string; appOrigin?: string } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });

  const smallJson = express.json({ limit: '16kb' });
  const videoJson = express.json({ limit: '1450kb' });
  app.use('/api', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    response.setHeader('Surrogate-Control', 'no-store');
    // No CORS middleware: the browser uses the same-origin /api proxy.
    next();
  }, apiOriginGuard(options.appOrigin), (request, response, next) => {
    // Only video submission accepts an inline starting image. Checks, outputs, images, and tests stay at 16 KiB.
    const parser = request.method === 'POST' && /^\/generate\/video\/?$/.test(request.path)
      ? videoJson : smallJson;
    parser(request, response, next);
  }, createApiRouter(options));

  if (options.clientDirectory) {
    // Production-only CSP: Vite's development HMR intentionally does not use this server for HTML.
    app.use((_request, response, next) => {
      response.setHeader('Content-Security-Policy', productionCsp);
      response.setHeader('X-Frame-Options', 'DENY');
      next();
    });
    const clientDirectory = resolve(options.clientDirectory);
    app.use(express.static(clientDirectory, {
      dotfiles: 'deny',
      setHeaders(response, path) { if (path.endsWith('/index.html')) response.setHeader('Cache-Control', 'no-store'); },
    }));
    app.get(/.*/, (_request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      response.sendFile(resolve(clientDirectory, 'index.html'));
    });
  }

  // Do not log request objects, prompts, headers, or credentials.
  const handleError: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
    const type = error && typeof error === 'object' && 'type' in error ? error.type : undefined;
    if (type === 'entity.too.large') {
      response.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'Request body is too large.' } });
      return;
    }
    if (type === 'entity.parse.failed') {
      response.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } });
      return;
    }
    response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected proxy error occurred.' } });
  };
  app.use(handleError);

  return app;
}
