import { useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, Plus, RefreshCw, Save, Trash2, Upload, X } from 'lucide-react';
import { api, assetUrl } from './api';
import { ErrorBox, Field } from './ui';
import { ABOUT_ICON_KEYS, type AboutContent } from './pages/AboutPage';

const ICON_LABELS: Record<string, string> = {
  teach: 'آموزش (کلاه فارغ‌التحصیلی)',
  palette: 'پالت رنگ',
  gamepad: 'دسته بازی',
  globe: 'وب و اینترنت',
  camera: 'دوربین',
  brush: 'قلم‌مو',
  book: 'کتاب',
  sparkles: 'درخشش',
};

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('خواندن فایل تصویر ناموفق بود.'));
    reader.readAsDataURL(file);
  });
}

/** Complete editor for the «درباره سازنده» page — used both in the admin panel tab and inline on the page. */
export function AboutEditor({
  initial,
  onSaved,
  onCancel,
  onReload,
  compact = false,
}: {
  initial: AboutContent;
  onSaved: (about: AboutContent) => void;
  onCancel?: () => void;
  onReload?: () => void;
  compact?: boolean;
}) {
  const [about, setAbout] = useState<AboutContent>({ ...initial });
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'' | 'logo_url' | 'image_url'>('');
  const [formErr, setFormErr] = useState('');
  const logoRef = useRef<HTMLInputElement | null>(null);
  const photoRef = useRef<HTMLInputElement | null>(null);

  const set = <K extends keyof AboutContent>(key: K, value: AboutContent[K]) => {
    setAbout((a) => ({ ...a, [key]: value }));
    setSaved('');
  };

  const upload = async (file: File, field: 'logo_url' | 'image_url') => {
    setUploading(field);
    setFormErr('');
    try {
      const data_url = await readAsDataUrl(file);
      const r = await api<{ url: string }>('/api/uploads', { method: 'POST', body: { data_url, filename: file.name } });
      set(field, r.url);
    } catch (e) {
      setFormErr((e as Error).message || 'بارگذاری تصویر ناموفق بود.');
    } finally {
      setUploading('');
    }
  };

  const onPick = (field: 'logo_url' | 'image_url') => (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files && e.target.files[0];
    if (f) upload(f, field);
    e.target.value = '';
  };

  const save = async () => {
    setSaving(true);
    setFormErr('');
    setSaved('');
    try {
      const r = await api<{ about: AboutContent }>('/api/about', { method: 'PUT', body: { about } });
      setAbout(r.about);
      setSaved('تغییرات صفحه‌ی «درباره سازنده» ذخیره شد و در سایت اعمال می‌شود.');
      onSaved(r.about);
    } catch (e) {
      setFormErr((e as Error).message || 'ذخیره‌ی تغییرات ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  const updateRow = (listKey: 'expertise' | 'timeline', index: number, patch: Record<string, string>) => {
    const list = about[listKey].map((row, i) => (i === index ? { ...row, ...patch } : row));
    set(listKey, list as never);
  };
  const addRow = (listKey: 'expertise' | 'timeline') => {
    const row = listKey === 'expertise' ? { icon: 'sparkles', title: '', desc: '' } : { icon: 'book', title: '', place: '', desc: '' };
    set(listKey, [...about[listKey], row] as never);
  };
  const removeRow = (listKey: 'expertise' | 'timeline', index: number) => {
    set(listKey, about[listKey].filter((_, i) => i !== index) as never);
  };

  return (
    <div className={`pf-admin-about ${compact ? 'is-inline' : ''}`}>
      <div className="pf-toolbar">
        <div className="pf-note" style={{ margin: 0 }}>تمام متن‌ها، تصاویر، اطلاعات تماس و بخش معرفی پلتفرم در صفحه‌ی «درباره سازنده» از این بخش قابل ویرایش است.</div>
        {onReload && <button type="button" className="pf-btn ghost sm" onClick={onReload}><RefreshCw size={14} /> بازنشانی از سرور</button>}
        {onCancel && <button type="button" className="pf-btn ghost" onClick={onCancel}><X size={15} /> انصراف</button>}
        <button type="button" className="pf-btn gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'در حال ذخیره…' : 'ذخیره‌ی تغییرات'}</button>
      </div>
      {saved && <div className="pf-note pf-about-success" role="status">{saved}</div>}
      {formErr && <div className="pf-error">{formErr}</div>}

      <section className="pf-panel pf-about-admin-card">
        <h3 className="pf-panel-title">تصاویر صفحه (لوگو و تصویر شخصی)</h3>
        <div className="pf-about-upload-grid">
          {([['logo_url', 'لوگو', logoRef], ['image_url', 'تصویر شخصی', photoRef]] as const).map(([field, label, ref]) => (
            <div key={field} className="pf-about-upload-box">
              <span className="pf-field-label">{label}</span>
              <div className="pf-about-upload-preview">
                {about[field] ? <img src={assetUrl(about[field])} alt={label} /> : <span className="pf-muted"><ImagePlus size={22} /> تصویری انتخاب نشده</span>}
              </div>
              <div className="pf-row gap-sm" style={{ flexWrap: 'wrap' }}>
                <button type="button" className="pf-btn ghost sm" disabled={uploading === field} onClick={() => ref.current?.click()}>
                  <Upload size={14} /> {uploading === field ? 'در حال بارگذاری…' : about[field] ? 'تغییر تصویر' : 'بارگذاری تصویر'}
                </button>
                {about[field] && <button type="button" className="pf-btn ghost sm" onClick={() => set(field, '')}><Trash2 size={14} /> حذف تصویر</button>}
              </div>
              <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={onPick(field)} aria-label={`بارگذاری ${label}`} />
              <small className="pf-muted">PNG، JPG، WebP یا SVG — حداکثر ۲ مگابایت</small>
            </div>
          ))}
        </div>
      </section>

      <section className="pf-panel pf-about-admin-card">
        <h3 className="pf-panel-title">معرفی و متن‌های اصلی</h3>
        <div className="pf-form grid-2">
          <Field label="عنوان کوچک بالای صفحه (kicker)"><input value={about.kicker} onChange={(e) => set('kicker', e.target.value)} /></Field>
          <Field label="نام سازنده"><input value={about.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="عنوان / نقش" full><input value={about.role} onChange={(e) => set('role', e.target.value)} /></Field>
          <Field label="متن کوتاه معرفی (زیر عنوان)" full><textarea rows={2} value={about.lead} onChange={(e) => set('lead', e.target.value)} /></Field>
          <Field label="عنوان بخش معرفی کامل"><input value={about.intro_title} onChange={(e) => set('intro_title', e.target.value)} /></Field>
          <Field label="برچسب‌ها (با ویرگول جدا کنید)"><input value={about.tags.join('، ')} onChange={(e) => set('tags', e.target.value.split(/[،,]/).map((t) => t.trim()).filter(Boolean))} /></Field>
          <Field label="متن معرفی کامل" hint="هر پاراگراف را در یک خط جدید بنویسید؛ خط خالی بین پاراگراف‌ها فاصله می‌سازد." full>
            <textarea rows={7} value={about.intro_text} onChange={(e) => set('intro_text', e.target.value)} />
          </Field>
        </div>
      </section>

      <section className="pf-panel pf-about-admin-card">
        <h3 className="pf-panel-title">اطلاعات تماس</h3>
        <div className="pf-form grid-2">
          <Field label="عنوان بخش تماس"><input value={about.contact_title} onChange={(e) => set('contact_title', e.target.value)} /></Field>
          <Field label="شماره تماس‌ها (با ویرگول جدا کنید)" hint="مثال: 09116403900، 09034064377">
            <input dir="ltr" value={about.phones.join(', ')} onChange={(e) => set('phones', e.target.value.split(/[,،]/).map((t) => t.trim()).filter(Boolean))} />
          </Field>
          <Field label="ایمیل"><input dir="ltr" value={about.email} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="یادداشت زیر اطلاعات تماس" full><textarea rows={2} value={about.contact_note} onChange={(e) => set('contact_note', e.target.value)} /></Field>
        </div>
      </section>

      <section className="pf-panel pf-about-admin-card">
        <h3 className="pf-panel-title">بخش «معرفی پلتفرم» و حقوق</h3>
        <div className="pf-form grid-2">
          <Field label="عنوان بخش معرفی پلتفرم"><input value={about.platform_title} onChange={(e) => set('platform_title', e.target.value)} /></Field>
          <Field label="متن حقوق (نمایش در معرفی پلتفرم و فوتر)"><input value={about.rights} onChange={(e) => set('rights', e.target.value)} /></Field>
          <Field label="متن معرفی پلتفرم" full><textarea rows={3} value={about.platform_text} onChange={(e) => set('platform_text', e.target.value)} /></Field>
          <Field label="آدرس سایت (متن نمایشی)"><input dir="ltr" value={about.site_url} onChange={(e) => set('site_url', e.target.value)} /></Field>
          <Field label="لینک سایت (URL)"><input dir="ltr" value={about.site_link} onChange={(e) => set('site_link', e.target.value)} /></Field>
        </div>
      </section>

      <section className="pf-panel pf-about-admin-card">
        <h3 className="pf-panel-title">فرم ارتباط با مدیر سایت</h3>
        <div className="pf-form grid-2">
          <Field label="عنوان فرم"><input value={about.form_title} onChange={(e) => set('form_title', e.target.value)} /></Field>
          <Field label="توضیح فرم" full><textarea rows={2} value={about.form_note} onChange={(e) => set('form_note', e.target.value)} /></Field>
        </div>
      </section>

      <section className="pf-panel pf-about-admin-card">
        <div className="pf-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 className="pf-panel-title" style={{ margin: 0 }}>حوزه‌های تخصصی و علاقه‌مندی‌ها</h3>
          <button type="button" className="pf-btn ghost sm" onClick={() => addRow('expertise')}><Plus size={14} /> افزودن مورد</button>
        </div>
        <div className="pf-form" style={{ marginTop: 8 }}>
          <Field label="عنوان این بخش"><input value={about.expertise_title} onChange={(e) => set('expertise_title', e.target.value)} /></Field>
        </div>
        <div className="pf-about-rows">
          {about.expertise.map((row, i) => (
            <div key={i} className="pf-about-row">
              <select value={row.icon} onChange={(e) => updateRow('expertise', i, { icon: e.target.value })} aria-label="آیکن">
                {ABOUT_ICON_KEYS.map((k) => <option key={k} value={k}>{ICON_LABELS[k] || k}</option>)}
              </select>
              <input value={row.title} onChange={(e) => updateRow('expertise', i, { title: e.target.value })} placeholder="عنوان" aria-label="عنوان مورد" />
              <input value={row.desc} onChange={(e) => updateRow('expertise', i, { desc: e.target.value })} placeholder="توضیح کوتاه" aria-label="توضیح مورد" />
              <button type="button" className="pf-icon-btn" onClick={() => removeRow('expertise', i)} aria-label="حذف مورد"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      </section>

      <section className="pf-panel pf-about-admin-card">
        <div className="pf-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 className="pf-panel-title" style={{ margin: 0 }}>سوابق شغلی و همکاری‌ها</h3>
          <button type="button" className="pf-btn ghost sm" onClick={() => addRow('timeline')}><Plus size={14} /> افزودن سابقه</button>
        </div>
        <div className="pf-form" style={{ marginTop: 8 }}>
          <Field label="عنوان این بخش"><input value={about.timeline_title} onChange={(e) => set('timeline_title', e.target.value)} /></Field>
        </div>
        <div className="pf-about-rows">
          {about.timeline.map((row, i) => (
            <div key={i} className="pf-about-row is-wide">
              <select value={row.icon} onChange={(e) => updateRow('timeline', i, { icon: e.target.value })} aria-label="آیکن">
                {ABOUT_ICON_KEYS.map((k) => <option key={k} value={k}>{ICON_LABELS[k] || k}</option>)}
              </select>
              <input value={row.title} onChange={(e) => updateRow('timeline', i, { title: e.target.value })} placeholder="عنوان سابقه" aria-label="عنوان سابقه" />
              <input value={row.place} onChange={(e) => updateRow('timeline', i, { place: e.target.value })} placeholder="مجموعه / محل" aria-label="محل" />
              <input value={row.desc} onChange={(e) => updateRow('timeline', i, { desc: e.target.value })} placeholder="توضیح" aria-label="توضیح سابقه" />
              <button type="button" className="pf-icon-btn" onClick={() => removeRow('timeline', i)} aria-label="حذف سابقه"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      </section>

      <div className="pf-row gap-sm" style={{ justifyContent: 'flex-end' }}>
        {onCancel && <button type="button" className="pf-btn ghost" onClick={onCancel}>انصراف</button>}
        <button type="button" className="pf-btn gold" disabled={saving} onClick={save}><Save size={15} /> {saving ? 'در حال ذخیره…' : 'ذخیره‌ی تغییرات'}</button>
      </div>
    </div>
  );
}

export function AboutEditorError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <ErrorBox message={message} onRetry={onRetry} />;
}
