import { ChevronLeft, Home } from 'lucide-react';

export interface Crumb {
  label: string;
  href?: string;
}

/** Shared breadcrumb shown above every platform view (home, clans, galaxy, tree, villages…). */
export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav className="pf-breadcrumb" aria-label="مسیر صفحه">
      <a href="#/" className="pf-crumb-home">
        <Home size={13} /> خانه
      </a>
      {items.map((it, i) => (
        <span key={i} className="pf-crumb-item">
          <ChevronLeft size={13} aria-hidden="true" />
          {it.href ? <a href={it.href}>{it.label}</a> : <b aria-current="page">{it.label}</b>}
        </span>
      ))}
    </nav>
  );
}
