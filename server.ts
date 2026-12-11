import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  buildRobotsTxt,
  buildSitemapXml,
  CANONICAL_SITE_ORIGIN,
  getRouteSeoMeta,
  normalizePathname
} from './src/data/seoMeta.ts';
import { injectRouteSeo } from './src/data/seoHtml.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

const HOST_HEADER_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/i;

function parseConfiguredOrigin(): string | null {
  const candidates = [process.env.SITE_URL, process.env.CANONICAL_URL];

  for (const raw of candidates) {
    if (raw?.trim().toLowerCase() === 'auto') return null;
    const trimmed = raw?.trim();
    if (!trimmed || trimmed === 'MY_APP_URL') continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid env value and try next candidate
    }
  }
  return CANONICAL_SITE_ORIGIN;
}

function isSafeHost(rawHost: string): boolean {
  if (!rawHost || rawHost.length > 253 || rawHost.includes('..')) {
    return false;
  }
  if (!HOST_HEADER_PATTERN.test(rawHost)) {
    return false;
  }
  const allowListRaw = process.env.ALLOWED_HOSTS?.trim();
  if (allowListRaw) {
    const allowed = allowListRaw
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    const hostnameOnly = rawHost.split(':')[0].toLowerCase();
    return allowed.includes(rawHost.toLowerCase()) || allowed.includes(hostnameOnly);
  }
  return true;
}

function resolveCanonicalOrigin(req: express.Request): string {
  const configuredOrigin = parseConfiguredOrigin();
  if (configuredOrigin) {
    return configuredOrigin;
  }

  const forwardedProto = req.headers['x-forwarded-proto'];
  const protoToken = Array.isArray(forwardedProto)
    ? forwardedProto[0]
    : (forwardedProto || req.protocol || 'http').split(',')[0].trim().toLowerCase();
  const safeProto = protoToken === 'https' || protoToken === 'http' ? protoToken : 'http';

  const forwardedHost = req.headers['x-forwarded-host'];
  const rawForwardedHost = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost?.split(',')[0].trim();
  const rawHost = req.get('host')?.trim() || '';

  const candidateHost = rawForwardedHost || rawHost;
  if (isSafeHost(candidateHost)) {
    return `${safeProto}://${candidateHost}`;
  }

  return `http://localhost:${PORT}`;
}

function resolveTrustProxySetting(): string | number {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw) return 1;
  if (raw === 'true') return 1;
  const parsed = Number(raw);
  if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
  return raw;
}

function shouldRedirectTrailingSlash(req: express.Request): string | null {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  if (req.path === '/' || req.path.endsWith('/')) return null;
  const baseName = path.posix.basename(req.path);
  if (baseName.includes('.')) return null;
  if (req.path.startsWith('/@') || req.path.startsWith('/src/') || req.path.startsWith('/node_modules/')) {
    return null;
  }

  const normalized = normalizePathname(req.path);
  const meta = getRouteSeoMeta(normalized);
  if (meta.is404) return null;

  const queryIndex = req.originalUrl.indexOf('?');
  const search = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  return `${normalized}${search}`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', resolveTrustProxySetting());
  app.disable('x-powered-by');

  app.get('/robots.txt', (req, res, next) => {
    if (req.path !== '/robots.txt') return next();
    const origin = resolveCanonicalOrigin(req);
    res
      .status(200)
      .set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      })
      .send(buildRobotsTxt(origin));
  });

  app.get('/sitemap.xml', (req, res, next) => {
    if (req.path !== '/sitemap.xml') return next();
    const origin = resolveCanonicalOrigin(req);
    res
      .status(200)
      .set({
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      })
      .send(buildSitemapXml(origin));
  });

  app.use((req, res, next) => {
    const redirectTarget = shouldRedirectTrailingSlash(req);
    if (redirectTarget) {
      return res.redirect(301, redirectTarget);
    }
    return next();
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom'
    });

    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      const url = req.originalUrl;
      if (url.includes('.') && !url.endsWith('.html')) {
        return next();
      }
      try {
        const templatePath = path.resolve(__dirname, 'index.html');
        const rawTemplate = fs.readFileSync(templatePath, 'utf-8');
        const transformed = await vite.transformIndexHtml(url, rawTemplate);
        let appHtml = '';
        try {
          const ssrMod = await vite.ssrLoadModule('/src/entry-server.tsx');
          appHtml = ssrMod.render(req.path);
        } catch (ssrErr) {
          vite.ssrFixStacktrace(ssrErr as Error);
        }
        const origin = resolveCanonicalOrigin(req);
        const { html, status } = injectRouteSeo(transformed, req.path, origin, appHtml);
        res.status(status).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const serverTemplatePath = path.resolve(distDir, 'server', 'template.html');
    const templatePath = fs.existsSync(serverTemplatePath)
      ? serverTemplatePath
      : path.resolve(distDir, 'index.html');
    const prodTemplate = fs.readFileSync(templatePath, 'utf-8');
    const ssrBundlePath = path.resolve(distDir, 'server', 'entry-server.js');
    let renderSsr: ((urlPath: string) => string) | null = null;
    if (fs.existsSync(ssrBundlePath)) {
      const ssrMod = await import(pathToFileURL(ssrBundlePath).href);
      renderSsr = ssrMod.render;
    }

    app.use(express.static(distDir, { index: false, redirect: false }));

    app.get('*', (req, res) => {
      const origin = resolveCanonicalOrigin(req);
      const appHtml = renderSsr ? renderSsr(req.path) : '';
      const { html, status } = injectRouteSeo(prodTemplate, req.path, origin, appHtml);
      res.status(status).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(html);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`릴게임매거진 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
