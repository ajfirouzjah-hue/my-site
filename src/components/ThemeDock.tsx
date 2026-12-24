import { useEffect, useMemo, useRef } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Flower2,
  GitBranch,
  Orbit,
  RotateCw,
  Sparkles,
  TreePine,
} from 'lucide-react';
import type { ComponentType, CSSProperties } from 'react';
import { useFamilyStore } from '../store/useFamilyStore';
import { THEMES } from '../lib/themes';
import { computeGenerations } from '../lib/genealogy';
import { computeLayout } from '../lib/layouts';
import { toPersianDigits } from '../lib/genealogy';
import { HelpHint } from './HelpHint';

const ICONS: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  tree: TreePine,
  branch: GitBranch,
  orbit: Orbit,
  sparkles: Sparkles,
  clock: Clock3,
  city: Building2,
  trees: Flower2,
  carousel: RotateCw,
};

export function ThemeDock() {
  const theme = useFamilyStore((s) => s.theme);
  const setTheme = useFamilyStore((s) => s.setTheme);
  const people = useFamilyStore((s) => s.people);
  const selectedId = useFamilyStore((s) => s.selectedId);
  const selectPerson = useFamilyStore((s) => s.selectPerson);
  const helpDismissed = useFamilyStore((s) => s.helpDismissed);

  const visibleThemes = useMemo(() => THEMES.filter((t) => t.enabled !== false), []);
  const active = visibleThemes.find((t) => t.id === theme) ?? visibleThemes[0];
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // keep the active theme visible in the horizontally scrollable mobile dock
  useEffect(() => {
    const el = btnRefs.current[theme];
    if (!el) return;
    const t = window.setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [theme]);

  const carouselOrder = useMemo(() => {
    if (theme !== 'carousel') return [] as string[];
    const gens = computeGenerations(people);
    return computeLayout(people, gens, 'carousel').meta.carousel?.order ?? [];
  }, [people, theme]);

  const step = (dir: 1 | -1) => {
    if (!carouselOrder.length) return;
    const idx = selectedId ? carouselOrder.indexOf(selectedId) : -1;
    const next = (((idx + dir) % carouselOrder.length) + carouselOrder.length) % carouselOrder.length;
    selectPerson(carouselOrder[next]);
  };

  return (
    <>
      {theme === 'carousel' && carouselOrder.length > 0 && (
        <>
          <button type="button" className="carousel-arrow is-prev" onClick={() => step(-1)} aria-label="کارت قبلی">
            <ChevronRight size={26} />
          </button>
          <button type="button" className="carousel-arrow is-next" onClick={() => step(1)} aria-label="کارت بعدی">
            <ChevronLeft size={26} />
          </button>
        </>
      )}

      <div className="dock-wrap">
        {!helpDismissed && !selectedId ? (
          <HelpHint />
        ) : (
          <div className="theme-caption" aria-live="polite">
            <span className="theme-caption-title">{active.label}</span>
            <span className="theme-caption-desc">{active.description}</span>
            {theme === 'carousel' && (
              <span className="theme-caption-hint">
                {selectedId
                  ? `${toPersianDigits(Math.max(0, carouselOrder.indexOf(selectedId)) + 1)} از ${toPersianDigits(carouselOrder.length)}`
                  : 'در حال چرخش — روی هر کارت بزنید'}
              </span>
            )}
          </div>
        )}
        <nav className="theme-dock" aria-label="انتخاب نمای نمایش">
          {visibleThemes.map((t) => {
            const Icon = ICONS[t.icon] ?? Sparkles;
            const isActive = t.id === theme;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  btnRefs.current[t.id] = el;
                }}
                type="button"
                className={`theme-btn ${isActive ? 'is-active' : ''}`}
                onClick={() => setTheme(t.id)}
                aria-pressed={isActive}
                title={t.description}
                style={isActive ? ({ '--t-accent': t.accent, '--t-accent2': t.accent2 } as CSSProperties) : undefined}
              >
                <span className="theme-ico">
                  <Icon size={18} strokeWidth={1.9} />
                </span>
                <span className="theme-lbl">{t.short}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}
