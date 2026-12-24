import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { FamilyScene } from './scene/FamilyScene';
import { TopBar } from './components/TopBar';
import { DetailPanel } from './components/DetailPanel';
import { ThemeDock } from './components/ThemeDock';
import { CameraPanel } from './components/CameraPanel';
import { ViewControls } from './components/ViewControls';
import { PersonEditor } from './components/PersonEditor';
import { InfoModal } from './components/InfoModal';
import { AppOptionsContext, LayoutModeContext } from './lib/options';
import type { AppOptions, LayoutMode } from './lib/options';
import { useElementSize } from './hooks/useElementSize';
import { CardsLayer } from './components/CardsLayer';
import { useFamilyStore } from './store/useFamilyStore';
import { THEMES } from './lib/themes';
import { computeGenerations, describeRelation } from './lib/genealogy';
import { api } from './platform/api';
import { useAuth } from './platform/AuthContext';
import { CalendarDateInput } from './platform/CalendarDate';
import { MemberEditModal } from './platform/MemberEditModal';

interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
}

export interface ExplorerClan {
  id?: number;
  name: string;
  village: string;
  region_label: string;
}

export interface ExplorerShellProps extends AppOptions {
  /** platform clan mode: data comes from the API and local editing is disabled */
  readOnly?: boolean;
  clan?: ExplorerClan | null;
  onBack?: () => void;
  /** demo route: make sure the sample family is loaded (not a previously viewed clan) */
  demo?: boolean;
  /** called after a quick-add from the detail panel so the parent can reload the tree */
  onQuickAdded?: () => void;
}

export function ExplorerShell(props: ExplorerShellProps) {
  const { readOnly = false, clan = null, onBack, demo = false, onQuickAdded } = props;
  const { user } = useAuth();
  const peopleAll = useFamilyStore((s) => s.people);
  const compareIds = useFamilyStore((s) => s.compareIds);
  const clearCompare = useFamilyStore((s) => s.clearCompare);
  const surnameFilters = useFamilyStore((s) => s.surnameFilters);
  const placeFilters = useFamilyStore((s) => s.placeFilters);
  const filterPanelOpen = useFamilyStore((s) => s.filterPanelOpen);
  const toggleSurnameFilter = useFamilyStore((s) => s.toggleSurnameFilter);
  const togglePlaceFilter = useFamilyStore((s) => s.togglePlaceFilter);
  const clearCardFilters = useFamilyStore((s) => s.clearCardFilters);
  const setFilterPanelOpen = useFamilyStore((s) => s.setFilterPanelOpen);
  const setTrunk = useFamilyStore((s) => s.setTrunk);
  const [trunkOpen, setTrunkOpen] = useState(false);
  const [trunkForm, setTrunkForm] = useState({ first_name: '', last_name: '', gender: 'male', birth_date: '', occupation: '', residence: '' });
  const [trunkError, setTrunkError] = useState('');
  const [trunkBusy, setTrunkBusy] = useState(false);
  const filterOptions = useMemo(() => {
    const surnames = new Map<string, number>();
    const places = new Map<string, number>();
    for (const p of peopleAll) {
      const parts = p.name.trim().split(/\s+/);
      const s = parts[parts.length - 1] || '';
      if (s) surnames.set(s, (surnames.get(s) || 0) + 1);
      const r = (p.residence || '').trim();
      if (r) places.set(r, (places.get(r) || 0) + 1);
    }
    return { surnames: [...surnames.entries()].sort((a, b) => b[1] - a[1]), places: [...places.entries()].sort((a, b) => b[1] - a[1]) };
  }, [peopleAll]);
  const [quickFor, setQuickFor] = useState<string | null>(null);
  const [quickForm, setQuickForm] = useState({ link_type: 'child', first_name: '', last_name: '', gender: 'male', birth_date: '', occupation: '', privacy: 'public', residence: '', residence_country: 'ایران' });
  const [quickError, setQuickError] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [editFor, setEditFor] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ occupation: '', residence: '', residence_country: 'ایران', bio: '', privacy: 'public' });
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const theme = useFamilyStore((s) => s.theme);
  const appRef = useRef<HTMLDivElement>(null);
  const appSize = useElementSize(appRef);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const state = useFamilyStore.getState();
    const enabled = THEMES.filter((t) => t.enabled !== false);
    if (!enabled.some((t) => t.id === state.theme) && enabled[0]) state.setTheme(enabled[0].id);
    if (demo && state.source !== 'demo') {
      state.resetSample();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notify = useCallback(
    (message: string, kind: 'info' | 'error' = 'info') => {
      const id = ++toastId.current;
      setToasts((list) => [...list.slice(-2), { id, message, kind }]);
      const timer = window.setTimeout(() => {
        setToasts((list) => list.filter((t) => t.id !== id));
      }, 3800);
      timers.current.push(timer);
      props.onNotify?.(message, kind);
    },
    [props.onNotify],
  );

  useEffect(() => {
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;
      const state = useFamilyStore.getState();
      if (e.key === 'Escape') {
        if (state.editor) return;
        if (state.infoOpen) {
          state.setInfoOpen(false);
          return;
        }
        if (typing) {
          (target as HTMLInputElement).blur();
          return;
        }
        if (state.selectedId) state.selectPerson(null);
        return;
      }
      if (typing || state.editor || state.infoOpen) return;
      if (e.key === '/') {
        e.preventDefault();
        document.getElementById('nasab-search')?.focus();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        state.zoom('in');
        return;
      }
      if (e.key === '-' || e.key === '_') {
        state.zoom('out');
        return;
      }
      if (e.key === '0') {
        state.zoom('fit');
        return;
      }
      if (/^[1-8]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const enabled = THEMES.filter((t) => t.enabled !== false);
        if (enabled[idx]) state.setTheme(enabled[idx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const options: AppOptions = {
    embedded: props.embedded,
    onExportNotes: props.onExportNotes,
    onNotify: props.onNotify,
  };
  const mode: LayoutMode = {
    compact: appSize.width < 720,
    aspect: appSize.width / Math.max(1, appSize.height),
    width: appSize.width,
  };

  return (
    <AppOptionsContext.Provider value={options}>
      <LayoutModeContext.Provider value={mode}>
        <div className="app" data-theme={theme} ref={appRef}>
          <div className="scene-wrap">
            <FamilyScene />
          </div>
          <div className="vignette" aria-hidden="true" />
          <div className="ambient-glow" aria-hidden="true" />
          <CardsLayer />

          <TopBar notify={notify} readOnly={readOnly} clan={clan} onBack={onBack} />
          <DetailPanel
            notify={notify}
            readOnly={readOnly}
            onQuickAdd={
              readOnly && user?.is_top
                ? (pid, mode = 'child') => {
                    const person = useFamilyStore.getState().people.find((x) => x.id === pid);
                    const parts = (person?.name || '').trim().split(' ');
                    setQuickForm({ link_type: mode, first_name: '', last_name: parts.length > 1 ? parts.slice(1).join(' ') : '', gender: 'male', birth_date: '', occupation: '', privacy: 'public', residence: '', residence_country: 'ایران' });
                    setQuickError('');
                    setQuickFor(pid);
                  }
                : undefined
            }
            onEditCard={readOnly && user?.is_top ? (pid) => { const person = useFamilyStore.getState().people.find((x) => x.id === pid); setEditForm({ occupation: person?.occupation || '', residence: person?.residence || '', residence_country: 'ایران', bio: person?.note || '', privacy: 'public' }); setEditError(''); setEditFor(pid); } : undefined}
          />
          <ViewControls />
          <CameraPanel />
          <ThemeDock />
          {!readOnly && <PersonEditor notify={notify} />}
          <InfoModal />

          {editFor && (
            <MemberEditModal memberId={Number(editFor)} onClose={() => setEditFor(null)} onChanged={() => onQuickAdded?.()} onNotify={notify} />
          )}

          {quickFor && (
            <div className="pf-modal-backdrop" onMouseDown={() => setQuickFor(null)} role="presentation">
              <div className="pf-modal" role="dialog" aria-modal="true" aria-label="عضو جدید متصل به عضو موجود" onMouseDown={(e) => e.stopPropagation()} dir="rtl">
                <div className="pf-modal-head">
                  <div>
                    <h3>عضو جدید — اتصال به عضو موجود</h3>
                    <p>
                      اتصال به: <b>{useFamilyStore.getState().people.find((x) => x.id === quickFor)?.name || 'عضو انتخاب‌شده'}</b> · طایفه: {clan?.name}
                    </p>
                  </div>
                  <button type="button" className="pf-icon-btn" onClick={() => setQuickFor(null)} aria-label="بستن">
                    ✕
                  </button>
                </div>
                <form
                  className="pf-modal-body pf-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setQuickError('');
                    if (!user) {
                      setQuickError('برای افزودن عضو ابتدا وارد حساب کاربری شوید (صفحه‌ی ورود).');
                      return;
                    }
                    if (!clan?.id) {
                      setQuickError('شناسه‌ی طایفه در دسترس نیست.');
                      return;
                    }
                    setQuickBusy(true);
                    try {
                      const statePeople = useFamilyStore.getState().people;
                      const gens = computeGenerations(statePeople);
                      const baseGen = gens[quickFor || ''] ?? 0;
                      const gen = Math.max(0, Math.min(20, baseGen + (quickForm.link_type === 'child' ? 1 : quickForm.link_type === 'parent' ? -1 : 0)));
                      await api('/api/members/quick-add', {
                        method: 'POST',
                        body: {
                          clan_id: clan.id,
                          link_to: Number(quickFor),
                          link_type: quickForm.link_type,
                          first_name: quickForm.first_name,
                          last_name: quickForm.last_name,
                          gender: quickForm.gender,
                          birth_date: quickForm.birth_date || null,
                          occupation: quickForm.occupation || null,
                          privacy: quickForm.privacy,
                          residence: quickForm.residence || null,
                          residence_country: quickForm.residence_country || 'ایران',
                          generation: gen,
                        },
                      });
                      notify('عضو جدید ساخته شد، در جستجو قابل یافتن است و به عضو انتخاب‌شده متصل شد.');
                      setQuickFor(null);
                      onQuickAdded?.();
                    } catch (err) {
                      setQuickError((err as Error).message || 'خطا در ثبت عضو جدید');
                    } finally {
                      setQuickBusy(false);
                    }
                  }}
                >
                  <div className="pf-form grid-2">
                    <label className="pf-field">
                      <span className="pf-field-label">نام</span>
                      <input value={quickForm.first_name} onChange={(e) => setQuickForm({ ...quickForm, first_name: e.target.value })} required autoFocus />
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">نام خانوادگی</span>
                      <input value={quickForm.last_name} onChange={(e) => setQuickForm({ ...quickForm, last_name: e.target.value })} required />
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">نوع نسبت با عضو انتخاب‌شده</span>
                      <select value={quickForm.link_type} onChange={(e) => setQuickForm({ ...quickForm, link_type: e.target.value })}>
                        <option value="child">فرزند این فرد</option>
                        <option value="parent">والد این فرد</option>
                        <option value="spouse">همسر این فرد</option>
                        <option value="sibling">خواهر / برادر این فرد</option>
                      </select>
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">جنسیت</span>
                      <select value={quickForm.gender} onChange={(e) => setQuickForm({ ...quickForm, gender: e.target.value })}>
                        <option value="male">آقا</option>
                        <option value="female">بانو</option>
                      </select>
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">تاریخ تولد (میلادی / شمسی / قمری)</span>
                      <CalendarDateInput value={quickForm.birth_date} onChange={(v) => setQuickForm({ ...quickForm, birth_date: v })} ariaLabel="تاریخ تولد" />
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">شغل</span>
                      <input value={quickForm.occupation} onChange={(e) => setQuickForm({ ...quickForm, occupation: e.target.value })} />
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">محل سکونت</span>
                      <input value={quickForm.residence} onChange={(e) => setQuickForm({ ...quickForm, residence: e.target.value })} placeholder="مثلاً افرابن، بندپی" />
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">کشور سکونت</span>
                      <input value={quickForm.residence_country} onChange={(e) => setQuickForm({ ...quickForm, residence_country: e.target.value })} placeholder="ایران یا کشور دیگر" />
                    </label>
                    <label className="pf-field">
                      <span className="pf-field-label">حریم خصوصی</span>
                      <select value={quickForm.privacy} onChange={(e) => setQuickForm({ ...quickForm, privacy: e.target.value })}>
                        <option value="public">عمومی</option>
                        <option value="members">فقط اعضای طایفه</option>
                        <option value="private">خصوصی</option>
                      </select>
                    </label>
                  </div>
                  {!user && <div className="pf-note">برای افزودن عضو باید با حساب مدیر طایفه، ویرایشگر یا مدیر کل وارد شده باشید. <a href="#/login">ورود به حساب</a></div>}
                  {quickError && <div className="pf-error">{quickError}</div>}
                  <div className="pf-modal-foot" style={{ padding: '10px 0 0', background: 'transparent' }}>
                    <button type="button" className="pf-btn ghost" onClick={() => setQuickFor(null)}>
                      انصراف
                    </button>
                    <button type="submit" className="pf-btn gold" disabled={quickBusy}>
                      {quickBusy ? 'در حال ثبت…' : 'ثبت عضو و اتصال'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {trunkOpen && (
            <div className="pf-modal-backdrop" onMouseDown={() => setTrunkOpen(false)} role="presentation">
              <div className="pf-modal" role="dialog" aria-modal="true" aria-label="شاخه اصلی جدید" onMouseDown={(ev) => ev.stopPropagation()} dir="rtl">
                <div className="pf-modal-head">
                  <div><h3>ساخت شاخه اصلی جدید (تنه جدید)</h3><p>این فرد در پایین‌ترین نسل (نسل صفر) ساخته می‌شود و خانواده‌اش شاخه‌ی جدید او خواهند بود.</p></div>
                  <button type="button" className="pf-icon-btn" onClick={() => setTrunkOpen(false)} aria-label="بستن">✕</button>
                </div>
                <form className="pf-modal-body pf-form" onSubmit={async (ev) => {
                  ev.preventDefault(); setTrunkError('');
                  if (!user) { setTrunkError('برای ساخت عضو ابتدا وارد حساب کاربری شوید (مدیر طایفه، ویرایشگر یا مدیر کل).'); return; }
                  if (!clan?.id) { setTrunkError('شناسه‌ی طایفه در دسترس نیست.'); return; }
                  setTrunkBusy(true);
                  try {
                    const r = await api<{ member: { id: number } }>(`/api/clans/${clan.id}/members`, { method: 'POST', body: { first_name: trunkForm.first_name, last_name: trunkForm.last_name, gender: trunkForm.gender, birth_date: trunkForm.birth_date || null, generation: 0, occupation: trunkForm.occupation || null, residence: trunkForm.residence || null, privacy: 'public', status: 'pending' } });
                    setTrunk(String(r.member.id));
                    notify('شاخه اصلی جدید ساخته شد و به‌عنوان تنه انتخاب شد.');
                    setTrunkOpen(false);
                    onQuickAdded?.();
                  } catch (err) { setTrunkError((err as Error).message || 'خطا در ساخت شاخه اصلی'); } finally { setTrunkBusy(false); }
                }}>
                  <div className="pf-form grid-2">
                    <label className="pf-field"><span className="pf-field-label">نام</span><input value={trunkForm.first_name} onChange={(ev) => setTrunkForm({ ...trunkForm, first_name: ev.target.value })} required /></label>
                    <label className="pf-field"><span className="pf-field-label">نام خانوادگی</span><input value={trunkForm.last_name} onChange={(ev) => setTrunkForm({ ...trunkForm, last_name: ev.target.value })} required /></label>
                    <label className="pf-field"><span className="pf-field-label">جنسیت</span><select value={trunkForm.gender} onChange={(ev) => setTrunkForm({ ...trunkForm, gender: ev.target.value })}><option value="male">آقا</option><option value="female">بانو</option></select></label>
                    <label className="pf-field"><span className="pf-field-label">تاریخ تولد</span><CalendarDateInput value={trunkForm.birth_date} onChange={(v) => setTrunkForm({ ...trunkForm, birth_date: v })} ariaLabel="تاریخ تولد" /></label>
                    <label className="pf-field"><span className="pf-field-label">شغل</span><input value={trunkForm.occupation} onChange={(ev) => setTrunkForm({ ...trunkForm, occupation: ev.target.value })} /></label>
                    <label className="pf-field"><span className="pf-field-label">محل سکونت</span><input value={trunkForm.residence} onChange={(ev) => setTrunkForm({ ...trunkForm, residence: ev.target.value })} /></label>
                  </div>
                  {!user && <div className="pf-note">برای ساخت عضو باید وارد حساب کاربری شوید. <a href="#/login">ورود</a></div>}
                  {trunkError && <div className="pf-error">{trunkError}</div>}
                  <div className="pf-modal-foot" style={{ padding: '10px 0 0', background: 'transparent' }}>
                    <button type="button" className="pf-btn ghost" onClick={() => setTrunkOpen(false)}>انصراف</button>
                    <button type="submit" className="pf-btn gold" disabled={trunkBusy}>{trunkBusy ? 'در حال ثبت…' : 'ساخت و انتخاب به‌عنوان تنه'}</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          <div className="toasts" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.kind === 'error' ? 'is-error' : ''}`}>
                {t.kind === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                <span>{t.message}</span>
              </div>
            ))}
          </div>
        </div>
      </LayoutModeContext.Provider>
    </AppOptionsContext.Provider>
  );
}
