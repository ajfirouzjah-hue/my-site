import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CalendarDays,
  Check,
  Heart,
  ImagePlus,
  MapPin,
  StickyNote,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';
import { CalendarDateInput } from '../platform/CalendarDate';
import type { Gender, Person } from '../types';
import {
  formatJalali,
  indexPeople,
  toPersianDigits,
  uniqueId,
} from '../lib/genealogy';
import { readFileAsDataURL } from '../lib/options';
import { Portrait } from './Portrait';

interface PersonEditorProps {
  notify: (message: string, kind?: 'info' | 'error') => void;
}

async function resizeImageFile(file: File, max = 320): Promise<string> {
  const dataUrl = await readFileAsDataURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('پردازش تصویر ممکن نشد'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = () => reject(new Error('فایل انتخاب‌شده یک تصویر معتبر نیست'));
    img.src = dataUrl;
  });
}

function blankPerson(id: string): Person {
  return {
    id,
    name: '',
    gender: 'male',
    birth: '',
    death: null,
    photo: '',
    residence: '',
    occupation: '',
    note: '',
    parents: [],
    spouses: [],
    order: 999,
  };
}

export function PersonEditor({ notify }: PersonEditorProps) {
  const editor = useFamilyStore((s) => s.editor);
  const people = useFamilyStore((s) => s.people);
  const closeEditor = useFamilyStore((s) => s.closeEditor);
  const savePerson = useFamilyStore((s) => s.savePerson);
  const selectPerson = useFamilyStore((s) => s.selectPerson);

  const [form, setForm] = useState<Person>(() => blankPerson('p-new'));
  const [isNew, setIsNew] = useState(true);
  const [living, setLiving] = useState(true);
  const [error, setError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => indexPeople(people), [people]);

  // initialise the form whenever the editor opens
  useEffect(() => {
    if (!editor) return;
    setError('');
    if (editor.mode === 'edit') {
      const p = people.find((x) => x.id === editor.id);
      if (p) {
        setForm({ ...p, parents: [...p.parents], spouses: [...p.spouses] });
        setIsNew(false);
        setLiving(!p.death);
      }
      return;
    }
    const id = uniqueId(people);
    const base = blankPerson(id);
    if (editor.mode === 'child') {
      const parent = people.find((x) => x.id === editor.relationTo);
      const spouse = parent?.spouses?.[0];
      base.parents = spouse ? [editor.relationTo, spouse] : [editor.relationTo];
      base.order = people.filter((p) => p.parents.includes(editor.relationTo)).length + 1;
    } else if (editor.mode === 'spouse') {
      base.spouses = [editor.relationTo];
      base.gender = people.find((x) => x.id === editor.relationTo)?.gender === 'male' ? 'female' : 'male';
      base.order = 50;
    }
    setForm(base);
    setIsNew(true);
    setLiving(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeEditor();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, closeEditor]);

  if (!editor) return null;

  const relationPerson = editor.mode === 'child' || editor.mode === 'spouse' ? byId.get(editor.relationTo) : undefined;
  const title =
    editor.mode === 'edit'
      ? 'ویرایش کارت فرد'
      : editor.mode === 'child'
        ? `افزودن فرزند برای ${relationPerson?.name ?? ''}`
        : editor.mode === 'spouse'
          ? `افزودن همسر برای ${relationPerson?.name ?? ''}`
          : 'افزودن فرد جدید';

  const patch = (p: Partial<Person>) => setForm((f) => ({ ...f, ...p }));

  const parentOptions = people.filter((p) => p.id !== form.id && !form.parents.includes(p.id) && !p.parents.includes(form.id));
  const spouseOptions = people.filter(
    (p) =>
      p.id !== form.id &&
      !form.spouses.includes(p.id) &&
      !form.parents.includes(p.id) &&
      !p.parents.includes(form.id),
  );

  const handlePhoto = async (file?: File) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      const data = await resizeImageFile(file);
      patch({ photo: data });
      notify('عکس کارت به‌روزرسانی شد.');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setPhotoBusy(false);
      if (photoRef.current) photoRef.current.value = '';
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setError('نام و نام خانوادگی را وارد کنید.');
      return;
    }
    if (!form.birth) {
      setError('تاریخ تولد اجباری است؛ آن را وارد کنید یا از تقویم انتخاب کنید.');
      return;
    }
    if (form.birth && form.death && form.death < form.birth) {
      setError('تاریخ فوت نمی‌تواند قبل از تاریخ تولد باشد.');
      return;
    }
    if (!living && !form.death) {
      setError('تاریخ فوت را وارد کنید یا گزینه‌ی «در قید حیات» را روشن بگذارید.');
      return;
    }
    const person: Person = {
      ...form,
      name,
      birth: form.birth || undefined,
      death: living ? null : form.death || null,
      residence: form.residence?.trim() || undefined,
      occupation: form.occupation?.trim() || undefined,
      note: form.note?.trim() || undefined,
      photo: form.photo || undefined,
      parents: form.parents.slice(0, 2),
      spouses: [...new Set(form.spouses)],
    };
    savePerson(person, isNew);
    notify(isNew ? `«${name}» به شجره‌نامه اضافه شد.` : `کارت «${name}» ذخیره شد.`);
    // keep the (new or edited) person in focus
    setTimeout(() => selectPerson(person.id), 30);
  };

  const addRelative = (kind: 'parents' | 'spouses', id: string) => {
    if (!id) return;
    if (kind === 'parents') {
      if (form.parents.length >= 2) {
        notify('هر فرد حداکثر دو والد می‌تواند داشته باشد.', 'error');
        return;
      }
      patch({ parents: [...form.parents, id] });
    } else {
      patch({ spouses: [...form.spouses, id] });
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={closeEditor} role="presentation">
      <div
        className="modal editor-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="editor-title"
        onMouseDown={(e) => e.stopPropagation()}
        dir="rtl"
      >
        <div className="modal-head">
          <div>
            <span className="modal-kicker">شناسنامه‌ی خانوادگی</span>
            <h3 id="editor-title">{title}</h3>
          </div>
          <button type="button" className="icon-btn ghost" onClick={closeEditor} aria-label="بستن">
            <X size={19} />
          </button>
        </div>

        <form className="editor-form" onSubmit={submit}>
          <div className="editor-body">
            <div className="editor-top">
              <div className="photo-picker">
                <Portrait person={{ ...form, name: form.name || 'فرد جدید' }} className="editor-portrait" />
                <div className="photo-actions">
                  <button type="button" className="btn glass sm" onClick={() => photoRef.current?.click()} disabled={photoBusy}>
                    <ImagePlus size={14} /> {photoBusy ? 'در حال پردازش…' : form.photo ? 'تغییر عکس' : 'بارگذاری عکس'}
                  </button>
                  {form.photo && (
                    <button type="button" className="btn danger-ghost sm" onClick={() => patch({ photo: '' })}>
                      <Trash2 size={13} /> حذف عکس
                    </button>
                  )}
                  <span className="hint">بدون عکس، چهره‌ی برداری خودکار ساخته می‌شود.</span>
                </div>
                <input
                  ref={photoRef}
                  type="file"
                  accept="image/*"
                  className="visually-hidden"
                  onChange={(e) => handlePhoto(e.target.files?.[0])}
                  tabIndex={-1}
                />
              </div>

              <div className="field grow">
                <label htmlFor="ed-name">
                  <User size={14} /> نام و نام خانوادگی <span className="req">*</span>
                </label>
                <input
                  id="ed-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder="مثلاً: آرش نَسَبی"
                  autoFocus
                  autoComplete="off"
                />
              </div>
            </div>

            <div className="field">
              <label>جنسیت</label>
              <div className="segmented" role="group" aria-label="جنسیت">
                <button
                  type="button"
                  className={form.gender === 'male' ? 'is-active' : ''}
                  onClick={() => patch({ gender: 'male' as Gender })}
                >
                  آقا
                </button>
                <button
                  type="button"
                  className={form.gender === 'female' ? 'is-active' : ''}
                  onClick={() => patch({ gender: 'female' as Gender })}
                >
                  بانو
                </button>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="ed-birth">
                  <CalendarDays size={14} /> تاریخ تولد <span className="hint">(پیش‌فرض شمسی)</span>
                </label>
                <CalendarDateInput value={form.birth ?? ''} onChange={(v) => patch({ birth: v || undefined })} ariaLabel="تاریخ تولد" required />
              </div>
              <div className="field">
                <label htmlFor="ed-death">
                  <CalendarDays size={14} /> تاریخ فوت
                </label>
                <CalendarDateInput value={form.death ?? ''} onChange={(v) => patch({ death: v || null })} ariaLabel="تاریخ فوت" disabled={living} />
                <label className="check-line">
                  <input
                    type="checkbox"
                    checked={living}
                    onChange={(e) => {
                      setLiving(e.target.checked);
                      if (e.target.checked) patch({ death: null });
                    }}
                  />
                  <span>در قید حیات است</span>
                </label>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="ed-job">
                  <Briefcase size={14} /> شغل
                </label>
                <input
                  id="ed-job"
                  type="text"
                  value={form.occupation ?? ''}
                  onChange={(e) => patch({ occupation: e.target.value })}
                  placeholder="مثلاً: معمار، پزشک، دانش‌آموز"
                />
              </div>
              <div className="field">
                <label htmlFor="ed-home">
                  <MapPin size={14} /> محل زندگی
                </label>
                <input
                  id="ed-home"
                  type="text"
                  value={form.residence ?? ''}
                  onChange={(e) => patch({ residence: e.target.value })}
                  placeholder="مثلاً: تهران، ونک"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="ed-note">
                <StickyNote size={14} /> یادداشت کوتاه
              </label>
              <textarea
                id="ed-note"
                rows={2}
                maxLength={180}
                value={form.note ?? ''}
                onChange={(e) => patch({ note: e.target.value })}
                placeholder="یک خاطره، جمله یا ویژگی کوتاه درباره‌ی این فرد…"
              />
              <span className="hint">{toPersianDigits((form.note ?? '').length)} از ۱۸۰ نویسه</span>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>
                  <Users size={14} /> والدین ({toPersianDigits(form.parents.length)} از ۲)
                </label>
                <div className="chip-select">
                  {form.parents.map((pid) => {
                    const p = byId.get(pid);
                    return (
                      <span key={pid} className="select-chip">
                        {p?.name ?? pid}
                        <button type="button" onClick={() => patch({ parents: form.parents.filter((x) => x !== pid) })} aria-label="حذف والد">
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
                {form.parents.length < 2 && (
                  <select value="" onChange={(e) => addRelative('parents', e.target.value)} aria-label="افزودن والد">
                    <option value="">افزودن والد…</option>
                    {parentOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="field">
                <label>
                  <Heart size={14} /> همسران ({toPersianDigits(form.spouses.length)})
                </label>
                <div className="chip-select">
                  {form.spouses.map((sid) => {
                    const p = byId.get(sid);
                    return (
                      <span key={sid} className="select-chip rose">
                        {p?.name ?? sid}
                        <button type="button" onClick={() => patch({ spouses: form.spouses.filter((x) => x !== sid) })} aria-label="حذف همسر">
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
                <select value="" onChange={(e) => addRelative('spouses', e.target.value)} aria-label="افزودن همسر">
                  <option value="">افزودن همسر…</option>
                  {spouseOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {error && (
              <div className="form-error" role="alert">
                <AlertTriangle size={15} /> {error}
              </div>
            )}
          </div>

          <div className="modal-foot">
            <button type="button" className="btn glass" onClick={closeEditor}>
              انصراف
            </button>
            <button type="submit" className="btn primary">
              <Check size={16} /> {isNew ? 'افزودن به شجره‌نامه' : 'ذخیره‌ی تغییرات'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
