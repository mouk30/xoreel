import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.resolve(rootDir, 'dist');
const serverDir = path.resolve(distDir, 'server');
const ssrBundlePath = path.resolve(serverDir, 'entry-server.js');
const distIndexPath = path.resolve(distDir, 'index.html');
const templateBackupPath = path.resolve(serverDir, 'template.html');

async function prerender() {
  if (!fs.existsSync(distIndexPath) || !fs.existsSync(ssrBundlePath)) {
    throw new Error('Client or SSR build output is missing in dist/.');
  }

  let template = fs.readFileSync(distIndexPath, 'utf-8');
  if (template.includes('<!-- SSR_APP_HTML -->')) {
    fs.mkdirSync(serverDir, { recursive: true });
    fs.writeFileSync(templateBackupPath, template, 'utf-8');
  } else if (fs.existsSync(templateBackupPath)) {
    template = fs.readFileSync(templateBackupPath, 'utf-8');
  }

  const ssrMod = await import(pathToFileURL(ssrBundlePath).href);
  const { renderFullHtml, ALL_INDEXABLE_PATHS, CANONICAL_SITE_ORIGIN } = ssrMod;

  const origin = (
    process.env.SITE_URL?.trim() &&
    process.env.SITE_URL.trim().toLowerCase() !== 'auto' &&
    process.env.SITE_URL.trim() !== 'MY_APP_URL'
      ? process.env.SITE_URL.trim()
      : CANONICAL_SITE_ORIGIN
  ).replace(/\/$/, '');

  const staticRoutes = [
    ...ALL_INDEXABLE_PATHS,
    '/privacy/',
    '/terms/',
    '/disclaimer/'
  ];

  for (const routePath of staticRoutes) {
    const { html, status } = renderFullHtml(template, routePath, origin);
    if (status !== 200) {
      throw new Error(`Expected HTTP 200 for ${routePath}, got ${status}`);
    }
    const relativeDir = routePath.replace(/^\/+/, '');
    const outPath = relativeDir
      ? path.resolve(distDir, relativeDir, 'index.html')
      : distIndexPath;
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf-8');
  }

  const notFound = renderFullHtml(template, '/404-not-found/', origin);
  fs.writeFileSync(path.resolve(distDir, '404.html'), notFound.html, 'utf-8');

  console.log(
    `Prerendered ${staticRoutes.length} routes + 404.html into dist/ for ${origin}`
  );
}

prerender().catch((err) => {
  console.error('Prerender failed:', err);
  process.exit(1);
});
