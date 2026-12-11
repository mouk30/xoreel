import { renderToString } from 'react-dom/server';
import App from './App';
import { normalizePathname } from './data/seoMeta';

export function render(urlPath: string): string {
  const normalized = normalizePathname(urlPath);
  return renderToString(<App initialPath={normalized} />);
}
