import { useEffect, useMemo, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { ClanCard, type ClanCardData } from '../ClanCard';
import { Empty, ErrorBox, fa, Modal, Pagination, Spinner } from '../ui';


export function ClansPage() {
  const initialRegion = useMemo(() => {
    const qs = (typeof window !== 'undefined' ? window.location.hash.split('?')[1] : '') || '';
    const r = new URLSearchParams(qs).get('region');
    return r === 'east' || r === 'west' ? r : 'all';
  }, []);
  const [region, setRegion] = useState(initialRegion);
  const [sort, setSort] = useState<'largest' | 'smallest'>('largest');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const { user } = useAuth();
  const [manageClan, setManageClan] = useState<ClanCardData | null>(null);
  const [users, setUsers] = useState<{ id: number; name: string; email: string }[]>([]);
  const [managerIds, setManagerIds] = useState<number[]>([]);
  const [clanModal, setClanModal] = useState<'new' | ClanCardData | null>(null);
  const [ethModal, setEthModal] = useState(false);
  const [ethList, setEthList] = useState<{ id: number; name: string }[]>([]);
  const [allClans, setAllClans] = useState<{ id: number; name: string }[]>([]);
  const [cForm, setCForm] = useState({ name: '', surname: '', village: '', description: '', color: '#e8b56a', parent_clan_id: '', ethnicity_id: '' });
  const [eForm, setEForm] = useState({ name: '', color: '#5eead4', description: '' });
  const [modalErr, setModalErr] = useState('');
  const [data, setData] = useState<{ items: ClanCardData[]; pagination: { page: number; limit: number; total: number; pages: number } } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ items: any[] }>('/api/ethnicities', { auth: false }).then((r) => setEthList(r.items.map((e) => ({ id: e.id, name: e.name })))).catch(() => undefined);
    Promise.all([api<{ items: any[] }>('/api/clans?limit=60&page=1', { auth: false }), api<{ items: any[] }>('/api/clans?limit=60&page=2', { auth: false })])
      .then(([a, b]) => setAllClans([...a.items, ...b.items].map((x) => ({ id: x.id, name: x.name })))).catch(() => undefined);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '24' });
    if (region !== 'all') params.set('region', region);
    if (query.trim()) params.set('q', query.trim());
    params.set('sort', sort);
    api<{ items: ClanCardData[]; pagination: { page: number; limit: number; total: number; pages: number } }>(`/api/clans?${params.toString()}`, { auth: false })
      .then((r) => alive && setData(r))
      .catch((e) => alive && setError(e.message || 'خطا در دریافت طوایف'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [region, query, page, sort]);

  const applySearch = () => {
    setPage(1);
    setQuery(input);
  };

  return (
    <div className="pf-page">
      <header className="pf-page-head">
        <div>
          <span className="pf-kicker">
            <MapPin size={14} /> بندپی، بابل
          </span>
          <h1>فهرست طوایف</h1>
          <p>بیش از ۱۰۰ طایفه‌ی منطقه را جستجو کنید، بر اساس منطقه فیلتر کنید و شجره‌نامه‌ی سه‌بعدی هر طایفه را باز کنید.</p>
        </div>
      </header>

      <div className="pf-toolbar">
        <div className="pf-search-box sm">
          <Search size={17} aria-hidden="true" />
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applySearch()}
            placeholder="نام طایفه، نام خانوادگی یا روستا…"
            aria-label="جستجوی طایفه"
          />
          {input && (
            <button
              type="button"
              className="pf-icon-btn sm"
              aria-label="پاک کردن"
              onClick={() => {
                setInput('');
                setQuery('');
                setPage(1);
              }}
            >
              <X size={15} />
            </button>
          )}
          <button type="button" className="pf-btn gold sm" onClick={applySearch}>
            جستجو
          </button>
        </div>
        <select className="pf-select" value={sort} onChange={(e) => { setSort(e.target.value as 'largest' | 'smallest'); setPage(1); }} aria-label="مرتب‌سازی بر اساس اندازه‌ی طایفه">
          <option value="largest">بزرگ‌ترین طایفه‌ها</option>
          <option value="smallest">کوچک‌ترین طایفه‌ها</option>
        </select>
        {user?.is_top && (
          <>
            <button type="button" className="pf-btn gold" onClick={() => { setCForm({ name: '', surname: '', village: '', description: '', color: '#e8b56a', parent_clan_id: '', ethnicity_id: '' }); setModalErr(''); setClanModal('new'); }}>+ طایفه‌ی جدید</button>
            <button type="button" className="pf-btn ghost" onClick={() => { setEForm({ name: '', color: '#5eead4', description: '' }); setModalErr(''); setEthModal(true); }}>+ قومیت جدید</button>
          </>
        )}
      </div>

      {loading && !data ? (
        <Spinner label="در حال دریافت طوایف…" />
      ) : error ? (
        <ErrorBox message={error} onRetry={() => setPage((p) => p)} />
      ) : data && data.items.length === 0 ? (
        <Empty>
          <b>طایفه‌ای پیدا نشد.</b>
          <span>عبارت جستجو یا فیلتر منطقه را تغییر دهید.</span>
        </Empty>
      ) : (
        <>
          <div className="pf-result-line">
            <span>
              {data ? `${fa(data.pagination.total)} طایفه` : ''} {query ? `برای «${query}»` : ''}
            </span>
            {loading && <span className="pf-muted">در حال به‌روزرسانی…</span>}
          </div>
          <div className="pf-clan-grid">
            {(data?.items || []).map((c) => (
              <ClanCard key={c.id} clan={c} onEdit={user?.is_top ? (cl) => { setCForm({ name: cl.name, surname: cl.surname, village: cl.village, description: cl.description || '', color: cl.color || '#e8b56a', parent_clan_id: cl.parent_clan_id ? String(cl.parent_clan_id) : '', ethnicity_id: cl.ethnicity_id ? String(cl.ethnicity_id) : '' }); setModalErr(''); setClanModal(cl); } : undefined} onManage={user?.is_top ? (cl) => { setManageClan(cl); setManagerIds((cl.managers || []).map((m) => m.id)); api<{ items: any[] }>('/api/users').then((r) => setUsers(r.items.map((u) => ({ id: u.id, name: u.name, email: u.email })))).catch(() => setUsers([])); } : undefined} />
            ))}
          </div>
          {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} onPage={setPage} />}
        </>
      )}

      {manageClan && (
        <Modal title={`مسئولان بروزرسانی ${manageClan.name}`} subtitle="افراد انتخاب‌شده می‌توانند اطلاعات این طایفه را بروزرسانی کنند و تغییراتشان برای مدیر کل قابل پیگیری است." onClose={() => setManageClan(null)} footer={<><button type="button" className="pf-btn ghost" onClick={() => setManageClan(null)}>انصراف</button><button type="button" className="pf-btn gold" onClick={async () => { try { await api(`/api/clans/${manageClan.id}/managers`, { method: 'PUT', body: { user_ids: managerIds } }); setManageClan(null); setPage((p) => p); } catch (e) { window.alert((e as Error).message); } }}>ذخیره‌ی مسئولان</button></>}>
          <div className="pf-elder-picker">
            {users.map((u) => { const on = managerIds.includes(u.id); return (
              <label key={u.id} className={`pf-elder-option ${on ? 'is-on' : ''}`}>
                <input type="checkbox" checked={on} onChange={() => setManagerIds((cur) => on ? cur.filter((x) => x !== u.id) : [...cur, u.id])} />
                <span>{u.name}</span><small dir="ltr">{u.email}</small>
              </label>
            ); })}
            {users.length === 0 && <span className="pf-hint">فهرست کاربران در دسترس نیست؛ با حساب مدیر کل وارد شوید.</span>}
          </div>
        </Modal>
      )}
      {clanModal && (
        <Modal title={clanModal === 'new' ? 'ایجاد طایفه‌ی جدید' : `ویرایش / پیوند «${clanModal.name}»`} subtitle="می‌توانید طایفه را به‌عنوان زیرطایفه‌ی یک طایفه‌ی اصلی تعیین کنید و قومیت آن را انتخاب کنید." onClose={() => setClanModal(null)} footer={<><button type="button" className="pf-btn ghost" onClick={() => setClanModal(null)}>انصراف</button><button type="submit" form="clans-page-form" className="pf-btn gold">{clanModal === 'new' ? 'ایجاد طایفه' : 'ذخیره'}</button></>}>
          <form id="clans-page-form" className="pf-form grid-2" onSubmit={async (e) => {
            e.preventDefault(); setModalErr('');
            try {
              const body = { name: cForm.name, surname: cForm.surname, village: cForm.village, description: cForm.description, color: cForm.color, parent_clan_id: cForm.parent_clan_id ? Number(cForm.parent_clan_id) : null, ethnicity_id: cForm.ethnicity_id ? Number(cForm.ethnicity_id) : null };
              if (clanModal === 'new') await api('/api/clans', { method: 'POST', body: { ...body, region: 'east', verified: true } });
              else await api(`/api/clans/${(clanModal as ClanCardData).id}`, { method: 'PATCH', body });
              setClanModal(null); setPage((p) => p);
            } catch (err) { setModalErr((err as Error).message); }
          }}>
            <label className="pf-field"><span className="pf-field-label">نام طایفه</span><input value={cForm.name} onChange={(e) => setCForm({ ...cForm, name: e.target.value })} required /></label>
            <label className="pf-field"><span className="pf-field-label">نام خانوادگی</span><input value={cForm.surname} onChange={(e) => setCForm({ ...cForm, surname: e.target.value })} required /></label>
            <label className="pf-field"><span className="pf-field-label">روستا / محل</span><input value={cForm.village} onChange={(e) => setCForm({ ...cForm, village: e.target.value })} required /></label>
            <label className="pf-field"><span className="pf-field-label">رنگ طایفه</span><input type="color" value={cForm.color} onChange={(e) => setCForm({ ...cForm, color: e.target.value })} /></label>
            <label className="pf-field"><span className="pf-field-label">طایفه‌ی اصلی (اختیاری)</span><select value={cForm.parent_clan_id} onChange={(e) => setCForm({ ...cForm, parent_clan_id: e.target.value })}><option value="">طایفه‌ی مستقل (بدون والد)</option>{allClans.filter((x) => !(typeof clanModal !== 'string' && clanModal && x.id === clanModal.id)).map((x) => <option key={x.id} value={x.id}>{x.name} (#{x.id})</option>)}</select></label>
            <label className="pf-field"><span className="pf-field-label">قومیت</span><select value={cForm.ethnicity_id} onChange={(e) => setCForm({ ...cForm, ethnicity_id: e.target.value })}><option value="">بدون قومیت</option>{ethList.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="pf-field is-full"><span className="pf-field-label">معرفی طایفه</span><textarea rows={3} value={cForm.description} onChange={(e) => setCForm({ ...cForm, description: e.target.value })} /></label>
            {modalErr && <div className="pf-error is-full">{modalErr}</div>}
          </form>
        </Modal>
      )}
      {ethModal && (
        <Modal title="ایجاد قومیت جدید" subtitle="هر قومیت کهکشان مستقل خود را در کهکشان اصلی دارد." onClose={() => setEthModal(false)} footer={<><button type="button" className="pf-btn ghost" onClick={() => setEthModal(false)}>انصراف</button><button type="submit" form="eth-form" className="pf-btn gold">ایجاد قومیت</button></>}>
          <form id="eth-form" className="pf-form" onSubmit={async (e) => {
            e.preventDefault(); setModalErr('');
            try {
              const r = await api<{ ethnicity: { id: number; name: string } }>('/api/ethnicities', { method: 'POST', body: eForm });
              setEthList((l) => [...l, { id: r.ethnicity.id, name: r.ethnicity.name }]);
              setEthModal(false);
            } catch (err) { setModalErr((err as Error).message); }
          }}>
            <label className="pf-field"><span className="pf-field-label">نام قومیت</span><input value={eForm.name} onChange={(e) => setEForm({ ...eForm, name: e.target.value })} required /></label>
            <label className="pf-field"><span className="pf-field-label">رنگ</span><input type="color" value={eForm.color} onChange={(e) => setEForm({ ...eForm, color: e.target.value })} /></label>
            <label className="pf-field"><span className="pf-field-label">توضیح</span><textarea rows={2} value={eForm.description} onChange={(e) => setEForm({ ...eForm, description: e.target.value })} /></label>
            {modalErr && <div className="pf-error">{modalErr}</div>}
          </form>
        </Modal>
      )}

    </div>
  );
}
