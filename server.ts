import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import './server/db.ts';
import { apiRouter } from './server/routes/api.ts';

dotenv.config();

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', apiRouter);

  // Centralized API error boundary: prevent stack trace or SQL leakage
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const isJsonSyntaxError = err instanceof SyntaxError && status === 400;
    const message = isJsonSyntaxError
      ? 'Malformed JSON request body.'
      : status < 500 && err instanceof Error
        ? err.message
        : 'Internal server error.';
    if (status >= 500) {
      console.error('Unhandled API error:', err instanceof Error ? err.message : 'Unknown error');
    }
    res.status(status).json({ error: message });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ProjectFlow server running on http://0.0.0.0:${port}`);
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve('server.ts');
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start ProjectFlow server:', err);
    process.exit(1);
  });
}
