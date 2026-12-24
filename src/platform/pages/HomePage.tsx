import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  DatabaseBackup,
  FileText,
  KeyRound,
  Orbit,
  Layers,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { navigate } from '../router';
import { ClanCard, type ClanCardData } from '../ClanCard';
import { Badge, fa, fmtDate, Spinner } from '../ui';

interface Meta {
  platform_name: string;
  asteroid_default: boolean;
  regions: { key: string; label: string; clans: number }[];
  stats: { clans: number; public_members: number; regions: number; villages?: number };
}
interface Announcement {
  id: number;
  title: string;
  body: string;
  priority: string;
  created_at: string;
  author_name?: string;
}
interface PageItem {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  updated_at: string;
}

const PRIORITY_LABEL: Record<string, string> = { normal: 'عادی', important: 'مهم', urgent: 'فوری' };

export function HomePage() {
  const { user } = useAuth();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [clans, setClans] = useState<ClanCardData[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ clans: any[]; members: any[] } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<Meta>('/api/meta', { auth: false }),
      api<{ items: ClanCardData[] }>('/api/clans?limit=8', { auth: false }),
      api<{ items: Announcement[] }>('/api/announcements', { auth: false }),
      api<{ items: PageItem[] }>('/api/pages', { auth: false }),
    ])
      .then(([m, c, a, p]) => {
        if (!alive) return;
        setMeta(m);
        setClans(c.items);
        setAnnouncements(a.items);
        setPages(p.items);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    const t = window.setTimeout(() => {
      api<{ clans: any[]; members: any[] }>(`/api/search?q=${encodeURIComponent(q)}`, { auth: false })
        .then((r) => setResults(r))
        .catch(() => setResults({ clans: [], members: [] }));
    }, 260);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const stats = useMemo(
    () => [
      { value: meta ? fa(meta.stats.clans) : '…', label: 'طایفه ثبت‌شده', icon: Layers },
      { value: meta ? fa(meta.stats.public_members) : '…', label: 'عضو در شجره‌نامه‌های عمومی', icon: Users },
      { value: meta ? fa(meta.stats.villages ?? 0) : '…', label: 'روستای ثبت‌شده', icon: MapPin },
      { value: '۵۰۰ هزار', label: 'ظرفیت معماری مخاطب', icon: BarChart3 },
    ],
    [meta],
  );

  const submitSearch = () => {
    const q = query.trim();
    if (!q) return;
    if (results?.clans?.length) navigate(`/clan/${results.clans[0].id}`);
    else navigate('/clans');
  };

  return (
    <div className="pf-home">
      <section className="pf-hero">
        <div className="pf-hero-content">
          <span className="pf-eyebrow">
            <Sparkles size={14} /> پلتفرم جامع شجره‌نامه‌ی طوایف و روستاهای بندپی بابل
          </span>
          <h1>
            ریشه‌های یک خطه،
            <br />
            در یک <span className="pf-gold">پلتفرم زنده</span>
          </h1>
          <p className="pf-lead">
            طوایف و روستاهای بندپی بابل را در یک سامانه‌ی امن، مقیاس‌پذیر و سه‌بعدی کاوش کنید؛ شجره‌نامه‌ها را ببینید،
            پیوندهای خانوادگی را کشف کنید و با حالت <b>سیارک‌ها</b> فقط نام‌ها را ببینید و جزئیات را با یک هاور بخوانید.
          </p>

          <div className="pf-hero-search" ref={searchRef}>
            <div className="pf-search-box">
              <Search size={18} aria-hidden="true" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitSearch();
                  if (e.key === 'Escape') setSearchOpen(false);
                }}
                placeholder="جستجوی طایفه، روستا یا نام فرد…"
                aria-label="جستجوی سراسری"
              />
              {query && (
                <button type="button" className="pf-btn gold sm" onClick={submitSearch}>
                  کاوش
                </button>
              )}
            </div>
            {searchOpen && query.trim() && (
              <div className="pf-search-drop">
                {!results ? (
                  <div className="pf-search-empty">در حال جستجو…</div>
                ) : results.clans.length + results.members.length === 0 ? (
                  <div className="pf-search-empty">نتیجه‌ای برای «{query}» پیدا نشد.</div>
                ) : (
                  <>
                    {results.clans.slice(0, 5).map((c) => (
                      <a key={`c-${c.id}`} className="pf-search-item" href={`#/clan/${c.id}`} onClick={() => setSearchOpen(false)}>
                        <span className="pf-search-ico">
                          <Layers size={15} />
                        </span>
                        <span>
                          <b>{c.name}</b>
                          <small>
                            {c.village} · {fa(c.member_count)} عضو
                          </small>
                        </span>
                      </a>
                    ))}
                    {results.members.slice(0, 6).map((m) => (
                      <a key={`m-${m.id}`} className="pf-search-item" href={`#/clan/${m.clan_id}`} onClick={() => setSearchOpen(false)}>
                        <span className="pf-search-ico alt">
                          <Users size={15} />
                        </span>
                        <span>
                          <b>{m.full_name}</b>
                          <small>
                            {m.clan_name} · نسل {fa(m.generation + 1)} {m.occupation ? `· ${m.occupation}` : ''}
                          </small>
                        </span>
                      </a>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="pf-hero-actions">
            <a className="pf-btn gold lg" href="#/galaxy">
              <Orbit size={17} /> ورود به کهکشان اصلی
            </a>
            <a className="pf-btn ghost lg" href="#/clans">
              <Layers size={17} /> فهرست ۱۲۰ طایفه
            </a>
            <a className="pf-btn ghost lg" href={user ? '#/admin' : '#/login'}>
              <ShieldCheck size={17} /> {user ? 'پنل مدیریت' : 'ورود مدیران'}
            </a>
          </div>

          <p className="pf-hero-rights">
            <span>تمامی حقوق برای امین جباری فیروزجاه محفوظ است</span>
            <span className="pf-hero-rights-sep" aria-hidden="true">·</span>
            <a href="https://AminJabbary.ir" target="_blank" rel="noopener noreferrer" dir="ltr">AminJabbary.ir</a>
          </p>

          <div className="pf-stats">
            {stats.map((s) => (
              <div key={s.label} className="pf-stat">
                <span className="pf-stat-ico">
                  <s.icon size={18} />
                </span>
                <div>
                  <b>{s.value}</b>
                  <small>{s.label}</small>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pf-hero-art" aria-hidden="true">
          <div className="pf-orbit pf-orbit-1" />
          <div className="pf-orbit pf-orbit-2" />
          <div className="pf-orbit pf-orbit-3" />
          <div className="pf-core" />
          <div className="pf-rock pf-rock-1" />
          <div className="pf-rock pf-rock-2" />
          <div className="pf-rock pf-rock-3" />
          <div className="pf-rock pf-rock-4" />
          <div className="pf-rock pf-rock-5" />
          <span className="pf-chip pf-chip-1">حاج محمود نَسَبی</span>
          <span className="pf-chip pf-chip-2">بی‌بی زهرا نَسَبی</span>
          <span className="pf-chip pf-chip-3">آرش نَسَبی</span>
          <span className="pf-chip pf-chip-4">رها نَسَبی</span>
          <span className="pf-chip pf-chip-5">هلیا کاویانی</span>
        </div>
      </section>

      {loading ? (
        <Spinner label="در حال دریافت اطلاعات پلتفرم…" />
      ) : (
        <>
          <section className="pf-section">
            <div className="pf-section-head">
              <div>
                <span className="pf-kicker">تازه‌ترین شجره‌نامه‌ها</span>
                <h2>طوایف منتخب</h2>
              </div>
              <a className="pf-link" href="#/clans">
                فهرست کامل ۱۲۰ طایفه <ArrowLeft size={15} />
              </a>
            </div>
            <div className="pf-clan-grid">
              {clans.map((c) => (
                <ClanCard key={c.id} clan={c} />
              ))}
            </div>
          </section>

          <section className="pf-section pf-features">
            <div className="pf-section-head">
              <div>
                <span className="pf-kicker">امنیت، مقیاس و تجربه</span>
                <h2>ساخته‌شده برای اعتماد خانواده‌ها</h2>
              </div>
            </div>
            <div className="pf-feature-grid">
              <div className="pf-feature">
                <span className="pf-feature-ico"><Lock size={19} /></span>
                <h3>رمزنگاری داده‌های حساس</h3>
                <p>شماره تماس و کد ملی با AES-256-GCM رمزنگاری می‌شوند؛ گذرواژه‌ها با scrypt هش می‌شوند و دسترسی به اطلاعات حساس فقط با مجوز ویژه است.</p>
              </div>
              <div className="pf-feature">
                <span className="pf-feature-ico"><KeyRound size={19} /></span>
                <h3>احراز هویت و نشست امن</h3>
                <p>توکن دسترسی کوتاه‌عمر، توکن بازآفرینی چرخشی در کوکی HttpOnly، قفل موقت پس از تلاش‌های ناموفق و ثبت کامل رویدادهای ورود.</p>
              </div>
              <div className="pf-feature">
                <span className="pf-feature-ico"><ShieldCheck size={19} /></span>
                <h3>نقش‌ها و کنترل دسترسی</h3>
                <p>پنج نقش (مدیر کل، مدیر طایفه، ویرایشگر، تأییدکننده، عضو) با دامنه‌ی دسترسی در سطح هر طایفه؛ مدیر طایفه فقط داده‌های طایفه‌ی خود را می‌بیند.</p>
              </div>
              <div className="pf-feature">
                <span className="pf-feature-ico"><Orbit size={19} /></span>
                <h3>حالت سیارک‌ها (بدون کارت)</h3>
                <p>در کاوشگر سه‌بعدی می‌توانید نمایش کارت‌ها را با سیارک‌ها عوض کنید؛ فقط نام و نام خانوادگی دیده می‌شود و جزئیات با نگه‌داشتن نشانگر روی نام ظاهر می‌شود.</p>
              </div>
              <div className="pf-feature">
                <span className="pf-feature-ico"><DatabaseBackup size={19} /></span>
                <h3>پشتیبان‌گیری و بازیابی</h3>
                <p>پشتیبان‌گیری لحظه‌ای از پایگاه داده با checksum SHA-256، امکان دانلود و بررسی سلامت؛ در استقرار تولیدی، پشتیبان‌گیری زمان‌بندی‌شده و رمزنگاری‌شده.</p>
              </div>
              <div className="pf-feature">
                <span className="pf-feature-ico"><BarChart3 size={19} /></span>
                <h3>گزارش‌گیری و اطلاع‌رسانی</h3>
                <p>داشبورد مدیریتی با آمار منطقه‌ای و نسلی، خروجی CSV، ارسال اطلاعیه به همه/طایفه/نقش/کاربر و لاگ ممیزی کامل اقدامات.</p>
              </div>
            </div>
          </section>

          <section className="pf-section pf-two-col">
            <div className="pf-panel" id="announcements">
              <div className="pf-section-head compact">
                <div>
                  <span className="pf-kicker"><Bell size={13} /> اطلاع‌رسانی</span>
                  <h2>آخرین اطلاعیه‌ها</h2>
                </div>
              </div>
              <div className="pf-announce-list">
                {announcements.length === 0 && <div className="pf-empty">اطلاعیه‌ای ثبت نشده است.</div>}
                {announcements.map((a) => (
                  <article key={a.id} className={`pf-announce is-${a.priority}`}>
                    <div className="pf-announce-head">
                      <h3>{a.title}</h3>
                      <Badge tone={a.priority === 'urgent' ? 'red' : a.priority === 'important' ? 'gold' : 'neutral'}>{PRIORITY_LABEL[a.priority] || a.priority}</Badge>
                    </div>
                    <p>{a.body}</p>
                    <span className="pf-announce-meta">
                      {fmtDate(a.created_at)} {a.author_name ? `· ${a.author_name}` : ''}
                    </span>
                  </article>
                ))}
              </div>
            </div>

            <div className="pf-panel">
              <div className="pf-section-head compact">
                <div>
                  <span className="pf-kicker"><FileText size={13} /> محتوای پلتفرم</span>
                  <h2>صفحه‌های معرفی</h2>
                </div>
              </div>
              <div className="pf-page-list">
                {pages.map((p) => (
                  <a key={p.id} className="pf-page-item" href={`#/pages/${p.slug}`}>
                    <span className="pf-page-ico">
                      <FileText size={16} />
                    </span>
                    <span>
                      <b>{p.title}</b>
                      <small>{p.excerpt || 'مشاهده‌ی صفحه'}</small>
                    </span>
                    <ArrowLeft size={15} />
                  </a>
                ))}
              </div>
              <div className="pf-cta-mini">
                <div>
                  <b>مدیر طایفه هستید؟</b>
                  <span>وارد پنل شوید و اعضای طایفه‌ی خود را ثبت و تأیید کنید.</span>
                </div>
                <a className="pf-btn gold sm" href={user ? '#/admin' : '#/login'}>
                  ورود به پنل
                </a>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
