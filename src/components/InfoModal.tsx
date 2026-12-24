import { useEffect, useState } from 'react';
import {
  BookOpen,
  Cpu,
  Keyboard,
  Layers,
  MousePointerClick,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';
import { toPersianDigits } from '../lib/genealogy';
import { THEMES } from '../lib/themes';

type Tab = 'guide' | 'architecture' | 'shortcuts';

const STACK_ROWS: { name: string; score: string; verdict: string; tone: 'win' | 'ok' | 'no' }[] = [
  { name: 'Three.js (خالص)', score: '۸/۱۰', verdict: 'هسته‌ی رندرینگ؛ کنترل کامل اما ساخت صحنه/کارت/دوربین دستی و پرکد.', tone: 'ok' },
  { name: 'React Three Fiber + Drei', score: '۹/۱۰', verdict: 'انتخاب ما: صحنه‌ی اعلانی، Html برای کارت‌های فارسی، OrbitControls، Line2 و اکوسیستم React.', tone: 'win' },
  { name: '3d-force-graph', score: '۶/۱۰', verdict: 'برای گراف‌های بزرگ و force-directed عالی؛ اما برای ۸ چیدمان سفارشی و کارت‌های HTML محدود است.', tone: 'ok' },
  { name: 'A-Frame / Babylon.js', score: '۶/۱۰', verdict: 'A-Frame برای VR سریع است؛ Babylon قدرتمند اما سنگین‌تر و برای UI فارسی/React کم‌دست‌تر.', tone: 'ok' },
  { name: 'D3.js + Three.js', score: '۷/۱۰', verdict: 'D3 برای محاسبه‌ی چیدمان عالی است (الگوی family-chart)؛ ترکیب با Three نیاز به لایه‌ی چسبناک دارد.', tone: 'ok' },
  { name: 'Unity / Godot (Web)', score: '۴/۱۰', verdict: 'برای بازی و صحنه‌های سنگین مناسب؛ خروجی وب سنگین، متن فارسی و افزونه‌ی Obsidian دشوار.', tone: 'no' },
];

export function InfoModal() {
  const infoOpen = useFamilyStore((s) => s.infoOpen);
  const setInfoOpen = useFamilyStore((s) => s.setInfoOpen);
  const [tab, setTab] = useState<Tab>('guide');

  useEffect(() => {
    if (!infoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [infoOpen, setInfoOpen]);

  if (!infoOpen) return null;

  return (
    <div className="modal-backdrop" onMouseDown={() => setInfoOpen(false)} role="presentation">
      <div className="modal info-modal" role="dialog" aria-modal="true" aria-labelledby="info-title" onMouseDown={(e) => e.stopPropagation()} dir="rtl">
        <div className="modal-head">
          <div>
            <span className="modal-kicker">نَسَب · نسخه‌ی ۱٫۰</span>
            <h3 id="info-title">راهنما، تحقیق و معماری</h3>
          </div>
          <button type="button" className="icon-btn ghost" onClick={() => setInfoOpen(false)} aria-label="بستن">
            <X size={19} />
          </button>
        </div>

        <div className="info-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'guide'} className={tab === 'guide' ? 'is-active' : ''} onClick={() => setTab('guide')}>
            <BookOpen size={15} /> راهنمای استفاده
          </button>
          <button type="button" role="tab" aria-selected={tab === 'architecture'} className={tab === 'architecture' ? 'is-active' : ''} onClick={() => setTab('architecture')}>
            <Cpu size={15} /> تحقیق و معماری
          </button>
          <button type="button" role="tab" aria-selected={tab === 'shortcuts'} className={tab === 'shortcuts' ? 'is-active' : ''} onClick={() => setTab('shortcuts')}>
            <Keyboard size={15} /> میان‌برها
          </button>
        </div>

        <div className="info-body">
          {tab === 'guide' && (
            <>
              <section className="info-section">
                <h4>
                  <MousePointerClick size={17} /> از کجا شروع کنم؟
                </h4>
                <ul className="info-list">
                  <li>
                    روی هر <b>کارت</b> کلیک کنید: دوربین روی همان فرد بزرگ‌نمایی می‌کند، کارت بزرگ‌تر می‌شود و خطوط والدین (فیروزه‌ای)، فرزندان (صورتی) و همسر (طلایی) روشن می‌شوند و ذرات نورانی روی آن‌ها حرکت می‌کنند.
                  </li>
                  <li>
                    در <b>پنل جزئیات</b> (سمت چپ در دسکتاپ، شیت پایین در موبایل) تاریخ شمسی و میلادی، شغل، محل زندگی، یادداشت و همه‌ی خویشاوندان با برچسب نسبت (پدر، مادر، عمو، نوه، پسرخاله و…) را می‌بینید.
                  </li>
                  <li>
                    با <b>جستجو</b> نام فرد را بیابید و با Enter به او بپرید؛ با <b>چیپ‌های نسل</b> فقط افراد یک نسل را برجسته کنید. افراد خارج از فیلتر محو می‌شوند ولی سر جای خود می‌مانند.
                  </li>
                  <li>
                    با دکمه‌ی <b>افزودن فرد</b> یا دکمه‌های «افزودن فرزند/همسر» در پنل، خانواده را کامل کنید. عکس، تاریخ‌ها، شغل، محل زندگی و یادداشت قابل ویرایش‌اند و همه‌چیز در مرورگر شما ذخیره می‌شود.
                  </li>
                  <li>
                    از منوی <b>داده‌ها</b> می‌توانید JSON یا GEDCOM 5.5.1 بگیرید، فایل JSON/GEDCOM وارد کنید یا به نمونه‌ی اولیه برگردید. در افزونه‌ی Obsidian، خروجی «یادداشت‌های Obsidian» هم فعال است.
                  </li>
                </ul>
              </section>
              <section className="info-section">
                <h4>
                  <Layers size={17} /> هشت نمای نمایشی
                </h4>
                <div className="theme-grid">
                  {THEMES.map((t) => (
                    <div key={t.id} className="theme-card" style={{ borderColor: `${t.accent}44` }}>
                      <span className="theme-card-dot" style={{ background: t.accent }} />
                      <div>
                        <b>{t.label}</b>
                        <p>{t.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              <section className="info-section">
                <h4>
                  <ShieldCheck size={17} /> حریم خصوصی و پایداری
                </h4>
                <p className="info-p">
                  همه‌ی داده‌ها فقط در حافظه‌ی محلی مرورگر (localStorage) یا داخل Vault شما در Obsidian می‌مانند؛ هیچ درخواست شبکه‌ای برای داده‌های خانواده ارسال نمی‌شود. چهره‌های نمونه به‌صورت برداری (SVG) و کاملاً آفلاین ساخته می‌شوند و فونت وزیرمتن در بسته‌ی برنامه جاسازی شده است. برای پشتیبان‌گیری، خروجی JSON بگیرید.
                </p>
              </section>
            </>
          )}

          {tab === 'architecture' && (
            <>
              <section className="info-section">
                <h4>
                  <Sparkles size={17} /> درس‌هایی از پنج نمونه‌ی ارجاع‌شده
                </h4>
                <ul className="info-list">
                  <li>
                    <b>family-chart (donatso)</b> — کتابخانه‌ی D3 با مجوز MIT: کارت‌محور، ویرایش درجا و مدل داده‌ی ساده‌ی زوج‌ها/والدین. درس: کارت باید مرکز تجربه باشد، نه یک دایره‌ی کوچک.
                  </li>
                  <li>
                    <b>js_family_tree (BenPortner)</b> — چیدمان با d3-dag، گره‌های باز/بسته‌شونده و تولتیپ. درس: ترتیب نسل‌ها و فشرده‌سازی زوج‌ها کنار هم، خوانایی را تعیین می‌کند.
                  </li>
                  <li>
                    <b>Ancestry</b> — پروفایل غنی فرد، سوابق و «سرنخ‌ها» (Hints) در کنار درخت. درس: جزئیات فرد و روابط باید یک‌کلیک دورتر باشند؛ الهام «سرنخ» در آینده می‌تواند به پیشنهاد تکمیل داده‌ها تبدیل شود.
                  </li>
                  <li>
                    <b>Gramps Web</b> — نرم‌افزار آزاد و متن‌باز (AGPL) با بک‌اند Flask/Python و فرانت‌اند وب‌کامپوننت؛ GEDCOM، چندزبانه و خودمیزبان. درس: داده‌ی باز، GEDCOM و مالکیت داده برای اعتماد خانواده حیاتی است.
                  </li>
                  <li>
                    <b>GalaxyRoots</b> — GEDCOM را کاملاً محلی در مرورگر به کهکشانی سه‌بعدی تبدیل می‌کند؛ نسل‌ها به‌صورت حلقه‌ها و خطوط به‌شکل بازوهای مارپیچی، با WebXR. درس: استعاره‌ی مکانی (نسل = شعاع) می‌تواند ساختار را بدون خواندن عدد فهم‌پذیر کند.
                  </li>
                </ul>
              </section>
              <section className="info-section">
                <h4>
                  <Cpu size={17} /> مقایسه‌ی روش‌های پیاده‌سازی
                </h4>
                <div className="table-wrap">
                  <table className="stack-table">
                    <thead>
                      <tr>
                        <th>گزینه</th>
                        <th>امتیاز برای این پروژه</th>
                        <th>جمع‌بندی</th>
                      </tr>
                    </thead>
                    <tbody>
                      {STACK_ROWS.map((r) => (
                        <tr key={r.name} className={r.tone === 'win' ? 'is-win' : ''}>
                          <td>{r.name}</td>
                          <td className="score">{r.score}</td>
                          <td>{r.verdict}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="info-p">
                  <b>تصمیم:</b> React 19 + Vite + Three.js با React Three Fiber و Drei. دلیل: یک زبان برای UI و صحنه، کامپوننت آماده‌ی <code>Html</code> برای کارت‌های فارسی و راست‌به‌چپ، <code>OrbitControls</code> با دمپینگ، <code>Line2</code> برای خطوط ضخیم و هایلایت، و امکان بسته‌بندی همان کد به‌صورت یک فایل JS برای افزونه‌ی Obsidian. چیدمان‌ها را خودمان با ریاضیات ساده (نه force-directed) محاسبه می‌کنیم تا در هر ۸ نما موقعیت‌ها پایدار، قابل‌پیش‌بینی و قابل‌تست باشند.
                </p>
              </section>
              <section className="info-section">
                <h4>
                  <Layers size={17} /> معماری در یک نگاه
                </h4>
                <pre className="arch-pre">{`src/
├─ data/family.ts          داده‌ی نمونه (۲۲ نفر، ۵ نسل)
├─ lib/
│  ├─ genealogy.ts         نسل‌ها، نسبت‌ها، تاریخ شمسی
│  ├─ layouts.ts           ۸ چیدمان سه‌بعدی + یال‌های بِزیه
│  ├─ themes.ts            پیکربندی نماها و رنگ نسل‌ها
│  └─ gedcom.ts            خروجی/ورودی GEDCOM 5.5.1
├─ store/useFamilyStore    Zustand + persist (localStorage)
├─ scene/                  Canvas، دوربین، محیط‌ها، گره‌ها، یال‌ها
└─ components/             نوار بالا، داک نماها، پنل جزئیات، ویرایشگر، کارت‌ها
obsidian-plugin/           افزونه‌ی Obsidian (بسته‌بندی تک‌فایلی با esbuild)`}</pre>
                <p className="info-p">
                  کارت‌ها با <code>Html</code> سه‌بعدی نمایش داده می‌شوند تا متن فارسی همیشه تیز و قابل‌انتخاب بماند؛ نشانگر هر فرد (کره‌ی نورانی، برج، درخت یا پایه) یک شیء واقعی Three.js است. برای کارایی، تعداد کارت‌ها کم است، افکت‌ها با اسپرایت‌های افزایشی و ذرات بدون سایه‌ی سنگین پیاده شده‌اند و در موبایل کارت‌ها فشرده می‌شوند.
                </p>
              </section>
            </>
          )}

          {tab === 'shortcuts' && (
            <section className="info-section">
              <h4>
                <Keyboard size={17} /> میان‌برهای صفحه‌کلید
              </h4>
              <div className="shortcut-list">
                <div><kbd>/</kbd><span>رفتن به کادر جستجو</span></div>
                <div><kbd>Enter</kbd><span>پرش به اولین نتیجه‌ی جستجو</span></div>
                <div><kbd>1</kbd> … <kbd>8</kbd><span>جابه‌جایی سریع بین هشت نمای نمایشی</span></div>
                <div><kbd>+</kbd> / <kbd>−</kbd><span>بزرگ‌نمایی و کوچک‌نمایی دوربین</span></div>
                <div><kbd>0</kbd><span>بازگشت به نمای کلی</span></div>
                <div><kbd>Esc</kbd><span>بستن پنل، پنجره یا لغو انتخاب</span></div>
              </div>
              <p className="info-p">با ماوس: کشیدن برای چرخش، اسکرول برای زوم، کلیک راست/دو انگشتی برای جابه‌جایی صحنه. روی موبایل: یک انگشت چرخش، دو انگشت زوم و جابه‌جایی.</p>
            </section>
          )}
        </div>

        <div className="modal-foot info-foot">
          <span className="muted">نَسَب ۱٫۰ · ساخته‌شده با Three.js، React Three Fiber و Drei · {toPersianDigits(8)} نما · خروجی GEDCOM و افزونه‌ی Obsidian</span>
          <button type="button" className="btn primary" onClick={() => setInfoOpen(false)}>
            متوجه شدم
          </button>
        </div>
      </div>
    </div>
  );
}
