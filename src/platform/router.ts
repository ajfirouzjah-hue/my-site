import { useEffect, useState } from 'react';

export function currentPath(): string {
  if (typeof window === 'undefined') return '/';
  const h = window.location.hash.replace(/^#/, '');
  return h && h.startsWith('/') ? h : '/';
}

export function navigate(to: string): void {
  const target = to.startsWith('/') ? to : `/${to}`;
  if (currentPath() === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  window.location.hash = target;
}

export function useRoute(): string {
  const [path, setPath] = useState<string>(() => currentPath());
  useEffect(() => {
    const onChange = () => {
      setPath(currentPath());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return path;
}

export interface ParsedRoute {
  segments: string[];
  name: 'home' | 'clans' | 'galaxy' | 'dispersion' | 'tribe' | 'clan' | 'page' | 'login' | 'admin' | 'explorer' | 'about' | 'tickets' | 'active-users' | 'user' | 'notfound';
  id?: string;
  slug?: string;
  tab?: string;
}

export function parseRoute(path: string): ParsedRoute {
  const clean = path.split('?')[0];
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) return { segments, name: 'home' };
  const [a, b, c] = segments;
  if (a === 'explorer') return { segments, name: 'explorer' };
  if (a === 'clans' && !b) return { segments, name: 'clans' };
  if (a === 'galaxy') return { segments, name: 'galaxy' };
  if (a === 'dispersion') return { segments, name: 'dispersion' };
  if (a === 'about') return { segments, name: 'about' };
  if (a === 'tickets') return { segments, name: 'tickets', id: b };
  if (a === 'active-users' && !b) return { segments, name: 'active-users' };
  if (a === 'active-users' && b) return { segments, name: 'user', id: b };
  if (a === 'tribe' && b) return { segments, name: 'tribe', id: b };
  if (a === 'clan' && b) return { segments, name: 'clan', id: b };
  if (a === 'pages' && b) return { segments, name: 'page', slug: decodeURIComponent(b) };
  if (a === 'login') return { segments, name: 'login' };
  if (a === 'admin') return { segments, name: 'admin', tab: b || 'dashboard' };
  return { segments, name: 'notfound' };
}
