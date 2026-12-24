import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Award, Crown, Download, Edit3, GitBranch, MapPin, Orbit, Shield, Upload, Users } from 'lucide-react';
import { useRef } from 'react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { navigate } from '../router';
import { Badge, ErrorBox, fa, Field, Modal, Spinner } from '../ui';

interface Details {
  clan: { id: number; name: string; surname: string; village: string; region: 'east' | 'west'; description: string; color: string; verified: boolean; elders: string; surname_changes: string; village_id: number | null };
  elders: { id: number; full_name: string; code: string; occupation?: string; generation: number; birth_date?: string }[];
  surname_changes: string[];
  related_tribes: { id: number; name: string; surname: string; shared_members: number; note: string }[];
  village: { name: string; population: number; households: number };
  origin_tags: string[];
  martyrs: { name?: string; year?: string; note?: string }[];
  honors: { title?: string; person?: string; year?: string; note?: string }[];
  residences: { label: string; country: string; type: string }[];
  parent: { id: number; name: string } | null;
  sub_tribes: { id: number; name: string; surname: string; color: string }[];
  ethnicity: { id: number; name: string } | null;
  groups: { id: number; title: string; root_member_id: number | null; root_name?: string; note: string }[];
}

export function TribePage({ id }: { id: string }) {
  const { user, can } = useAuth();
  const [data, setData] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [members, setMembers] = useState<{ id: number; full_name: string; code: string; generation: number }[]>([]);
  const [villages, setVillages] = useState<{ id: number; name: string; region: string }[]>([]);
  const [form, setForm] = useState({ description: '', elders: [] as number[], surname_changes: '', village_id: '', origin_tags: '', martyrs: '', honors: '', residences: '', parent_clan_id: '', ethnicity_id: '', groups: '' });
  const [ethnicities, setEthnicities] = useState<{ id: number; name: string }[]>([]);
  const [allClans, setAllClans] = useState<{ id: number; name: string }[]>([]);
  const [membersList, setMembersList] = useState<any[]>([]);
  const [msgType, setMsgType] = useState<'ok' | 'err'>('ok');
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    setError('');
    api<Details>(`/api/clans/${id}/details`, { auth: false })
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت اطلاعات طایفه'));
  }, [id]);
  useEffect(load, [load]);

  useEffect(() => {
    api<{ items: { id: number; name: string }[] }>('/api/ethnicities', { auth: false }).then((r) => setEthnicities(r.items)).catch(() => undefined);
    api<{ items: { id: number; name: string }[] }>('/api/clans?limit=60&page=1', { auth: false }).then((r) => setAllClans(r.items)).catch(() => undefined);
  }, []);

  // v1.24 access standard: editing a tribe page (details, elders, groups, martyrs) is reserved for the creator and super admin
  const canEdit = Boolean(user?.is_top);

  const openEdit = async () => {
    if (!data) return;
    setFormError('');
    setForm({
      description: data.clan.description || '',
      elders: data.elders.map((e) => e.id),
      surname_changes: data.surname_changes.join('، '),
      village_id: data.clan.village_id ? String(data.clan.village_id) : '',
      origin_tags: (data.origin_tags || []).join('، '),
      martyrs: (data.martyrs || []).map((m) => [m.name, m.year, m.note].filter(Boolean).join(' | ')).join('\n'),
      honors: (data.honors || []).map((h) => [h.title, h.person, h.year, h.note].filter(Boolean).join(' | ')).join('\n'),
      residences: (data.residences || []).map((r) => [r.label, r.country, r.type].join(' | ')).join('\n'),
      parent_clan_id: data.parent?.id ? String(data.parent.id) : '',
      ethnicity_id: data.ethnicity?.id ? String(data.ethnicity.id) : '',
      groups: (data.groups || []).map((g) => [g.title, g.root_member_id || '', g.note || ''].join(' | ')).join('\n'),
    });
    setEditing(true);
    try {
      const [m, v] = await Promise.all([
        api<{ items: any[] }>(`/api/clans/${id}/members?limit=100`).catch(() => ({ items: [] })),
        // authenticated so the creator/super admin sees official phone numbers; other users receive them masked
        api<{ items: any[] }>('/api/villages'),
      ]);
      setMembers(m.items.map((x) => ({ id: x.id, full_name: x.full_name, code: x.code, generation: x.generation })));
      setMembersList(m.items);
      setVillages(v.items.map((x: any) => ({ id: x.id, name: x.name, region: '' })));
    } catch {
      /* ignore */
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      await api(`/api/clans/${id}/details`, {
        method: 'PATCH',
        body: {
          description: form.description,
          elders: form.elders,
          surname_changes: form.surname_changes.split(/[،,]/).map((s) => s.trim()).filter(Boolean),
          ...(form.village_id ? { village_id: Number(form.village_id) } : {}),
          origin_tags: form.origin_tags.split(/[،,]/).map((x) => x.trim()).filter(Boolean),
          martyrs: form.martyrs.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [name, year, note] = l.split('|').map((x) => x.trim()); return { name, year, note }; }),
          honors: form.honors.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [title, person, year, note] = l.split('|').map((x) => x.trim()); return { title, person, year, note }; }),
          residences: form.residences.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [label, country, type] = l.split('|').map((x) => x.trim()); return { label, country: country || 'ایران', type: type || 'سایر' }; }),
          parent_clan_id: form.parent_clan_id ? Number(form.parent_clan_id) : null,
          ethnicity_id: form.ethnicity_id ? Number(form.ethnicity_id) : null,
          groups: form.groups.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [title, root, note] = l.split('|').map((x) => x.trim()); return { title, root_member_id: root ? Number(root) : null, note: note || '' }; }),
        },
      });
      setEditing(false);
      setMsgType('ok');
      setMsg('اطلاعات طایفه ذخیره شد.');
      load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const exportTribe = async () => {
    try {
      const res = await fetch(`/api/clans/${id}/export`);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tribe-${data?.clan.surname || id}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      setMsgType('err');
      setMsg((e as Error).message);
    }
  };

  const importTribe = async (file: File) => {
    try {
      const text = await file.text();
      const body = JSON.parse(text);
      const r = await api<{ clan_id: number }>('/api/clans/import', { method: 'POST', body });
      navigate(`/tribe/${r.clan_id}`);
    } catch (e) {
      setMsgType('err');
      setMsg((e as Error).message);
    }
  };

  if (error) return <div className="pf-page"><ErrorBox message={error} onRetry={load} /></div>;
  if (!data) return <div className="pf-page"><Spinner label="در حال دریافت صفحه‌ی طایفه…" /></div>;
  const { clan } = data;

  return (
    <div className="pf-page pf-tribe-page">
      <a className="pf-back-link" href="#/clans">
        <ArrowLeft size={15} /> بازگشت به فهرست طوایف
      </a>

      <header className="pf-tribe-hero" style={{ ['--clan-color' as string]: clan.color }}>
        <div>
          <span className="pf-kicker">
            <Orbit size={14} /> صفحه‌ی جامع طایفه
          </span>
          <h1>{clan.name}</h1>
          <div className="pf-row gap-sm" style={{ margin: '8px 0' }}>
            <Badge tone="green">تأییدشده</Badge>
            <span className="pf-muted">
              <MapPin size={13} /> {data.village.name}
            </span>
          </div>
          <p className="pf-tribe-desc">{clan.description || 'توضیح جامعی برای این طایفه ثبت نشده است.'}</p>
        </div>
        <div className="pf-tribe-actions">
          {canEdit ? (
            <button type="button" className="pf-btn gold" onClick={openEdit}>
              <Edit3 size={15} /> ویرایش صفحه‌ی طایفه
            </button>
          ) : (
            <span className="pf-hint">ویرایش این صفحه فقط برای مدیر کل و سازنده امکان‌پذیر است.</span>
          )}
          <button type="button" className="pf-btn ghost" onClick={() => navigate(`/clan/${clan.id}`)}>
            <GitBranch size={15} /> کهکشان طایفه
          </button>
          <button type="button" className="pf-btn ghost" onClick={() => navigate('/galaxy')}>
            <Orbit size={15} /> کهکشان اصلی
          </button>
          <div className="pf-row gap-sm">
            <button type="button" className="pf-btn ghost sm" onClick={exportTribe}>
              <Download size={14} /> خروجی طایفه
            </button>
            {canEdit && (
              <>
                <button type="button" className="pf-btn ghost sm" onClick={() => fileRef.current?.click()}>
                  <Upload size={14} /> ورود طایفه
                </button>
                <input ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void importTribe(f); e.target.value = ''; }} />
              </>
            )}
          </div>
        </div>
      </header>

      {msg && <div className={`pf-note ${msgType === 'ok' ? 'green' : ''}`} style={{ marginBottom: 12 }}>{msg}</div>}
      {data.parent && <div className="pf-note" style={{ marginBottom: 12 }}>این طایفه زیرطایفه‌ی <a href={`#/tribe/${data.parent.id}`}>{data.parent.name}</a> است. {data.sub_tribes.length > 0 && `زیرطایفه‌های آن: ${data.sub_tribes.map((x) => x.name).join('، ')}`}</div>}
      {(data.origin_tags?.length || data.ethnicity) && (
        <div className="pf-row gap-sm" style={{ marginBottom: 12 }}>
          {data.ethnicity && <Badge tone="gold">قومیت: {data.ethnicity.name}</Badge>}
          {(data.origin_tags || []).map((t) => <Badge key={t} tone="violet">خاستگاه: {t}</Badge>)}
        </div>
      )}

      <div className="pf-stat-grid" style={{ marginBottom: 14 }}>
        <div className="pf-stat-card tone-gold">
          <span>جمعیت روستای {data.village.name}</span>
          <b>{fa(data.village.population.toLocaleString('en-US'))}</b>
        </div>
        <div className="pf-stat-card tone-blue">
          <span>خانوار روستا</span>
          <b>{fa(data.village.households.toLocaleString('en-US'))}</b>
        </div>
        <div className="pf-stat-card tone-green">
          <span>بزرگان طایفه</span>
          <b>{fa(data.elders.length)}</b>
        </div>
        <div className="pf-stat-card tone-violet">
          <span>طوایف خویشاوند</span>
          <b>{fa(data.related_tribes.length)}</b>
        </div>
      </div>

      <div className="pf-two-col">
        <section className="pf-panel">
          <h2 className="pf-panel-title">
            <Crown size={17} /> بزرگان طایفه
          </h2>
          {data.elders.length === 0 ? (
            <p className="pf-hint">هنوز بزرگ طایفه‌ای ثبت نشده است. {canEdit ? 'از دکمه‌ی ویرایش صفحه‌ی طایفه، بزرگان را انتخاب کنید.' : ''}</p>
          ) : (
            <div className="pf-elders">
              {data.elders.map((e) => (
                <div key={e.id} className="pf-elder">
                  <span className="pf-elder-avatar">{e.full_name.slice(0, 1)}</span>
                  <div>
                    <b>{e.full_name}</b>
                    <small>
                      نسل {fa(e.generation + 1)} {e.occupation ? `· ${e.occupation}` : ''}
                    </small>
                    <code dir="ltr">{e.code}</code>
                  </div>
                </div>
              ))}
            </div>
          )}

          {data.surname_changes.length > 0 && (
            <>
              <h2 className="pf-panel-title" style={{ marginTop: 20 }}>
                <Users size={17} /> نام خانوادگی‌های پیشین / تغییر یافته
              </h2>
              <div className="pf-row gap-sm">
                {data.surname_changes.map((s) => (
                  <Badge key={s} tone="violet">
                    {s}
                  </Badge>
                ))}
              </div>
              <p className="pf-hint">این طایفه در طول زمان نام خانوادگی خود را تغییر داده یا با نام‌های دیگری شناخته می‌شده است.</p>
            </>
          )}
        </section>

        <section className="pf-panel">
          <h2 className="pf-panel-title">
            <GitBranch size={17} /> پیوندهای فامیلی با سایر طوایف
          </h2>
          <p className="pf-hint" style={{ marginTop: 0 }}>این پیوندها نقاط مشترک نسبتی هستند که در کهکشان اصلی نیز به‌صورت خطوط نورانی به هم متصل می‌شوند.</p>
          <div className="pf-related-list">
            {data.related_tribes.slice(0, 10).map((r) => (
              <a key={r.id} className="pf-related-item" href={`#/tribe/${r.id}`}>
                <div>
                  <b>{r.name}</b>
                  <small>{r.note || 'پیوند فامیلی'}</small>
                </div>
                <Badge tone="gold">{fa(r.shared_members)} عضو مشترک</Badge>
              </a>
            ))}
          </div>
          {data.related_tribes.length === 0 && <p className="pf-hint">پیوند فامیلی ثبت نشده است.</p>}
        </section>
      </div>


      <div className="pf-two-col" style={{ marginTop: 14 }}>
        <section className="pf-panel">
          <h2 className="pf-panel-title"><Shield size={17} /> شهدا و افتخارات طایفه</h2>
          <h3 className="pf-kicker" style={{ marginBottom: 6 }}>شهدا</h3>
          {(data.martyrs || []).length === 0 ? <p className="pf-hint">شهیدی ثبت نشده است.</p> : (data.martyrs || []).map((m, i) => (
            <div key={i} className="pf-related-item" style={{ marginBottom: 6 }}>
              <div><b>{m.name || '—'}</b><small>{[m.year, m.note].filter(Boolean).join(' · ')}</small></div>
            </div>
          ))}
          <h3 className="pf-kicker" style={{ margin: '14px 0 6px' }}>مقام‌آوران و افتخارات</h3>
          {(data.honors || []).length === 0 ? <p className="pf-hint">موردی ثبت نشده است.</p> : (data.honors || []).map((h, i) => (
            <div key={i} className="pf-related-item" style={{ marginBottom: 6 }}>
              <div><b>{h.title || '—'}</b><small>{[h.person, h.year, h.note].filter(Boolean).join(' · ')}</small></div>
            </div>
          ))}
        </section>
        <section className="pf-panel">
          <h2 className="pf-panel-title"><MapPin size={17} /> سکونتگاه‌های طایفه</h2>
          {(data.residences || []).length === 0 ? <p className="pf-hint">سکونتگاهی ثبت نشده است.</p> : (
            <div className="pf-row gap-sm">
              {(data.residences || []).map((r, i) => <Badge key={i} tone="blue">{r.label} · {r.country} ({r.type})</Badge>)}
            </div>
          )}
          {(data.groups || []).length > 0 && (
            <>
              <h2 className="pf-panel-title" style={{ marginTop: 18 }}><GitBranch size={17} /> گروه‌های زیرمجموعه</h2>
              {data.groups.map((g) => (
                <div key={g.id} className="pf-related-item" style={{ marginBottom: 6 }}>
                  <div><b>{g.title}</b><small>فرد اصلی: {g.root_name || '—'} {g.note ? `· ${g.note}` : ''}</small></div>
                </div>
              ))}
            </>
          )}
          {canEdit && (
            <>
              <h2 className="pf-panel-title" style={{ marginTop: 18 }}><Users size={17} /> اعضای طایفه ({fa(membersList.length)} نفر)</h2>
              <div className="pf-ancient-members" style={{ maxHeight: 180 }}>
                {membersList.slice(0, 40).map((m) => <span key={m.id} className="pf-ancient-member">{m.full_name} <small dir="ltr">{m.code}</small></span>)}
              </div>
              <a className="pf-btn ghost sm" href="#/admin/members" style={{ marginTop: 8 }}>مدیریت کامل اعضا در پنل</a>
            </>
          )}
        </section>
      </div>

      {editing && (
        <Modal
          title={`ویرایش صفحه‌ی ${clan.name}`}
          subtitle="توضیح جامع، بزرگان، نام‌های خانوادگی پیشین و روستای طایفه"
          onClose={() => setEditing(false)}
          wide
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setEditing(false)}>
                انصراف
              </button>
              <button type="submit" form="tribe-form" className="pf-btn gold" disabled={saving}>
                {saving ? 'در حال ذخیره…' : 'ذخیره‌ی تغییرات'}
              </button>
            </>
          }
        >
          <form id="tribe-form" className="pf-form" onSubmit={save}>
            <Field label="توضیح جامع طایفه" hint="پیشینه، خاستگاه، بزرگان، مهاجرت‌ها و ویژگی‌های طایفه">
              <textarea rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <div className="pf-form grid-2">
              <Field label="روستای اصلی">
                <select value={form.village_id} onChange={(e) => setForm({ ...form, village_id: e.target.value })}>
                  <option value="">بدون تغییر</option>
                  {villages.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="نام خانوادگی‌های پیشین" hint="با ویرگول جدا کنید">
                <input value={form.surname_changes} onChange={(e) => setForm({ ...form, surname_changes: e.target.value })} placeholder="مثلاً بندپی‌پور، نَسَبی" />
              </Field>
            </div>
            <Field label={`بزرگان طایفه (${form.elders.length} نفر انتخاب شده)`} hint="حداکثر ۱۲ نفر از اعضای همین طایفه">
              <div className="pf-elder-picker">
                {members.slice(0, 60).map((m) => {
                  const on = form.elders.includes(m.id);
                  return (
                    <label key={m.id} className={`pf-elder-option ${on ? 'is-on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          setForm((f) => ({ ...f, elders: on ? f.elders.filter((x) => x !== m.id) : f.elders.length >= 12 ? f.elders : [...f.elders, m.id] }))
                        }
                      />
                      <span>{m.full_name}</span>
                      <small>نسل {fa(m.generation + 1)}</small>
                    </label>
                  );
                })}
                {members.length === 0 && <span className="pf-hint">فهرست اعضا در دسترس نیست.</span>}
              </div>
            </Field>
            <div className="pf-form grid-2">
              <Field label="قومیت">
                <select value={form.ethnicity_id} onChange={(e) => setForm({ ...form, ethnicity_id: e.target.value })}>
                  <option value="">بدون تغییر</option>
                  {ethnicities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </Field>
              <Field label="طایفه‌ی اصلی (زیرطایفه بودن)">
                <select value={form.parent_clan_id} onChange={(e) => setForm({ ...form, parent_clan_id: e.target.value })}>
                  <option value="">طایفه‌ی اصلی مستقل</option>
                  {allClans.filter((c) => String(c.id) !== id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            </div>
            <Field label="تگ‌های خاستگاه" hint="با ویرگول جدا کنید؛ مثلاً ادبون، افرابن، بندپی">
              <input value={form.origin_tags} onChange={(e) => setForm({ ...form, origin_tags: e.target.value })} />
            </Field>
            <Field label="شهدا" hint="هر خط یک شهید: نام | سال | توضیح">
              <textarea rows={3} value={form.martyrs} onChange={(e) => setForm({ ...form, martyrs: e.target.value })} placeholder="مثلاً محمد ادبون | ۱۳۶۵ | عملیات کربلای ۵" />
            </Field>
            <Field label="مقام‌آوران و افتخارات" hint="هر خط یک مورد: عنوان | فرد | سال | توضیح">
              <textarea rows={3} value={form.honors} onChange={(e) => setForm({ ...form, honors: e.target.value })} />
            </Field>
            <Field label="گروه‌های زیرمجموعه (بر اساس فرد اصلی)" hint="هر خط یک گروه: عنوان گروه | شناسه عددی عضو اصلی | توضیح">
              <textarea rows={3} value={form.groups} onChange={(e) => setForm({ ...form, groups: e.target.value })} placeholder="مثلاً گروه جباری | 1234 | شاخه‌ی ساکن افرابن" />
            </Field>
            <Field label="سکونتگاه‌ها" hint="هر خط یک مورد: نام محل | کشور | نوع (روستا/شهر/خارج از کشور).">
              <textarea rows={3} value={form.residences} onChange={(e) => setForm({ ...form, residences: e.target.value })} placeholder="افرابن، بندپی | ایران | روستا\nبابل | ایران | شهر\nهامبورگ | آلمان | خارج از کشور" />
            </Field>
            {formError && <div className="pf-error">{formError}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}
