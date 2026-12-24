import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import {
  ArrowLeft,
  Search,
  BarChart3,
  Bell,
  DatabaseBackup,
  FileText,
  Gauge,
  Layers,
  LifeBuoy,
  LogOut,
  MessageSquare,
  ScrollText,
  ShieldCheck,
  Smartphone,
  UserCog,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { navigate } from '../router';
import { ACTION_LABELS, Badge, Empty, ErrorBox, fa, Field, fmtDate, Modal, ROLE_LABELS, Spinner } from '../ui';
import { ClansTab, MembersTab } from './AdminClansMembers';
import { ContentTab, NotificationsTab, UsersTab } from './AdminUsersContent';
import { AuditTab, BackupsTab, ReportsTab } from './AdminOps';
import { AdminTicketsTab } from './AdminTickets';
import { AdminAboutTab } from './AdminAbout';
import { AdminPrivacyTab, AdminSmsSettingsTab } from './AdminPrivacy';

type IconType = ComponentType<{ size?: number }>;

/**
 * v1.24 access standard (one consistent level structure for the whole platform):
 *   level 5  creator (سازنده)       — everything
 *   level 4  super_admin (مدیر کل)   — everything except creator-only actions
 *   level 3  security (تیم حراست)   — privacy reports only (who viewed which member, visits)
 *   level 2  staff (مدیر طایفه، ویرایشگر، تأییدکننده) — read-only within their own clan
 *   level 1  member (عضو)           — public pages, own tickets, own profile
 * `top: true` marks tabs that only the creator and super admin may open.
 */
const TABS: { key: string; label: string; icon: IconType; perm: string; top?: boolean; desc: string }[] = [
  { key: 'dashboard', label: 'داشبورد', icon: Gauge, perm: 'dashboard:read', desc: 'نمای کلی آمار طوایف، اعضا و فعالیت‌های اخیر' },
  { key: 'clans', label: 'طوایف', icon: Layers, perm: 'clans:read', desc: 'مشاهده‌ی طوایف و روستاهای بندپی؛ ایجاد و ویرایش طایفه فقط توسط مدیر کل و سازنده' },
  { key: 'members', label: 'اعضا', icon: Users, perm: 'members:read', desc: 'مشاهده‌ی اعضای طوایف؛ ثبت، ویرایش، تأیید و بایگانی فقط توسط مدیر کل و سازنده' },
  { key: 'users', label: 'کاربران', icon: UserCog, perm: 'users:read', desc: 'مدیریت حساب‌های کاربری، نقش‌ها و وضعیت دسترسی' },
  { key: 'roles', label: 'نقش‌ها و دسترسی‌ها', icon: ShieldCheck, perm: 'roles:read', desc: 'ماتریس مجوزها برای هر نقش' },
  { key: 'content', label: 'مدیریت محتوا', icon: FileText, perm: 'content:read', desc: 'صفحه‌های معرفی، پیشینه‌ی طوایف و راهنماها' },
  { key: 'notifications', label: 'اطلاع‌رسانی', icon: Bell, perm: 'notifications:read', desc: 'ارسال و پیگیری اطلاعیه‌ها' },
  { key: 'tickets', label: 'تیکت‌ها و پشتیبانی', icon: LifeBuoy, perm: 'tickets:read', desc: 'تیکت‌های پشتیبانی خود شما (و تیکت‌های واگذارشده)؛ مشاهده‌ی همه‌ی تیکت‌ها و پیام‌های فرم تماس فقط برای مدیر کل و سازنده' },
  { key: 'privacy', label: 'حریم خصوصی و بازدیدها', icon: ShieldCheck, perm: 'privacy:read', desc: 'چه کاربری کارت چه عضوی را دیده و کل بازدید صفحه‌های کاربران — ویژه‌ی مدیر کل، سازنده و تیم حراست' },
  { key: 'sms', label: 'تنظیمات ورود و پنل پیامک', icon: Smartphone, perm: 'settings:manage', top: true, desc: 'وب‌هوک پنل پیامکی، کلید API، مدت اعتبار کد تأیید و وضعیت روش‌های ورود' },
  { key: 'about', label: 'درباره سازنده', icon: UserRound, perm: 'content:manage', top: true, desc: 'ویرایش کامل متن‌ها، لوگو و تصویر شخصی، اطلاعات تماس و معرفی پلتفرم در صفحه‌ی درباره سازنده' },
  { key: 'reports', label: 'گزارش‌ها', icon: BarChart3, perm: 'reports:read', desc: 'گزارش‌های آماری؛ خروجی CSV کامل اعضا فقط برای مدیر کل و سازنده' },
  { key: 'backups', label: 'پشتیبان‌گیری', icon: DatabaseBackup, perm: 'backups:read', top: true, desc: 'ایجاد، بررسی سلامت و دانلود پشتیبان پایگاه داده' },
  { key: 'changes', label: 'تغییرات اعضا', icon: ScrollText, perm: 'audit:read', top: true, desc: 'پیگیری تغییرات هر شخص برای مدیر کل و سازنده با فیلتر فعالیت و کاربر' },
  { key: 'requests', label: 'درخواست‌های ویرایش کارت', icon: Users, perm: 'members:write', top: true, desc: 'بررسی و تأیید/رد درخواست‌های ویرایش، مخفی‌سازی یا حذف کارت توسط خود افراد' },
  { key: 'audit', label: 'لاگ ممیزی', icon: ScrollText, perm: 'audit:read', top: true, desc: 'ثبت کامل اقدامات کاربران و مدیران — فقط بالاترین سطح (مدیر کل و سازنده)' },
];

export function AdminPage({ tab }: { tab: string }) {
  const { user, loading, can, logout } = useAuth();
  const isTop = Boolean(user?.is_top);
  const allowed = useMemo(() => TABS.filter((t) => (!t.top || isTop) && can(t.perm)), [can, isTop]);
  const active = allowed.find((t) => t.key === tab) || allowed[0];
  // v1.24: an explicit tab the user is not allowed to open (top-only or missing permission) is denied
  // instead of silently falling back to another tab.
  const requested = Boolean(tab && tab !== 'index' && !allowed.some((t) => t.key === tab));
  useEffect(() => {
    if (!loading && !user) {
      navigate(`/login?next=/admin/${tab}`);
    }
  }, [loading, user, tab]);

  if (loading) return <Spinner label="در حال بررسی نشست…" />;
  if (!user) return <Spinner label="در حال انتقال به صفحه‌ی ورود…" />;

  const staffUser = Boolean(user.is_top || user.is_super || user.is_security || can('privacy:read') || user.roles.some((r) => r.key !== 'member'));
  if (!staffUser || !allowed.length || !active || requested) {
    const deniedTab = requested ? TABS.find((t) => t.key === tab) : null;
    return (
      <div className="pf-page pf-denied">
        <div className="pf-panel center">
          <ShieldCheck size={34} />
          <h2>دسترسی مدیریتی ندارید</h2>
          <p>
            {deniedTab
              ? `این بخش (${deniedTab.label}) برای سطح دسترسی شما قابل مشاهده نیست.`
              : `حساب شما (${user.name}) فقط دسترسی پایه (عضو) دارد. برای مشاهده‌ی پنل مدیریت با حساب مدیر کل، سازنده، تیم حراست، مدیر طایفه، ویرایشگر یا تأییدکننده وارد شوید.`}
          </p>
          <div className="pf-row gap">
            <button type="button" className="pf-btn ghost" onClick={() => logout()}>
              <LogOut size={15} /> خروج و ورود با حساب دیگر
            </button>
            <a className="pf-btn gold" href="#/">
              بازگشت به سایت
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pf-admin">
      <aside className="pf-admin-side">
        <div className="pf-admin-brand">
          <span className="pf-admin-logo">ن</span>
          <div>
            <b>نَسَب بندپی</b>
            <small>پنل مدیریت</small>
          </div>
        </div>
        <div className="pf-admin-user">
          <span className="pf-admin-avatar">{user.name.slice(0, 1)}</span>
          <div>
            <b>{user.name}</b>
            <small>{user.roles.map((r) => ROLE_LABELS[r.key] || r.name).join(' · ')}</small>
          </div>
        </div>
        <nav className="pf-admin-nav" aria-label="بخش‌های پنل مدیریت">
          {allowed.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`pf-admin-nav-btn ${active.key === t.key ? 'is-active' : ''}`}
              onClick={() => navigate(`/admin/${t.key}`)}
            >
              <t.icon size={17} />
              <span>{t.label}</span>
              {t.key === 'notifications' && user.unread > 0 && <span className="pf-nav-count">{fa(user.unread)}</span>}
            </button>
          ))}
        </nav>
        <div className="pf-admin-side-foot">
          <a className="pf-admin-side-link" href="#/">
            <ArrowLeft size={15} /> بازگشت به سایت
          </a>
          <button
            type="button"
            className="pf-admin-side-link danger"
            onClick={async () => {
              await logout();
              navigate('/');
            }}
          >
            <LogOut size={15} /> خروج از حساب
          </button>
        </div>
      </aside>

      <main className="pf-admin-main">
        <header className="pf-admin-head">
          <div>
            <span className="pf-kicker">{active.label}</span>
            <h1>{active.label}</h1>
            <p>{active.desc}</p>
          </div>
          <Badge tone="gold">{user.is_creator ? 'سازنده' : user.is_security && !user.is_super ? 'تیم حراست' : user.is_super ? 'مدیر کل' : user.roles.map((r) => ROLE_LABELS[r.key] || r.name).join(' · ')}</Badge>
        </header>
        <div className="pf-admin-content">
          {active.key === 'dashboard' && <DashboardTab />}
          {active.key === 'clans' && <ClansTab />}
          {active.key === 'members' && <MembersTab />}
          {active.key === 'tickets' && <AdminTicketsTab />}
          {active.key === 'privacy' && <AdminPrivacyTab />}
          {active.key === 'sms' && <AdminSmsSettingsTab />}
          {active.key === 'about' && <AdminAboutTab />}
          {active.key === 'users' && <UsersTab />}
          {active.key === 'roles' && <RolesTab />}
          {active.key === 'content' && <ContentTab />}
          {active.key === 'notifications' && <NotificationsTab />}
          {active.key === 'reports' && <ReportsTab />}
          {active.key === 'backups' && <BackupsTab />}
          {active.key === 'changes' && <ChangesTab />}
          {active.key === 'requests' && <RequestsTab />}
          {active.key === 'audit' && <AuditTab />}
        </div>
      </main>
    </div>
  );
}

/* ------------------------------ dashboard ------------------------------ */

interface Overview {
  scope: 'global' | 'clan';
  totals: { clans: number; members: number; verified: number; pending: number; users: number | null; pages: number; notifications: number };
  byRegion: { region: string; label: string; clans: number; members: number }[];
  byGeneration: { generation: number; count: number }[];
  byPrivacy: { privacy: string; count: number }[];
  demographics?: { average_age: number | null; with_age: number; without_age: number; total: number; gender: { male: number; female: number }; age_groups: { key: string; label: string; count: number }[] };
  topClans: { id: number; name: string; village: string; region: string; members: number; pending: number }[];
  recentAudit: { id: number; actor: string; action: string; created_at: string }[];
}

function DashboardTab() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api<Overview>('/api/reports/overview')
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت داشبورد'));
  }, []);
  useEffect(load, [load]);

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <Spinner />;

  const maxRegion = Math.max(1, ...data.byRegion.map((r) => r.members));
  const maxGen = Math.max(1, ...data.byGeneration.map((g) => g.count));
  const cards = [
    { label: 'طوایف', value: data.totals.clans, tone: 'gold' },
    { label: 'اعضای فعال', value: data.totals.members, tone: 'blue' },
    { label: 'تأییدشده', value: data.totals.verified, tone: 'green' },
    { label: 'در انتظار تأیید', value: data.totals.pending, tone: 'gold' },
    ...(data.totals.users !== null ? [{ label: 'کاربران پلتفرم', value: data.totals.users, tone: 'violet' }] : []),
    { label: 'صفحه‌های محتوا', value: data.totals.pages, tone: 'neutral' },
    { label: 'اطلاعیه‌ها', value: data.totals.notifications, tone: 'neutral' },
  ];

  return (
    <div className="pf-dash">
      <div className="pf-stat-grid">
        {cards.map((c) => (
          <div key={c.label} className={`pf-stat-card tone-${c.tone}`}>
            <span>{c.label}</span>
            <b>{fa(c.value)}</b>
          </div>
        ))}
      </div>

      {data.demographics && (() => {
        const d = data.demographics;
        const withAge = d.with_age || 0;
        const malePct = withAge ? Math.round((d.gender.male / withAge) * 100) : 0;
        const femalePct = withAge ? Math.round((d.gender.female / withAge) * 100) : 0;
        const maxGroup = Math.max(1, ...d.age_groups.map((g) => g.count));
        return (
          <div className="pf-panel pf-demo-panel">
            <h3 className="pf-panel-title">آمار جمعیتی کاربران (اعضای ثبت‌شده)</h3>
            <div className="pf-demo-grid">
              <div className="pf-demo-age">
                <span>میانگین سن</span>
                <b>{d.average_age === null ? '—' : `${fa(d.average_age)} سال`}</b>
                <small>{fa(d.with_age)} عضو دارای تاریخ تولد · {fa(d.without_age)} بدون تاریخ تولد</small>
              </div>
              <div className="pf-demo-block">
                <span className="pf-demo-title">توزیع جنسیت</span>
                <div className="pf-demo-gender-row">
                  <span className="pf-demo-gender-label">آقایان</span>
                  <div className="pf-demo-track"><div className="pf-demo-fill is-male" style={{ width: `${Math.max(2, malePct)}%` }} /></div>
                  <span className="pf-demo-gender-val">{fa(d.gender.male)} نفر ({fa(malePct)}٪)</span>
                </div>
                <div className="pf-demo-gender-row">
                  <span className="pf-demo-gender-label">بانوان</span>
                  <div className="pf-demo-track"><div className="pf-demo-fill is-female" style={{ width: `${Math.max(2, femalePct)}%` }} /></div>
                  <span className="pf-demo-gender-val">{fa(d.gender.female)} نفر ({fa(femalePct)}٪)</span>
                </div>
              </div>
              <div className="pf-demo-block pf-demo-groups">
                <span className="pf-demo-title">رده‌های سنی</span>
                {d.age_groups.map((g) => {
                  const pct = withAge ? Math.round((g.count / withAge) * 100) : 0;
                  return (
                    <div key={g.key} className="pf-demo-group-row">
                      <span className="pf-demo-group-label">{g.label}</span>
                      <div className="pf-demo-track"><div className="pf-demo-fill is-age" style={{ width: `${Math.max(3, (g.count / maxGroup) * 100)}%` }} /></div>
                      <span className="pf-demo-group-val">{fa(g.count)} نفر ({fa(pct)}٪)</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      <div className="pf-dash-grid">
        <div className="pf-panel">
          <h3 className="pf-panel-title">اعضا به تفکیک منطقه</h3>
          <div className="pf-bars">
            {data.byRegion.map((r) => (
              <div key={r.region} className="pf-bar-row">
                <span className="pf-bar-label">{r.label}</span>
                <div className="pf-bar-track">
                  <div className={`pf-bar-fill is-${r.region}`} style={{ width: `${Math.max(4, (r.members / maxRegion) * 100)}%` }} />
                </div>
                <span className="pf-bar-value">
                  {fa(r.members)} عضو · {fa(r.clans)} طایفه
                </span>
              </div>
            ))}
          </div>
          <h3 className="pf-panel-title" style={{ marginTop: 22 }}>
            توزیع اعضا بر اساس نسل
          </h3>
          <div className="pf-gen-bars">
            {data.byGeneration.map((g) => (
              <div key={g.generation} className="pf-gen-bar">
                <span className="pf-gen-count">{fa(g.count)}</span>
                <div className="pf-gen-col" style={{ height: `${Math.max(8, (g.count / maxGen) * 120)}px` }} />
                <span className="pf-gen-label">نسل {fa(g.generation + 1)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="pf-panel">
          <h3 className="pf-panel-title">طوایف با بیشترین عضو</h3>
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>طایفه</th>
                  <th>روستا</th>
                  <th>اعضا</th>
                  <th>در انتظار</th>
                </tr>
              </thead>
              <tbody>
                {data.topClans.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <a className="pf-link" href={`#/clan/${c.id}`}>
                        {c.name}
                      </a>
                    </td>
                    <td>{c.village}</td>
                    <td>{fa(c.members)}</td>
                    <td>{c.pending > 0 ? <Badge tone="gold">{fa(c.pending)}</Badge> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.recentAudit.length > 0 && (
            <>
              <h3 className="pf-panel-title" style={{ marginTop: 22 }}>
                فعالیت‌های اخیر
              </h3>
              <ul className="pf-activity">
                {data.recentAudit.map((a) => (
                  <li key={a.id}>
                    <span className="pf-activity-dot" />
                    <span>
                      <b>{a.actor || 'سیستم'}</b> — {ACTION_LABELS[a.action] || a.action}
                    </span>
                    <small>{fmtDate(a.created_at, true)}</small>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------- roles -------------------------------- */

interface RoleRow {
  id: number;
  key: string;
  name: string;
  description: string;
  permissions: string[];
  user_count: number;
}
interface PermRow {
  key: string;
  name: string;
  group_name: string;
}

function RolesTab() {
  const { user, can, refresh } = useAuth();
  const editable = can('roles:manage');
  const isSuper = Boolean(user && user.is_super);
  const isCreator = Boolean(user?.is_creator);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [perms, setPerms] = useState<PermRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newRole, setNewRole] = useState({ name: '', key: '', description: '', permissions: [] as string[] });
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState('');

  const load = useCallback(() => {
    setError('');
    Promise.all([api<{ items: RoleRow[] }>('/api/roles'), api<{ items: PermRow[] }>('/api/permissions')])
      .then(([r, p]) => {
        setRoles(r.items);
        setPerms(p.items);
        setDrafts(Object.fromEntries(r.items.map((x) => [x.key, x.permissions])));
      })
      .catch((e) => setError(e.message || 'خطا در دریافت نقش‌ها'));
  }, []);
  useEffect(load, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, PermRow[]>();
    for (const p of perms) {
      const g = p.group_name || 'سایر';
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(p);
    }
    return [...map.entries()];
  }, [perms]);

  const toggle = (roleKey: string, permKey: string) => {
    setDrafts((d) => {
      const cur = d[roleKey] || [];
      return { ...d, [roleKey]: cur.includes(permKey) ? cur.filter((k) => k !== permKey) : [...cur, permKey] };
    });
  };

  const save = async (role: RoleRow) => {
    setSaving(role.key);
    setSavedMsg('');
    setError('');
    try {
      await api(`/api/roles/${role.key}/permissions`, { method: 'PATCH', body: { permissions: drafts[role.key] || [] } });
      setSavedMsg(`دسترسی‌های نقش «${role.name}» ذخیره شد.`);
      await refresh();
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving('');
    }
  };

  const openNewRole = () => {
    setNewRole({ name: '', key: '', description: '', permissions: [] });
    setCreateErr('');
    setShowNew(true);
  };

  const toggleNewPerm = (permKey: string) => {
    setNewRole((r) => ({ ...r, permissions: r.permissions.includes(permKey) ? r.permissions.filter((k) => k !== permKey) : [...r.permissions, permKey] }));
  };

  const createRole = async () => {
    setCreating(true);
    setCreateErr('');
    try {
      const r = await api<{ role: RoleRow }>('/api/roles', { method: 'POST', body: newRole });
      setShowNew(false);
      setSavedMsg(`نقش «${r.role.name}» با ${fa(r.role.permissions.length)} دسترسی ساخته شد.`);
      await refresh();
      load();
    } catch (e) {
      setCreateErr((e as Error).message || 'ساخت نقش جدید ناموفق بود.');
    } finally {
      setCreating(false);
    }
  };

  if (error && !roles.length) return <ErrorBox message={error} onRetry={load} />;
  if (!roles.length) return <Spinner />;

  return (
    <div className="pf-roles">
      <div className="pf-toolbar">
        <div className="pf-note" style={{ margin: 0 }}>دسترسی‌های هر نقش را می‌توانید تغییر دهید و ذخیره کنید. ساخت نقش جدید فقط برای «مدیر کل» فعال است.</div>
        {(isSuper || isCreator) && (
          <button type="button" className="pf-btn gold" onClick={openNewRole}>
            <UserPlus size={16} /> ساخت نقش جدید
          </button>
        )}
      </div>
      {savedMsg && <div className="pf-note green">{savedMsg}</div>}
      {error && <ErrorBox message={error} />}
      {!editable && <div className="pf-note">برای تغییر دسترسی‌ها به مجوز «مدیریت نقش‌ها و دسترسی‌ها» نیاز است؛ شما در حالت مشاهده هستید.</div>}
      {!isSuper && <div className="pf-note">ساخت نقش جدید با دسترسی‌های سفارشی فقط توسط «مدیر کل» امکان‌پذیر است.</div>}
      <div className="pf-role-grid">
        {roles.map((role) => {
          const draft = drafts[role.key] || [];
          const dirty = JSON.stringify([...draft].sort()) !== JSON.stringify([...role.permissions].sort());
          // v1.24: the creator role has fixed, full access and can never be edited
          const locked = role.key === 'super_admin' || role.key === 'creator';
          return (
            <div key={role.key} className="pf-panel pf-role-card">
              <div className="pf-role-head">
                <div>
                  <h3>
                    {role.name} <small dir="ltr">{role.key}</small>
                  </h3>
                  <p>{role.description}</p>
                </div>
                <Badge tone="gold">{fa(role.user_count)} کاربر</Badge>
              </div>
              <div className="pf-role-perms">
                {groups.map(([group, items]) => (
                  <div key={group} className="pf-perm-group">
                    <span className="pf-perm-group-title">{group}</span>
                    <div className="pf-perm-list">
                      {items.map((p) => (
                        <label key={p.key} className={`pf-perm ${draft.includes(p.key) ? 'is-on' : ''}`}>
                          <input
                            type="checkbox"
                            checked={draft.includes(p.key)}
                            disabled={!editable || locked || saving === role.key}
                            onChange={() => toggle(role.key, p.key)}
                          />
                          <span>{p.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="pf-role-foot">
                {locked ? (
                  <span className="pf-muted">{role.key === 'creator' ? 'دسترسی‌های سازنده ثابت و کامل است.' : 'دسترسی‌های مدیر کل ثابت و کامل است.'}</span>
                ) : editable ? (
                  <button type="button" className="pf-btn gold sm" disabled={!dirty || saving === role.key} onClick={() => save(role)}>
                    {saving === role.key ? 'در حال ذخیره…' : 'ذخیره‌ی دسترسی‌ها'}
                  </button>
                ) : (
                  <span className="pf-muted">فقط مشاهده</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {showNew && (
        <Modal
          title="ساخت نقش جدید"
          subtitle="نام، کلید و دسترسی‌های سفارشی این نقش را انتخاب کنید. این نقش بلافاصله در فهرست نقش‌ها و صفحه‌ی کاربران قابل تخصیص است."
          onClose={() => setShowNew(false)}
          wide
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setShowNew(false)}>انصراف</button>
              <button type="submit" form="new-role-form" className="pf-btn gold" disabled={creating}>
                {creating ? 'در حال ساخت…' : 'ساخت نقش'}
              </button>
            </>
          }
        >
          <form
            id="new-role-form"
            className="pf-form grid-2"
            onSubmit={(e) => { e.preventDefault(); createRole(); }}
          >
            <Field label="نام نقش">
              <input value={newRole.name} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} placeholder="مثلاً مدیر محتوا" required minLength={3} />
            </Field>
            <Field label="کلید نقش (لاتین، اختیاری)" hint="در صورت خالی بودن به‌صورت خودکار ساخته می‌شود">
              <input dir="ltr" value={newRole.key} onChange={(e) => setNewRole({ ...newRole, key: e.target.value })} placeholder="content_manager" pattern="[a-zA-Z0-9_]*" />
            </Field>
            <Field label="توضیح نقش" full>
              <input value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} placeholder="این نقش چه وظایفی دارد؟" />
            </Field>
            <div className="is-full pf-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span className="pf-field-label">دسترسی‌های نقش ({fa(newRole.permissions.length)} از {fa(perms.length)})</span>
              <div className="pf-row gap-sm">
                <button type="button" className="pf-btn ghost sm" onClick={() => setNewRole((r) => ({ ...r, permissions: perms.map((p) => p.key) }))}>انتخاب همه</button>
                <button type="button" className="pf-btn ghost sm" onClick={() => setNewRole((r) => ({ ...r, permissions: [] }))}>حذف همه</button>
              </div>
            </div>
            <div className="is-full pf-role-perms">
              {groups.map(([group, items]) => (
                <div key={group} className="pf-perm-group">
                  <span className="pf-perm-group-title">{group}</span>
                  <div className="pf-perm-list">
                    {items.map((p) => (
                      <label key={p.key} className={`pf-perm ${newRole.permissions.includes(p.key) ? 'is-on' : ''}`}>
                        <input type="checkbox" checked={newRole.permissions.includes(p.key)} onChange={() => toggleNewPerm(p.key)} />
                        <span>{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {createErr && <div className="pf-error is-full">{createErr}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}


function ChangesTab() {
  const [users, setUsers] = useState<{ id: number; name: string; email: string }[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ limit: '50' });
    if (userId) params.set('user_id', userId);
    if (action) params.set('action', action);
    if (q.trim()) params.set('q', q.trim());
    api<{ items: any[] }>(`/api/changes?${params.toString()}`).then((r) => setItems(r.items)).catch(() => setItems([])).finally(() => setLoading(false));
  }, [userId, action, q]);
  useEffect(() => { api<{ items: any[] }>('/api/users').then((r) => setUsers(r.items.map((u) => ({ id: u.id, name: u.name, email: u.email })))).catch(() => setUsers([])); }, []);
  useEffect(load, [load]);
  return (
    <div className="pf-tab">
      <div className="pf-changes-filters">
        <select className="pf-select" value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="فیلتر شخص">
          <option value="">همه‌ی اشخاص</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
        </select>
        <select className="pf-select" value={action} onChange={(e) => setAction(e.target.value)} aria-label="فیلتر نوع فعالیت">
          <option value="">همه‌ی فعالیت‌ها</option>
          <option value="member.">تغییرات اعضا</option>
          <option value="clan.">تغییرات طوایف</option>
          <option value="profile.">درخواست‌های کارت</option>
          <option value="user.">کاربران</option>
          <option value="data.">ورود/خروجی داده</option>
          <option value="auth.">ورود و احراز هویت</option>
        </select>
        <div className="pf-search-box sm"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در نام، اقدام یا جزئیات…" /></div>
      </div>
      {loading ? <Spinner /> : (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap"><table className="pf-table"><thead><tr><th>زمان</th><th>شخص</th><th>فعالیت</th><th>طایفه</th><th>جزئیات</th></tr></thead><tbody>
            {items.map((a) => (
              <tr key={a.id}>
                <td className="pf-nowrap">{fmtDate(a.created_at, true)}</td>
                <td><b>{a.user_name || a.actor || 'سیستم'}</b><small className="pf-cell-sub" dir="ltr">{a.actor}</small></td>
                <td><Badge tone="blue">{ACTION_LABELS[a.action] || a.action}</Badge></td>
                <td>{a.clan_name || (a.clan_id ? `#${a.clan_id}` : '—')}</td>
                <td dir="ltr" className="pf-detail-cell" title={a.detail}>{a.detail || '—'}</td>
              </tr>
            ))}
          </tbody></table></div>
          {items.length === 0 && <Empty>تغییری با این فیلترها ثبت نشده است.</Empty>}
        </div>
      )}
    </div>
  );
}

function RequestsTab() {
  const [items, setItems] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { api<{ items: any[] }>('/api/profile-requests?status=pending').then((r) => setItems(r.items)).catch(() => setItems([])); }, []);
  useEffect(load, [load]);
  const decide = async (id: number, d: 'approve' | 'reject') => {
    try { await api(`/api/profile-requests/${id}/${d}`, { method: 'POST' }); setMsg(d === 'approve' ? 'درخواست تأیید و اعمال شد.' : 'درخواست رد شد.'); load(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="pf-tab">
      {msg && <div className="pf-note green">{msg}</div>}
      {items.length === 0 ? <Empty>درخواست ویرایش کارت در انتظاری وجود ندارد.</Empty> : items.map((r) => (
        <div key={r.id} className="pf-request-item">
          <div className="pf-row gap-sm"><Badge tone="gold">{r.action === 'hide' ? 'مخفی‌سازی' : r.action === 'delete' ? 'حذف' : 'ویرایش'}</Badge><b>{r.member_name}</b><span className="pf-muted">{r.clan_name}</span><code dir="ltr">{r.member_code}</code></div>
          <small dir="ltr">{JSON.stringify(r.changes)}</small>
          <div className="pf-row gap-sm">
            <button type="button" className="pf-btn gold sm" onClick={() => decide(r.id, 'approve')}>تأیید و اعمال</button>
            <button type="button" className="pf-btn ghost sm" onClick={() => decide(r.id, 'reject')}>رد</button>
          </div>
        </div>
      ))}
    </div>
  );
}
