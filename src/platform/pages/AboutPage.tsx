import { useEffect, useState, type ComponentType, type FormEvent } from 'react';
import { AtSign, BookOpen, Brush, Camera, CheckCircle2, ExternalLink, Gamepad2, Globe, GraduationCap, Mail, MessageSquare, Palette, Pencil, Phone, Send, Sparkles, UserRound } from 'lucide-react';
import { api, assetUrl } from '../api';
import { useAuth } from '../AuthContext';
import { ErrorBox, Field, Spinner } from '../ui';
import { AboutEditor } from '../AboutEditor';

export interface AboutExpertise { icon: string; title: string; desc: string }
export interface AboutTimeline { icon: string; title: string; place: string; desc: string }
export interface AboutContent {
  kicker: string; name: string; role: string; lead: string;
  logo_url: string; image_url: string;
  intro_title: string; intro_text: string; tags: string[];
  expertise_title?: string; timeline_title?: string;
  expertise: AboutExpertise[]; timeline: AboutTimeline[];
  contact_title: string; phones: string[]; email: string; contact_note: string;
  platform_title: string; platform_text: string; rights: string; site_url: string; site_link: string;
  form_title: string; form_note: string;
}

type IconType = ComponentType<{ size?: number }>;
export const ABOUT_ICONS: Record<string, IconType> = {
  teach: GraduationCap,
  palette: Palette,
  gamepad: Gamepad2,
  globe: Globe,
  camera: Camera,
  brush: Brush,
  book: BookOpen,
  sparkles: Sparkles,
};
export const ABOUT_ICON_KEYS = Object.keys(ABOUT_ICONS);

const EMPTY_FORM = { name: '', email: '', phone: '', subject: '', message: '' };

export function AboutPage() {
  const { user, can } = useAuth();
  // v1.24 access standard: only the creator (سازنده) and super admin (مدیر کل) may view/edit this page
  const isTop = Boolean(user?.is_top);
  const canEdit = isTop;
  const [about, setAbout] = useState<AboutContent | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState('');
  const [err, setErr] = useState('');

  const load = () => {
    if (!isTop) return;
    setError('');
    api<{ about: AboutContent }>('/api/about')
      .then((r) => setAbout(r.about))
      .catch((e) => setError(e.message || 'خطا در دریافت اطلاعات صفحه'));
  };
  useEffect(load, [isTop]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setErr('');
    setSent('');
    try {
      const res = await api<{ message: string }>('/api/contact-messages', { method: 'POST', auth: false, body: form });
      setSent(res.message || 'پیام شما با موفقیت ثبت شد.');
      setForm({ ...EMPTY_FORM });
    } catch (e2) {
      setErr((e2 as Error).message || 'ارسال پیام ناموفق بود.');
    } finally {
      setSending(false);
    }
  };

  if (!isTop) {
    return (
      <div className="pf-page pf-notfound">
        <div className="pf-panel center">
          <h1>دسترسی محدود</h1>
          <p>صفحه‌ی «درباره سازنده» فقط برای مدیر کل و سازنده (امین جبّاری فیروزجاه) قابل دسترسی است.</p>
          <a className="pf-btn gold" href="#/">بازگشت به صفحه‌ی اصلی</a>
        </div>
      </div>
    );
  }
  if (error) return <div className="pf-page"><ErrorBox message={error} /></div>;
  if (!about) return <div className="pf-page"><Spinner label="در حال دریافت صفحه‌ی درباره سازنده…" /></div>;

  const introParagraphs = about.intro_text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const siteHref = /^https?:\/\//.test(about.site_link || '') ? about.site_link : `https://${about.site_url || 'AminJabbary.ir'}`;
  const siteLabel = about.site_url || 'AminJabbary.ir';

  if (editing && canEdit) {
    return (
      <div className="pf-page pf-about-page">
        <div className="pf-about-toolbar is-editing">
          <span><Pencil size={15} /> حالت ویرایش صفحه‌ی «{about.kicker || 'درباره سازنده'}» — متن‌ها، تصاویر، بخش‌ها و اطلاعات تماس را ویرایش و ذخیره کنید.</span>
        </div>
        <AboutEditor
          initial={about}
          compact
          onSaved={(a) => { setAbout(a); setEditing(false); }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="pf-page pf-about-page">
      {canEdit && (
        <div className="pf-about-toolbar">
          <span><Pencil size={15} /> شما مجوز ویرایش کامل این صفحه را دارید.</span>
          <button type="button" className="pf-btn gold" onClick={() => setEditing(true)}>
            <Pencil size={15} /> ویرایش این صفحه
          </button>
        </div>
      )}
      <section className="pf-about-hero pf-panel">
        {about.image_url ? (
          <img className="pf-about-photo" src={assetUrl(about.image_url)} alt={about.name} />
        ) : (
          <div className="pf-about-avatar" aria-hidden="true">{about.name.split(' ').slice(0, 2).map((w) => w.slice(0, 1)).join('.') || 'ا.ج'}</div>
        )}
        <div className="pf-about-hero-text">
          <span className="pf-kicker"><Sparkles size={15} /> {about.kicker}</span>
          <h1>{about.name}</h1>
          <p className="pf-about-role">{about.role}</p>
          <p className="pf-about-lead">{about.lead}</p>
          <div className="pf-about-chips">
            {about.phones.map((p) => (
              <a key={p} className="pf-about-chip" href={`tel:${p}`} dir="ltr"><Phone size={14} /> {p}</a>
            ))}
            <a className="pf-about-chip" href={`mailto:${about.email}`} dir="ltr"><Mail size={14} /> {about.email}</a>
            <a className="pf-about-chip" href={siteHref} target="_blank" rel="noopener noreferrer" dir="ltr"><Globe size={14} /> {siteLabel}</a>
          </div>
        </div>
        {about.logo_url && <img className="pf-about-logo" src={assetUrl(about.logo_url)} alt="لوگوی سازنده" />}
      </section>

      <div className="pf-about-grid">
        <section className="pf-panel pf-about-card">
          <h2><AtSign size={17} /> {about.intro_title}</h2>
          {introParagraphs.map((p, i) => <p key={i}>{p}</p>)}
          {about.tags.length > 0 && (
            <div className="pf-about-tags">
              {about.tags.map((t) => <span key={t} className="pf-about-tag">{t}</span>)}
            </div>
          )}
        </section>

        <section className="pf-panel pf-about-card">
          <h2><Phone size={17} /> {about.contact_title}</h2>
          <ul className="pf-about-contact-list">
            {about.phones.map((p) => (
              <li key={p}>
                <span className="pf-about-contact-icon"><Phone size={15} /></span>
                <div>
                  <small>شماره تماس</small>
                  <a href={`tel:${p}`} dir="ltr">{p}</a>
                </div>
              </li>
            ))}
            <li>
              <span className="pf-about-contact-icon"><Mail size={15} /></span>
              <div>
                <small>ایمیل</small>
                <a href={`mailto:${about.email}`} dir="ltr">{about.email}</a>
              </div>
            </li>
            <li>
              <span className="pf-about-contact-icon"><Globe size={15} /></span>
              <div>
                <small>وب‌سایت</small>
                <a href={siteHref} target="_blank" rel="noopener noreferrer" dir="ltr">{siteLabel}</a>
              </div>
            </li>
          </ul>
          {about.contact_note && <p className="pf-muted pf-about-contact-note">{about.contact_note}</p>}
        </section>
      </div>

      {about.expertise.length > 0 && (
        <section className="pf-about-section">
          <h2 className="pf-about-h2"><Palette size={18} /> {about.expertise_title || 'حوزه‌های تخصصی و علاقه‌مندی‌ها'}</h2>
          <div className="pf-about-exp-grid">
            {about.expertise.map((x, i) => {
              const Icon = ABOUT_ICONS[x.icon] || Sparkles;
              return (
                <article key={`${x.title}-${i}`} className="pf-panel pf-about-exp">
                  <span className="pf-about-exp-icon"><Icon size={19} /></span>
                  <h3>{x.title}</h3>
                  <p>{x.desc}</p>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {about.timeline.length > 0 && (
        <section className="pf-about-section">
          <h2 className="pf-about-h2"><GraduationCap size={18} /> {about.timeline_title || 'سوابق شغلی و همکاری‌ها'}</h2>
          <div className="pf-about-timeline">
            {about.timeline.map((x, i) => {
              const Icon = ABOUT_ICONS[x.icon] || BookOpen;
              return (
                <article key={`${x.title}-${i}`} className="pf-panel pf-about-tl-item">
                  <span className="pf-about-exp-icon"><Icon size={18} /></span>
                  <div>
                    <h3>{x.title}</h3>
                    {x.place && <span className="pf-badge pf-badge-gold">{x.place}</span>}
                    <p>{x.desc}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="pf-panel pf-about-platform" aria-label="معرفی پلتفرم">
        {about.logo_url && <img className="pf-about-platform-logo" src={assetUrl(about.logo_url)} alt="لوگو" />}
        <div className="pf-about-platform-text">
          <h2 className="pf-about-h2"><UserRound size={18} /> {about.platform_title}</h2>
          <p>{about.platform_text}</p>
          <div className="pf-about-platform-foot">
            <span className="pf-about-rights">© {about.rights}</span>
            <a className="pf-about-site" href={siteHref} target="_blank" rel="noopener noreferrer" dir="ltr">
              <Globe size={14} /> {siteLabel} <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </section>

      <section className="pf-panel pf-about-contact-form" id="contact-admin">
        <h2 className="pf-about-h2"><MessageSquare size={18} /> {about.form_title}</h2>
        <p className="pf-muted">{about.form_note}</p>
        {sent && (
          <div className="pf-note pf-about-success" role="status">
            <CheckCircle2 size={16} /> {sent}
          </div>
        )}
        {err && <ErrorBox message={err} />}
        <form className="pf-form grid-2" onSubmit={submit}>
          <Field label="نام و نام خانوادگی">
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثلاً امین جباری" required minLength={2} />
          </Field>
          <Field label="ایمیل">
            <input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" required />
          </Field>
          <Field label="شماره تماس (اختیاری)">
            <input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09120000000" />
          </Field>
          <Field label="موضوع">
            <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="مثلاً درخواست همکاری در طراحی بنر" />
          </Field>
          <Field label="متن پیام" full>
            <textarea rows={5} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="پیام خود را بنویسید…" required minLength={5} />
          </Field>
          <div className="is-full pf-row gap-sm" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="pf-btn gold" disabled={sending}>
              <Send size={15} /> {sending ? 'در حال ارسال…' : 'ارسال پیام به مدیر سایت'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
