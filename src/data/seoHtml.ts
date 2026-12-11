import {
  buildStructuredDataJson,
  getRouteSeoMeta,
  normalizePathname
} from './seoMeta.ts';
import { getGameBySlug } from './gamesData.ts';
import { GENERAL_FAQS } from './editorialData.ts';

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function injectRouteSeo(
  html: string,
  reqPath: string,
  origin: string,
  appHtml = ''
): { html: string; status: number } {
  const normalized = normalizePathname(reqPath);
  const meta = getRouteSeoMeta(normalized);
  const canonicalUrl = `${origin}${meta.canonicalPath}`;
  const fullImage = `${origin}${meta.ogImage}`;

  let faqs: { question: string; answer: string }[] | undefined;
  if (normalized === '/') {
    faqs = GENERAL_FAQS.slice(0, 7);
  } else if (normalized === '/faq/') {
    faqs = GENERAL_FAQS;
  } else if (normalized.startsWith('/games/') && normalized !== '/games/') {
    const slug = normalized.replace('/games/', '').replace(/\/$/, '');
    const game = getGameBySlug(slug);
    if (game) faqs = game.faqs;
  }

  const jsonLd = buildStructuredDataJson(meta, origin, faqs).replace(/</g, '\\u003c');
  const titleEscaped = escapeAttr(meta.title);
  const descEscaped = escapeAttr(meta.description);

  let updated = html;
  updated = updated.replace(/<title>[\s\S]*?<\/title>/, `<title>${titleEscaped}</title>`);
  updated = updated.replace(
    /<meta\s+name="description"[\s\S]*?\/>/,
    `<meta name="description" content="${descEscaped}" />`
  );
  updated = updated.replace(
    /<meta\s+name="robots"[\s\S]*?\/>/,
    `<meta name="robots" content="${meta.robots}" />`
  );
  updated = updated.replace(
    '<!-- SSR_CANONICAL -->',
    meta.is404 ? '' : `<link rel="canonical" href="${escapeAttr(canonicalUrl)}" />`
  );
  updated = updated.replace(
    '<!-- SSR_OG_URL -->',
    meta.is404 ? '' : `<meta property="og:url" content="${escapeAttr(canonicalUrl)}" />`
  );
  updated = updated.replace(
    /<meta\s+property="og:type"[\s\S]*?\/>/,
    `<meta property="og:type" content="${meta.ogType}" />`
  );
  updated = updated.replace(
    /<meta\s+property="og:title"[\s\S]*?\/>/,
    `<meta property="og:title" content="${titleEscaped}" />`
  );
  updated = updated.replace(
    /<meta\s+property="og:description"[\s\S]*?\/>/,
    `<meta property="og:description" content="${descEscaped}" />`
  );
  updated = updated.replace(
    /<meta\s+property="og:image"[\s\S]*?\/>/,
    `<meta property="og:image" content="${escapeAttr(fullImage)}" />`
  );
  updated = updated.replace(
    /<meta\s+name="twitter:title"[\s\S]*?\/>/,
    `<meta name="twitter:title" content="${titleEscaped}" />`
  );
  updated = updated.replace(
    /<meta\s+name="twitter:description"[\s\S]*?\/>/,
    `<meta name="twitter:description" content="${descEscaped}" />`
  );
  updated = updated.replace(
    /<meta\s+name="twitter:image"[\s\S]*?\/>/,
    `<meta name="twitter:image" content="${escapeAttr(fullImage)}" />`
  );
  updated = updated.replace(
    '<!-- SSR_JSON_LD -->',
    `<script type="application/ld+json" id="rz-jsonld">${jsonLd}</script>`
  );
  updated = updated.replace('<!-- SSR_APP_HTML -->', appHtml);

  return {
    html: updated,
    status: meta.is404 ? 404 : 200
  };
}
