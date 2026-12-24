import { useCallback, useEffect, useState } from 'react';
import { Activity, Eye, KeyRound, Lock, MessageSquare, RefreshCw, Save, Search, ShieldCheck, Smartphone, Users } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, DemoBadge, Empty, ErrorBox, fa, Field, fmtDate, Pagination, Spinner } from '../ui';

/* ====================================================================== */
/*  v1.24 — Privacy report: who viewed which member, and every page visit  */
/*  Accessible only to the creator (سازنده), super admin (مدیر کل) and     */
/*  security team (تیم حراست) via the privacy:read permission.            */
/* ====================================================================== */

interface PrivacySummary {
  total_visits: number;
  total_member_views: number;
  unique_viewers: number;
  viewed_members: number;
  top_viewed: { member_id: number; member_name: string; clan_name: string | null; views: number }[];
}
interface MemberViewRow {
  id: number;
  viewer_user_id: number;
  viewer_name: string | null;
  viewer_email: string | null;
  member_id: number;
  member_name: string | null;
  member_is_demo: number | boolean;
  clan_name: string | null;
  context: string;
  ip: string;
  created_at: string;
}
interface VisitRow {
  id: number;
  user_id: number;
  user_name: string | null;
  user_email: string | null;
  method: string;
  path: string;
  target_type: string | null;
  target_id: number | null;
  ip: string;
  user_agent: string | null;
  created_at: string;
}
interface Paged<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

const VIEW_CONTEXT: Record<string, string> = { detail: 'مشاهده‌ی کارت عضو', lookup: 'جستجوی عضو', page: 'بازدید صفحه' };
const PAGE_SIZE = 25;

export function AdminPrivacyTab() {
  const [view, setView] = useState<'views' | 'visits'>('views');
  const [summary, setSummary] = useState<PrivacySummary | null>(null);
  const [summaryErr, setSummaryErr] = useState('');

  const loadSummary = useCallback(() => {
    setSummaryErr('');
    api<PrivacySummary>('/api/privacy/summary').then(setSummary).catch((e) => setSummaryErr(e.message || 'خطا در دریافت خلاصه‌ی حریم خصوصی'));
  }, []);
  useEffect(loadSummary, [loadSummary]);

  return (
    <div className="pf-tab pf-privacy">
      <div className="pf-privacy-note" role="note">
        <ShieldCheck size={15} />
        این گزارش فقط برای مدیر کل، سازنده و تیم حراست قابل مشاهده است. هر بار که یک کاربر واردشده کارت یک عضو را باز می‌کند یا عضو را جستجو می‌کند، در «بازدید اعضا» ثبت می‌شود و هر صفحه‌ای که باز می‌کند در «بازدید صفحه‌ها» ذخیره می‌شود؛ این سوابق برای پیگیری شکایت‌ها نگه داشته می‌شوند.
      </div>

      {summaryErr && <ErrorBox message={summaryErr} onRetry={loadSummary} />}
      {!summary ? (
        <Spinner label="در حال دریافت خلاصه‌ی حریم خصوصی…" />
      ) : (
        <div className="pf-stat-grid" style={{ marginBottom: 14 }}>
          <div className="pf-stat-card tone-blue"><span>کل بازدید صفحه‌ها</span><b>{fa(summary.total_visits)}</b></div>
          <div className="pf-stat-card tone-gold"><span>مشاهده‌ی کارت اعضا</span><b>{fa(summary.total_member_views)}</b></div>
          <div className="pf-stat-card tone-violet"><span>بینندگان یکتا</span><b>{fa(summary.unique_viewers)}</b></div>
          <div className="pf-stat-card tone-green"><span>اعضای دیده‌شده</span><b>{fa(summary.viewed_members)}</b></div>
        </div>
      )}

      {summary && summary.top_viewed.length > 0 && (
        <div className="pf-panel" style={{ marginBottom: 14 }}>
          <h3 className="pf-panel-title"><Eye size={17} /> بیشترین مشاهده‌ی کارت اعضا</h3>
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead><tr><th>عضو</th><th>طایفه</th><th>تعداد مشاهده</th></tr></thead>
              <tbody>
                {summary.top_viewed.map((t) => (
                  <tr key={t.member_id}>
                    <td><b>{t.member_name || `#${t.member_id}`}</b></td>
                    <td>{t.clan_name || '—'}</td>
                    <td><Badge tone="gold">{fa(t.views)} بار</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="pf-toolbar">
        <div className="pf-tabs" role="tablist" aria-label="نوع گزارش حریم خصوصی">
          <button type="button" className={view === 'views' ? 'is-active' : ''} onClick={() => setView('views')}><Eye size={14} /> بازدید اعضا (چه کسی کارت چه کسی را دید)</button>
          <button type="button" className={view === 'visits' ? 'is-active' : ''} onClick={() => setView('visits')}><Activity size={14} /> بازدید صفحه‌ها (کل بازدیدهای کاربران)</button>
        </div>
      </div>
      {view === 'views' ? <MemberViewsTable /> : <VisitsTable />}
    </div>
  );
}

function MemberViewsTable() {
  const [data, setData] = useState<Paged<MemberViewRow> | null>(null);
  const [page, setPage] = useState(1);
  const [viewer, setViewer] = useState('');
  const [member, setMember] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const p = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (viewer.trim()) p.set('viewer', viewer.trim());
    if (member.trim()) p.set('member', member.trim());
    api<Paged<MemberViewRow>>(`/api/privacy/member-views?${p.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت گزارش بازدید اعضا'))
      .finally(() => setLoading(false));
  }, [page, viewer, member]);
  useEffect(load, [load]);

  return (
    <>
      <div className="pf-toolbar">
        <div className="pf-search-box sm">
          <Search size={15} />
          <input value={viewer} onChange={(e) => { setViewer(e.target.value); setPage(1); }} placeholder="شناسه‌ی کاربر بیننده…" inputMode="numeric" aria-label="فیلتر شناسه‌ی بیننده" />
        </div>
        <div className="pf-search-box sm">
          <Search size={15} />
          <input value={member} onChange={(e) => { setMember(e.target.value); setPage(1); }} placeholder="شناسه‌ی عضو دیده‌شده…" inputMode="numeric" aria-label="فیلتر شناسه‌ی عضو" />
        </div>
        <button type="button" className="pf-btn ghost sm" onClick={load}><RefreshCw size={14} /> به‌روزرسانی</button>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && loading ? (
        <Spinner label="در حال دریافت گزارش…" />
      ) : data ? (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead><tr><th>زمان</th><th>بیننده (کاربر)</th><th>عضو دیده‌شده</th><th>طایفه</th><th>نوع مشاهده</th><th>IP</th></tr></thead>
              <tbody>
                {data.items.map((v) => (
                  <tr key={v.id}>
                    <td className="pf-nowrap">{fmtDate(v.created_at, true)}</td>
                    <td>
                      <b>{v.viewer_name || `کاربر #${v.viewer_user_id}`}</b>
                      <small className="pf-cell-sub" dir="ltr">{v.viewer_email || ''}</small>
                    </td>
                    <td>
                      <b>{v.member_name || `عضو #${v.member_id}`}</b> {v.member_is_demo ? <DemoBadge small /> : null}
                    </td>
                    <td>{v.clan_name || '—'}</td>
                    <td><Badge tone={v.context === 'lookup' ? 'blue' : 'violet'}>{VIEW_CONTEXT[v.context] || v.context}</Badge></td>
                    <td dir="ltr" className="pf-nowrap">{v.ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.items.length === 0 && <Empty>هنوز هیچ بازدیدی از کارت اعضا ثبت نشده است.</Empty>}
          <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} onPage={setPage} />
        </div>
      ) : null}
    </>
  );
}

function VisitsTable() {
  const [data, setData] = useState<Paged<VisitRow> | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [qInput, setQInput] = useState('');
  const [userId, setUserId] = useState('');
  const [users, setUsers] = useState<{ id: number; name: string; email: string }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // user list for the filter; the endpoint is limited to privacy readers and returns a compact list
    api<{ items: { id: number; name: string; email: string }[] }>('/api/privacy/users')
      .then((r) => setUsers(Array.isArray(r.items) ? r.items : []))
      .catch(() => { /* filter is optional */ });
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const p = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (q.trim()) p.set('q', q.trim());
    if (userId) p.set('user', userId);
    api<Paged<VisitRow>>(`/api/privacy/visits?${p.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت گزارش بازدیدها'))
      .finally(() => setLoading(false));
  }, [page, q, userId]);
  useEffect(load, [load]);

  return (
    <>
      <div className="pf-toolbar">
        <div className="pf-search-box sm">
          <Search size={15} />
          <input value={qInput} onChange={(e) => setQInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); setQ(qInput); } }} placeholder="مسیر صفحه، متد یا IP…" aria-label="جستجو در بازدیدها" />
          <button type="button" className="pf-btn ghost sm" onClick={() => { setPage(1); setQ(qInput); }}>جستجو</button>
        </div>
        <select
          className="pf-select sm"
          aria-label="فیلتر کاربر"
          value={userId}
          onChange={(e) => { setPage(1); setUserId(e.target.value); }}
        >
          <option value="">همه‌ی کاربران</option>
          {users.map((u) => (
            <option key={u.id} value={String(u.id)}>{u.name} — {u.email}</option>
          ))}
        </select>
        <button type="button" className="pf-btn ghost sm" onClick={load}><RefreshCw size={14} /> به‌روزرسانی</button>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && loading ? (
        <Spinner label="در حال دریافت گزارش…" />
      ) : data ? (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead><tr><th>زمان</th><th>کاربر</th><th>متد</th><th>مسیر / صفحه</th><th>IP</th><th>مرورگر</th></tr></thead>
              <tbody>
                {data.items.map((v) => (
                  <tr key={v.id}>
                    <td className="pf-nowrap">{fmtDate(v.created_at, true)}</td>
                    <td>
                      <b>{v.user_name || `کاربر #${v.user_id}`}</b>
                      <small className="pf-cell-sub" dir="ltr">{v.user_email || ''}</small>
                    </td>
                    <td><Badge tone={v.method === 'PAGE' ? 'blue' : 'gold'}>{v.method}</Badge></td>
                    <td dir="ltr" className="pf-detail-cell" title={v.path}>{v.path}</td>
                    <td dir="ltr" className="pf-nowrap">{v.ip || '—'}</td>
                    <td dir="ltr" className="pf-detail-cell" title={v.user_agent || ''}>{(v.user_agent || '—').slice(0, 60)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.items.length === 0 && <Empty>هنوز بازدیدی با این فیلتر ثبت نشده است.</Empty>}
          <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} onPage={setPage} />
        </div>
      ) : null}
    </>
  );
}

/* ====================================================================== */
/*  v1.24 — Login & SMS panel settings (creator / super admin only)         */
/* ====================================================================== */

interface SmsSettings {
  webhook_url: string;
  sender: string;
  api_key_set: boolean;
  otp_ttl: number;
  otp_debug: boolean;
  env_webhook: boolean;
  debug_env: boolean;
  google_enabled: boolean;
}

export function AdminSmsSettingsTab() {
  const { can } = useAuth();
  const [s, setS] = useState<SmsSettings | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ webhook_url: '', sender: '', api_key: '', otp_ttl: 120, otp_debug: false });
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const apply = (next: SmsSettings) => {
    setS(next);
    setForm({ webhook_url: next.webhook_url || '', sender: next.sender || '', api_key: '', otp_ttl: next.otp_ttl || 120, otp_debug: Boolean(next.otp_debug) });
    setClearKey(false);
  };
  const load = useCallback(() => {
    setError('');
    api<{ settings: SmsSettings }>('/api/settings/sms').then((r) => apply(r.settings)).catch((e) => setError(e.message || 'خطا در دریافت تنظیمات ورود و پنل پیامک'));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    setSaving(true);
    setMsg('');
    setError('');
    try {
      const body: Record<string, unknown> = {
        webhook_url: form.webhook_url.trim(),
        sender: form.sender.trim(),
        otp_ttl: Number(form.otp_ttl) || 120,
        otp_debug: Boolean(form.otp_debug),
      };
      if (form.api_key.trim()) body.api_key = form.api_key.trim();
      if (clearKey) body.clear_api_key = true;
      const r = await api<{ settings: SmsSettings }>('/api/settings/sms', { method: 'PUT', body });
      apply(r.settings);
      setMsg('تنظیمات ورود و پنل پیامک ذخیره شد.');
    } catch (e) {
      setError((e as Error).message || 'ذخیره‌ی تنظیمات ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  if (error && !s) return <ErrorBox message={error} onRetry={load} />;
  if (!s) return <Spinner label="در حال دریافت تنظیمات ورود و پنل پیامک…" />;

  return (
    <div className="pf-tab pf-sms-settings">
      <div className="pf-privacy-note" role="note">
        <KeyRound size={15} /> این تنظیمات فقط برای مدیر کل و سازنده قابل مشاهده و تغییر است. «کلید API» رمزنگاری‌شده ذخیره می‌شود و دیگر هرگز به‌صورت کامل نمایش داده نمی‌شود. تغییرات در لاگ ممیزی ثبت می‌شود.
      </div>

      <div className="pf-panel" style={{ marginBottom: 14 }}>
        <h3 className="pf-panel-title"><Smartphone size={17} /> پنل پیامکی (ارسال کد یک‌بارمصرف موبایل)</h3>
        <div className="pf-form grid-2">
          <Field label="آدرس وب‌هوک پنل پیامکی" hint="درخواست POST با { phone, code, sender } به این آدرس ارسال می‌شود (باید با http یا https شروع شود)." full>
            <input dir="ltr" value={form.webhook_url} onChange={(e) => setForm({ ...form, webhook_url: e.target.value })} placeholder="https://sms.example.com/api/send" />
          </Field>
          <Field label="نام فرستنده (Sender)" hint="در صورت پشتیبانی پنل پیامکی از خط اختصاصی">
            <input dir="ltr" value={form.sender} onChange={(e) => setForm({ ...form, sender: e.target.value })} placeholder="e.g. 3000xxxx" />
          </Field>
          <Field label="کلید API پنل پیامکی" hint={s.api_key_set ? 'کلید ذخیره شده است؛ برای تغییر، کلید جدید وارد کنید. خالی = بدون تغییر' : 'هنوز کلیدی ذخیره نشده است.'}>
            <input type="password" dir="ltr" autoComplete="new-password" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} placeholder={s.api_key_set ? '•••••••• (ذخیره شده)' : 'کلید API'} />
          </Field>
          <Field label="مدت اعتبار کد تأیید (ثانیه)" hint="بین ۶۰ تا ۱۸۰۰ ثانیه؛ پیش‌فرض ۱۲۰">
            <input type="number" min={60} max={1800} dir="ltr" value={form.otp_ttl} onChange={(e) => setForm({ ...form, otp_ttl: Number(e.target.value) || 120 })} />
          </Field>
          {s.api_key_set && (
            <label className="pf-perm is-full" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} />
              <span>حذف کلید API ذخیره‌شده</span>
            </label>
          )}
          <label className="pf-perm is-full" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={form.otp_debug} onChange={(e) => setForm({ ...form, otp_debug: e.target.checked })} />
            <span>حالت اشکال‌زدایی کد تأیید (کد در پاسخ API برگردانده شود — فقط برای تست؛ در نسخه‌ی ارائه اصلی خاموش باشد)</span>
          </label>
        </div>
        {form.otp_debug && (
          <div className="pf-note" style={{ marginTop: 10, borderColor: 'rgba(251,113,133,0.4)', color: '#fecdd3' }}>
            <Lock size={14} /> هشدار: با روشن بودن این گزینه، کد تأیید در پاسخ سرور قابل مشاهده است. فقط برای آزمایش کوتاه‌مدت روشن بماند و سپس خاموش شود.
          </div>
        )}
        <div className="pf-row gap-sm" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <button type="button" className="pf-btn ghost" onClick={load} disabled={saving}><RefreshCw size={14} /> بازنشانی</button>
          {can('settings:manage') || can('audit:read') ? (
            <button type="button" className="pf-btn gold" onClick={save} disabled={saving}><Save size={15} /> {saving ? 'در حال ذخیره…' : 'ذخیره‌ی تنظیمات'}</button>
          ) : null}
        </div>
      </div>

      {msg && <div className="pf-note green" style={{ marginBottom: 12 }}>{msg}</div>}
      {error && <ErrorBox message={error} />}

      <div className="pf-panel">
        <h3 className="pf-panel-title"><MessageSquare size={17} /> وضعیت فعلی ورود و پیامک</h3>
        <div className="pf-table-wrap">
          <table className="pf-table">
            <thead><tr><th>مورد</th><th>وضعیت</th><th>توضیح</th></tr></thead>
            <tbody>
              <tr><td>ورود با رمز عبور (ایمیل)</td><td><Badge tone="green">فعال</Badge></td><td>مسیر اصلی ورود مدیران و کاربران با ایمیل و گذرواژه</td></tr>
              <tr><td>ورود با شماره موبایل (کد یک‌بارمصرف)</td><td>{s.webhook_url || s.env_webhook ? <Badge tone="green">فعال</Badge> : <Badge tone="gold">نیازمند تنظیم وب‌هوک</Badge>}</td><td>{s.env_webhook ? 'وب‌هوک از متغیر محیطی SMS_WEBHOOK_URL خوانده می‌شود (اولویت بر تنظیمات پنل دارد).' : 'وب‌هوک را در فرم بالا وارد کنید تا ارسال کد فعال شود.'}</td></tr>
              <tr><td>ورود با گوگل (OAuth)</td><td>{s.google_enabled ? <Badge tone="green">فعال</Badge> : <Badge tone="neutral">تنظیم نشده</Badge>}</td><td>{s.google_enabled ? 'GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET روی سرور تنظیم شده است.' : 'برای فعال‌سازی، GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET را در محیط سرور تنظیم کنید.'}</td></tr>
              <tr><td>ثبت‌نام کاربران عادی</td><td><Badge tone="green">فعال</Badge></td><td>ترتیب اولویت: موبایل ← گوگل ← ایمیل</td></tr>
              <tr><td>کلید API پیامک</td><td>{s.api_key_set ? <Badge tone="green">ذخیره شده</Badge> : <Badge tone="neutral">ذخیره نشده</Badge>}</td><td>به‌صورت رمزنگاری‌شده در پایگاه داده نگهداری می‌شود</td></tr>
              <tr><td>حالت اشکال‌زدایی کد تأیید</td><td>{s.otp_debug || s.debug_env ? <Badge tone="red">روشن</Badge> : <Badge tone="green">خاموش</Badge>}</td><td>{s.debug_env ? 'متغیر محیطی NASAB_OTP_DEBUG=1 روشن است.' : 'در نسخه‌ی ارائه اصلی باید خاموش باشد.'}</td></tr>
              <tr><td>مدت اعتبار کد تأیید</td><td><Badge tone="blue">{fa(s.otp_ttl)} ثانیه</Badge></td><td>کد یک‌بارمصرف پس از این مدت منقضی می‌شود</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
