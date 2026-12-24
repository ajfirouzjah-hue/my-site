# راهنمای اجرای سرور سایت روی Cloudflare — مخزن `my-site`

این مخزن، نسخه‌ی کامل و به‌روز پلتفرم **نَسَب بندپی** (نسخه ۱٫۲۴٫۰) است و طوری پیکربندی شده که **کل سایت + API + پایگاه‌داده** با یک Worker روی Cloudflare اجرا شود؛ بدون سرور جداگانه، بدون تونل و بدون دیتابیس بیرونی.

## معماری (چه چیزی کجا اجرا می‌شود)

| بخش | محل اجرا | توضیح |
|---|---|---|
| فرانت‌اند (SPA) | Cloudflare Workers **Static Assets** | فایل‌های `dist/` (تک‌فایل ۲MB، فشرده‌سازی brotli خودکار کلادفلیر) |
| API (`/api/*`) | همان Worker → **Durable Object** `NasabDO` | همه‌ی مسیرهای `/api/*` به دوآبل‌آبجکت می‌روند |
| پایگاه‌داده | **SQLite داخلی Durable Object** | پایدار بین درخواست‌ها و استقرارها (۱۲۳ طایفه، ۱۱۳۳ عضو نمونه در اولین اجرا) |
| تصاویر بارگذاری‌شده | جدول `uploads` در همان DO | لوگو/تصویر صفحه‌ی «درباره سازنده» |
| رمزها (JWT / رمزنگاری) | حافظه‌ی کلید-مقدار DO | بار اول تصادفی ساخته می‌شوند؛ هیچ رمزی در مخزن نیست |
| ورود و ثبت‌نام | سه روش: شماره موبایل (کد تأیید)، حساب گوگل (OAuth)، ایمیل و گذرواژه | ثبت‌نام فعال است (اولویت: موبایل ← گوگل ← ایمیل)؛ بدون ورود نمایشی |

پیکربندی در `wrangler.jsonc` ریشه‌ی مخزن است (`name: "my-site"`، `main: "platform/worker/worker.mjs"`، `assets.directory: "./dist"`، دوآبل‌آبجکت `NasabDO` با مهاجرت `new_sqlite_classes`).

---

## روش ۱ — اتصال به Git و انتشار خودکار (پیشنهادی)

با این روش هر `git push` روی `main` سایت را خودکار به‌روزرسانی می‌کند:

1. وارد داشبورد **Cloudflare** شوید → **Workers & Pages** → **Create** → **Workers** → **Connect to Git** (یا **Import a repository**).
2. مخزن **`ajfirouzjah-hue/my-site`** را انتخاب و Authorize کنید.
3. در تنظیمات Build:
   - **Project name / Worker name:** `my-site` (باید دقیقاً با `name` در `wrangler.jsonc` یکی باشد)
   - **Build command:** `npm ci && npm run build` (اختیاری؛ `dist/` در مخزن هم هست و بدون build هم کار می‌کند)
   - **Deploy command:** `npx wrangler deploy`
4. **Save and Deploy** را بزنید. چند لحظه بعد سایت روی این نشانی بالا می‌آید:
   `https://my-site.a-j-firouzjah.workers.dev`

> اگر Workers Builds نام دیگری برای ورکر ساخته باشد، خطای عدم تطابق نام می‌گیرید؛ یا نام ورکر را در داشبورد `my-site` بگذارید یا مقدار `"name"` را در `wrangler.jsonc` همان نام قرار دهید.

## روش ۲ — انتشار با Wrangler از روی سیستم خودتان (بدون داشبورد)

```bash
git clone https://github.com/ajfirouzjah-hue/my-site.git
cd my-site
npx wrangler login          # یا: export CLOUDFLARE_API_TOKEN=... و CLOUDFLARE_ACCOUNT_ID=...
npx wrangler deploy
```
- `dist/` در مخزن ردیابی می‌شود، پس برای انتشار **نیازی به `npm install` یا `npm run build` نیست**.
- فقط اگر `src/` را تغییر دادید: `npm ci && npm run build && npx wrangler deploy`.
- برای اجرای محلی روی Cloudflare (workerd) بدون حساب: `npx wrangler dev` → `http://127.0.0.1:8787`.

## دامنه‌ی اختصاصی (اختیاری)

در داشبورد → **Workers & Pages → my-site → Settings → Domains & Routes → Add → Custom Domain** و مثلاً `nasab.AminJabbary.ir` یا `my.AminJabbary.ir` را اضافه کنید (دامنه باید Nameserver آن روی Cloudflare باشد). HTTPS و کش لبه به‌صورت خودکار فعال می‌شود.

---

## بررسی سریع سالم بودن سایت

```bash
curl -s https://my-site.a-j-firouzjah.workers.dev/api/health
# {"ok":true,"version":"1.24.0","db":"ok","seeded":true,"boot_ms":1}

curl -s https://my-site.a-j-firouzjah.workers.dev/api/meta
# {"platform_name":"نَسَب بندپی","version":"1.24.0",...,"stats":{"clans":123,"public_members":1133,"villages":181}}

curl -s https://my-site.a-j-firouzjah.workers.dev/api/auth/google/status
# {"enabled":false}  ← تا وقتی GOOGLE_CLIENT_ID/SECRET تنظیم نشده باشد
```
- `boot_ms` زمان بوت پایگاه‌داده در DO است: اولین اجرا (seed اولیه) حدود ۱٫۵ ثانیه، اجراهای بعدی حدود ۱ میلی‌ثانیه.
- اگر `/api/health` به‌جای JSON مقدار HTML برگرداند یعنی نسخه‌ی قدیمیِ فقط‌ایستا منتشر شده؛ `npx wrangler deploy` را از ریشه‌ی همین مخزن تکرار کنید.

## ورود و ثبت‌نام کاربران

در صفحه‌ی `#/login` دو حالت «ورود» و «ثبت‌نام» وجود دارد (هیچ ورود نمایشی/بدون رمزی نیست). در حالت **ثبت‌نام** ترتیب روش‌ها: **۱) شماره موبایل ۲) حساب گوگل ۳) ایمیل**؛ حساب‌های جدید با نقش «عضو» ساخته می‌شوند.

1. **ثبت‌نام با شماره موبایل (اولویت اول):** نام + شماره → «ارسال کد تأیید» → کد ۶ رقمی (۵ دقیقه اعتبار) → «تأیید کد و ساخت حساب». حالت اشکال‌زدایی کد به‌صورت پیش‌فرض خاموش است؛ کد فقط وقتی در پاسخ سرور به‌صورت `debug_code` برمی‌گردد و زیر فیلد کد نمایش داده می‌شود که `NASAB_OTP_DEBUG=1` تنظیم شده باشد یا مدیر کل/سازنده آن را در پنل «تنظیمات ورود و پنل پیامک» روشن کند. برای محیط واقعی، وب‌هوک و کلید API پنل پیامک را در همان پنل (یا با `NASAB_SMS_WEBHOOK_URL`) تنظیم کنید. اگر در حالت «ورود» شماره‌ی ثبت‌نشده وارد شود، صفحه خودکار به ثبت‌نام منتقل می‌شود.
2. **ثبت‌نام با حساب گوگل (اولویت دوم):** پس از تنظیم `GOOGLE_CLIENT_ID` و `GOOGLE_CLIENT_SECRET` (و ثبت `https://<دامنه>/api/auth/google/callback` در Google Cloud Console) دکمه‌ی «ثبت‌نام با حساب گوگل» فعال می‌شود؛ ایمیل تأییدشده‌ی گوگل بدون حساب، به‌صورت «عضو» ثبت می‌شود.
3. **ثبت‌نام با ایمیل (اولویت سوم):** نام + ایمیل + گذرواژه (حداقل ۱۰ نویسه شامل حرف و رقم) → `POST /api/auth/register`. ورود بعدی با همان ایمیل و گذرواژه از حالت «ورود» انجام می‌شود.

**ورود کاربران موجود:** ایمیل و گذرواژه (گذرواژه‌های حساب‌های اولیه فقط در فایل محلی `platform/data/local-secrets.json` روی سیستم مدیر هستند)، شماره موبایل + کد تأیید، یا گوگل. شماره‌ی نمونه‌ی مدیر کل: `09110000000`.

### فعال‌سازی ورود با گوگل روی Worker
```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
# (اختیاری) اگر نشانی بازگشت را دستی تعیین می‌کنید:
npx wrangler secret put GOOGLE_REDIRECT_URI   # https://<دامنه>/api/auth/google/callback
npx wrangler deploy
```

## متغیرها و رمزهای اختیاری Worker

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `NASAB_SECURE_COOKIES` | `1` | کوکی نشست Secure (روی HTTPS لازم است) |
| `NASAB_OTP_DEBUG` | خاموش | برگرداندن کد تأیید در پاسخ API برای تست بدون درگاه پیامک؛ در محیط واقعی خالی بگذارید. همین گزینه در پنل «تنظیمات ورود و پنل پیامک» هم هست و متغیر محیطی بر آن مقدم است |
| `NASAB_OTP_TTL` | `300` | اعتبار کد تأیید (ثانیه) |
| `NASAB_SMS_WEBHOOK_URL` | خالی | آدرس وب‌هوک درگاه پیامک (POST JSON شامل `phone` و `text`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | خالی | فعال‌سازی ورود با گوگل |
| `GOOGLE_REDIRECT_URI` | خودکار از دامنه | نشانی بازگشت OAuth |
| `NASAB_JWT_SECRET` | خودکار در DO | در صورت تمایل: `npx wrangler secret put NASAB_JWT_SECRET` |
| `NASAB_MASTER_KEY` | خودکار در DO | کلید رمزنگاری فیلدهای حساس (اختیاری) |

## نکات و محدودیت‌ها

- **پشتیبان‌گیری SQLite** روی Workers غیرفعال است (خطای تمیز `503 not_supported`)؛ داده در خود Durable Object پایدار است و با استقرار مجدد پاک نمی‌شود.
- **حجم درخواست:** بدنه‌ی JSON حداکثر ۲ مگابایت (سقف آپلود تصویر).
- **پرفورمنس:** فرانت‌اند تک‌فایل با brotli در لبه‌ی کلادفلیر سرو می‌شود؛ بوت گرم پایگاه‌داده ~۱ms (نسخه‌بندی schema و پرچم `seeded_extras`)؛ اولین درخواست پس از استقرار روی DO خالی ~۱٫۵ ثانیه (seed اولیه).
- **اجرای محلی بدون Cloudflare:** `node --disable-warning=ExperimentalWarning platform/server/server.mjs` → `http://127.0.0.1:8787` (یا `docker compose up -d --build`).
- **تست‌ها:** `npm test` (۲۶ تست واحد)، `npm run platform:test` (تست‌های API شامل OTP و گوگل با mock؛ در صورت اشغال پورت: `PLATFORM_TEST_PORT=18891`)، و برای ورکر: `node scripts/worker-smoke.mjs https://my-site.a-j-firouzjah.workers.dev`.

## رفع اشکال سریع

| نشانه | راه‌حل |
|---|---|
| خطای 500 `error code: 1101` بلافاصله بعد از deploy | طبیعی است؛ چند ثانیه صبر کنید تا نسخه‌ی جدید روی لبه بنشیند |
| خطای نام ورکر در Workers Builds | `name` در `wrangler.jsonc` باید با نام ورکر در داشبورد یکی باشد (`my-site`) |
| `/api/health` مقدار HTML می‌دهد | ورکر قدیمی/بدون کد جدید است؛ `npx wrangler deploy` از ریشه‌ی مخزن |
| کد تأیید موبایل نمایش داده نمی‌شود | حالت اشکال‌زدایی خاموش است (پیش‌فرض) و کد از طریق درگاه پیامک ارسال می‌شود؛ برای تست `NASAB_OTP_DEBUG=1` بگذارید یا در پنل «تنظیمات ورود و پنل پیامک» روشن کنید — یا شماره در حساب ثبت نشده است |
| دکمه‌ی گوگل «پیکربندی نشده» است | `GOOGLE_CLIENT_ID` و `GOOGLE_CLIENT_SECRET` را تنظیم و دوباره deploy کنید |
| تصاویر آپلودی صفحه‌ی درباره سازنده نمایش داده نمی‌شود | تصویر باید از طریق پنل (تب «درباره سازنده») بارگذاری شود تا در DO ذخیره شود |
