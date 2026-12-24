import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Lock, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { AuthProvider, useAuth } from './AuthContext';
import { api } from './api';
import { navigate, parseRoute } from './router';
import { BrandMark } from '../components/TopBar';
import { HomePage } from './pages/HomePage';
import { ClansPage } from './pages/ClansPage';
import { GalaxyPage } from './GalaxyPage';
import { DispersionPage } from './pages/DispersionPage';
import { TribePage } from './pages/TribePage';
import { AboutPage } from './pages/AboutPage';
import { ActiveUsersPage, UserProfilePage } from './pages/ActiveUsersPage';
import { TicketsPage } from './pages/TicketsPage';
import { LoginPage } from './pages/LoginPage';
import { PageView } from './pages/PageView';
import { ClanExplorerPage } from './pages/ClanExplorerPage';
import { AdminPage } from './admin/AdminPage';
import { Breadcrumb, type Crumb } from './Breadcrumb';

export function PlatformNav() {
  const { user, loading, logout } = useAuth();
  // v1.24 access standard: «درباره سازنده» is only visible to creator (سازنده) and super admin (مدیر کل)
  const isTop = Boolean(user?.is_top);
  // the management panel is for staff roles, security team and top levels — not plain members
  // (security team has privacy:read only, so the panel link follows the same permission instead of role names)
  const isStaff = Boolean(user && (user.is_top || user.is_super || user.is_security || user.permissions.includes('privacy:read') || user.roles.some((r) => r.key !== 'member')));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ui, setUi] = useState(() => { try { return JSON.parse(localStorage.getItem('nasab_ui') || '{}'); } catch { return {}; } });
  const applyUi = (next: any) => {
    setUi(next);
    try { localStorage.setItem('nasab_ui', JSON.stringify(next)); } catch { /* ignore */ }
    const root = document.documentElement;
    root.dataset.pfFont = next.font || 'vazir';
    root.dataset.pfSize = next.size || 'md';
    root.dataset.pfContrast = next.contrast || 'normal';
    root.style.setProperty('--pf-cols', String(next.cols || 0));
    root.style.setProperty('--pf-rows', next.rows || 'normal');
  };
  useEffect(() => { applyUi(ui); /* eslint-disable-next-line */ }, []);
  return (
    <header className="pf-nav">
      <a className="pf-nav-brand" href="#/">
        <BrandMark />
        <span className="pf-nav-brand-text">
          <b>نَسَب بندپی</b>
          <small>طوایف و روستاهای بندپی بابل</small>
        </span>
      </a>
      <nav className="pf-nav-links" aria-label="ناوبری اصلی">
        <a href="#/">خانه</a>
        <a href="#/galaxy">کهکشان اصلی</a>
        <a href="#/clans">طوایف</a>
        <a href="#/active-users">کاربران فعال</a>
        <a href="#/tickets">پشتیبانی</a>
        {isTop && <a href="#/about">درباره سازنده</a>}
        <a href="#/pages/about-bandpey">درباره‌ی بندپی</a>
      </nav>
      <div className="pf-nav-actions">
        <div className="pf-ui-settings">
          <button type="button" className="pf-btn ghost sm" onClick={() => setSettingsOpen((v) => !v)} title="تنظیمات نمایش: فونت، اندازه، کنتراست، ستون‌ها و ردیف‌ها">Aa نمایش</button>
          {settingsOpen && (
            <div className="pf-ui-panel" role="dialog" aria-label="تنظیمات نمایش">
              <label>فونت<select value={ui.font || 'vazir'} onChange={(e) => applyUi({ ...ui, font: e.target.value })}><option value="vazir">وزیرمتن</option><option value="tahoma">تاهوما</option><option value="serif">سریف</option><option value="system">سیستم</option></select></label>
              <label>اندازه<select value={ui.size || 'md'} onChange={(e) => applyUi({ ...ui, size: e.target.value })}><option value="sm">کوچک</option><option value="md">متوسط</option><option value="lg">بزرگ</option></select></label>
              <label>کنتراست<select value={ui.contrast || 'normal'} onChange={(e) => applyUi({ ...ui, contrast: e.target.value })}><option value="normal">عادی</option><option value="high">بالا</option></select></label>
              <label>ستون‌ها<select value={String(ui.cols || 0)} onChange={(e) => applyUi({ ...ui, cols: Number(e.target.value) })}><option value="0">خودکار</option><option value="2">۲ ستون</option><option value="3">۳ ستون</option><option value="4">۴ ستون</option></select></label>
              <label>ردیف‌ها<select value={ui.rows || 'normal'} onChange={(e) => applyUi({ ...ui, rows: e.target.value })}><option value="compact">فشرده</option><option value="normal">معمولی</option><option value="relaxed">بازتر</option></select></label>
            </div>
          )}
        </div>
        {loading ? null : user ? (
          <>
            <span className="pf-nav-user" title={user.email}>
              {user.name}
            </span>
            {isStaff && (
              <a className="pf-btn ghost sm" href="#/admin">
                <ShieldCheck size={15} /> <span className="hide-sm">پنل مدیریت</span>
              </a>
            )}
            <button
              type="button"
              className="pf-icon-btn"
              title="خروج از حساب"
              aria-label="خروج از حساب"
              onClick={async () => {
                await logout();
                navigate('/');
              }}
            >
              <LogOut size={16} />
            </button>
          </>
        ) : (
          <a className="pf-btn gold sm" href="#/login">
            <LogIn size={15} /> ورود
          </a>
        )}
      </div>
    </header>
  );
}

function PlatformFooter() {
  const { user } = useAuth();
  const isTop = Boolean(user?.is_top);
  return (
    <footer className="pf-footer">
      <div>
        <b>نَسَب بندپی</b>
        <span>پلتفرم جامع شجره‌نامه‌ی طوایف و روستاهای بندپی بابل · نسخه‌ی ۱٫۲۴٫۰</span>
        <span className="pf-footer-rights">تمامی حقوق برای امین جباری فیروزجاه محفوظ است</span>
        <a className="pf-footer-site" href="https://AminJabbary.ir" target="_blank" rel="noopener noreferrer" dir="ltr">AminJabbary.ir</a>
      </div>
      <div className="pf-footer-links">
        <a href="#/galaxy">کهکشان اصلی</a>
        <a href="#/active-users">کاربران فعال</a>
        <a href="#/tickets">پشتیبانی و تیکت‌ها</a>
        {isTop && <a href="#/about">درباره سازنده</a>}
        <a href="#/pages/about-bandpey">درباره بندپی</a>
        <a href="#/pages/privacy-security">حریم خصوصی</a>
        <a href="#/login">ورود مدیران</a>
      </div>
    </footer>
  );
}

/** v1.24 privacy: every page a signed-in user opens is logged (POST /api/visits) for the creator/super-admin/security audit trail. */
function useVisitLogger(path: string) {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    const route = parseRoute(path);
    if (route.name === 'login') return;
    const target = `/${path || ''}`.replace(/\/+$/, '') || '/';
    const t = window.setTimeout(() => {
      api('/api/visits', { method: 'POST', body: { path: target } }).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(t);
  }, [user, path]);
}

function PlatformRoutes({ path }: { path: string }) {
  const route = parseRoute(path);
  const { user, loading } = useAuth();
  useVisitLogger(path);

  if (route.name === 'clan' && route.id) {
    return <ClanExplorerPage id={route.id} />;
  }

  let content: ReactNode;
  switch (route.name) {
    case 'home':
      content = <HomePage />;
      break;
    case 'clans':
      content = <ClansPage />;
      break;
    case 'galaxy':
      content = <GalaxyPage />;
      break;
    case 'dispersion':
      content = <DispersionPage />;
      break;
    case 'about':
      // v1.24: «درباره سازنده» is restricted to the creator (سازنده) and super admin (مدیر کل); the API enforces the same rule.
      content = loading ? (
        <div className="pf-page"><div className="pf-panel center"><p className="pf-muted">در حال بررسی دسترسی…</p></div></div>
      ) : user?.is_top ? (
        <AboutPage />
      ) : (
        <div className="pf-page pf-notfound">
          <div className="pf-panel center">
            <span className="pf-denied-icon" aria-hidden="true"><Lock size={26} /></span>
            <h1>دسترسی محدود</h1>
            <p>صفحه‌ی «درباره سازنده» فقط برای مدیر کل و سازنده (امین جبّاری فیروزجاه) قابل دسترسی است.</p>
            <a className="pf-btn gold" href="#/">
              <ArrowLeft size={15} /> بازگشت به صفحه‌ی اصلی
            </a>
          </div>
        </div>
      );
      break;
    case 'active-users':
      content = <ActiveUsersPage />;
      break;
    case 'user':
      content = <UserProfilePage id={route.id || ''} />;
      break;
    case 'tickets':
      content = <TicketsPage ticketId={route.id || null} />;
      break;
    case 'tribe':
      content = <TribePage id={route.id || ''} />;
      break;
    case 'page':
      content = <PageView slug={route.slug || ''} />;
      break;
    case 'login':
      content = <LoginPage />;
      break;
    case 'admin':
      content = <AdminPage tab={route.tab || 'dashboard'} />;
      break;
    default:
      content = (
        <div className="pf-page pf-notfound">
          <div className="pf-panel center">
            <h1>صفحه پیدا نشد</h1>
            <p>نشانی مورد نظر وجود ندارد یا جابه‌جا شده است.</p>
            <a className="pf-btn gold" href="#/">
              <ArrowLeft size={15} /> بازگشت به صفحه‌ی اصلی
            </a>
          </div>
        </div>
      );
  }

  if (route.name === 'admin') {
    return <div className="pf-app pf-app-admin">{content}</div>;
  }

  const crumbs: Crumb[] = (() => {
    switch (route.name) {
      case 'home': return [];
      case 'clans': return [{ label: 'طوایف' }];
      case 'galaxy': return [{ label: 'کهکشان اصلی' }];
      case 'dispersion': return [{ label: 'پراکندگی جمعیت' }];
      case 'about': return [{ label: 'درباره سازنده' }];
      case 'tickets': return [{ label: 'پشتیبانی و تیکت‌ها' }];
      case 'active-users': return [{ label: 'کاربران فعال' }];
      case 'user': return [{ label: 'کاربران فعال', href: '#/active-users' }, { label: 'صفحه‌ی کاربر' }];
      case 'tribe': return [{ label: 'طوایف', href: '#/clans' }, { label: 'صفحه‌ی طایفه' }];
      case 'page': return [{ label: 'صفحه‌ی معرفی' }];
      case 'login': return [{ label: 'ورود' }];
      default: return [];
    }
  })();

  return (
    <div className="pf-app">
      <PlatformNav />
      <Breadcrumb items={crumbs} />
      <main className="pf-main">{content}</main>
      {route.name !== 'galaxy' && <PlatformFooter />}
    </div>
  );
}

export function PlatformApp({ path }: { path: string }) {
  return (
    <AuthProvider>
      <PlatformRoutes path={path} />
    </AuthProvider>
  );
}
