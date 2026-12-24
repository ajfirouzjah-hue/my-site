import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Activity, Award, Clock, Crown, Layers, Lock, Mail, MessageSquare, Phone, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { api } from '../api';
import { ACTION_LABELS, Badge, ErrorBox, fa, fmtDate, Spinner } from '../ui';

/**
 * v1.24 privacy: user activity pages require login. Contact details (email/phone),
 * activity counters and recent actions are only sent to the creator, super admin and
 * security team (`detailed: true`); other signed-in members receive a limited shape.
 */
export interface ActiveUser {
  id: number;
  name: string;
  email?: string;
  phone?: string;
  roles: { key: string; name: string; clan_id: number | null }[];
  managed_clans: { id: number; name: string }[];
  managed_count: number;
  actions?: number;
  last_login_at?: string | null;
  last_action_at?: string | null;
  created_at?: string;
  logged_in: boolean;
  rank?: number;
  is_most_active?: boolean;
}
interface ManagedClan { id: number; name: string; village: string; managers: { id: number; name: string }[] }
interface ActiveData {
  detailed: boolean;
  stats: { total_users: number; logged_in_count: number; managed_clans_count: number; total_clans: number; total_actions?: number };
  most_active: ActiveUser | null;
  users: ActiveUser[];
  managed_clans: ManagedClan[];
}
interface ProfileData {
  detailed: boolean;
  user: ActiveUser;
  recent_actions: { action: string; entity: string; created_at: string }[];
  managed_clans: ManagedClan[];
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.slice(0, 1) || 'ک') + (parts[1]?.slice(0, 1) || '');
}

const PRIVACY_NOTE = 'جزئیات تماس و فعالیت کاربران فقط برای مدیر کل، سازنده و تیم حراست قابل مشاهده است.';

export function ActiveUsersPage() {
  const [data, setData] = useState<ActiveData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    // v1.24: authenticated request — guests get 401 and a login prompt from the API layer
    api<ActiveData>('/api/active-users').then(setData).catch((e) => setError(e.message || 'خطا در دریافت کاربران فعال'));
  }, []);
  useEffect(load, [load]);

  if (error) return <div className="pf-page"><ErrorBox message={error} onRetry={load} /></div>;
  if (!data) return <div className="pf-page"><Spinner label="در حال دریافت کاربران فعال…" /></div>;

  const top = data.most_active;
  const detailed = data.detailed;
  const loginPct = data.stats.total_users ? Math.round((data.stats.logged_in_count / data.stats.total_users) * 100) : 0;

  return (
    <div className="pf-page pf-active-page">
      <header className="pf-page-head">
        <span className="pf-kicker"><Users size={15} /> کاربران فعال</span>
        <h1>کاربران فعال پلتفرم</h1>
        <p>فعال‌ترین کاربر، تعداد اعضای واردشده به پلتفرم و طایفه‌های دارای مدیر را در یک نگاه ببینید. مشاهده‌ی این صفحه فقط برای کاربران واردشده به سیستم ممکن است.</p>
      </header>

      {!detailed && (
        <div className="pf-privacy-note" role="note">
          <Lock size={15} /> {PRIVACY_NOTE}
        </div>
      )}

      <div className="pf-stat-grid" style={{ marginBottom: 14 }}>
        <div className="pf-stat-card tone-gold"><span>فعال‌ترین کاربر</span><b>{top ? top.name : '—'}</b><small className="pf-stat-sub">{top ? (detailed ? `${fa(top.actions ?? 0)} فعالیت ثبت‌شده` : 'بر اساس فعالیت ثبت‌شده') : 'بدون فعالیت'}</small></div>
        <div className="pf-stat-card tone-blue"><span>اعضای واردشده</span><b>{fa(data.stats.logged_in_count)} از {fa(data.stats.total_users)}</b><small className="pf-stat-sub">{fa(loginPct)}٪ از کاربران فعال وارد شده‌اند</small></div>
        <div className="pf-stat-card tone-green"><span>طایفه‌های دارای مدیر</span><b>{fa(data.stats.managed_clans_count)} از {fa(data.stats.total_clans)}</b><small className="pf-stat-sub">طایفه‌ی دارای مدیر تعیین‌شده</small></div>
        <div className="pf-stat-card tone-violet"><span>مجموع فعالیت‌ها</span><b>{detailed ? fa(data.stats.total_actions ?? 0) : '—'}</b><small className="pf-stat-sub">{detailed ? 'ثبت‌شده در لاگ فعالیت کاربران' : 'فقط برای مدیر کل، سازنده و حراست'}</small></div>
      </div>

      {top && (
        <section className="pf-panel pf-active-top" aria-label="فعال‌ترین کاربر">
          <span className="pf-active-top-badge"><Crown size={15} /> فعال‌ترین کاربر</span>
          <div className="pf-active-top-main">
            <span className="pf-active-avatar" aria-hidden="true">{initials(top.name)}</span>
            <div>
              <h2>{top.name}</h2>
              <div className="pf-row gap-sm" style={{ flexWrap: 'wrap', marginBottom: 6 }}>
                {top.roles.map((r, i) => <Badge key={`${r.key}-${i}`} tone="gold">{r.name}</Badge>)}
                {top.managed_count > 0 && <Badge tone="green">{fa(top.managed_count)} طایفه تحت مدیریت</Badge>}
              </div>
              {detailed ? (
                <p className="pf-muted">آخرین ورود: {fmtDate(top.last_login_at, true)} · آخرین فعالیت: {fmtDate(top.last_action_at, true)}</p>
              ) : (
                <p className="pf-muted">رتبه‌ی {fa(top.rank || 1)} بر اساس فعالیت ثبت‌شده</p>
              )}
            </div>
            <a className="pf-btn gold" href={`#/active-users/${top.id}`}>صفحه‌ی کاربر <ArrowLeft size={15} /></a>
          </div>
        </section>
      )}

      <div className="pf-active-grid">
        <section className="pf-panel pf-active-section">
          <h2 className="pf-panel-title"><Layers size={17} /> طایفه‌های دارای مدیر ({fa(data.stats.managed_clans_count)})</h2>
          {data.managed_clans.length === 0 ? (
            <div className="pf-empty"><Layers size={20} /> هنوز مدیری برای طایفه‌ها تعیین نشده است.</div>
          ) : (
            <div className="pf-active-clan-list">
              {data.managed_clans.map((c) => (
                <article key={c.id} className="pf-active-clan">
                  <div>
                    <a className="pf-link" href={`#/tribe/${c.id}`}><b>{c.name}</b></a>
                    <small className="pf-muted">{c.village}</small>
                  </div>
                  <div className="pf-row gap-sm" style={{ flexWrap: 'wrap' }}>
                    {c.managers.map((m) => (
                      <a key={m.id} className="pf-active-manager" href={`#/active-users/${m.id}`}><ShieldCheck size={13} /> {m.name}</a>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="pf-panel pf-active-section">
          <h2 className="pf-panel-title"><Activity size={17} /> چطور محاسبه می‌شود؟</h2>
          <ul className="pf-active-notes">
            <li><Crown size={15} /> <b>فعال‌ترین کاربر:</b> کاربری که بیشترین فعالیت ثبت‌شده (ثبت و ویرایش عضو، پاسخ به تیکت، مدیریت طایفه و …) را در لاگ فعالیت‌ها دارد.</li>
            <li><UserCheck size={15} /> <b>اعضای واردشده:</b> کاربران فعالی که حداقل یک‌بار وارد پلتفرم شده‌اند.</li>
            <li><ShieldCheck size={15} /> <b>طایفه‌های دارای مدیر:</b> طوایفی که مدیر یا مسئول بروزرسانی برای آن‌ها تعیین شده است.</li>
            <li><MessageSquare size={15} /> {detailed ? 'برای دیدن راه‌های ارتباطی هر کاربر، روی نام او کلیک کنید.' : PRIVACY_NOTE}</li>
          </ul>
        </section>
      </div>

      <section className="pf-active-section">
        <h2 className="pf-about-h2"><Users size={18} /> فهرست کاربران فعال ({fa(data.users.length)})</h2>
        <div className="pf-active-users-grid">
          {data.users.map((u) => (
            <article key={u.id} className="pf-panel pf-active-user-card">
              <a className="pf-active-user-main" href={`#/active-users/${u.id}`}>
                <span className="pf-active-avatar sm" aria-hidden="true">{initials(u.name)}</span>
                <span className="pf-active-user-info">
                  <b>{u.name} {u.rank === 1 && <Crown size={13} className="pf-crown" />}</b>
                  <small>{u.roles.map((r) => r.name).join(' · ') || 'کاربر'}</small>
                  <span className="pf-active-user-meta">
                    {detailed ? (
                      <>
                        <span><Activity size={12} /> {fa(u.actions ?? 0)} فعالیت</span>
                        <span><Clock size={12} /> {u.logged_in ? `آخرین ورود ${fmtDate(u.last_login_at)}` : 'هنوز وارد نشده'}</span>
                      </>
                    ) : (
                      <span><ShieldCheck size={12} /> {u.managed_count > 0 ? `${fa(u.managed_count)} طایفه تحت مدیریت` : 'کاربر پلتفرم'}</span>
                    )}
                  </span>
                </span>
              </a>
              {detailed && (
                <div className="pf-active-user-contact">
                  {u.email && <a href={`mailto:${u.email}`} dir="ltr" title="ایمیل"><Mail size={13} /> {u.email}</a>}
                  {u.phone && <a href={`tel:${u.phone}`} dir="ltr" title="تلفن"><Phone size={13} /> {u.phone}</a>}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

export function UserProfilePage({ id }: { id: string }) {
  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    // v1.24: authenticated — the server returns detailed=false for non-privileged viewers
    api<ProfileData>(`/api/active-users/${encodeURIComponent(id)}`)
      .then(setData)
      .catch((e) => setError(e.message || 'کاربر پیدا نشد'));
  }, [id]);
  useEffect(load, [load]);

  if (error) return <div className="pf-page"><a className="pf-back-link" href="#/active-users"><ArrowRight size={15} /> بازگشت به کاربران فعال</a><ErrorBox message={error} onRetry={load} /></div>;
  if (!data) return <div className="pf-page"><Spinner label="در حال دریافت صفحه‌ی کاربر…" /></div>;

  const { user, recent_actions, managed_clans, detailed } = data;
  return (
    <div className="pf-page pf-active-page pf-user-profile">
      <a className="pf-back-link" href="#/active-users"><ArrowRight size={15} /> بازگشت به کاربران فعال</a>
      <section className="pf-panel pf-user-hero">
        <span className="pf-active-avatar lg" aria-hidden="true">{initials(user.name)}</span>
        <div className="pf-user-hero-text">
          <span className="pf-kicker"><Users size={14} /> صفحه‌ی کاربر فعال</span>
          <h1>{user.name}</h1>
          <div className="pf-row gap-sm" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
            {user.is_most_active && <Badge tone="gold"><Crown size={12} /> فعال‌ترین کاربر</Badge>}
            <Badge tone="blue">رتبه‌ی {fa(user.rank || 0)}</Badge>
            {user.roles.map((r, i) => <Badge key={`${r.key}-${i}`} tone="violet">{r.name}</Badge>)}
          </div>
          {detailed ? (
            <div className="pf-user-contact-list">
              {user.email && <a className="pf-about-chip" href={`mailto:${user.email}`} dir="ltr"><Mail size={14} /> {user.email}</a>}
              {user.phone && <a className="pf-about-chip" href={`tel:${user.phone}`} dir="ltr"><Phone size={14} /> {user.phone}</a>}
              {user.logged_in && <span className="pf-about-chip"><Clock size={14} /> آخرین ورود: {fmtDate(user.last_login_at, true)}</span>}
            </div>
          ) : (
            <div className="pf-privacy-note" role="note"><Lock size={15} /> {PRIVACY_NOTE}</div>
          )}
        </div>
      </section>

      {detailed && (
        <div className="pf-stat-grid" style={{ marginBottom: 14 }}>
          <div className="pf-stat-card tone-gold"><span>فعالیت‌های ثبت‌شده</span><b>{fa(user.actions ?? 0)}</b></div>
          <div className="pf-stat-card tone-green"><span>طایفه‌های تحت مدیریت</span><b>{fa(user.managed_count)}</b></div>
          <div className="pf-stat-card tone-blue"><span>آخرین فعالیت</span><b style={{ fontSize: 15 }}>{fmtDate(user.last_action_at, true)}</b></div>
          <div className="pf-stat-card tone-violet"><span>عضویت از</span><b style={{ fontSize: 15 }}>{fmtDate(user.created_at)}</b></div>
        </div>
      )}

      <div className="pf-active-grid">
        <section className="pf-panel pf-active-section">
          <h2 className="pf-panel-title"><Award size={17} /> {detailed ? 'راه‌های ارتباطی' : 'طایفه‌های تحت مدیریت'}</h2>
          {detailed && (
            <ul className="pf-about-contact-list">
              <li>
                <span className="pf-about-contact-icon"><Mail size={15} /></span>
                <div><small>ایمیل</small>{user.email ? <a href={`mailto:${user.email}`} dir="ltr">{user.email}</a> : <span className="pf-muted">ثبت نشده</span>}</div>
              </li>
              <li>
                <span className="pf-about-contact-icon"><Phone size={15} /></span>
                <div><small>شماره تماس</small>{user.phone ? <a href={`tel:${user.phone}`} dir="ltr">{user.phone}</a> : <span className="pf-muted">ثبت نشده</span>}</div>
              </li>
            </ul>
          )}
          {managed_clans.length > 0 ? (
            <>
              {detailed && <h2 className="pf-panel-title" style={{ marginTop: 14 }}><ShieldCheck size={17} /> طایفه‌های تحت مدیریت</h2>}
              <div className="pf-row gap-sm" style={{ flexWrap: 'wrap' }}>
                {managed_clans.map((c) => <a key={c.id} className="pf-active-manager" href={`#/tribe/${c.id}`}><Layers size={13} /> {c.name}</a>)}
              </div>
            </>
          ) : (
            <div className="pf-empty"><Layers size={18} /> این کاربر طایفه‌ای را مدیریت نمی‌کند.</div>
          )}
        </section>

        <section className="pf-panel pf-active-section">
          <h2 className="pf-panel-title"><Activity size={17} /> فعالیت‌های اخیر</h2>
          {!detailed ? (
            <div className="pf-empty"><Lock size={18} /> {PRIVACY_NOTE}</div>
          ) : recent_actions.length === 0 ? (
            <div className="pf-empty"><Activity size={18} /> فعالیتی برای این کاربر ثبت نشده است.</div>
          ) : (
            <ul className="pf-active-actions">
              {recent_actions.map((a, i) => (
                <li key={i}>
                  <span className="pf-activity-dot" />
                  <span>{ACTION_LABELS[a.action] || a.action}</span>
                  <small>{fmtDate(a.created_at, true)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
