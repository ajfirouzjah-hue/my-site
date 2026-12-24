import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  ChevronDown,
  Download,
  FileJson,
  FileText,
  Info,
  LayoutGrid,
  ListFilter,
  NotebookPen,
  Orbit,
  RotateCcw,
  Search,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';
import { useAppOptions, downloadText, readFileAsText } from '../lib/options';
import { toGedcom, parseGedcom } from '../lib/gedcom';
import {
  computeGenerations,
  formatJalali,
  lifeSpanShort,
  matchesQuery,
  maxGeneration,
  normalizePeople,
  toPersianDigits,
} from '../lib/genealogy';
import { Portrait } from './Portrait';

interface TopBarProps {
  notify: (message: string, kind?: 'info' | 'error') => void;
  /** platform clan mode: data comes from the API, editing happens in the admin panel */
  readOnly?: boolean;
  clan?: { name: string; village: string; region_label: string } | null;
  onBack?: () => void;
}

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64" width="38" height="38">
        <defs>
          <linearGradient id="bm-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f9dfae" />
            <stop offset="1" stopColor="#d99a4e" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="17" r="6.5" fill="url(#bm-gold)" />
        <circle cx="15" cy="43" r="5" fill="#5eead4" />
        <circle cx="32" cy="47" r="5" fill="#fb8fb4" />
        <circle cx="49" cy="43" r="5" fill="#b39bfa" />
        <path
          d="M32 23.5V35M32 35L15 38.5M32 35V42M32 35L49 38.5"
          stroke="#f3e7d3"
          strokeWidth="2.2"
          strokeLinecap="round"
          fill="none"
          opacity="0.9"
        />
      </svg>
    </span>
  );
}

export function TopBar({ notify, readOnly = false, clan = null, onBack }: TopBarProps) {
  const people = useFamilyStore((s) => s.people);
  const search = useFamilyStore((s) => s.search);
  const setSearch = useFamilyStore((s) => s.setSearch);
  const generationFilter = useFamilyStore((s) => s.generationFilter);
  const setGenerationFilter = useFamilyStore((s) => s.setGenerationFilter);
  const selectedId = useFamilyStore((s) => s.selectedId);
  const selectPerson = useFamilyStore((s) => s.selectPerson);
  const openEditor = useFamilyStore((s) => s.openEditor);
  const replacePeople = useFamilyStore((s) => s.replacePeople);
  const resetSample = useFamilyStore((s) => s.resetSample);
  const setInfoOpen = useFamilyStore((s) => s.setInfoOpen);
  const displayMode = useFamilyStore((s) => s.displayMode);
  const setDisplayMode = useFamilyStore((s) => s.setDisplayMode);
  const cameraPanelOpen = useFamilyStore((s) => s.cameraPanelOpen);
  const setCameraPanelOpen = useFamilyStore((s) => s.setCameraPanelOpen);
  const options = useAppOptions();

  const [searchFocus, setSearchFocus] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const generations = useMemo(() => computeGenerations(people), [people]);
  const maxGen = useMemo(() => maxGeneration(generations), [generations]);
  const counts = useMemo(() => {
    const c: number[] = Array.from({ length: maxGen + 1 }, () => 0);
    for (const p of people) c[generations[p.id] ?? 0] += 1;
    return c;
  }, [people, generations, maxGen]);

  const query = search.trim();
  const results = useMemo(() => {
    if (!query) return [];
    return people.filter(
      (p) => matchesQuery(p, query) && (generationFilter === 'all' || generations[p.id] === generationFilter),
    );
  }, [people, query, generationFilter, generations]);

  const filteredCount = useMemo(() => {
    if (!query && generationFilter === 'all') return people.length;
    return people.filter(
      (p) => matchesQuery(p, query) && (generationFilter === 'all' || generations[p.id] === generationFilter),
    ).length;
  }, [people, query, generationFilter, generations]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const jumpTo = (id: string) => {
    setSearch('');
    setGenerationFilter('all');
    selectPerson(id);
    setSearchFocus(false);
    (document.activeElement as HTMLElement | null)?.blur();
  };

  const exportJson = () => {
    downloadText(
      'nasab-family.json',
      JSON.stringify({ app: 'nasab', version: 1, exportedAt: new Date().toISOString(), people }, null, 2),
      'application/json;charset=utf-8',
    );
    notify('فایل JSON خانواده ذخیره شد.');
    setMenuOpen(false);
  };

  const exportGed = () => {
    downloadText('nasab-family.ged', toGedcom(people), 'text/plain;charset=utf-8');
    notify('فایل GEDCOM 5.5.1 ذخیره شد.');
    setMenuOpen(false);
  };

  const exportNotes = async () => {
    setMenuOpen(false);
    if (!options.onExportNotes) return;
    try {
      const n = await options.onExportNotes(people);
      notify(`${toPersianDigits(n)} یادداشت Obsidian ساخته شد.`);
    } catch (err) {
      notify(`خطا در ساخت یادداشت‌ها: ${(err as Error).message}`, 'error');
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      let people;
      if (file.name.toLowerCase().endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        const data = JSON.parse(text);
        people = normalizePeople(Array.isArray(data) ? data : data.people);
      } else {
        people = parseGedcom(text);
      }
      if (!people.length) throw new Error('هیچ فردی در فایل پیدا نشد');
      replacePeople(people);
      notify(`${toPersianDigits(people.length)} نفر از فایل «${file.name}» بارگذاری شد.`);
    } catch (err) {
      notify(`ورودی نامعتبر است: ${(err as Error).message}`, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-row">
        {clan && onBack && (
          <button type="button" className="btn glass sm back-btn" onClick={onBack} title="بازگشت به فهرست طوایف">
            <ArrowRight size={15} aria-hidden="true" />
            <span className="hide-sm">طوایف</span>
          </button>
        )}
        <div className="brand" aria-label="نَسَب — شجره‌نامه‌ی سه‌بعدی">
          <BrandMark />
          <div className="brand-text">
            <span className="brand-name">نَسَب</span>
            <span className="brand-sub">{clan ? `${clan.name} · ${clan.village} · ${clan.region_label}` : 'شجره‌نامه‌ی سه‌بعدی خانواده'}</span>
          </div>
        </div>

        <div className={`search-box ${searchFocus ? 'is-focus' : ''}`}>
          <Search size={17} aria-hidden="true" />
          <input
            id="nasab-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onFocus={() => setSearchFocus(true)}
            onBlur={() => setTimeout(() => setSearchFocus(false), 140)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length) jumpTo(results[0].id);
              if (e.key === 'Escape') {
                setSearch('');
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="جستجوی نام در خانواده…  ( / )"
            aria-label="جستجوی نام"
            autoComplete="off"
            spellCheck={false}
          />
          {search && (
            <button type="button" className="icon-btn ghost sm" onClick={() => setSearch('')} aria-label="پاک کردن جستجو">
              <X size={15} />
            </button>
          )}

          {query && searchFocus && (
            <div className="search-drop" role="listbox" aria-label="نتایج جستجو">
              <div className="search-drop-head">
                <span>{toPersianDigits(results.length)} نتیجه</span>
                <span className="muted">برای پرش، Enter بزنید</span>
              </div>
              {results.length === 0 && <div className="search-empty">نامی با «{query}» پیدا نشد.</div>}
              {results.slice(0, 8).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="search-item"
                  role="option"
                  aria-selected={selectedId === p.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => jumpTo(p.id)}
                >
                  <Portrait person={p} className="search-avatar" />
                  <span className="search-item-text">
                    <span className="search-item-name">{p.name}</span>
                    <span className="search-item-sub">
                      نسل {toPersianDigits((generations[p.id] ?? 0) + 1)} · {lifeSpanShort(p)} · {p.occupation || '—'}
                    </span>
                  </span>
                </button>
              ))}
              {results.length > 8 && (
                <div className="search-more">و {toPersianDigits(results.length - 8)} نفر دیگر…</div>
              )}
            </div>
          )}
        </div>

        <div className="top-actions">
          <div className="mode-toggle" role="group" aria-label="حالت نمایش">
            <button
              type="button"
              className={displayMode === 'cards' ? 'is-active' : ''}
              onClick={() => setDisplayMode('cards')}
              aria-pressed={displayMode === 'cards'}
              title="نمایش کارت‌های کامل افراد"
            >
              <LayoutGrid size={15} aria-hidden="true" />
              <span className="hide-sm">کارت‌ها</span>
            </button>
            <button
              type="button"
              className={displayMode === 'asteroids' ? 'is-active' : ''}
              onClick={() => setDisplayMode('asteroids')}
              aria-pressed={displayMode === 'asteroids'}
              title="حالت سیارک‌ها: فقط نام و نام خانوادگی؛ جزئیات با هاور"
            >
              <Orbit size={15} aria-hidden="true" />
              <span className="hide-sm">سیارک‌ها</span>
            </button>
          </div>
          <button
            type="button"
            className={`btn glass pf-camera-toggle ${cameraPanelOpen ? 'is-open' : ''}`}
            onClick={() => setCameraPanelOpen(!cameraPanelOpen)}
            aria-pressed={cameraPanelOpen}
            aria-controls="pf-camera-panel"
            title="تنظیم زاویه دوربین و میزان بزرگنمایی"
          >
            <Camera size={15} aria-hidden="true" />
            <span className="hide-sm">تنظیم دوربین</span>
          </button>
          {!readOnly && (
            <button type="button" className="btn primary" onClick={() => openEditor({ mode: 'new' })}>
              <UserPlus size={16} aria-hidden="true" />
              <span>افزودن فرد</span>
            </button>
          )}

          <div className="menu-wrap" ref={menuRef}>
            <button
              type="button"
              className={`btn glass ${menuOpen ? 'is-open' : ''}`}
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
            >
              <Download size={16} aria-hidden="true" />
              <span className="hide-sm">داده‌ها</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            {menuOpen && (
              <div className="menu" role="menu">
                <button type="button" role="menuitem" className="menu-item" onClick={exportJson}>
                  <FileJson size={15} /> خروجی JSON
                </button>
                <button type="button" role="menuitem" className="menu-item" onClick={exportGed}>
                  <FileText size={15} /> خروجی GEDCOM 5.5.1
                </button>
                {!readOnly && (
                  <button type="button" role="menuitem" className="menu-item" onClick={() => fileRef.current?.click()}>
                    <Upload size={15} /> ورودی JSON / GEDCOM
                  </button>
                )}
                {options.onExportNotes && (
                  <button type="button" role="menuitem" className="menu-item" onClick={exportNotes}>
                    <NotebookPen size={15} /> خروجی یادداشت‌های Obsidian
                  </button>
                )}
                {!readOnly && <div className="menu-sep" />}
                {!readOnly && (
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item danger"
                  onClick={() => {
                    setMenuOpen(false);
                    if (window.confirm('داده‌های فعلی با خانواده‌ی نمونه جایگزین شوند؟')) {
                      resetSample();
                      notify('خانواده‌ی نمونه بازنشانی شد.');
                    }
                  }}
                >
                  <RotateCcw size={15} /> بازنشانی به نمونه
                </button>
                )}
              </div>
            )}
          </div>

          <button type="button" className="btn glass icon-only" onClick={() => setInfoOpen(true)} aria-label="درباره و راهنما" title="درباره و راهنما">
            <Info size={17} />
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.ged,.gedcom,.txt,application/json,text/plain"
          className="visually-hidden"
          onChange={(e) => onFile(e.target.files?.[0])}
          tabIndex={-1}
        />
      </div>

      <div className="filter-row">
        <div className="chips" role="group" aria-label="فیلتر نسل">
          <span className="chips-label">
            <Users size={14} aria-hidden="true" /> نسل
          </span>
          <button
            type="button"
            className={`chip ${generationFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setGenerationFilter('all')}
          >
            همه
            <span className="chip-count">{toPersianDigits(people.length)}</span>
          </button>
          {counts.map((count, g) => (
            <button
              key={g}
              type="button"
              className={`chip ${generationFilter === g ? 'is-active' : ''}`}
              onClick={() => setGenerationFilter(generationFilter === g ? 'all' : g)}
            >
              نسل {toPersianDigits(g + 1)}
              <span className="chip-count">{toPersianDigits(count)}</span>
            </button>
          ))}
        </div>
        <div className="result-summary" aria-live="polite">
          {filteredCount === people.length ? (
            <span>
              {toPersianDigits(people.length)} نفر · {toPersianDigits(maxGen + 1)} نسل
            </span>
          ) : (
            <span className="is-filtered">
              نمایش {toPersianDigits(filteredCount)} از {toPersianDigits(people.length)} نفر
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

export function formatBirthHint(iso?: string | null): string {
  if (!iso) return '';
  return `${formatJalali(iso)}`;
}
