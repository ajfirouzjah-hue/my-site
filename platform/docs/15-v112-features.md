# نسخه ۱٫۱۲٫۰ — حذف درخت کهنسال و نسبت‌یابی، پاک‌سازی تیک‌ها و فیلترها، زوج‌های چسبیده

- صفحات `AncientTreePage.tsx` و `RelationsPage.tsx` از `src/platform` به `_archive/removed-v112/` منتقل و از router/PlatformApp/ناوبری حذف شدند.
- `DetailPanel`: چک‌باکس‌های انتخاب نسبت و پنل مقایسه حذف شد؛ `PersonCard` بدون تیک؛ `ExplorerShell` بدون نوار مقایسه و پنل فیلتر.
- `TopBar`: دکمه‌ی فیلترها حذف شد؛ `CardsLayer` فقط جستجو/فیلتر نسل را اعمال می‌کند.
- `layoutVertical`: `pairGap=0.35` برای چسبیدن زوج‌ها؛ `layoutGalaxy`: حلقه‌های دایره‌ای هم‌مرکز (۱٫۱۰٫۰)؛ QA هر ۳ نما ۰ هم‌پوشانی (موبایل کهکشان uiHits=2).
- نسخه‌ی API: 1.12.0.
