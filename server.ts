import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_CONFIG } from './shared/src/config.ts';
import { createGameServer } from './server/src/httpServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function start(): Promise<void> {
  const port = APP_CONFIG.serverPort;
  const host = APP_CONFIG.serverHost;
  const isProd = process.argv.includes('--prod');
  const distDir = path.resolve(__dirname, isProd ? '../dist' : 'dist');
  const altDistDir = path.resolve(process.cwd(), 'dist');
  const staticDir = fs.existsSync(distDir) ? distDir : altDistDir;

  const gameServer = createGameServer({
    serveStaticDir: isProd ? staticDir : undefined,
  });

  if (!isProd) {
    // Dynamically import Vite only in development so production server bundle stays lean.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // In Vite 8 middleware mode, /@vite/client can still attempt a WebSocket
    // connection to port 24678 even with hmr:false and ws:false. Serve a
    // local stub before vite.middlewares so CSS injection works with zero WS errors.
    const viteClientStub = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const hashIndex = url.indexOf('#');
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const sep = withoutHash.includes('?') ? '&' : '?';
  return withoutHash + sep + queryToInject + hash;
}
export class ErrorOverlay extends HTMLElement {}
`;

    gameServer.app.get('/@vite/client', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('application/javascript').send(viteClientStub);
    });

    const devMediaDir = path.resolve(__dirname, 'client/public/assets/media');
    if (fs.existsSync(devMediaDir)) {
      gameServer.app.use('/assets/media', express.static(devMediaDir, { fallthrough: true }));
    }

    gameServer.app.use(vite.middlewares);
  }

  const boundPort = await gameServer.listen(port, host);
  console.log(`Birthday Party Room server listening on http://${host}:${boundPort}`);

  const shutdown = async () => {
    await gameServer.close();
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
}

start().catch((err) => {
  console.error('Failed to start Birthday Party Room server:', err);
  process.exit(1);
});
