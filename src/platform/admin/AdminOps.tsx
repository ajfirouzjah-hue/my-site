import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, DatabaseBackup, Download, FileDown, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { api, downloadWithAuth } from '../api';
import { useAuth } from '../AuthContext';
import { ACTION_LABELS, Badge, Empty, ErrorBox, fa, fmtBytes, fmtDate, Pagination, Spinner } from '../ui';

/* =============================== Reports =============================== */

interface Overview {
  scope: 'global' | 'clan';
  totals: { clans: number; members: number; verified: number; pending: number; users: number | null; pages: number; notifications: number };
  byRegion: { region: string; label: string; clans: number; members: number }[];
  byGeneration: { generation: number; count: number }[];
  byPrivacy: { privacy: string; count: number }[];
  topClans: { id: number; name: string; village: string; region: string; members: number; pending: number }[];
}

export function ReportsTab() {
  const { user } = useAuth();
  // v1.24: the full members CSV export is restricted to the creator and super admin (server enforces the same)
  const isTop = Boolean(user?.is_top);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    setError('');
    api<Overview>('/api/reports/overview')
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت گزارش'));
  }, []);
  useEffect(load, [load]);

  const exportCsv = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      await downloadWithAuth('/api/reports/members.csv', 'nasab-members.csv');
      setMsg('فایل CSV اعضا دانلود شد (بدون اطلاعات حساس).');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <Spinner />;
  const maxRegion = Math.max(1, ...data.byRegion.map((r) => r.members));
  const maxGen = Math.max(1, ...data.byGeneration.map((g) => g.count));
  const totalPrivacy = Math.max(1, data.byPrivacy.reduce((s, p) => s + p.count, 0));
  const privacyLabel: Record<string, string> = { public: 'عمومی', members: 'اعضای طایفه', private: 'خصوصی' };

  return (
    <div className="pf-tab">
      <div className="pf-toolbar">
        <span className="pf-muted">دامنه‌ی گزارش: {data.scope === 'global' ? 'همه‌ی طوایف' : 'طایفه‌های تحت دسترسی شما'}</span>
        {isTop && (
          <button type="button" className="pf-btn gold" onClick={exportCsv} disabled={busy}>
            <FileDown size={16} /> {busy ? 'در حال تهیه…' : 'خروجی CSV اعضا'}
          </button>
        )}
      </div>
      {msg && <div className="pf-note green">{msg}</div>}
      {error && <ErrorBox message={error} onRetry={load} />}

      <div className="pf-stat-grid">
        <div className="pf-stat-card tone-gold">
          <span>طوایف</span>
          <b>{fa(data.totals.clans)}</b>
        </div>
        <div className="pf-stat-card tone-blue">
          <span>اعضای فعال</span>
          <b>{fa(data.totals.members)}</b>
        </div>
        <div className="pf-stat-card tone-green">
          <span>تأییدشده</span>
          <b>{fa(data.totals.verified)}</b>
        </div>
        <div className="pf-stat-card tone-gold">
          <span>در انتظار تأیید</span>
          <b>{fa(data.totals.pending)}</b>
        </div>
      </div>

      <div className="pf-dash-grid">
        <div className="pf-panel">
          <h3 className="pf-panel-title">توزیع منطقه‌ای</h3>
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>منطقه</th>
                  <th>طوایف</th>
                  <th>اعضا</th>
                  <th>سهم</th>
                </tr>
              </thead>
              <tbody>
                {data.byRegion.map((r) => (
                  <tr key={r.region}>
                    <td>{r.label}</td>
                    <td>{fa(r.clans)}</td>
                    <td>{fa(r.members)}</td>
                    <td>
                      <div className="pf-bar-track thin">
                        <div className={`pf-bar-fill is-${r.region}`} style={{ width: `${Math.max(4, (r.members / maxRegion) * 100)}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="pf-panel-title" style={{ marginTop: 22 }}>
            حریم خصوصی اعضا
          </h3>
          <div className="pf-privacy-bars">
            {data.byPrivacy.map((p) => (
              <div key={p.privacy} className="pf-privacy-row">
                <span>{privacyLabel[p.privacy] || p.privacy}</span>
                <div className="pf-bar-track thin">
                  <div className="pf-bar-fill is-gold" style={{ width: `${(p.count / totalPrivacy) * 100}%` }} />
                </div>
                <b>{fa(p.count)}</b>
              </div>
            ))}
          </div>

          <h3 className="pf-panel-title" style={{ marginTop: 22 }}>
            توزیع نسلی
          </h3>
          <div className="pf-gen-bars">
            {data.byGeneration.map((g) => (
              <div key={g.generation} className="pf-gen-bar">
                <span className="pf-gen-count">{fa(g.count)}</span>
                <div className="pf-gen-col" style={{ height: `${Math.max(8, (g.count / maxGen) * 120)}px` }} />
                <span className="pf-gen-label">نسل {fa(g.generation + 1)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="pf-panel">
          <h3 className="pf-panel-title">طوایف با بیشترین عضو</h3>
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>طایفه</th>
                  <th>روستا</th>
                  <th>اعضا</th>
                  <th>در انتظار</th>
                </tr>
              </thead>
              <tbody>
                {data.topClans.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <a className="pf-link" href={`#/clan/${c.id}`}>
                        {c.name}
                      </a>
                    </td>
                    <td>{c.village}</td>
                    <td>{fa(c.members)}</td>
                    <td>{c.pending ? <Badge tone="gold">{fa(c.pending)}</Badge> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pf-note" style={{ marginTop: 16 }}>
            خروجی CSV شامل نام، تاریخ‌ها، نسل، وضعیت، حریم خصوصی، محل زندگی و شغل است و اطلاعات حساس (تلفن و کد ملی) را شامل نمی‌شود. در استقرار تولیدی، این گزارش‌ها از replica خوانده می‌شوند تا بار روی پایگاه داده‌ی اصلی نیفتد.
          </div>
        </div>
      </div>
    </div>
  );
}

/* =============================== Backups =============================== */

interface BackupRow {
  id: number;
  filename: string;
  size_bytes: number;
  sha256: string;
  note: string;
  created_by_name?: string;
  created_at: string;
}

export function BackupsTab() {
  const { can } = useAuth();
  const canManage = can('backups:manage');
  const [items, setItems] = useState<BackupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    api<{ items: BackupRow[] }>('/api/backups')
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message || 'خطا در دریافت پشتیبان‌ها'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const r = await api<{ backup: BackupRow }>('/api/backups', { method: 'POST', body: { note } });
      setMsg(`پشتیبان «${r.backup.filename}» با موفقیت ساخته شد.`);
      setNote('');
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (b: BackupRow) => {
    setMsg('');
    setError('');
    try {
      const r = await api<{ ok: boolean }>(`/api/backups/${b.id}/verify`, { method: 'POST' });
      setMsg(r.ok ? `سلامت پشتیبان «${b.filename}» تأیید شد (SHA-256 مطابقت دارد).` : `پشتیبان «${b.filename}» با checksum ثبت‌شده مطابقت ندارد!`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const download = async (b: BackupRow) => {
    setError('');
    try {
      await downloadWithAuth(`/api/backups/${b.id}/download`, b.filename);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="pf-tab">
      <div className="pf-panel">
        <h3 className="pf-panel-title">
          <DatabaseBackup size={17} /> پشتیبان‌گیری از پایگاه داده
        </h3>
        <p className="pf-p">
          پشتیبان با دستور <code>VACUUM INTO</code> به‌صورت سازگار از پایگاه داده‌ی SQLite گرفته می‌شود، سپس اندازه و checksum SHA-256 آن ثبت می‌گردد. فایل‌ها در <code dir="ltr">platform/data/backups</code> ذخیره می‌شوند.
        </p>
        {canManage ? (
          <div className="pf-inline-form">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="یادداشت پشتیبان (اختیاری)…" maxLength={200} />
            <button type="button" className="pf-btn gold" onClick={create} disabled={busy}>
              <DatabaseBackup size={16} /> {busy ? 'در حال تهیه…' : 'ایجاد پشتیبان جدید'}
            </button>
          </div>
        ) : (
          <div className="pf-note">برای ایجاد پشتیبان به مجوز «ایجاد/بررسی پشتیبان» نیاز است.</div>
        )}
        {msg && <div className="pf-note green">{msg}</div>}
        {error && <ErrorBox message={error} onRetry={load} />}
      </div>

      {loading && !items.length ? (
        <Spinner />
      ) : items.length === 0 ? (
        <Empty>هنوز پشتیبانی ساخته نشده است.</Empty>
      ) : (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>فایل</th>
                  <th>حجم</th>
                  <th>SHA-256</th>
                  <th>یادداشت</th>
                  <th>سازنده / زمان</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.id}>
                    <td dir="ltr" className="pf-phone">
                      {b.filename}
                    </td>
                    <td>{fmtBytes(b.size_bytes)}</td>
                    <td dir="ltr" className="pf-phone" title={b.sha256}>
                      {b.sha256.slice(0, 12)}…
                    </td>
                    <td>{b.note || '—'}</td>
                    <td>
                      {b.created_by_name || 'سیستم'}
                      <small className="pf-cell-sub">{fmtDate(b.created_at, true)}</small>
                    </td>
                    <td>
                      <div className="pf-actions">
                        <button type="button" className="pf-icon-btn ok" title="بررسی سلامت (checksum)" onClick={() => verify(b)}>
                          <ShieldCheck size={16} />
                        </button>
                        <button type="button" className="pf-icon-btn" title="دانلود پشتیبان" onClick={() => download(b)}>
                          <Download size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="pf-panel">
        <h3 className="pf-panel-title">راهنمای بازیابی</h3>
        <ol className="pf-steps">
          <li>سرور را متوقف کنید (Ctrl + C).</li>
          <li>فایل پشتیبان دانلودشده را روی <code dir="ltr">platform/data/platform.db</code> کپی کنید.</li>
          <li>فایل‌های کنار آن (<code dir="ltr">platform.db-wal</code> و <code dir="ltr">platform.db-shm</code>) را حذف کنید.</li>
          <li>سرور را دوباره اجرا کنید و سلامت داده‌ها را از داشبورد بررسی کنید.</li>
        </ol>
      </div>
    </div>
  );
}

/* ================================ Audit ================================ */

interface AuditRow {
  id: number;
  user_id: number | null;
  actor: string;
  action: string;
  entity: string;
  entity_id: string;
  detail: string;
  ip: string;
  clan_id: number | null;
  created_at: string;
}

export function AuditTab() {
  const [data, setData] = useState<{ items: AuditRow[]; pagination: { page: number; limit: number; total: number; pages: number } } | null>(null);
  const [page, setPage] = useState(1);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    if (query.trim()) params.set('q', query.trim());
    api<{ items: AuditRow[]; pagination: { page: number; limit: number; total: number; pages: number } }>(`/api/audit?${params.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message || 'خطا در دریافت لاگ'))
      .finally(() => setLoading(false));
  }, [page, query]);
  useEffect(load, [load]);

  return (
    <div className="pf-tab">
      <div className="pf-toolbar">
        <div className="pf-search-box sm">
          <Search size={16} />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                setQuery(input);
              }
            }}
            placeholder="جستجو در کاربر، اقدام یا جزئیات…"
          />
          <button
            type="button"
            className="pf-btn ghost sm"
            onClick={() => {
              setPage(1);
              setQuery(input);
            }}
          >
            جستجو
          </button>
        </div>
        <button type="button" className="pf-btn ghost sm" onClick={load}>
          <RefreshCw size={14} /> به‌روزرسانی
        </button>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && loading ? (
        <Spinner />
      ) : data ? (
        <div className="pf-panel no-pad">
          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>کاربر</th>
                  <th>اقدام</th>
                  <th>موجودیت</th>
                  <th>طایفه</th>
                  <th>جزئیات</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id}>
                    <td className="pf-nowrap">{fmtDate(a.created_at, true)}</td>
                    <td dir="ltr" className="pf-phone">
                      {a.actor || 'سیستم'}
                    </td>
                    <td>
                      <Badge tone={a.action.includes('failed') || a.action.includes('delete') || a.action.includes('archive') ? 'red' : 'blue'}>
                        {ACTION_LABELS[a.action] || a.action}
                      </Badge>
                    </td>
                    <td>
                      {a.entity || '—'}
                      {a.entity_id ? ` #${a.entity_id}` : ''}
                    </td>
                    <td>{a.clan_id ? `#${a.clan_id}` : '—'}</td>
                    <td dir="ltr" className="pf-detail-cell" title={a.detail}>
                      {a.detail || '—'}
                    </td>
                    <td dir="ltr" className="pf-phone">
                      {a.ip || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.items.length === 0 && <Empty>رکوردی در لاگ ممیزی پیدا نشد.</Empty>}
          <Pagination page={data.pagination.page} pages={data.pagination.pages} total={data.pagination.total} onPage={setPage} />
        </div>
      ) : null}
      <div className="pf-note">
        <CheckCircle2 size={14} /> همه‌ی اقدامات ورود، تغییر داده‌ها، ارسال اطلاعیه، تغییر دسترسی‌ها و پشتیبان‌گیری در این لاگ ثبت می‌شوند. مدیر طایفه فقط رویدادهای طایفه‌ی خود و اقدامات خود را می‌بیند.
      </div>
    </div>
  );
}
