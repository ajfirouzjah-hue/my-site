import { createContext, useContext } from 'react';
import type { Person } from '../types';

export interface AppOptions {
  /** true when mounted inside the Obsidian plugin view */
  embedded?: boolean;
  /** Obsidian only: write one Markdown note per person into the vault */
  onExportNotes?: (people: Person[]) => Promise<number> | number;
  /** optional host callback for notifications */
  onNotify?: (message: string, kind?: 'info' | 'error') => void;
}

export const AppOptionsContext = createContext<AppOptions>({});

export interface LayoutMode {
  /** phone-sized container (< 720px) */
  compact: boolean;
  /** container width / height */
  aspect: number;
  width: number;
}

export const LayoutModeContext = createContext<LayoutMode>({ compact: false, aspect: 1.6, width: 1440 });

export function useLayoutMode(): LayoutMode {
  return useContext(LayoutModeContext);
}

export function useAppOptions(): AppOptions {
  return useContext(AppOptionsContext);
}

export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('خواندن فایل ناموفق بود'));
    reader.readAsText(file, 'utf-8');
  });
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('خواندن تصویر ناموفق بود'));
    reader.readAsDataURL(file);
  });
}
