import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const rootEl = document.getElementById('root')!;
const hasSsrContent =
  rootEl.firstElementChild !== null &&
  rootEl.innerHTML.trim() !== '<!-- SSR_APP_HTML -->';

if (hasSsrContent) {
  hydrateRoot(rootEl, <App />);
} else {
  createRoot(rootEl).render(<App />);
}
