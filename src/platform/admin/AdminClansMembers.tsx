import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, Pencil, Plus, Search, ShieldCheck, Trash2, Users } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { CalendarDateInput } from '../CalendarDate';
import { Badge, DemoBadge, Empty, ErrorBox, fa, Field, fmtDate, Modal, Pagination, PRIVACY_LABELS, Spinner, STATUS_LABELS } from '../ui';
import { MemberEditModal } from '../MemberEditModal';

interface ClanRow {
  id: number;
  name: string;
  surname: string;
  village: string;
  region: 'east' | 'west';
  region_label?: string;
  description: string;
  color: string;
  verified: boolean;
  is_demo?: number | boolean;
  member_count: number;
  total_members?: number;
  pending_count?: number;
}
interface ClanPagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

/* ================================ Clans ================================ */

const EMPTY_CLAN = { name: '', surname: '', village: '', region: 'east', description: '', color: '#e8b56a', verified: true };

export function ClansTab() {
  const { user, can } = useAuth();
  // v1.24 access standard: creating, editing, deleting clans and bulk import/export are reserved for creator & super admin
  const isTop = Boolean(user?.is_top);
  const [data, setData] = useState<{ items: ClanRow[]; pagination: ClanPagination } | null>(null);
  const [page, setPage] = useState(1);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<ClanRow | 'new' | null>(null);
  const [form, setForm] = useState({ ...EMPTY_CLAN });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const importRef = useRef<HTMLInputElement>(null);
  const [membersClan, setMembersClan] = useState<ClanRow | null>(null);
  const [panelMembers, setPanelMembers] = useState<MemberRow[]>([]);
  const [panelLoading, setPanelLoading] = useState(false);
  const [panelError, setPanelError] = useState('');
  const [panelSearch, setPanelSearch] = useState('');
  const [panelStatus, setPanelStatus] = useState('');
  const [editMemberId, setEditMemberId] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (query.trim()) params.set('q', query.trim());
    if (region !== 'all') params.set('region', region);
    api<{ items: ClanRow[]; pagination: ClanPagination }>(`/api/clans?${params.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت طوایف'))
      .finally(() => setLoading(false));
  }, [page, query, region]);
  useEffect(load, [load]);

  const canEditClan = (_c: ClanRow) => isTop;

  const openNew = () => {
    setForm({ ...EMPTY_CLAN });
    setFormError('');
    setEditing('new');
  };
  const openEdit = (c: ClanRow) => {
    setForm({ name: c.name, surname: c.surname, village: c.village, region: c.region, description: c.description, color: c.color, verified: c.verified });
    setFormError('');
    setEditing(c);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      if (editing === 'new') await api('/api/clans', { method: 'POST', body: form });
      else if (editing) await api(`/api/clans/${editing.id}`, { method: 'PATCH', body: form });
      setEditing(null);
      load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (c: ClanRow) => {
    if (!window.confirm(`طایفه‌ی «${c.name}» و همه‌ی اعضای آن حذف شوند؟ این کار قابل بازگشت نیست.`)) return;
    try {
      await api(`/api/clans/${c.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openMembers = (c: ClanRow, q = panelSearch, st = panelStatus) => {
    setMembersClan(c);
    setPanelLoading(true);
    setPanelError('');
    const p = new URLSearchParams({ limit: '60' });
    if (q.trim()) p.set('q', q.trim());
    if (st) p.set('status', st);
    api<{ items: MemberRow[] }>(`/api/clans/${c.id}/members?${p.toString()}`)
      .then((r) => setPanelMembers(r.items))
      .catch((e) => { setPanelError((e as Error).message); setPanelMembers([]); })
      .finally(() => setPanelLoading(false));
  };
  const verifyPanelMember = async (m: MemberRow) => {
    try { await api(`/api/members/${m.id}/verify`, { method: 'POST' }); if (membersClan) openMembers(membersClan); } catch (e) { setPanelError((e as Error).message); }
  };
  const archivePanelMember = async (m: MemberRow) => {
    if (!window.confirm(`عضو «${m.full_name}» حذف (بایگانی) شود؟`)) return;
    try { await api(`/api/members/${m.id}`, { method: 'DELETE' }); if (membersClan) openMembers(membersClan); } catch (e) { setPanelError((e as Error).message); }
  };

  return (
    <div className="pf-tab">
      <div className="pf-toolbar">
        <div className="pf-search-box sm">
          <Search size={16} />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                setQuery(input);
              }
            }}
            placeholder="جستجوی نام طایفه یا روستا…"
          />
          <button
            type="button"
            className="pf-btn ghost sm"
            onClick={() => {
              setPage(1);
              setQuery(input);
            }}
          >
            جستجو
          </button>
        </div>
        {isTop && (
          <>
            <button type="button" className="pf-btn ghost" onClick={async () => { try { const res = await api<Response>('/api/export/all', { raw: true }); const blob = await res.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'nasab-all-data.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); } catch (e) { window.alert((e as Error).message); } }}>
              خروجی کل مجموعه
            </button>
            <button type="button" className="pf-btn ghost" onClick={() => importRef.current?.click()}>
              ورود دسته‌ای داده
            </button>
            <input ref={importRef} type="file" accept="application/json" style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { const body = JSON.parse(await f.text()); const r = await api<{ tribes: number; members: number }>('/api/import/all', { method: 'POST', body }); window.alert(`وارد شد: ${r.tribes} طایفه و ${r.members} عضو`); load(); } catch (err) { window.alert((err as Error).message); } e.target.value = ''; }} />
            <button type="button" className="pf-btn gold" onClick={openNew}>
              <Plus size={16} /> طایفه‌ی جدید
            </button>
          </>
        )}
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!data ? (
        <Spinner />
      ) : (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>شناسه</th>
                  <th>نام طایفه</th>
                  <th>روستا</th>
                  <th>اعضا (کل / عمومی)</th>
                  <th>در انتظار</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((c) => (
                  <tr key={c.id}>
                    <td>{fa(c.id)}</td>
                    <td>
                      <b>{c.name}</b> {c.is_demo ? <DemoBadge small /> : null}
                    </td>
                    <td>{c.village}</td>
                    <td>
                      {fa(c.total_members ?? c.member_count)} / {fa(c.member_count)}
                    </td>
                    <td>{c.pending_count ? <Badge tone="gold">{fa(c.pending_count)}</Badge> : '—'}</td>
                    <td>{c.verified ? <Badge tone="green">تأییدشده</Badge> : <Badge>در بررسی</Badge>}</td>
                    <td>
                      <div className="pf-actions">
                        <a className="pf-icon-btn" href={`#/clan/${c.id}`} title="کاوش سه‌بعدی" target="_blank" rel="noreferrer">
                          <Eye size={15} />
                        </a>
                        {can('members:read') && (user?.is_top || user?.is_super || user?.clan_ids.includes(c.id)) && (
                          <button type="button" className="pf-icon-btn" title="اعضای طایفه (مشاهده، تأیید، ویرایش)" onClick={() => { setPanelSearch(''); setPanelStatus(''); openMembers(c, '', ''); }}>
                            <Users size={15} />
                          </button>
                        )}
                        {canEditClan(c) && (
                          <button type="button" className="pf-icon-btn" title="ویرایش طایفه" onClick={() => openEdit(c)}>
                            <Pencil size={15} />
                          </button>
                        )}
                        {isTop && (
                          <button type="button" className="pf-icon-btn danger" title="حذف طایفه" onClick={() => remove(c)}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.items.length === 0 && <Empty>طایفه‌ای با این مشخصات پیدا نشد.</Empty>}
          <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} onPage={setPage} />
          {loading && <div className="pf-loading-line">در حال به‌روزرسانی…</div>}
        </div>
      )}

      {membersClan && (
        <Modal
          title={`اعضای ${membersClan.name}`}
          subtitle="مشاهده، تأیید و ویرایش اعضای این طایفه"
          onClose={() => setMembersClan(null)}
          wide
          footer={<button type="button" className="pf-btn ghost" onClick={() => setMembersClan(null)}>بستن</button>}
        >
          <div className="pf-row gap-sm" style={{ marginBottom: 10 }}>
            <div className="pf-search-box sm" style={{ flex: 1 }}>
              <Search size={15} />
              <input value={panelSearch} onChange={(e) => setPanelSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && membersClan && openMembers(membersClan)} placeholder="جستجوی نام، شغل یا محل زندگی…" />
              <button type="button" className="pf-btn ghost sm" onClick={() => membersClan && openMembers(membersClan)}>جستجو</button>
            </div>
            <select className="pf-select" value={panelStatus} onChange={(e) => { setPanelStatus(e.target.value); if (membersClan) openMembers(membersClan, panelSearch, e.target.value); }} aria-label="فیلتر وضعیت اعضا">
              <option value="">همه (به‌جز بایگانی)</option>
              <option value="verified">تأییدشده</option>
              <option value="pending">در انتظار تأیید</option>
              <option value="archived">بایگانی‌شده</option>
            </select>
          </div>
          {panelError && <ErrorBox message={panelError} />}
          {panelLoading ? <Spinner label="در حال دریافت اعضا…" /> : (
            <div className="pf-table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="pf-table">
                <thead><tr><th>نام</th><th>نسل</th><th>وضعیت</th><th>عملیات</th></tr></thead>
                <tbody>
                  {panelMembers.map((m) => (
                    <tr key={m.id} className={m.status === 'archived' ? 'is-archived' : ''}>
                      <td><b>{m.full_name}</b> {m.is_demo ? <DemoBadge small /> : null}<small className="pf-cell-sub">{m.residence || '—'} · {m.code || ''}</small></td>
                      <td>{fa((m.generation ?? 0) + 1)}</td>
                      <td><Badge tone={m.status === 'verified' ? 'green' : m.status === 'pending' ? 'gold' : 'neutral'}>{STATUS_LABELS[m.status] || m.status}</Badge></td>
                      <td>
                        <div className="pf-actions">
                          {isTop && m.status === 'pending' && (
                            <button type="button" className="pf-icon-btn ok" title="تأیید عضو" onClick={() => verifyPanelMember(m)}><CheckCircle2 size={16} /></button>
                          )}
                          {isTop && m.status !== 'archived' && (
                            <>
                              <button type="button" className="pf-icon-btn" title="ویرایش کارت و ارتباطات" onClick={() => setEditMemberId(m.id)}><Pencil size={15} /></button>
                              <button type="button" className="pf-icon-btn danger" title="حذف (بایگانی)" onClick={() => archivePanelMember(m)}><Trash2 size={15} /></button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {panelMembers.length === 0 && <Empty>عضوی با این مشخصات پیدا نشد.</Empty>}
            </div>
          )}
          <div style={{ marginTop: 10 }}><a className="pf-btn ghost sm" href="#/admin/members">مدیریت کامل در تب اعضا</a></div>
        </Modal>
      )}
      {editMemberId && (
        <MemberEditModal memberId={editMemberId} onClose={() => setEditMemberId(null)} onChanged={() => { load(); if (membersClan) openMembers(membersClan); }} />
      )}

      {editing && (
        <Modal
          title={editing === 'new' ? 'ایجاد طایفه‌ی جدید' : `ویرایش «${editing.name}»`}
          subtitle={editing === 'new' ? 'اطلاعات پایه‌ی طایفه را وارد کنید؛ اعضا پس از ایجاد از بخش «اعضا» افزوده می‌شوند.' : 'تغییرات در لاگ ممیزی ثبت می‌شود.'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setEditing(null)}>
                انصراف
              </button>
              <button type="submit" form="clan-form" className="pf-btn gold" disabled={saving}>
                {saving ? 'در حال ذخیره…' : 'ذخیره'}
              </button>
            </>
          }
        >
          <form id="clan-form" className="pf-form grid-2" onSubmit={save}>
            <Field label="نام طایفه">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثلاً طایفه‌ی بندپی" required />
            </Field>
            <Field label="نام خانوادگی طایفه">
              <input value={form.surname} onChange={(e) => setForm({ ...form, surname: e.target.value })} placeholder="مثلاً بندپی" required />
            </Field>
            <Field label="روستا / محل">
              <input value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} placeholder="مثلاً لاله‌بند" required />
            </Field>
            <Field label="رنگ طایفه" hint="برای نشانگرها و کارت‌ها">
              <input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
            </Field>
            <Field label="وضعیت تأیید">
              <select value={form.verified ? '1' : '0'} onChange={(e) => setForm({ ...form, verified: e.target.value === '1' })}>
                <option value="1">تأییدشده</option>
                <option value="0">در بررسی</option>
              </select>
            </Field>
            <Field label="معرفی طایفه" full>
              <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="پیشینه، محل سکونت و ویژگی‌های طایفه…" />
            </Field>
            {formError && <div className="pf-error is-full">{formError}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}

/* =============================== Members =============================== */

interface MemberRow {
  id: number;
  clan_id: number;
  code?: string | null;
  first_name: string;
  last_name: string;
  full_name: string;
  gender: 'male' | 'female';
  birth_date: string | null;
  death_date: string | null;
  generation: number;
  residence: string | null;
  occupation: string | null;
  bio: string | null;
  privacy: string;
  status: string;
  has_phone: boolean;
  has_national_id: boolean;
  phone: string | null;
  national_id: string | null;
  is_demo?: boolean;
  can_edit?: boolean;
}

const EMPTY_MEMBER = {
  first_name: '',
  last_name: '',
  gender: 'male',
  birth_date: '',
  death_date: '',
  generation: 0,
  residence: '',
  occupation: '',
  bio: '',
  privacy: 'public',
  status: 'pending',
  phone: '',
  national_id: '',
};

export function MembersTab() {
  const { user, can } = useAuth();
  const [clans, setClans] = useState<{ id: number; name: string; village: string }[]>([]);
  const [clanId, setClanId] = useState<number | null>(null);
  const [data, setData] = useState<{ items: MemberRow[]; pagination: ClanPagination; pii_unmasked: boolean } | null>(null);
  const [page, setPage] = useState(1);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<MemberRow | 'new' | null>(null);
  const [form, setForm] = useState({ ...EMPTY_MEMBER });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [editMemberId, setEditMemberId] = useState<number | null>(null);

  // load selectable clans (super: all 120; others: their scoped clans)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (user?.is_super) {
          const [p1, p2] = await Promise.all([api<{ items: any[] }>('/api/clans?limit=60&page=1'), api<{ items: any[] }>('/api/clans?limit=60&page=2')]);
          const all = [...p1.items, ...p2.items].map((c) => ({ id: c.id, name: c.name, village: c.village }));
          if (!alive) return;
          setClans(all);
          setClanId((cur) => cur ?? all[0]?.id ?? null);
        } else {
          const ids = user?.clan_ids || [];
          const rows = await Promise.all(ids.map((id) => api<{ clan: any }>(`/api/clans/${id}`).then((r) => r.clan).catch(() => null)));
          const list = rows.filter(Boolean).map((c: any) => ({ id: c.id, name: c.name, village: c.village }));
          if (!alive) return;
          setClans(list);
          setClanId((cur) => cur ?? list[0]?.id ?? null);
        }
      } catch {
        if (alive) setClans([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [user?.id, user?.is_super]);

  const load = useCallback(() => {
    if (!clanId) return;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (query.trim()) params.set('q', query.trim());
    if (status) params.set('status', status);
    api<{ items: MemberRow[]; pagination: ClanPagination; pii_unmasked: boolean }>(`/api/clans/${clanId}/members?${params.toString()}`)
      .then(setData)
      .catch((e) => {
        setError(e.message || 'خطا در دریافت اعضا');
        setData(null);
      })
      .finally(() => setLoading(false));
  }, [clanId, page, query, status]);
  useEffect(load, [load]);

  // v1.24 access standard: adding, editing, verifying and archiving members is reserved for the creator and super admin
  const isTop = Boolean(user?.is_top);
  const canWrite = isTop;
  const canVerify = isTop;
  const canPii = can('members:pii');
  const currentClan = useMemo(() => clans.find((c) => c.id === clanId), [clans, clanId]);

  const openNew = () => {
    setForm({ ...EMPTY_MEMBER, status: canVerify ? 'verified' : 'pending' });
    setFormError('');
    setEditing('new');
  };
  const openEdit = (m: MemberRow) => {
    setForm({
      first_name: m.first_name,
      last_name: m.last_name,
      gender: m.gender,
      birth_date: m.birth_date || '',
      death_date: m.death_date || '',
      generation: m.generation,
      residence: m.residence || '',
      occupation: m.occupation || '',
      bio: m.bio || '',
      privacy: m.privacy,
      status: m.status === 'archived' ? 'pending' : m.status,
      phone: '',
      national_id: '',
    });
    setFormError('');
    setEditing(m);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!clanId) return;
    setSaving(true);
    setFormError('');
    try {
      const body: Record<string, unknown> = {
        first_name: form.first_name,
        last_name: form.last_name,
        gender: form.gender,
        birth_date: form.birth_date || null,
        death_date: form.death_date || null,
        generation: Number(form.generation) || 0,
        residence: form.residence || null,
        occupation: form.occupation || null,
        bio: form.bio || null,
        privacy: form.privacy,
      };
      if (form.status !== 'archived') body.status = form.status;
      if (form.phone.trim()) body.phone = form.phone.trim();
      if (form.national_id.trim()) body.national_id = form.national_id.trim();
      if (editing === 'new') await api(`/api/clans/${clanId}/members`, { method: 'POST', body });
      else if (editing) await api(`/api/members/${editing.id}`, { method: 'PATCH', body });
      setEditing(null);
      load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const verify = async (m: MemberRow) => {
    try {
      await api(`/api/members/${m.id}/verify`, { method: 'POST' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const archive = async (m: MemberRow) => {
    if (!window.confirm(`عضو «${m.full_name}» بایگانی شود؟ (از شجره‌نامه‌ی عمومی حذف می‌شود ولی داده‌ها باقی می‌ماند)`)) return;
    try {
      await api(`/api/members/${m.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!clans.length) {
    return <Empty>هیچ طایفه‌ای در دامنه‌ی دسترسی شما وجود ندارد.</Empty>;
  }

  return (
    <div className="pf-tab">
      <div className="pf-toolbar">
        <select
          className="pf-select wide"
          value={clanId ?? ''}
          onChange={(e) => {
            setClanId(Number(e.target.value));
            setPage(1);
            setData(null);
          }}
          aria-label="انتخاب طایفه"
        >
          {clans.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} — {c.village} (#{c.id})
            </option>
          ))}
        </select>
        <div className="pf-search-box sm">
          <Search size={16} />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                setQuery(input);
              }
            }}
            placeholder="نام، شغل یا محل زندگی…"
          />
          <button
            type="button"
            className="pf-btn ghost sm"
            onClick={() => {
              setPage(1);
              setQuery(input);
            }}
          >
            جستجو
          </button>
        </div>
        <select
          className="pf-select"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="فیلتر وضعیت"
        >
          <option value="">همه (به‌جز بایگانی)</option>
          <option value="verified">تأییدشده</option>
          <option value="pending">در انتظار تأیید</option>
          <option value="archived">بایگانی‌شده</option>
        </select>
        {canWrite && (
          <button type="button" className="pf-btn gold" onClick={openNew}>
            <Plus size={16} /> افزودن عضو
          </button>
        )}
      </div>

      {!isTop && (
        <div className="pf-privacy-note" role="note">
          <ShieldCheck size={14} /> این بخش در حالت مشاهده است؛ افزودن، ویرایش، تأیید و بایگانی اعضا فقط برای مدیر کل و سازنده (امین جبّاری فیروزجاه) امکان‌پذیر است.
        </div>
      )}
      {!canPii && (
        <div className="pf-note">
          شماره تماس به‌صورت ماسک‌شده نمایش داده می‌شود و کد ملی مخفی است؛ برای مشاهده‌ی کامل به مجوز «مشاهده اطلاعات حساس» نیاز دارید.
        </div>
      )}
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && loading ? (
        <Spinner />
      ) : data ? (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>نام و نام خانوادگی</th>
                  <th>جنسیت</th>
                  <th>تولد / فوت</th>
                  <th>نسل</th>
                  <th>شغل</th>
                  <th>تماس</th>
                  <th>حریم خصوصی</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((m) => (
                  <tr key={m.id} className={m.status === 'archived' ? 'is-archived' : ''}>
                    <td>
                      <b>{m.full_name}</b> {m.is_demo ? <DemoBadge small /> : null}
                      <small className="pf-cell-sub">{m.residence || '—'}</small>
                    </td>
                    <td>{m.gender === 'male' ? 'آقا' : 'بانو'}</td>
                    <td>
                      {m.birth_date ? fa(m.birth_date) : '—'}
                      <small className="pf-cell-sub">{m.death_date ? `فوت: ${fa(m.death_date)}` : 'در قید حیات'}</small>
                    </td>
                    <td>{fa(m.generation + 1)}</td>
                    <td>{m.occupation || '—'}</td>
                    <td dir="ltr" className="pf-phone">
                      {m.phone || '—'}
                    </td>
                    <td>{PRIVACY_LABELS[m.privacy] || m.privacy}</td>
                    <td>
                      <Badge tone={m.status === 'verified' ? 'green' : m.status === 'pending' ? 'gold' : 'neutral'}>{STATUS_LABELS[m.status] || m.status}</Badge>
                    </td>
                    <td>
                      <div className="pf-actions">
                        {m.status === 'pending' && canVerify && (
                          <button type="button" className="pf-icon-btn ok" title="تأیید عضو" onClick={() => verify(m)}>
                            <CheckCircle2 size={16} />
                          </button>
                        )}
                        {canWrite && m.status !== 'archived' && (
                          <>
                            <button type="button" className="pf-icon-btn" title="ویرایش کارت و ارتباطات" onClick={() => setEditMemberId(m.id)}>
                              <Pencil size={15} />
                            </button>
                            <button type="button" className="pf-icon-btn danger" title="بایگانی" onClick={() => archive(m)}>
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
          {data.items.length === 0 && <Empty>عضوی با این مشخصات پیدا نشد.</Empty>}
          <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} onPage={setPage} />
          {loading && <div className="pf-loading-line">در حال به‌روزرسانی…</div>}
        </div>
      ) : null}

      {editMemberId && (
        <MemberEditModal memberId={editMemberId} onClose={() => setEditMemberId(null)} onChanged={() => { load(); }} />
      )}
      {editing && (
        <Modal
          title={editing === 'new' ? `افزودن عضو به ${currentClan?.name || 'طایفه'}` : `ویرایش «${editing.full_name}»`}
          subtitle="اطلاعات حساس (تلفن و کد ملی) به‌صورت رمزنگاری‌شده ذخیره می‌شود."
          onClose={() => setEditing(null)}
          wide
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setEditing(null)}>
                انصراف
              </button>
              <button type="submit" form="member-form" className="pf-btn gold" disabled={saving}>
                {saving ? 'در حال ذخیره…' : 'ذخیره‌ی عضو'}
              </button>
            </>
          }
        >
          <form id="member-form" className="pf-form grid-2" onSubmit={save}>
            <Field label="نام">
              <input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} required />
            </Field>
            <Field label="نام خانوادگی">
              <input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} required />
            </Field>
            <Field label="جنسیت">
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option value="male">آقا</option>
                <option value="female">بانو</option>
              </select>
            </Field>
            <Field label="نسل" hint="۰ برای بنیان‌گذاران">
              <input type="number" min={0} max={20} value={form.generation} onChange={(e) => setForm({ ...form, generation: Number(e.target.value) })} />
            </Field>
            <Field label="تاریخ تولد" hint="میلادی، شمسی یا قمری">
              <CalendarDateInput value={form.birth_date} onChange={(v) => setForm({ ...form, birth_date: v })} ariaLabel="تاریخ تولد" required />
            </Field>
            <Field label="تاریخ فوت" hint="خالی = در قید حیات">
              <CalendarDateInput value={form.death_date} onChange={(v) => setForm({ ...form, death_date: v })} ariaLabel="تاریخ فوت" />
            </Field>
            <Field label="شغل">
              <input value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} placeholder="مثلاً کشاورز، معلم، دانشجو" />
            </Field>
            <Field label="محل زندگی">
              <input value={form.residence} onChange={(e) => setForm({ ...form, residence: e.target.value })} placeholder="مثلاً لاله‌بند" />
            </Field>
            <Field label="شماره تماس (رمزنگاری‌شده)" hint={editing !== 'new' ? 'برای تغییر وارد کنید؛ خالی بگذارید تا تغییر نکند.' : 'اختیاری — مثال: ۰۹۱۲۱۲۳۴۵۶۷'}>
              <input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder={editing !== 'new' ? 'بدون تغییر' : '09121234567'} />
            </Field>
            <Field label="کد ملی (رمزنگاری‌شده)" hint={editing !== 'new' ? 'برای تغییر وارد کنید؛ خالی بگذارید تا تغییر نکند.' : 'اختیاری — ۱۰ رقم'}>
              <input dir="ltr" value={form.national_id} onChange={(e) => setForm({ ...form, national_id: e.target.value })} placeholder={editing !== 'new' ? 'بدون تغییر' : '1234567890'} />
            </Field>
            <Field label="حریم خصوصی">
              <select value={form.privacy} onChange={(e) => setForm({ ...form, privacy: e.target.value })}>
                <option value="public">عمومی (نمایش در شجره‌نامه‌ی عمومی)</option>
                <option value="members">فقط اعضای طایفه</option>
                <option value="private">خصوصی (فقط مدیران)</option>
              </select>
            </Field>
            <Field label="وضعیت">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={!canVerify && editing === 'new' ? false : !canVerify}>
                <option value="pending">در انتظار تأیید</option>
                <option value="verified">تأییدشده</option>
              </select>
            </Field>
            <Field label="یادداشت / زندگی‌نامه‌ی کوتاه" full>
              <textarea rows={3} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="خاطره، ویژگی یا توضیح کوتاه درباره‌ی این فرد…" />
            </Field>
            {formError && <div className="pf-error is-full">{formError}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}

void fmtDate;
