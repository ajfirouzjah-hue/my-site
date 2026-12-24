import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link2, Search, Trash2, Unlink, UserPlus } from 'lucide-react';
import { api } from './api';
import { CalendarDateInput } from './CalendarDate';
import { Badge, ErrorBox, Field, Spinner } from './ui';

interface RelMember { id: number; full_name: string; code?: string; gender?: string; birth_date?: string; generation?: number }
interface RelRow { id: number; type: string; direction: string; label: string; member: RelMember }
interface MemberFull {
  id: number; clan_id: number; code?: string | null; first_name: string; last_name: string; full_name?: string; gender: string;
  birth_date?: string | null; death_date?: string | null; generation: number; residence?: string | null; residence_country?: string; residence_type?: string;
  occupation?: string | null; bio?: string | null; privacy: string; status: string; phone?: string | null; national_id?: string | null;
}
interface Detail { member: MemberFull; clan: { id: number; name: string }; relations: RelRow[]; can_edit: boolean }
interface SearchRow { id: number; full_name: string; first_name: string; last_name: string; father_name?: string | null; gender?: string; birth_date?: string; code?: string; clan_name?: string; generation?: number }

const REL_TYPES: { key: string; label: string }[] = [
  { key: 'spouse', label: 'همسر' },
  { key: 'child', label: 'فرزند' },
  { key: 'parent', label: 'والد' },
  { key: 'sibling', label: 'خواهر / برادر' },
  { key: 'son_in_law', label: 'داماد' },
];

/**
 * Direct in-place editor for a person card:
 *  - edits all core fields including first/last name (with 3-calendar dates)
 *  - advanced search (first name / last name / father name) to link existing relatives
 *  - creates and links a new relative (spouse, child, parent, sibling, son-in-law)
 *  - disconnects a relation or archives the linked member
 */
export function MemberEditModal({ memberId, onClose, onChanged, onNotify }: { memberId: number; onClose: () => void; onChanged?: () => void; onNotify?: (m: string) => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ first_name: '', last_name: '', gender: 'male', birth_date: '', death_date: '', generation: 0, residence: '', residence_country: 'ایران', residence_type: 'روستا', occupation: '', bio: '', privacy: 'public', status: 'verified' });
  // relation linking state
  const [relType, setRelType] = useState('spouse');
  const [sf, setSf] = useState({ first_name: '', last_name: '', father_name: '' });
  const [results, setResults] = useState<SearchRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [newRel, setNewRel] = useState({ first_name: '', last_name: '', gender: 'male', birth_date: '', occupation: '' });
  const [daughterId, setDaughterId] = useState('');
  const [linking, setLinking] = useState(false);
  // v1.8: transfer between clans + bulk family creation
  const [clansList, setClansList] = useState<{ id: number; name: string }[]>([]);
  const [targetClanId, setTargetClanId] = useState('');
  const [withDependents, setWithDependents] = useState(true);
  const [transferring, setTransferring] = useState(false);
  const [famSpouse, setFamSpouse] = useState({ first_name: '', last_name: '', gender: 'female' });
  const [famChildren, setFamChildren] = useState<{ first_name: string; last_name: string; gender: string }[]>([{ first_name: '', last_name: '', gender: 'male' }]);
  const [addingFamily, setAddingFamily] = useState(false);

  const load = useCallback(() => {
    setError('');
    api<Detail>(`/api/members/${memberId}`)
      .then((d) => {
        setData(d);
        const m = d.member;
        setForm({
          first_name: m.first_name || '', last_name: m.last_name || '', gender: m.gender || 'male', birth_date: m.birth_date || '', death_date: m.death_date || '',
          generation: m.generation ?? 0, residence: m.residence || '', residence_country: m.residence_country || 'ایران', occupation: m.occupation || '',
          bio: m.bio || '', privacy: m.privacy || 'public', status: m.status === 'archived' ? 'verified' : m.status || 'verified', residence_type: m.residence_type || 'روستا',
        });
      })
      .catch((e) => setError(e.message || 'خطا در دریافت عضو'));
  }, [memberId]);
  useEffect(load, [load]);
  useEffect(() => {
    Promise.all([api<{ items: any[] }>('/api/clans?limit=60&page=1', { auth: false }), api<{ items: any[] }>('/api/clans?limit=60&page=2', { auth: false })])
      .then(([p1, p2]) => setClansList([...p1.items, ...p2.items].map((c) => ({ id: c.id, name: c.name }))))
      .catch(() => setClansList([]));
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true); setError(''); setMsg('');
    try {
      await api(`/api/members/${memberId}`, { method: 'PATCH', body: { ...form, generation: Number(form.generation) || 0, birth_date: form.birth_date || null, death_date: form.death_date || null } });
      setMsg('کارت عضو ویرایش شد.');
      onNotify?.('کارت عضو ویرایش شد.');
      onChanged?.();
      load();
    } catch (err) { setError((err as Error).message); } finally { setSaving(false); }
  };

  const searchPeople = async () => {
    if (!data) return;
    setSearching(true); setError('');
    try {
      const p = new URLSearchParams({ clan_id: String(data.clan.id), limit: '20' });
      if (sf.first_name.trim()) p.set('first_name', sf.first_name.trim());
      if (sf.last_name.trim()) p.set('last_name', sf.last_name.trim());
      if (sf.father_name.trim()) p.set('father_name', sf.father_name.trim());
      const r = await api<{ items: SearchRow[] }>(`/api/search/people/advanced?${p.toString()}`);
      setResults(r.items);
    } catch (e) { setError((e as Error).message); } finally { setSearching(false); }
  };

  const linkExisting = async (target: SearchRow) => {
    setLinking(true); setError(''); setMsg('');
    try {
      await api(`/api/members/${memberId}/relations`, { method: 'POST', body: { rel_type: relType, target_id: target.id, ...(relType === 'son_in_law' && daughterId ? { daughter_id: Number(daughterId) } : {}) } });
      setMsg(`«${target.full_name}» به‌عنوان ${REL_TYPES.find((x) => x.key === relType)?.label} متصل شد.`);
      setResults([]);
      onChanged?.();
      load();
    } catch (e) { setError((e as Error).message); } finally { setLinking(false); }
  };

  const linkNew = async () => {
    if (!newRel.first_name.trim()) { setError('نام عضو جدید را وارد کنید.'); return; }
    setLinking(true); setError(''); setMsg('');
    try {
      await api(`/api/members/${memberId}/relations`, {
        method: 'POST',
        body: {
          rel_type: relType,
          new_member: { ...newRel, gender: relType === 'son_in_law' ? 'male' : newRel.gender, birth_date: newRel.birth_date || null },
          ...(relType === 'son_in_law' && daughterId ? { daughter_id: Number(daughterId) } : {}),
        },
      });
      setMsg('عضو جدید ساخته و متصل شد.');
      setNewRel({ first_name: '', last_name: '', gender: 'male', birth_date: '', occupation: '' });
      onChanged?.();
      load();
    } catch (e) { setError((e as Error).message); } finally { setLinking(false); }
  };

  const transfer = async () => {
    if (!targetClanId) { setError('طایفه‌ی مقصد را انتخاب کنید.'); return; }
    if (!window.confirm('انتقال عضو (و در صورت انتخاب، همسر و فرزندان) به طایفه‌ی دیگر انجام شود؟')) return;
    setTransferring(true); setError(''); setMsg('');
    try {
      const r = await api<{ moved: number; target_clan: { name: string } }>(`/api/members/${memberId}/transfer`, { method: 'POST', body: { target_clan_id: Number(targetClanId), with_dependents: withDependents } });
      onNotify?.(`${r.moved} عضو به ${r.target_clan.name} منتقل شد.`);
      onChanged?.();
      onClose();
    } catch (e) { setError((e as Error).message); } finally { setTransferring(false); }
  };

  const addFamily = async () => {
    const spouse = famSpouse.first_name.trim() ? famSpouse : null;
    const children = famChildren.filter((c) => c.first_name.trim());
    if (!spouse && children.length === 0) { setError('نام همسر یا حداقل یک فرزند را وارد کنید.'); return; }
    setAddingFamily(true); setError(''); setMsg('');
    try {
      const r = await api<{ created: { full_name: string; role: string }[] }>(`/api/members/${memberId}/add-family`, { method: 'POST', body: { spouse, children } });
      setMsg(`${r.created.length} عضو ساخته و ارتباطاتشان ثبت شد: ${r.created.map((c) => c.full_name).join('، ')}`);
      onNotify?.(`${r.created.length} عضو جدید به خانواده اضافه شد.`);
      setFamSpouse({ first_name: '', last_name: '', gender: 'female' });
      setFamChildren([{ first_name: '', last_name: '', gender: 'male' }]);
      onChanged?.();
      load();
    } catch (e) { setError((e as Error).message); } finally { setAddingFamily(false); }
  };

  const unlink = async (r: RelRow) => {
    if (!window.confirm(`ارتباط «${r.member.full_name}» قطع شود؟`)) return;
    try { await api(`/api/relations/${r.id}`, { method: 'DELETE' }); setMsg('ارتباط قطع شد.'); onChanged?.(); load(); } catch (e) { setError((e as Error).message); }
  };
  const archiveRel = async (r: RelRow) => {
    if (!window.confirm(`عضو «${r.member.full_name}» حذف (بایگانی) شود؟`)) return;
    try { await api(`/api/members/${r.member.id}`, { method: 'DELETE' }); setMsg('عضو حذف (بایگانی) شد.'); onChanged?.(); load(); } catch (e) { setError((e as Error).message); }
  };

  const daughters = (data?.relations || []).filter((r) => r.label === 'دختر');

  return (
    <div className="pf-modal-backdrop" onMouseDown={onClose} role="presentation">
      <div className="pf-modal is-wide" role="dialog" aria-modal="true" aria-label="ویرایش کارت عضو" onMouseDown={(e) => e.stopPropagation()} dir="rtl">
        <div className="pf-modal-head">
          <div>
            <h3>ویرایش کارت عضو</h3>
            <p>{data ? `${data.member.first_name} ${data.member.last_name} · ${data.clan.name} · ${data.member.code || ''}` : 'در حال دریافت اطلاعات…'}</p>
          </div>
          <button type="button" className="pf-icon-btn" onClick={onClose} aria-label="بستن">✕</button>
        </div>
        <div className="pf-modal-body">
          {!data && !error && <Spinner label="در حال دریافت کارت عضو…" />}
          {error && !data && <ErrorBox message={error} onRetry={load} />}
          {data && (
            <>
              {!data.can_edit && (
                <div className="pf-note" style={{ marginBottom: 10 }}>
                  شما دسترسی ویرایش این طایفه را ندارید.
                </div>
              )}
              <form className="pf-form" onSubmit={save}>
                <div className="pf-form grid-2">
                  <Field label="نام"><input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} disabled={!data.can_edit} required /></Field>
                  <Field label="نام خانوادگی"><input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} disabled={!data.can_edit} required /></Field>
                  <Field label="جنسیت"><select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} disabled={!data.can_edit}><option value="male">آقا</option><option value="female">بانو</option></select></Field>
                  <Field label="نسل"><input type="number" min={0} max={20} value={form.generation} onChange={(e) => setForm({ ...form, generation: Number(e.target.value) })} disabled={!data.can_edit} /></Field>
                  <Field label="تاریخ تولد"><CalendarDateInput value={form.birth_date} onChange={(v) => setForm({ ...form, birth_date: v })} ariaLabel="تاریخ تولد" required /></Field>
                  <Field label="تاریخ فوت"><CalendarDateInput value={form.death_date} onChange={(v) => setForm({ ...form, death_date: v })} ariaLabel="تاریخ فوت" /></Field>
                  <Field label="شغل"><input value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} disabled={!data.can_edit} /></Field>
                  <Field label="محل سکونت"><input value={form.residence} onChange={(e) => setForm({ ...form, residence: e.target.value })} disabled={!data.can_edit} /></Field>
                  <Field label="کشور سکونت"><input value={form.residence_country} onChange={(e) => setForm({ ...form, residence_country: e.target.value })} disabled={!data.can_edit} /></Field>
                  <Field label="نوع سکونت‌گاه"><select value={form.residence_type} onChange={(e) => setForm({ ...form, residence_type: e.target.value })} disabled={!data.can_edit}>{['روستا','بخش','شهر','شهرستان','استان','خارج از ایران','شخصی'].map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
                  <Field label="حریم خصوصی"><select value={form.privacy} onChange={(e) => setForm({ ...form, privacy: e.target.value })} disabled={!data.can_edit}><option value="public">عمومی</option><option value="members">اعضای طایفه</option><option value="private">خصوصی</option></select></Field>
                  <Field label="وضعیت تأیید"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} disabled={!data.can_edit}><option value="verified">تأییدشده</option><option value="pending">در انتظار تأیید</option></select></Field>
                </div>
                <Field label="یادداشت / زندگی‌نامه"><textarea rows={2} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} disabled={!data.can_edit} /></Field>
                <div className="pf-row gap">
                  <button type="submit" className="pf-btn gold" disabled={!data.can_edit || saving}>{saving ? 'در حال ذخیره…' : 'ذخیره‌ی تغییرات کارت'}</button>
                  {data.member.code && <span className="pf-muted">کد شناسه: <code dir="ltr">{data.member.code}</code></span>}
                </div>
              </form>

              <hr style={{ border: 'none', borderTop: '1px dashed var(--line-2)', margin: '14px 0' }} />
              <h4 className="pf-panel-title"><Link2 size={16} /> اعضای متصل ({data.relations.length})</h4>
              <div className="pf-rel-results" style={{ maxHeight: 220 }}>
                {data.relations.map((r) => (
                  <div key={r.id} className="pf-rel-person" style={{ cursor: 'default' }}>
                    <Badge tone={r.type === 'spouse' ? 'gold' : 'blue'}>{r.label}</Badge>
                    <span className="pf-rel-person-main"><b>{r.member.full_name}</b><small dir="ltr">{r.member.code || ''}</small></span>
                    {data.can_edit && (
                      <>
                        <button type="button" className="pf-icon-btn danger" title="قطع ارتباط" onClick={() => unlink(r)}><Unlink size={14} /></button>
                        <button type="button" className="pf-icon-btn danger" title="حذف عضو (بایگانی)" onClick={() => archiveRel(r)}><Trash2 size={14} /></button>
                      </>
                    )}
                  </div>
                ))}
                {data.relations.length === 0 && <span className="pf-hint">هنوز عضوی متصل نشده است.</span>}
              </div>

              {data.can_edit && (
                <>
                  <hr style={{ border: 'none', borderTop: '1px dashed var(--line-2)', margin: '14px 0' }} />
                  <h4 className="pf-panel-title"><UserPlus size={16} /> افزودن / اتصال عضو جدید یا موجود</h4>
                  <div className="pf-row gap-sm" style={{ marginBottom: 8 }}>
                    {REL_TYPES.map((t) => (
                      <button key={t.key} type="button" className={`pf-btn sm ${relType === t.key ? 'gold' : 'ghost'}`} onClick={() => { setRelType(t.key); setResults([]); }}>{t.label}</button>
                    ))}
                  </div>
                  {relType === 'son_in_law' && (
                    <Field label="دختر این عضو (همسر جدید به او متصل می‌شود)" hint="اگر خالی بماند، اولین دختر ثبت‌شده انتخاب می‌شود؛ اگر خود عضو بانو باشد، به خودش متصل می‌شود.">
                      <select value={daughterId} onChange={(e) => setDaughterId(e.target.value)}>
                        <option value="">انتخاب خودکار</option>
                        {daughters.map((d) => <option key={d.member.id} value={d.member.id}>{d.member.full_name}</option>)}
                        {data.member.gender === 'female' && <option value={data.member.id}>{data.member.first_name} {data.member.last_name} (خود عضو)</option>}
                      </select>
                    </Field>
                  )}
                  <div className="pf-panel" style={{ padding: 12, marginTop: 8 }}>
                    <b style={{ fontSize: 12 }}>جستجوی پیشرفته‌ی اعضا (نام، نام خانوادگی، نام پدر) در طایفه‌ی {data.clan.name}</b>
                    <div className="pf-row gap-sm" style={{ marginTop: 8 }}>
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام" value={sf.first_name} onChange={(e) => setSf({ ...sf, first_name: e.target.value })} aria-label="نام" />
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام خانوادگی" value={sf.last_name} onChange={(e) => setSf({ ...sf, last_name: e.target.value })} aria-label="نام خانوادگی" />
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام پدر" value={sf.father_name} onChange={(e) => setSf({ ...sf, father_name: e.target.value })} aria-label="نام پدر" />
                      <button type="button" className="pf-btn gold sm" onClick={searchPeople} disabled={searching}><Search size={13} /> {searching ? '…' : 'جستجو'}</button>
                    </div>
                    {results.length > 0 && (
                      <div className="pf-rel-results" style={{ maxHeight: 170, marginTop: 8 }}>
                        {results.map((p) => (
                          <div key={p.id} className="pf-rel-person" style={{ cursor: 'default' }}>
                            <span className="pf-rel-person-main"><b>{p.full_name}</b><small>{p.father_name ? `فرزند ${p.father_name}` : 'نام پدر ثبت نشده'} · {p.code}</small></span>
                            <button type="button" className="pf-btn gold sm" disabled={linking} onClick={() => linkExisting(p)}>اتصال</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="pf-panel" style={{ padding: 12, marginTop: 8 }}>
                    <b style={{ fontSize: 12 }}>یا ساخت عضو جدید و اتصال به‌عنوان «{REL_TYPES.find((x) => x.key === relType)?.label}»</b>
                    <div className="pf-row gap-sm" style={{ marginTop: 8 }}>
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام" value={newRel.first_name} onChange={(e) => setNewRel({ ...newRel, first_name: e.target.value })} />
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام خانوادگی" value={newRel.last_name} onChange={(e) => setNewRel({ ...newRel, last_name: e.target.value })} />
                      {relType !== 'son_in_law' && (
                        <select className="pf-select" value={newRel.gender} onChange={(e) => setNewRel({ ...newRel, gender: e.target.value })}><option value="male">آقا</option><option value="female">بانو</option></select>
                      )}
                      <button type="button" className="pf-btn ghost sm" disabled={linking} onClick={linkNew}><UserPlus size={13} /> ساخت و اتصال</button>
                    </div>
                  </div>
                </>
              )}
              {data.can_edit && (
                <>
                  <hr style={{ border: 'none', borderTop: '1px dashed var(--line-2)', margin: '14px 0' }} />
                  <h4 className="pf-panel-title"><UserPlus size={16} /> افزودن یک‌جای اعضای خانواده‌ی این عضو</h4>
                  <p className="pf-hint" style={{ marginTop: 0 }}>با انتخاب کارت این عضو (مثلاً دختر خانواده) می‌توانید همسر و فرزندانش را یک‌جا بسازید؛ ارتباط همسری و والد-فرزندی به‌صورت خودکار برای همه ثبت می‌شود.</p>
                  <div className="pf-panel" style={{ padding: 12, marginTop: 8 }}>
                    <b style={{ fontSize: 12 }}>همسر جدید (اختیاری)</b>
                    <div className="pf-row gap-sm" style={{ marginTop: 8 }}>
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام همسر" value={famSpouse.first_name} onChange={(e) => setFamSpouse({ ...famSpouse, first_name: e.target.value })} />
                      <input className="pf-select" style={{ flex: 1, minWidth: 90 }} placeholder="نام خانوادگی" value={famSpouse.last_name} onChange={(e) => setFamSpouse({ ...famSpouse, last_name: e.target.value })} />
                      <select className="pf-select" value={famSpouse.gender} onChange={(e) => setFamSpouse({ ...famSpouse, gender: e.target.value })}><option value="female">بانو</option><option value="male">آقا</option></select>
                    </div>
                  </div>
                  <div className="pf-panel" style={{ padding: 12, marginTop: 8 }}>
                    <div className="pf-row gap-sm" style={{ justifyContent: 'space-between' }}>
                      <b style={{ fontSize: 12 }}>فرزندان جدید</b>
                      <button type="button" className="pf-btn ghost sm" onClick={() => setFamChildren((c) => [...c, { first_name: '', last_name: '', gender: 'male' }].slice(0, 12))}>+ افزودن فرزند</button>
                    </div>
                    {famChildren.map((c, i) => (
                      <div key={i} className="pf-row gap-sm" style={{ marginTop: 8 }}>
                        <input className="pf-select" style={{ flex: 1, minWidth: 80 }} placeholder={`نام فرزند ${i + 1}`} value={c.first_name} onChange={(e) => setFamChildren((list) => list.map((x, j) => j === i ? { ...x, first_name: e.target.value } : x))} />
                        <input className="pf-select" style={{ flex: 1, minWidth: 80 }} placeholder="نام خانوادگی" value={c.last_name} onChange={(e) => setFamChildren((list) => list.map((x, j) => j === i ? { ...x, last_name: e.target.value } : x))} />
                        <select className="pf-select" value={c.gender} onChange={(e) => setFamChildren((list) => list.map((x, j) => j === i ? { ...x, gender: e.target.value } : x))}><option value="male">آقا</option><option value="female">بانو</option></select>
                        {famChildren.length > 1 && <button type="button" className="pf-icon-btn danger" title="حذف ردیف" onClick={() => setFamChildren((list) => list.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}
                      </div>
                    ))}
                  </div>
                  <div className="pf-row gap-sm" style={{ marginTop: 8 }}>
                    <button type="button" className="pf-btn gold" disabled={addingFamily} onClick={addFamily}>{addingFamily ? 'در حال ساخت…' : 'ساخت همسر و فرزندان و ثبت ارتباطات'}</button>
                  </div>

                  <hr style={{ border: 'none', borderTop: '1px dashed var(--line-2)', margin: '14px 0' }} />
                  <h4 className="pf-panel-title"><Link2 size={16} /> انتقال عضو به طایفه‌ی دیگر</h4>
                  <div className="pf-row gap-sm">
                    <select className="pf-select wide" value={targetClanId} onChange={(e) => setTargetClanId(e.target.value)} aria-label="طایفه‌ی مقصد">
                      <option value="">انتخاب طایفه‌ی مقصد…</option>
                      {clansList.filter((c) => c.id !== data.clan.id).map((c) => <option key={c.id} value={c.id}>{c.name} (#{c.id})</option>)}
                    </select>
                    <label className="pf-elder-option" style={{ cursor: 'pointer' }}>
                      <input type="checkbox" checked={withDependents} onChange={(e) => setWithDependents(e.target.checked)} />
                      <span>همراه با همسر و فرزندان وابسته</span>
                    </label>
                    <button type="button" className="pf-btn ghost" disabled={transferring || !targetClanId} onClick={transfer}>{transferring ? 'در حال انتقال…' : 'انتقال عضو'}</button>
                  </div>
                  <p className="pf-hint">با انتقال، ارتباطات عضو (و وابستگان انتخاب‌شده) نیز به طایفه‌ی مقصد منتقل می‌شود.</p>
                </>
              )}
              {msg && <div className="pf-note green" style={{ marginTop: 10 }}>{msg}</div>}
              {error && data && <ErrorBox message={error} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
