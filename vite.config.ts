import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, realpathSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Plugin } from 'vite';

const AUDIO_DEV_ID_RE = /^\/__audio\/([a-z0-9_-]{3,48}\.(?:ogg|m4a))(?:\?.*)?$/;

function serveLocalAudio(req: IncomingMessage, res: ServerResponse, next: () => void, rootDir: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const rawUrl = req.url ?? '';
  if (!rawUrl.startsWith('/__audio/')) return next();
  const match = AUDIO_DEV_ID_RE.exec(rawUrl);
  if (!match) {
    res.statusCode = 400;
    res.end('INVALID_AUDIO_ID');
    return;
  }
  const baseDir = process.env.AUDIO_LOCAL_DIR
    ? path.resolve(process.env.AUDIO_LOCAL_DIR)
    : path.join(rootDir, '.local-audio', 'dist', 'bgm');
  const filePath = path.join(baseDir, match[1]!);
  if (!existsSync(filePath)) {
    res.statusCode = 404;
    res.end('AUDIO_NOT_FOUND');
    return;
  }

  const stat = statSync(filePath);
  const total = stat.size;
  const contentType = match[1]!.endsWith('.ogg') ? 'audio/ogg' : 'audio/mp4';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');

  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!m || total <= 0) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }
    let start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2] || 0));
    let end = m[1] && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
    if (!m[1] && m[2]) {
      start = Math.max(0, total - Number(m[2]));
      end = total - 1;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || end < start) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${total}`);
      res.end();
      return;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(total));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

const localAudioDevMiddleware: Plugin = {
  name: 'tower-local-audio-dev',
  configureServer(server) {
    server.middlewares.use((req, res, next) => serveLocalAudio(req, res, next, server.config.root));
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => serveLocalAudio(req, res, next, server.config.root));
  },
};

const hostGuardIdentity: Plugin = {
  name: 'tower-host-guard-identity',
  configureServer(server) {
    const root = createHash('sha256').update(realpathSync(server.config.root)).digest('hex');
    const generation = randomUUID();
    server.middlewares.use((request, response, next) => {
      if (request.method !== 'GET' || request.url !== '/__tower_host_guard') return next();
      const peer = request.socket.remoteAddress;
      if (peer !== '127.0.0.1' && peer !== '::1' && peer !== '::ffff:127.0.0.1') return next();
      response.setHeader('Content-Type', 'application/json');
      response.setHeader('Cache-Control', 'no-store');
      response.end(JSON.stringify({ root, generation }));
    });
  },
};

const stampServiceWorker: Plugin = {
  name: 'tower-stamp-service-worker',
  apply: 'build',
  writeBundle({ dir }) {
    if (!dir) return;
    const swPath = path.join(dir, 'sw.js');
    if (!existsSync(swPath)) return;
    const hash = createHash('sha256');
    const hashFile = (file: string) => {
      const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
      hash.update(JSON.stringify([path.relative(dir, file), digest]));
    };
    const assetsDir = path.join(dir, 'assets');
    if (existsSync(assetsDir)) {
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir).sort()) {
          const full = path.join(dir, entry);
          if (statSync(full).isDirectory()) walk(full);
          else hashFile(full);
        }
      };
      walk(assetsDir);
    }
    const indexHtml = path.join(dir, 'index.html');
    if (existsSync(indexHtml)) hashFile(indexHtml);
    const stamp = hash.digest('hex').slice(0, 12);
    const swSource = readFileSync(swPath, 'utf8');
    writeFileSync(swPath, swSource.replace('__VOCA_SW_BUILD__', stamp), 'utf8');
    if (existsSync(indexHtml)) {
      const htmlSource = readFileSync(indexHtml, 'utf8');
      if (htmlSource.includes('__VOCA_BUILD_ID__')) {
        writeFileSync(indexHtml, htmlSource.replaceAll('__VOCA_BUILD_ID__', stamp), 'utf8');
      }
    }
  },
};

const FIRST_SCREEN_FONT_RE = /^assets\/(?:Paperlogy-7Bold|Paperlogy-8ExtraBold|SchoolSafeNadeuriB|SUIT-Variable)-[^/]+\.woff2$/;

const preloadFirstScreenFonts: Plugin = {
  name: 'tower-preload-first-screen-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_html, ctx) {
      const bundle = ctx.bundle;
      if (!bundle) return [];
      const base = ctx.server?.config.base ?? '/';
      const prefix = base.endsWith('/') ? base : `${base}/`;
      const fontPaths = Object.keys(bundle)
        .filter(fileName => FIRST_SCREEN_FONT_RE.test(fileName))
        .sort();
      return fontPaths.map(fileName => ({
        tag: 'link',
        attrs: {
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          href: `${prefix}${fileName}`,
          crossorigin: '',
        },
        injectTo: 'head' as const,
      }));
    },
  },
};

export default defineConfig({
  plugins: [react(), hostGuardIdentity, localAudioDevMiddleware, preloadFirstScreenFonts, stampServiceWorker],
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1600,
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'phaser', test: /node_modules[\\/]phaser/ }] },
      },
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/review/**/*.test.ts'],
    environment: 'node',
  },
});
