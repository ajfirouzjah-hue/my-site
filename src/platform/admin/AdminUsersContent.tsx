import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Bell, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, Empty, ErrorBox, fa, Field, fmtDate, Modal, ROLE_LABELS, Spinner } from '../ui';

/* ================================ Users ================================ */

interface UserRow {
  id: number;
  email: string;
  name: string;
  status: string;
  last_login_at: string | null;
  roles: { key: string; name: string; clan_id: number | null; clan_name?: string | null }[];
}
interface RoleOpt {
  key: string;
  name: string;
}

const SCOPED_ROLES = ['clan_admin', 'editor', 'verifier'];

export function UsersTab() {
  const { user, can, refresh } = useAuth();
  const canManage = can('users:manage');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleOpt[]>([]);
  const [clans, setClans] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<UserRow | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', role_key: 'editor', clan_id: '', status: 'active' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    api<{ items: UserRow[] }>('/api/users')
      .then((r) => setUsers(r.items))
      .catch((e) => setError(e.message || 'خطا در دریافت کاربران'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (!canManage) return;
    let alive = true;
    (async () => {
      try {
        const r = await api<{ items: RoleOpt[] }>('/api/roles');
        if (alive) setRoles(r.items);
        const [p1, p2] = await Promise.all([api<{ items: any[] }>('/api/clans?limit=60&page=1'), api<{ items: any[] }>('/api/clans?limit=60&page=2')]);
        if (alive) setClans([...p1.items, ...p2.items].map((c) => ({ id: c.id, name: c.name })));
      } catch {
        /* roles list is optional for view-only users */
      }
    })();
    return () => {
      alive = false;
    };
  }, [canManage]);

  const openNew = () => {
    setForm({ name: '', email: '', password: '', role_key: 'editor', clan_id: '1', status: 'active' });
    setFormError('');
    setEditing('new');
  };
  const openEdit = (u: UserRow) => {
    const r = u.roles[0];
    setForm({ name: u.name, email: u.email, password: '', role_key: r?.key || 'member', clan_id: r?.clan_id ? String(r.clan_id) : '', status: u.status });
    setFormError('');
    setEditing(u);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const scoped = SCOPED_ROLES.includes(form.role_key);
      if (editing === 'new') {
        await api('/api/users', {
          method: 'POST',
          body: { name: form.name, email: form.email, password: form.password, role_key: form.role_key, clan_id: scoped ? Number(form.clan_id) : null },
        });
      } else if (editing) {
        const body: Record<string, unknown> = { name: form.name, status: form.status, role_key: form.role_key, clan_id: scoped ? Number(form.clan_id) : null };
        if (form.password) body.password = form.password;
        await api(`/api/users/${editing.id}`, { method: 'PATCH', body });
        if (editing.id === user?.id) await refresh();
      }
      setEditing(null);
      load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const scopedSelected = SCOPED_ROLES.includes(form.role_key);

  return (
    <div className="pf-tab">
      <div className="pf-toolbar">
        <span className="pf-muted">{fa(users.length)} کاربر در دامنه‌ی دسترسی شما</span>
        {canManage && (
          <button type="button" className="pf-btn gold" onClick={openNew}>
            <Plus size={16} /> کاربر جدید
          </button>
        )}
      </div>
      {!canManage && <div className="pf-note">شما فقط امکان مشاهده‌ی کاربران را دارید؛ مدیریت کاربران نیازمند مجوز «مدیریت کاربران» است.</div>}
      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && !users.length ? (
        <Spinner />
      ) : (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>نام</th>
                  <th>ایمیل</th>
                  <th>نقش و دامنه</th>
                  <th>وضعیت</th>
                  <th>آخرین ورود</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <b>{u.name}</b>
                      {u.id === user?.id && <small className="pf-cell-sub">(شما)</small>}
                    </td>
                    <td dir="ltr">{u.email}</td>
                    <td>
                      {u.roles.map((r, i) => (
                        <Badge key={i} tone={r.key === 'super_admin' ? 'gold' : 'blue'}>
                          {ROLE_LABELS[r.key] || r.name}
                          {r.clan_id ? ` · ${r.clan_name || `#${r.clan_id}`}` : ''}
                        </Badge>
                      ))}
                    </td>
                    <td>{u.status === 'active' ? <Badge tone="green">فعال</Badge> : <Badge tone="red">تعلیق‌شده</Badge>}</td>
                    <td>{u.last_login_at ? fmtDate(u.last_login_at, true) : '—'}</td>
                    <td>
                      {canManage ? (
                        <button type="button" className="pf-icon-btn" title="ویرایش کاربر" onClick={() => openEdit(u)}>
                          <Pencil size={15} />
                        </button>
                      ) : (
                        <span className="pf-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {users.length === 0 && <Empty>کاربری یافت نشد.</Empty>}
        </div>
      )}

      {editing && (
        <Modal
          title={editing === 'new' ? 'ایجاد کاربر جدید' : `ویرایش «${editing.name}»`}
          subtitle="گذرواژه باید حداقل ۱۰ نویسه و شامل حرف و رقم باشد."
          onClose={() => setEditing(null)}
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setEditing(null)}>
                انصراف
              </button>
              <button type="submit" form="user-form" className="pf-btn gold" disabled={saving}>
                {saving ? 'در حال ذخیره…' : 'ذخیره'}
              </button>
            </>
          }
        >
          <form id="user-form" className="pf-form grid-2" onSubmit={save}>
            <Field label="نام و نام خانوادگی">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="ایمیل">
              <input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} disabled={editing !== 'new'} required />
            </Field>
            <Field label={editing === 'new' ? 'گذرواژه' : 'گذرواژه‌ی جدید (اختیاری)'} hint={editing === 'new' ? 'حداقل ۱۰ نویسه، شامل حرف و رقم' : 'خالی = بدون تغییر'}>
              <input type="password" dir="ltr" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" required={editing === 'new'} />
            </Field>
            <Field label="نقش" hint={form.role_key === 'creator' ? 'نقش سازنده فقط توسط خود سازنده قابل اعطاست.' : undefined}>
              <select value={form.role_key} onChange={(e) => setForm({ ...form, role_key: e.target.value })}>
                {roles
                  // v1.24 access standard: the creator role is never offered to anyone else
                  .filter((r) => r.key !== 'creator' || Boolean(user?.is_creator))
                  .map((r) => (
                    <option key={r.key} value={r.key}>
                      {ROLE_LABELS[r.key] || r.name}
                    </option>
                  ))}
              </select>
            </Field>
            {scopedSelected && (
              <Field label="طایفه‌ی تحت مدیریت" hint="این کاربر فقط به داده‌های همین طایفه دسترسی دارد.">
                <select value={form.clan_id} onChange={(e) => setForm({ ...form, clan_id: e.target.value })} required>
                  <option value="">انتخاب طایفه…</option>
                  {clans.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (#{c.id})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {editing !== 'new' && (
              <Field label="وضعیت حساب">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="active">فعال</option>
                  <option value="suspended">تعلیق‌شده</option>
                </select>
              </Field>
            )}
            {formError && <div className="pf-error is-full">{formError}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}

/* =============================== Content =============================== */

interface PageRow {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  status: 'published' | 'draft';
  clan_id: number | null;
  clan_name?: string | null;
  author_name?: string;
  updated_at: string;
}

const EMPTY_PAGE = { title: '', slug: '', excerpt: '', body: '', status: 'published', clan_id: '' };

export function ContentTab() {
  const { user, can } = useAuth();
  const canManage = can('content:manage');
  const [pages, setPages] = useState<PageRow[]>([]);
  const [clans, setClans] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<PageRow | 'new' | null>(null);
  const [form, setForm] = useState({ ...EMPTY_PAGE });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    api<{ items: PageRow[] }>('/api/pages')
      .then((r) => setPages(r.items))
      .catch((e) => setError(e.message || 'خطا در دریافت صفحات'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (user?.is_super) {
          const [p1, p2] = await Promise.all([api<{ items: any[] }>('/api/clans?limit=60&page=1'), api<{ items: any[] }>('/api/clans?limit=60&page=2')]);
          if (alive) setClans([...p1.items, ...p2.items].map((c) => ({ id: c.id, name: c.name })));
        } else {
          const ids = user?.clan_ids || [];
          const rows = await Promise.all(ids.map((id) => api<{ clan: any }>(`/api/clans/${id}`).then((r) => r.clan).catch(() => null)));
          if (alive) setClans(rows.filter(Boolean).map((c: any) => ({ id: c.id, name: c.name })));
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      alive = false;
    };
  }, [user?.id, user?.is_super]);

  const canEditPage = (p: PageRow) => canManage && (user?.is_super || (p.clan_id !== null && Boolean(user?.clan_ids.includes(p.clan_id))));

  const openNew = () => {
    setForm({ ...EMPTY_PAGE, clan_id: user?.is_super ? '' : String(user?.clan_ids[0] ?? '') });
    setFormError('');
    setEditing('new');
  };
  const openEdit = (p: PageRow) => {
    setForm({ title: p.title, slug: p.slug, excerpt: p.excerpt || '', body: p.body, status: p.status, clan_id: p.clan_id ? String(p.clan_id) : '' });
    setFormError('');
    setEditing(p);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const body = {
        title: form.title,
        excerpt: form.excerpt,
        body: form.body,
        status: form.status,
        clan_id: form.clan_id ? Number(form.clan_id) : null,
        ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
      };
      if (editing === 'new') await api('/api/pages', { method: 'POST', body });
      else if (editing) await api(`/api/pages/${editing.id}`, { method: 'PATCH', body: { title: body.title, excerpt: body.excerpt, body: body.body, status: body.status } });
      setEditing(null);
      load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p: PageRow) => {
    if (!window.confirm(`صفحه‌ی «${p.title}» حذف شود؟`)) return;
    try {
      await api(`/api/pages/${p.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="pf-tab">
      <div className="pf-toolbar">
        <span className="pf-muted">{fa(pages.length)} صفحه</span>
        {canManage && (
          <button type="button" className="pf-btn gold" onClick={openNew}>
            <Plus size={16} /> صفحه‌ی جدید
          </button>
        )}
      </div>
      {!canManage && <div className="pf-note">شما فقط امکان مشاهده‌ی محتوا را دارید.</div>}
      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && !pages.length ? (
        <Spinner />
      ) : (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>عنوان</th>
                  <th>نشانی (slug)</th>
                  <th>دامنه</th>
                  <th>وضعیت</th>
                  <th>آخرین به‌روزرسانی</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {pages.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <b>{p.title}</b>
                      <small className="pf-cell-sub">{p.excerpt || '—'}</small>
                    </td>
                    <td dir="ltr" className="pf-phone">
                      {p.slug}
                    </td>
                    <td>{p.clan_id ? p.clan_name || `طایفه #${p.clan_id}` : 'سراسری'}</td>
                    <td>{p.status === 'published' ? <Badge tone="green">منتشرشده</Badge> : <Badge>پیش‌نویس</Badge>}</td>
                    <td>{fmtDate(p.updated_at)}</td>
                    <td>
                      <div className="pf-actions">
                        {p.status === 'published' && (
                          <a className="pf-icon-btn" href={`#/pages/${p.slug}`} title="مشاهده در سایت" target="_blank" rel="noreferrer">
                            ↗
                          </a>
                        )}
                        {canEditPage(p) && (
                          <>
                            <button type="button" className="pf-icon-btn" title="ویرایش" onClick={() => openEdit(p)}>
                              <Pencil size={15} />
                            </button>
                            <button type="button" className="pf-icon-btn danger" title="حذف" onClick={() => remove(p)}>
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages.length === 0 && <Empty>صفحه‌ای ثبت نشده است.</Empty>}
        </div>
      )}

      {editing && (
        <Modal
          title={editing === 'new' ? 'ایجاد صفحه‌ی محتوایی' : `ویرایش «${editing.title}»`}
          onClose={() => setEditing(null)}
          wide
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setEditing(null)}>
                انصراف
              </button>
              <button type="submit" form="page-form" className="pf-btn gold" disabled={saving}>
                {saving ? 'در حال ذخیره…' : 'ذخیره‌ی صفحه'}
              </button>
            </>
          }
        >
          <form id="page-form" className="pf-form grid-2" onSubmit={save}>
            <Field label="عنوان صفحه">
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            </Field>
            <Field label="نشانی یکتا (اختیاری)" hint="حروف کوچک انگلیسی، عدد و خط تیره">
              <input dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} disabled={editing !== 'new'} placeholder="مثلاً history-clan-1" />
            </Field>
            <Field label="دامنه">
              <select value={form.clan_id} onChange={(e) => setForm({ ...form, clan_id: e.target.value })} disabled={editing !== 'new'}>
                {user?.is_super && <option value="">سراسری (همه‌ی بازدیدکنندگان)</option>}
                {clans.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="وضعیت انتشار">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="published">منتشرشده</option>
                <option value="draft">پیش‌نویس</option>
              </select>
            </Field>
            <Field label="خلاصه" full>
              <input value={form.excerpt} onChange={(e) => setForm({ ...form, excerpt: e.target.value })} placeholder="یک جمله برای معرفی در فهرست" />
            </Field>
            <Field label="متن صفحه" full hint="پاراگراف‌ها را با یک خط خالی از هم جدا کنید.">
              <textarea rows={9} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
            </Field>
            {formError && <div className="pf-error is-full">{formError}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}

/* ============================ Notifications ============================ */

interface NotifRow {
  id: number;
  title: string;
  body: string;
  audience: string;
  clan_id: number | null;
  role_key: string | null;
  user_id: number | null;
  priority: string;
  created_at: string;
  author_name?: string;
  is_read: boolean;
}

const AUDIENCE_LABELS: Record<string, string> = { all: 'همه', clan: 'یک طایفه', role: 'یک نقش', user: 'یک کاربر' };
const PRIORITY_LABELS: Record<string, string> = { normal: 'عادی', important: 'مهم', urgent: 'فوری' };

export function NotificationsTab() {
  const { user, can, refresh } = useAuth();
  const canSend = can('notifications:send');
  const [items, setItems] = useState<NotifRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ title: '', body: '', audience: 'all', clan_id: '1', role_key: 'clan_admin', user_id: '', priority: 'normal' });
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [clans, setClans] = useState<{ id: number; name: string }[]>([]);
  const [users, setUsers] = useState<{ id: number; name: string }[]>([]);
  const [roles, setRoles] = useState<RoleOpt[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    api<{ items: NotifRow[] }>('/api/notifications')
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message || 'خطا در دریافت اطلاعیه‌ها'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (!canSend) return;
    let alive = true;
    (async () => {
      try {
        if (user?.is_super) {
          const [p1, p2, u, r] = await Promise.all([
            api<{ items: any[] }>('/api/clans?limit=60&page=1'),
            api<{ items: any[] }>('/api/clans?limit=60&page=2'),
            api<{ items: any[] }>('/api/users'),
            api<{ items: RoleOpt[] }>('/api/roles'),
          ]);
          if (!alive) return;
          setClans([...p1.items, ...p2.items].map((c) => ({ id: c.id, name: c.name })));
          setUsers(u.items.map((x) => ({ id: x.id, name: `${x.name} (${x.email})` })));
          setRoles(r.items);
        } else {
          setForm((f) => ({ ...f, audience: 'clan', clan_id: String(user?.clan_ids[0] ?? '') }));
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      alive = false;
    };
  }, [canSend, user?.id, user?.is_super]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setFormError('');
    setMsg('');
    try {
      const audience = user?.is_super ? form.audience : 'clan';
      const body: Record<string, unknown> = { title: form.title, body: form.body, priority: form.priority, audience };
      if (audience === 'clan') body.clan_id = Number(form.clan_id);
      if (audience === 'role') body.role_key = form.role_key;
      if (audience === 'user') body.user_id = Number(form.user_id);
      await api('/api/notifications', { method: 'POST', body });
      setMsg('اطلاعیه با موفقیت ارسال شد.');
      setForm({ ...form, title: '', body: '', priority: 'normal' });
      await refresh();
      load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const audienceText = (n: NotifRow) => {
    if (n.audience === 'all') return 'همه‌ی مخاطبان';
    if (n.audience === 'clan') return `طایفه #${n.clan_id}`;
    if (n.audience === 'role') return `نقش ${ROLE_LABELS[n.role_key || ''] || n.role_key}`;
    return `کاربر #${n.user_id}`;
  };

  return (
    <div className="pf-notif-layout">
      {canSend && (
        <form className="pf-panel pf-compose" onSubmit={send}>
          <h3 className="pf-panel-title">
            <Bell size={17} /> ارسال اطلاعیه‌ی جدید
          </h3>
          <Field label="عنوان">
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required placeholder="عنوان اطلاعیه" />
          </Field>
          <Field label="متن اطلاعیه">
            <textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required placeholder="متن پیام…" />
          </Field>
          <div className="pf-form grid-2">
            <Field label="مخاطب">
              <select value={user?.is_super ? form.audience : 'clan'} onChange={(e) => setForm({ ...form, audience: e.target.value })} disabled={!user?.is_super}>
                {user?.is_super && <option value="all">همه‌ی کاربران</option>}
                <option value="clan">یک طایفه</option>
                {user?.is_super && <option value="role">یک نقش</option>}
                {user?.is_super && <option value="user">یک کاربر</option>}
              </select>
            </Field>
            <Field label="اولویت">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="normal">عادی</option>
                <option value="important">مهم</option>
                <option value="urgent">فوری</option>
              </select>
            </Field>
            {(user?.is_super ? form.audience : 'clan') === 'clan' && (
              <Field label="طایفه‌ی مخاطب" full>
                <select value={form.clan_id} onChange={(e) => setForm({ ...form, clan_id: e.target.value })} disabled={!user?.is_super && user?.clan_ids.length === 1}>
                  {clans.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (#{c.id})
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {user?.is_super && form.audience === 'role' && (
              <Field label="نقش مخاطب" full>
                <select value={form.role_key} onChange={(e) => setForm({ ...form, role_key: e.target.value })}>
                  {roles.map((r) => (
                    <option key={r.key} value={r.key}>
                      {ROLE_LABELS[r.key] || r.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {user?.is_super && form.audience === 'user' && (
              <Field label="کاربر مخاطب" full>
                <select value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })} required>
                  <option value="">انتخاب کاربر…</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {formError && <div className="pf-error">{formError}</div>}
          {msg && <div className="pf-note green">{msg}</div>}
          <button type="submit" className="pf-btn gold" disabled={sending}>
            <Send size={15} /> {sending ? 'در حال ارسال…' : 'ارسال اطلاعیه'}
          </button>
        </form>
      )}

      <div className="pf-panel no-pad">
        <div className="pf-panel-head">
          <h3 className="pf-panel-title">اطلاعیه‌های قابل مشاهده برای شما</h3>
        </div>
        {error && <ErrorBox message={error} onRetry={load} />}
        {loading && !items.length ? (
          <Spinner />
        ) : items.length === 0 ? (
          <Empty>اطلاعیه‌ای وجود ندارد.</Empty>
        ) : (
          <div className="pf-notif-list">
            {items.map((n) => (
              <article key={n.id} className={`pf-notif-item is-${n.priority}`}>
                <div className="pf-notif-head">
                  <b>{n.title}</b>
                  <div className="pf-row gap-sm">
                    <Badge tone={n.priority === 'urgent' ? 'red' : n.priority === 'important' ? 'gold' : 'neutral'}>{PRIORITY_LABELS[n.priority]}</Badge>
                    <Badge tone="blue">{audienceText(n)}</Badge>
                  </div>
                </div>
                <p>{n.body}</p>
                <small>
                  {fmtDate(n.created_at, true)} {n.author_name ? `· ${n.author_name}` : ''} {n.is_read ? '· خوانده‌شده' : '· خوانده‌نشده'}
                </small>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
