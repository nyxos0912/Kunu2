import express, { type Express } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { attachGameSocketServer, type GameSocketRuntime } from './socketServer.ts';

export interface GameHttpServer {
  app: Express;
  httpServer: http.Server;
  socketRuntime: GameSocketRuntime;
  listen: (port: number, host?: string) => Promise<number>;
  close: () => Promise<void>;
}

export interface CreateGameServerOptions {
  serveStaticDir?: string;
  reconnectGraceMs?: number;
  corsOrigin?: string;
  tickMs?: number;
  snapshotMs?: number;
}

export function createGameServer(options: CreateGameServerOptions = {}): GameHttpServer {
  const app = express();
  app.disable('x-powered-by');

  // Lightweight security headers that remain iframe-friendly for preview environments.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const httpServer = http.createServer(app);
  const socketRuntime = attachGameSocketServer(httpServer, {
    reconnectGraceMs: options.reconnectGraceMs,
    corsOrigin: options.corsOrigin,
    tickMs: options.tickMs,
    snapshotMs: options.snapshotMs,
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      rooms: socketRuntime.roomManager.getRoomCount(),
      timestamp: Date.now(),
    });
  });

  if (options.serveStaticDir && fs.existsSync(options.serveStaticDir)) {
    const resolvedStaticDir = path.resolve(options.serveStaticDir);
    app.use(express.static(resolvedStaticDir));
    app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
      res.sendFile(path.join(resolvedStaticDir, 'index.html'));
    });
  }

  const listen = async (port: number, host = '0.0.0.0'): Promise<number> => {
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        httpServer.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.off('error', onError);
        resolve();
      };
      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(port, host);
    });
    const addr = httpServer.address();
    if (addr && typeof addr !== 'string') {
      return addr.port;
    }
    return port;
  };

  const close = async (): Promise<void> => {
    await socketRuntime.stop();
    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
  };

  return { app, httpServer, socketRuntime, listen, close };
}
