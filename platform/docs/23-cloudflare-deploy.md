# استقرار نَسَب بندپی روی Git و Cloudflare (نسخه‌ی ۱٫۲۴٫۰)

این مخزن، نسخه‌ی کامل و آماده‌ی استقرار پلتفرم **نَسَب بندپی** است: فرانت‌اند تک‌فایلی + سرور Node با SQLite داخلی، و از نسخه‌ی ۱٫۲۰٫۰ یک **ورکر کامل Cloudflare** که همین سرور را بدون تغییر روی **Durable Object با SQLite داخلی** اجرا می‌کند.

دو مسیر استقرار دارید:

| مسیر | مناسب برای | خلاصه |
|---|---|---|
| **الف) Cloudflare Workers (پیشنهادی)** | تست/دموی عمومی روی `*.workers.dev` یا دامنه، بدون سرور | `npx wrangler deploy` — فرانت‌اند + API + پایگاه‌داده همه روی Cloudflare |
| ب) Docker/Node + Cloudflare Tunnel | میزبانی روی سرور/کامپیوتر خودتان | `docker compose up -d` + `cloudflared` |

---

## ۱) ساختار پروژه

```text
Shajarenamehkhanevadegi/
├── wrangler.jsonc              # پیکربندی ورکر کامل: assets=dist، DO کلاس NasabDO، مهاجرت SQLite
├── platform/
│   ├── worker/
│   │   ├── worker.mjs          # ورودی ورکر: سرو dist + مسیر /api/* → Durable Object
│   │   └── sqlite-shim.mjs     # شبیه‌ساز همگام DatabaseSync روی SQLite دوآبل‌آبجکت
│   ├── server/                 # سرور Node (روی ورکر هم همین کد اجرا می‌شود)
│   ├── tests/api.test.mjs      # ۸۱ تست API (سرور ایزوله)
│   ├── docs/                   # مستندات فنی و نسخه‌ها (01 تا 22)
│   └── data/                   # فقط در اجرای Node: پایگاه‌داده، master.key، uploads، backups
├── src/                        # کد فرانت‌اند React + Three.js
├── dist/                       # خروجی بیلد SPA (در این مخزن ردیابی می‌شود تا deploy بدون build ممکن باشد)
├── tests/unit.test.ts          # ۲۶ تست واحد (vitest)
├── scripts/                    # اسکریپت‌های QA و e2e
├── obsidian-plugin/            # سورس افزونه‌ی Obsidian
├── deploy/cloudflare/          # فایل‌های مسیر جایگزین (Docker + تونل)
├── Dockerfile / docker-compose.yml
├── .github/workflows/          # ci.yml (بیلد+تست) و docker.yml (تصویر GHCR)
├── .env.example / .gitignore / .gitattributes / .dockerignore
├── DEPLOY_CLOUDFLARE.md        # همین راهنما
└── CHANGELOG.md
```

---

## ۲) پیش‌نیازها

- **Node.js 22** (بیلد/تست محلی)
- برای مسیر الف: حساب **Cloudflare** و ابزار `wrangler` (`npx wrangler` یا نصب سراسری)
- برای مسیر ب: **Docker + Compose v2** و دامنه‌ای روی Cloudflare (برای تونل نام‌دار)

---

## ۳) تست محلی

### الف) اجرای ورکر کامل روی Cloudflare محلی (workerd) — بدون نیاز به حساب
```bash
npx wrangler dev            # http://127.0.0.1:8787
# curl -s http://127.0.0.1:8787/api/health   → {"ok":true,...}
```
بار اول، پایگاه‌داده در Durable Object محلی ساخته و با داده‌ی نمونه پر می‌شود
(۱۲۳ طایفه، ۱۱۳۳ عضو عمومی، ۳ تیکت، ۵ کاربر آزمایشی). داده در `.wrangler/state` می‌ماند.

### ب) اجرای Node (بدون Cloudflare)
```bash
node --disable-warning=ExperimentalWarning platform/server/server.mjs   # http://127.0.0.1:8787
```

### ج) تست‌ها
```bash
npm ci
npm test                    # ۲۶ تست واحد
npm run platform:test       # ۱۷۳ تست API (پورت 8791؛ در صورت اشغال: PLATFORM_TEST_PORT=18891)
npm run build               # بیلد مجدد dist (در صورت تغییر src)
```

### ورود و ثبت‌نام کاربران

سه روش در صفحه‌ی `#/login` در دسترس است (هیچ ورود نمایشی/بدون رمزی وجود ندارد):

| روش | ورود | ثبت‌نام |
|---|---|---|
| **شماره موبایل (کد تأیید)** | «ارسال کد» → کد ۶ رقمی یک‌بارمصرف (۵ دقیقه اعتبار) → «تأیید و ورود» | شماره + نام → ارسال کد → «تأیید کد و ساخت حساب» (نقش «عضو») |
| **حساب گوگل (OAuth 2.0)** | با `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` فعال می‌شود | ایمیل تأییدشده‌ی گوگل بدون حساب، به‌صورت «عضو» ثبت می‌شود |
| **ایمیل و گذرواژه** | روش اصلی ورود؛ گذرواژه‌ها فقط محلی در `platform/data/local-secrets.json` (خارج از گیت) هستند | نام + ایمیل + گذرواژه (حداقل ۱۰ نویسه شامل حرف و رقم) با `POST /api/auth/register` |

- **ترتیب روش‌های ثبت‌نام در صفحه:** ابتدا «شماره موبایل»، سپس «حساب گوگل» و در نهایت «ایمیل» (کلید «ثبت‌نام» بالای کارت).
- در حالت «ورود»، اگر شماره‌ی واردشده در تب موبایل ثبت نشده باشد، صفحه خودکار به حالت «ثبت‌نام» با همان شماره منتقل می‌شود.
- حساب‌های جدید همیشه نقش پایه‌ی «عضو» می‌گیرند (بدون دسترسی مدیریتی).
- **حالت اشکال‌زدایی کد تأیید به‌صورت پیش‌فرض خاموش است**؛ کد فقط وقتی در پاسخ API (`debug_code`) برمی‌گردد که `NASAB_OTP_DEBUG=1` تنظیم شده باشد یا مدیر کل/سازنده آن را در پنل «تنظیمات ورود و پنل پیامک» روشن کند. برای درگاه واقعی، وب‌هوک و کلید API را در همان پنل (یا با `NASAB_SMS_WEBHOOK_URL`) تنظیم کنید.
- شماره‌های نمونه‌ی حساب‌های اولیه: `09110000000` (مدیر کل)، `09110000001` (مدیر طایفه)، `09110000002` (ویرایشگر)، `09110000003` (تأییدکننده)، `09110000004` (عضو).

### تنظیمات ورود و پنل پیامک (فقط مدیر کل و سازنده)

- در پنل مدیریت، تب **«تنظیمات ورود و پنل پیامک»** (`#/admin/sms`) و مسیرهای `GET/PUT /api/settings/sms` در اختیار سازنده و مدیر کل است: وب‌هوک پنل پیامکی، فرستنده، کلید API (رمزنگاری‌شده در پایگاه‌داده؛ مقدار خام هرگز برنمی‌گردد)، مدت اعتبار کد (ثانیه)، وضعیت روش‌های ورود و روشن/خاموش بودن حالت اشکال‌زدایی OTP.
- اولویت تنظیمات: متغیر محیطی `NASAB_OTP_DEBUG` (اگر تعریف شده باشد) بر تنظیم پنل مقدم است؛ در غیر این صورت مقدار ذخیره‌شده در پنل اعمال می‌شود.
- رمز پنج حساب اولیه فقط در `platform/data/local-secrets.json` (خارج از مخزن) است و با هر بار بالا آمدن سرور برای حساب‌های موجود تکمیل می‌شود؛ هیچ رمزی در گیت نیست.

---

### استاندارد سطح‌بندی دسترسی و حریم خصوصی (v1.24)| سطح | نقش | دسترسی ||---|---|---|| ۵ | سازنده (`creator`) | همه‌چیز؛ تنها نقشی که می‌تواند نقش‌های سطح بالا بسازد || ۴ | مدیر کل (`super_admin`) | همه‌چیز به‌جز اقدام‌های مخصوص سازنده || ۳ | تیم حراست (`security`) | فقط گزارش‌های حریم خصوصی (`privacy:read`): چه کسی کارت چه عضوی را دیده + کل بازدیدها || ۲ | کارکنان طایفه (`clan_admin`/`editor`/`verifier`) | فقط خواندن داده‌های طایفه‌ی خودشان؛ بدون تغییر اعضا || ۱ | عضو (`member`) | صفحه‌های عمومی، تیکت‌های خودش، پروفایل خودش |- «درباره سازنده»، «تغییرات اعضا»، «لاگ ممیزی»، «پشتیبان‌گیری»، «تنظیمات ورود و پیامک» و فهرست کامل تیکت‌ها فقط برای سطوح ۴ و ۵ است.- هر کاربر فقط تیکت‌های خودش را می‌بیند (`GET /api/tickets`)؛ پیام‌های فرم تماس فقط برای مدیر کل و سازنده.- مشاهده‌ی جزئیات هر شخص نیازمند ورود است؛ جستجوی پیشرفته، پراکندگی جمعیت و جزئیات طایفه برای مهمان و عضو ساده محدود است و هر مشاهده‌ی کارت عضو در `member_views` و هر بازدید صفحه در `visits` ثبت می‌شود.- گزارش کامل این سوابق از مسیرهای `/api/privacy/summary`، `/api/privacy/member-views`، `/api/privacy/visits` و تب «حریم خصوصی و بازدیدها» در پنل مدیریت (فقط سطوح ۳، ۴ و ۵) قابل مشاهده است.- داده‌های نمایشی با ستون `is_demo` و نشان «داده‌ی نمایشی» در رابط مشخص شده‌اند.---## ۴) انتشار روی Cloudflare Workers (مسیر پیشنهادی — کل سایت + API)

پیکربندی لازم از قبل در ریشه‌ی مخزن هست (`wrangler.jsonc`):

```bash
npx wrangler login          # یا: export CLOUDFLARE_API_TOKEN=... و CLOUDFLARE_ACCOUNT_ID=...
npx wrangler deploy
```

همین! ورکر `my-site` منتشر می‌شود و شامل موارد زیر است:
- **فرانت‌اند:** فایل‌های `dist/` از طریق ASSETS (SPA fallback برای مسیرهای بدون پسوند)
- **API:** همه‌ی `/api/*` به Durable Object `NasabDO` (شناسه‌ی ثابت `main`) می‌روند
- **پایگاه‌داده:** SQLite داخلی Durable Object (پایدار بین درخواست‌ها و استقرارها)
- **تصاویر بارگذاری‌شده** (لوگو/تصویر صفحه‌ی درباره سازنده): در جدول `uploads` همان DO
- **رمزها:** `NASAB_JWT_SECRET` و `NASAB_MASTER_KEY` بار اول به‌صورت تصادفی ساخته و در حافظه‌ی
  کلید-مقدار همان DO ذخیره می‌شوند (در مخزن چیزی ذخیره نمی‌شود). در صورت تمایل می‌توانید
  با `npx wrangler secret put NASAB_JWT_SECRET` مقدار خودتان را بگذارید.

### بررسی درست بودن انتشار
```bash
curl -s https://my-site.a-j-firouzjah.workers.dev/api/health
# باید JSON برگرداند: {"ok":true,"version":"1.24.0","db":"ok",...}
curl -s https://my-site.a-j-firouzjah.workers.dev/api/meta
# {"platform_name":"نَسَب بندپی",...,"stats":{"clans":...,"public_members":...,"villages":...}}
```
اگر `/api/health` به‌جای JSON مقدار `text/html` برگرداند، یعنی نسخه‌ی قدیمیِ فقط‌ایستا (بدون این `wrangler.jsonc`)
هنوز منتشر است؛ دوباره `npx wrangler deploy` را از ریشه‌ی مخزن اجرا کنید.

### نکات مهم مسیر ورکر
- **پشتیبان‌گیری SQLite** روی Workers غیرفعال است (دانلود/ساخت پشتیبان خطای ۵۰۳ با کد `not_supported`
  برمی‌گرداند) چون فایل‌سیستم وجود ندارد؛ داده در خود Durable Object پایدار است. برای بکاپ دستی
  می‌توانید خروجی‌های JSON/CSV پنل (گزارش‌ها) را بگیرید.
- **حجم درخواست:** بدنه‌ی JSON حداکثر ۲ مگابایت (همان سقف آپلود تصویر).
- **محدودیت پارامتر SQL:** Durable Object حداکثر ۱۰۰ پارامتر bind در هر دستور دارد؛ شیم
  `sqlite-shim.mjs` برای کوئری‌های `IN (?,…)` بزرگ، مقادیر را به‌صورت امن به لیترال SQL تبدیل می‌کند.
- تغییر `src/` نیاز به `npm run build` و سپس `npx wrangler deploy` دارد (خروجی `dist/` در مخزن ردیابی می‌شود).

---

## ۵) مسیر جایگزین: Docker/Node + Cloudflare Tunnel

اگر می‌خواهید داده روی سرور خودتان بماند:

```bash
cp .env.example .env          # NASAB_JWT_SECRET را عوض کنید
docker compose up -d --build  # http://127.0.0.1:8787
```
سپس یکی از روش‌های تونل:
- **تونل موقت (تست):** `cloudflared tunnel --url http://localhost:8787` → لینک `https://xxxx.trycloudflare.com`
- **تونل نام‌دار با توکن داشبورد:** Zero Trust → Networks → Tunnels → Create tunnel → توکن در `.env`
  (`CLOUDFLARE_TUNNEL_TOKEN=...`) → Public Hostname: `nasab` / دامنه‌ی شما → `HTTP → app:8787` →
  `docker compose -f docker-compose.yml -f deploy/cloudflare/docker-compose.cloudflare.yml up -d --build`
- **تونل محلی:** `cloudflared tunnel login/create/route dns` + `deploy/cloudflare/config.yml.example`

| متغیر `.env` | پیش‌فرض | توضیح |
|---|---|---|
| `APP_PORT` | `8787` | پورت میزبان (`127.0.0.1:APP_PORT → 8787`) |
| `NASAB_JWT_SECRET` | نمونه | **حتماً عوض کنید** (۳۲+ نویسه) |
| `NASAB_MASTER_KEY` | خالی | اختیاری؛ در نبودش `platform/data/master.key` ساخته می‌شود |
| `NASAB_SECURE_COOKIES` | `0` | برای HTTP محلی ۰؛ روی HTTPS/تونل ۱ (در compose کلادفلیر خودکار ۱) |
| `CLOUDFLARE_TUNNEL_TOKEN` | خالی | توکن تونل |

---

## ۶) قرار دادن روی Git

```bash
git add -A && git commit -m "..." && git push origin main
```
- `.gitignore` آماده است: `node_modules`، `platform/data` (پایگاه‌داده، `master.key`، uploads)، `.env`، `.dev.vars`، `.wrangler` و خروجی‌های QA هرگز commit نمی‌شوند. `dist/` عمداً ردیابی می‌شود تا `wrangler deploy` بدون build هم کار کند.
- گردش‌کار `ci` (بیلد + ۲۶ تست واحد + ۸۱ تست API) و `docker` (تصویر GHCR) در `.github/workflows` هستند.
- اگر ورکر را در داشبورد به مخزن Git وصل کرده باشید، هر push به `main` با دستور `npx wrangler deploy` (یا build command `npm run build` و deploy command `npx wrangler deploy`) دوباره منتشر می‌شود.

---

## ۷) رفع اشکال سریع

| نشانه | راه‌حل |
|---|---|
| `/api/health` مقدار HTML برمی‌گرداند | ورکر قدیمی (فقط ایستا) منتشر است؛ از ریشه‌ی مخزن `npx wrangler deploy` بزنید |
| `wrangler deploy` خطای احراز هویت | `npx wrangler login` یا `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` |
| خطای `too many SQL variables` | کد قدیمی شیم؛ آخرین نسخه‌ی `platform/worker/sqlite-shim.mjs` را داشته باشید |
| بعد از تغییر کد، سایت عوض نشد | `npm run build` را اجرا و دوباره `npx wrangler deploy` کنید |
| ورود انجام می‌شود ولی بلافاصله خارج می‌شوم | `NASAB_SECURE_COOKIES` را با HTTPS/HTTP هماهنگ کنید (در ورکر پیش‌فرض ۱) |
| پورت ۸۷۸۷ اشغال است (محلی) | `npx wrangler dev --port 8788` یا `PORT=8788 node ...` |
| پشتیبان‌گیری ۵۰۳ می‌دهد روی ورکر | مورد انتظار است؛ روی Workers فایل‌سیستم نیست |
