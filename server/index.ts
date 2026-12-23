import { resolve } from 'node:path';
import { createApp } from './app.js';
import { parseAppOrigin } from './security.js';

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '0.0.0.0';
const serveClient = process.argv.includes('--serve-client');

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const app = createApp({ clientDirectory: serveClient ? resolve('dist/client') : undefined, appOrigin: parseAppOrigin(process.env.APP_ORIGIN) });
const server = app.listen(port, host, () => {
  console.info(`Vexa ${serveClient ? 'app' : 'proxy'} listening on ${host}:${port}`);
});

server.on('error', () => {
  console.error('Vexa could not start. Check the host and whether the port is already in use.');
  process.exitCode = 1;
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
