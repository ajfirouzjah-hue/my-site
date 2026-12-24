# افزونه‌ی Obsidian — نصب، استفاده و جزئیات فنی

**شناسه:** `nasab-3d-family-tree` · **نسخه:** ۱٫۰٫۰ · **حداقل نسخه‌ی Obsidian:** ۱٫۵٫۰
**خروجی آماده:** `obsidian-plugin/dist/nasab-3d-family-tree/` و بسته‌ی `releases/nasab-obsidian-plugin-1.0.0.zip`

---

## ۱. چه کاری انجام می‌دهد؟

- **نمای سه‌بعدی کامل نَسَب** را داخل یک Leaf از Obsidian باز می‌کند (همان اپ وب با همه‌ی ۸ تم، جستجو، فیلتر نسل، ویرایش، خروجی GEDCOM/JSON).
- **خروجی یادداشت‌های Obsidian:** برای هر فرد یک یادداشت Markdown با frontmatter و wikilink به والدین/همسر/فرزندان در Vault می‌سازد یا به‌روزرسانی می‌کند.
- کاملاً **آفلاین** است؛ فونت‌ها، React، Three.js و همه‌ی کد در `main.js` و `styles.css` جاسازی شده‌اند.

---

## ۲. نصب سریع (دستی)

1. پوشه‌ی `obsidian-plugin/dist/nasab-3d-family-tree/` را کپی کنید در:
   ```text
   <YourVault>/.obsidian/plugins/nasab-3d-family-tree/
   ```
   محتوای پوشه باید دقیقاً این چهار فایل باشد:
   - `main.js` (حدود ۱٫۳ مگابایت)
   - `styles.css` (حدود ۳۹۰ کیلوبایت)
   - `manifest.json`
   - `versions.json`
2. در Obsidian: **Settings → Community plugins → Installed plugins**، افزونه‌ی «Nasab — 3D Family Tree» را روشن کنید.
3. از نوار کناری روی آیکون شاخه‌ی درخت (Ribbon) کلیک کنید یا از Command Palette دستور «نَسَب: باز کردن شجره‌نامه‌ی سه‌بعدی» را اجرا کنید.

> اگر بسته‌ی zip را دارید، می‌توانید آن را در پوشه‌ی `.obsidian/plugins/` از حالت فشرده خارج کنید (ساختار پوشه از قبل داخل zip رعایت شده است).

---

## ۳. دستورات و تنظیمات

| مورد | توضیح |
|---|---|
| Ribbon icon | «نَسَب: شجره‌نامه‌ی سه‌بعدی» — باز/فوکوس کردن نمای نَسَب |
| Command: `open-nasab-view` | باز کردن نمای سه‌بعدی |
| Command: `export-family-notes` | خروجی گرفتن یادداشت‌های همه‌ی افراد خانواده‌ی فعلی در Vault |
| منوی «داده‌ها» داخل اپ | «خروجی یادداشت‌های Obsidian» (علاوه بر JSON، GEDCOM و ورودی فایل) |
| تنظیمات افزونه | «پوشه‌ی یادداشت‌های خانواده» — پیش‌فرض `Nasab` |

---

## ۴. قالب یادداشت‌های صادرشده

برای هر فرد، فایلی با نام امن‌شده‌ی فرد (مثلاً `آرش نَسَبی.md`) در پوشه‌ی تنظیم‌شده ساخته می‌شود:

```markdown
---
id: "p10"
name: "آرش نَسَبی"
gender: male
generation: 3
birth: "1972-02-11"
death: ""
residence: "تهران، سعادت‌آباد"
occupation: "طراح گرافیک و تصویرساز"
tags: [nasab, family]
---

# آرش نَسَبی

> کاراکترهای بازی و تصویرسازی دیجیتال؛ عاشق قهوه و خط فارسی.

## مشخصات
- **تولد:** 1972-02-11
- **فوت:** در قید حیات
- **شغل:** طراح گرافیک و تصویرساز
- **محل زندگی:** تهران، سعادت‌آباد
- **نسل:** 3

## والدین
- [[رضا نَسَبی]] (پدر)
- [[مریم نَسَبی]] (مادر)

## همسر
- [[شیرین نَسَبی]]

## فرزندان
- [[رها نَسَبی]]
- [[کیان نَسَبی]]

---
_این یادداشت توسط افزونه‌ی نَسَب ساخته شده است._
```

- نام فایل‌ها با حذف کاراکترهای غیرمجاز (`\ / : * ? " < > | # ^ [ ]`) امن می‌شود.
- اگر یادداشتی با همان نام وجود داشته باشد، به‌روزرسانی (modify) می‌شود؛ در غیر این صورت ساخته می‌شود.
- wikilinkها با نام امن فایل ساخته می‌شوند تا در Obsidian قابل کلیک باشند.

---

## ۵. جزئیات فنی

### ۵٫۱ معماری افزونه

```text
obsidian-plugin/src/main.ts
  ├─ NasabPlugin (extends Plugin)
  │   ├─ registerView('nasab-view', leaf => new NasabView(leaf, this))
  │   ├─ addRibbonIcon('git-fork', …)
  │   ├─ addCommand('open-nasab-view'), addCommand('export-family-notes')
  │   ├─ exportNotesToVault(people): Promise<number>
  │   └─ NasabSettingTab (پوشه‌ی خروجی)
  └─ NasabView (extends ItemView)
      ├─ onOpen(): contentEl.addClass('nasab-view-content'); mountNasab(contentEl, { embedded: true, onExportNotes, onNotify })
      └─ onClose(): unmountNasab()
```

- `mountNasab` از `src/embed.tsx` همان `App` را با `embedded` سوار می‌کند. در حالت embed:
  - `.nasab-embed` با `transform: translateZ(0)` یک containing block برای عناصر `position: fixed` می‌سازد؛ بنابراین نوار بالا، پنل جزئیات، داک تم‌ها و مودال‌ها همگی داخل Leaf می‌مانند.
  - `.nasab-embed .app { position: absolute; inset: 0; }`.
  - `onExportNotes` در منوی «داده‌ها» ظاهر می‌شود و تعداد یادداشت‌های ساخته‌شده را برمی‌گرداند.
- برای خواندن خانواده‌ی فعلی در دستور `export-family-notes`، افزونه از همان نمونه‌ی `useFamilyStore` استفاده می‌کند (چون همه در یک باندل‌اند).

### ۵٫۲ باندل (`obsidian-plugin/build.mjs`)

- **esbuild** با `entryPoints: obsidian-plugin/src/main.ts`، `bundle: true`، `format: 'cjs'`، `platform: 'browser'`، `target: 'es2020'`، `minify: true`.
- `external`: `obsidian`, `electron`, `@codemirror/*`, `@lezer/*` — تنها `require("obsidian")` در خروجی باقی می‌ماند (بررسی‌شده).
- فونت‌ها با loader `dataurl` در CSS جاسازی می‌شوند؛ خروجی CSS ابتدا `main.css` است و اسکریپت آن را با `plugin.css` ترکیب و به `styles.css` تغییرنام می‌دهد (Obsidian همین نام را بارگذاری می‌کند).
- `manifest.json` و `versions.json` کپی می‌شوند.
- دستور ساخت:
  ```bash
  npm run plugin:build
  # یا
  npm run build:all   # وب + افزونه
  ```

### ۵٫۳ چرا این روش برای Obsidian؟

- Obsidian پلاگین‌ها را در Electron/WebView با دسترسی به DOM اجرا می‌کند؛ بنابراین WebGL، React و DOM overlay بدون تغییر کار می‌کنند.
- باندل تک‌فایلی CJS دقیقاً همان چیزی است که لودر افزونه‌های Obsidian انتظار دارد.
- عدم وابستگی به CDN یا سرور، با فلسفه‌ی آفلاین Obsidian و حریم خصوصی خانواده هم‌خوان است.

---

## ۶. تست انجام‌شده و محدودیت‌ها

- **تست شبیه‌سازی Leaf:** صفحه‌ی `scripts/embed-harness/embed.html` یک پوسته‌ی Obsidian (سایدبار + Leaf) را شبیه‌سازی می‌کند، `styles.css` خروجی افزونه و باندل `embed` را بارگذاری می‌کند و `mountNasab` را با `embedded: true` صدا می‌زند. نتیجه: ۲۲ کارت، `position: absolute` برای اپ داخل میزبان، نوار بالا هم‌عرض میزبان، دکمه‌ی «خروجی یادداشت‌های Obsidian» و فراخوانی موفق `onExportNotes` با ۲۲ نفر، بدون خطای کنسول.
- **تست داخل خود Obsidian انجام نشده است** (در این محیط نصب/اجرای Obsidian ممکن نبود). پیش از انتشار عمومی، توصیه می‌شود افزونه در یک Vault آزمایشی باز و تست شود.
- **ذخیره‌سازی:** داده‌ها در `localStorage` رندرر می‌مانند (بین Vaultها مشترک‌اند). برای نسخه‌های بعدی: ذخیره‌ی `family.json` در پوشه‌ی Vault و بارگذاری از آن (و حتی import از یادداشت‌های موجود) تا هر Vault خانواده‌ی مستقل خود را داشته باشد.
- **سیاست Community Plugins:** برای انتشار در فهرست رسمی، راهنمای بازبینی Obsidian (از جمله محدودیت‌های `localStorage` و اندازه/مجوز باندل) باید بررسی شود.

---

## ۷. گام‌های بعدی پیشنهادی

1. ذخیره/بازیابی خانواده از فایل `Nasab/family.json` در Vault (با دکمه‌ی «ذخیره در Vault»).
2. Import از یادداشت‌های موجود (خواندن frontmatter و wikilinkها).
3. ثبت میان‌بر Command برای «افزودن فرد» و «بازگشت به نمای کلی».
4. تست خودکار داخل Obsidian با یک Vault نمونه.
