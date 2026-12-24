import { createRoot, type Root } from 'react-dom/client';
import '@fontsource/vazirmatn/arabic-400.css';
import '@fontsource/vazirmatn/arabic-500.css';
import '@fontsource/vazirmatn/arabic-700.css';
import '@fontsource/vazirmatn/arabic-800.css';
import '@fontsource/vazirmatn/latin-500.css';
import '@fontsource/vazirmatn/latin-800.css';
import './styles/index.css';
import { App } from './App';
import type { AppOptions } from './lib/options';

export type { AppOptions } from './lib/options';
export type { Person, ThemeId } from './types';

let root: Root | null = null;
let hostEl: HTMLElement | null = null;

/**
 * Mount the full Nasab experience inside any DOM container (used by the
 * Obsidian plugin). Returns an unmount function.
 */
export function mountNasab(container: HTMLElement, options: AppOptions = {}): () => void {
  unmountNasab();
  const host = document.createElement('div');
  host.className = 'nasab-embed';
  host.dir = 'rtl';
  container.appendChild(host);
  hostEl = host;
  root = createRoot(host);
  root.render(<App {...options} embedded />);
  return unmountNasab;
}

export function unmountNasab(): void {
  if (root) {
    try {
      root.unmount();
    } catch {
      /* already unmounted */
    }
    root = null;
  }
  if (hostEl) {
    hostEl.remove();
    hostEl = null;
  }
}
