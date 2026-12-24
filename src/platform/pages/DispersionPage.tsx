import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, Users } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { MemberEditModal } from '../MemberEditModal';
import { Badge, ErrorBox, fa, Spinner } from '../ui';

const TYPES = ['روستا', 'بخش', 'شهر', 'شهرستان', 'استان', 'خارج از ایران', 'شخصی'];
interface DispItem { label: string; type: string; country: string; count: number; tribes: { name: string; count: number }[]; members: { id: number; full_name: string; clan_id: number; clan_name: string }[] }

export function DispersionPage({ nested = false }: { nested?: boolean }) {
  const { user } = useAuth();
  const canEdit = Boolean(user?.is_top);
  const [clans, setClans] = useState<{ id: number; name: string }[]>([]);
  const [clanId, setClanId] = useState<string>('');
  const [data, setData] = useState<{ items: DispItem[]; total_members: number; limited?: boolean } | null>(null);
  const [error, setError] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [typeFilter, setTypeFilter] = useState('all');

  useEffect(() => {
    Promise.all([api<{ items: any[] }>('/api/clans?limit=60&page=1', { auth: false }), api<{ items: any[] }>('/api/clans?limit=60&page=2', { auth: false })])
      .then(([a, b]) => {
        const list = [...a.items, ...b.items].map((c) => ({ id: c.id, name: c.name }));
        setClans(list);
        const firouz = list.find((c) => c.name.includes('فیروزجاه'));
        const adabi = list.find((c) => c.name.includes('ادبی'));
        setClanId(String((firouz || adabi || list[0])?.id || ''));
      })
      .catch(() => undefined);
  }, []);

  const load = useCallback(() => {
    if (!clanId || !user) { setData(null); return; }
    setError('');
    api<{ items: DispItem[]; total_members: number; limited?: boolean }>(`/api/dispersion?clan_id=${clanId}`)
      .then(setData).catch((e) => setError(e.message || 'خطا در دریافت پراکندگی'));
  }, [clanId, user]);
  useEffect(load, [load]);

  const items = useMemo(() => (data?.items || []).filter((it) => typeFilter === 'all' || it.type === typeFilter), [data, typeFilter]);
  const clanName = clans.find((c) => String(c.id) === clanId)?.name || 'فیروزجاه';

  if (!user) {
    const denied = (
      <div className="pf-panel center pf-denied-panel">
        <span className="pf-denied-icon" aria-hidden="true"><MapPin size={26} /></span>
        <h2>مشاهده‌ی پراکندگی جمعیت نیازمند ورود است</h2>
        <p className="pf-muted">برای دیدن آمار پراکندگی و جزئیات اعضای ساکن، ابتدا وارد حساب کاربری خود شوید.</p>
        <a className="pf-btn gold" href="#/login"><MapPin size={15} /> ورود به حساب کاربری</a>
      </div>
    );
    return nested ? denied : <div className="pf-page">{denied}</div>;
  }

  const body = (
    <>
      {nested ? (
        <div className="pf-subhead" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>پراکندگی جمعیت در {clanName}</h2>
          <p className="pf-muted" style={{ margin: '4px 0 0' }}>سکونت‌گاه‌های اعضای طایفه به تفکیک نوع (روستا، بخش، شهر، شهرستان، استان، خارج از ایران یا شخصی). سکونت‌گاه هر عضو از دکمه‌ی ویرایش همان ردیف قابل تغییر است.</p>
        </div>
      ) : (
        <header className="pf-page-head">
          <span className="pf-kicker"><MapPin size={15} /> پراکندگی جمعیت</span>
          <h1>پراکندگی جمعیت در {clanName}</h1>
          <p>سکونت‌گاه‌های اعضای طایفه به تفکیک نوع (روستا، بخش، شهر، شهرستان، استان، خارج از ایران یا شخصی) و پراکندگی طوایف در هر روستا/سکونت‌گاه. سکونت‌گاه هر عضو از دکمه‌ی ویرایش همان ردیف قابل تغییر است.</p>
        </header>
      )}
      <div className="pf-toolbar">
        <select className="pf-select wide" value={clanId} onChange={(e) => setClanId(e.target.value)} aria-label="انتخاب طایفه">
          {clans.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="pf-tabs" role="tablist" aria-label="فیلتر نوع سکونت‌گاه">
          <button type="button" className={typeFilter === 'all' ? 'is-active' : ''} onClick={() => setTypeFilter('all')}>همه</button>
          {TYPES.map((t) => <button key={t} type="button" className={typeFilter === t ? 'is-active' : ''} onClick={() => setTypeFilter(t)}>{t}</button>)}
        </div>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data ? <Spinner label="در حال محاسبه‌ی پراکندگی…" /> : (
        <>
          <div className="pf-note" style={{ marginBottom: 12 }}>طایفه‌ی انتخاب‌شده: <b>{clanName}</b> · {fa(data.total_members)} عضو · {fa(items.length)} سکونت‌گاه</div>
          {data.limited && (
            <div className="pf-privacy-note" style={{ marginBottom: 12 }}>
              <Users size={15} /> نام اعضای ساکن فقط برای مدیران و کارکنان طایفه نمایش داده می‌شود؛ برای شما فقط آمار تجمعی هر سکونت‌گاه قابل مشاهده است.
            </div>
          )}
          <div className="pf-village-grid">
            {items.map((it) => (
              <article key={`${it.type}|${it.label}|${it.country}`} className="pf-panel pf-village-card">
                <div className="pf-village-head">
                  <div><h3><MapPin size={15} /> {it.label}</h3><Badge tone="blue">{it.type}</Badge> {it.country !== 'ایران' && <Badge tone="violet">{it.country}</Badge>}</div>
                  <div className="pf-village-pop"><b>{fa(it.count)}</b><span>عضو</span></div>
                </div>
                <div className="pf-row gap-sm">
                  {it.tribes.map((t) => <Badge key={t.name} tone="gold">{t.name} ({fa(t.count)})</Badge>)}
                </div>
                <div className="pf-village-tribes">
                  <span className="pf-muted">اعضای ساکن:</span>
                  <div className="pf-row gap-sm" style={{ marginTop: 4 }}>
                    {it.members.slice(0, 12).map((m) => (
                      canEdit ? (
                        <button key={m.id} type="button" className="pf-tribe-chip" onClick={() => setEditId(m.id)} title="ویرایش سکونت‌گاه این عضو">
                          {m.full_name} <small>✎</small>
                        </button>
                      ) : (
                        <span key={m.id} className="pf-tribe-chip" title="مشاهده‌ی جزئیات نیازمند ورود و سطح دسترسی است">{m.full_name}</span>
                      )
                    ))}
                    {it.members.length > 12 && <span className="pf-muted">و {fa(it.members.length - 12)} نفر…</span>}
                    {it.members.length === 0 && <span className="pf-muted">نام اعضا برای سطح دسترسی شما پنهان است.</span>}
                  </div>
                </div>
              </article>
            ))}
            {items.length === 0 && <div className="pf-empty"><Users size={20} /> سکونت‌گاهی با این فیلتر یافت نشد.</div>}
          </div>
        </>
      )}
      {canEdit && editId && <MemberEditModal memberId={editId} onClose={() => setEditId(null)} onChanged={load} />}
    </>
  );
  return nested ? body : <div className="pf-page">{body}</div>;
}
