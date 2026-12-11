import { renderToString } from 'react-dom/server';
import App from './App';
import {
  ALL_INDEXABLE_PATHS,
  CANONICAL_SITE_ORIGIN,
  normalizePathname
} from './data/seoMeta';
import { injectRouteSeo } from './data/seoHtml';

export { ALL_INDEXABLE_PATHS, CANONICAL_SITE_ORIGIN };

export function render(urlPath: string): string {
  const normalized = normalizePathname(urlPath);
  return renderToString(<App initialPath={normalized} />);
}

export function renderFullHtml(
  template: string,
  reqPath: string,
  origin: string = CANONICAL_SITE_ORIGIN
): { html: string; status: number } {
  const appHtml = render(reqPath);
  return injectRouteSeo(template, reqPath, origin, appHtml);
}
