import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Clock, Filter, LifeBuoy, MessageSquare, Plus, Search, Send, ShieldAlert, User } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { navigate } from '../router';
import { Badge, ErrorBox, fa, Field, fmtDate, Modal, Spinner } from '../ui';

export interface TicketMeta {
  categories: { key: string; label: string }[];
  departments: { key: string; label: string; description: string }[];
  priorities: { key: string; label: string }[];
  statuses: { key: string; label: string }[];
  recipients: { supervisors: { id: number; name: string }[]; members: { id: number; name: string; roles: string[] }[] };
}
export interface TicketMessage {
  id: number; ticket_id: number; author_user_id: number | null; author_name: string; author_role: string; body: string; created_at: string;
}
export interface Ticket {
  id: number; code: string; subject: string;
  category: string; category_label: string;
  department: string; department_label: string;
  recipient_type: 'department' | 'supervisor' | 'member'; recipient_user_id: number | null; recipient_name: string;
  priority: string; priority_label: string;
  status: string; status_label: string;
  created_by: number | null; created_by_name: string; created_email: string;
  assigned_to: number | null; assigned_to_name: string | null;
  messages_count: number;
  last_message: { preview: string; author_name: string; created_at: string } | null;
  last_reply_at: string | null; closed_at: string | null; created_at: string; updated_at: string;
  can_manage: boolean; can_reply: boolean; is_creator: boolean; is_recipient: boolean;
  messages?: TicketMessage[];
}

const STATUS_TONE: Record<string, 'gold' | 'blue' | 'green' | 'neutral' | 'red'> = { open: 'gold', in_review: 'blue', closed: 'green' };
const PRIORITY_TONE: Record<string, 'gold' | 'blue' | 'green' | 'neutral' | 'red'> = { low: 'neutral', normal: 'blue', high: 'gold', urgent: 'red' };
const ROLE_LABELS: Record<string, string> = { creator: 'فرستنده', staff: 'کارشناس پشتیبانی', system: 'سامانه' };

export function TicketStatusBadge({ status, label }: { status: string; label: string }) {
  return <Badge tone={STATUS_TONE[status] || 'neutral'}>{label}</Badge>;
}
export function TicketPriorityBadge({ priority, label }: { priority: string; label: string }) {
  return <Badge tone={PRIORITY_TONE[priority] || 'neutral'}>{label}</Badge>;
}

const EMPTY_NEW = { subject: '', category: 'technical', recipient_type: 'department' as 'department' | 'supervisor' | 'member', department: 'support', recipient_user_id: '', priority: 'normal', message: '' };

export function TicketsPage({ ticketId }: { ticketId: string | null }) {
  const { user, loading, can } = useAuth();
  const [meta, setMeta] = useState<TicketMeta | null>(null);

  useEffect(() => {
    // v1.24: ticket metadata (categories, recipient directory) is only served to signed-in users
    if (!user) { setMeta(null); return; }
    api<TicketMeta>('/api/tickets/meta').then(setMeta).catch(() => undefined);
  }, [user]);

  if (loading) return <Spinner label="در حال بررسی نشست…" />;
  if (!user) {
    return (
      <div className="pf-page pf-tickets-page">
        <header className="pf-page-head">
          <span className="pf-kicker"><LifeBuoy size={15} /> پشتیبانی و تیکت‌ها</span>
          <h1>سیستم تیکت پشتیبانی</h1>
          <p>برای ثبت تیکت، ارسال پیام به سرپرستان، اعضا و بخش‌های مختلف و پیگیری تاریخچه‌ی گفتگو، ابتدا وارد حساب کاربری خود شوید.</p>
        </header>
        <div className="pf-panel center pf-ticket-login">
          <ShieldAlert size={26} />
          <h2>ورود به حساب کاربری لازم است</h2>
          <p className="pf-muted">پس از ورود می‌توانید تیکت جدید ثبت کنید، پاسخ‌ها را ببینید و وضعیت پیگیری را تغییر دهید. اگر فقط می‌خواهید پیامی برای مدیر سایت بفرستید، از فرم صفحه‌ی «درباره ما» استفاده کنید.</p>
          <div className="pf-row gap-sm" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
            <a className="pf-btn gold" href="#/login">ورود به حساب</a>
            <a className="pf-btn ghost" href="#/pages/privacy-security">حریم خصوصی و قوانین</a>
          </div>
        </div>
      </div>
    );
  }

  if (ticketId) {
    return <TicketDetail id={Number(ticketId)} meta={meta} />;
  }
  return <TicketsList meta={meta} />;
}

function TicketsList({ meta }: { meta: TicketMeta | null }) {
  const { user } = useAuth();
  const [items, setItems] = useState<Ticket[] | null>(null);
  const [stats, setStats] = useState<{ total: number; by_status: Record<string, number>; mine: number; inbox: number } | null>(null);
  const [error, setError] = useState('');
  const [scope, setScope] = useState<'all' | 'mine' | 'inbox'>('all');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_NEW });
  const [formErr, setFormErr] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError('');
    const params = new URLSearchParams({ scope, limit: '60' });
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (q) params.set('q', q);
    api<{ items: Ticket[] }>(`/api/tickets?${params.toString()}`)
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message || 'خطا در دریافت تیکت‌ها'));
    api<{ total: number; by_status: Record<string, number>; mine: number; inbox: number }>('/api/tickets/stats')
      .then(setStats)
      .catch(() => undefined);
  }, [scope, status, priority, q]);
  useEffect(load, [load]);

  const openNew = () => {
    setForm({ ...EMPTY_NEW, recipient_type: 'department' });
    setFormErr('');
    setCreating(true);
  };

  const submitNew = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormErr('');
    try {
      const body: Record<string, unknown> = {
        subject: form.subject,
        category: form.category,
        recipient_type: form.recipient_type,
        department: form.department,
        priority: form.priority,
        message: form.message,
      };
      if (form.recipient_type !== 'department' && form.recipient_user_id) body.recipient_user_id = Number(form.recipient_user_id);
      const res = await api<{ ticket: Ticket }>('/api/tickets', { method: 'POST', body });
      setCreating(false);
      load();
      navigate(`/tickets/${res.ticket.id}`);
    } catch (e2) {
      setFormErr((e2 as Error).message || 'ثبت تیکت ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  const members = useMemo(() => (meta?.recipients.members || []).filter((m) => m.id !== user?.id), [meta, user]);

  return (
    <div className="pf-page pf-tickets-page">
      <header className="pf-page-head">
        <span className="pf-kicker"><LifeBuoy size={15} /> پشتیبانی و تیکت‌ها</span>
        <h1>سیستم تیکت پشتیبانی</h1>
        <p>تیکت خود را برای بخش‌های مختلف، سرپرستان یا اعضای پلتفرم ارسال کنید؛ دسته‌بندی، اولویت، وضعیت پیگیری و تاریخچه‌ی گفتگو را در یک جا ببینید.</p>
      </header>

      <div className="pf-stat-grid" style={{ marginBottom: 14 }}>
        <div className="pf-stat-card tone-gold"><span>همه‌ی تیکت‌های قابل مشاهده</span><b>{fa(stats?.total ?? 0)}</b></div>
        <div className="pf-stat-card tone-blue"><span>باز</span><b>{fa(stats?.by_status?.open ?? 0)}</b></div>
        <div className="pf-stat-card tone-violet"><span>در حال بررسی</span><b>{fa(stats?.by_status?.in_review ?? 0)}</b></div>
        <div className="pf-stat-card tone-green"><span>بسته‌شده</span><b>{fa(stats?.by_status?.closed ?? 0)}</b></div>
      </div>

      <div className="pf-toolbar">
        <div className="pf-tabs" role="tablist" aria-label="محدوده‌ی تیکت‌ها">
          <button type="button" className={scope === 'all' ? 'is-active' : ''} onClick={() => setScope('all')}>همه ({fa(stats?.total ?? 0)})</button>
          <button type="button" className={scope === 'mine' ? 'is-active' : ''} onClick={() => setScope('mine')}>ارسالی‌های من ({fa(stats?.mine ?? 0)})</button>
          <button type="button" className={scope === 'inbox' ? 'is-active' : ''} onClick={() => setScope('inbox')}>دریافتی‌ها ({fa(stats?.inbox ?? 0)})</button>
        </div>
        <div className="pf-search-box sm">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setQ(query)} placeholder="جستجو: موضوع، کد تیکت…" aria-label="جستجوی تیکت" />
          <button type="button" className="pf-btn ghost sm" onClick={() => setQ(query)}>جستجو</button>
        </div>
        <select className="pf-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="فیلتر وضعیت تیکت">
          <option value="">همه‌ی وضعیت‌ها</option>
          <option value="open">باز</option>
          <option value="in_review">در حال بررسی</option>
          <option value="closed">بسته</option>
        </select>
        <select className="pf-select" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="فیلتر اولویت تیکت">
          <option value="">همه‌ی اولویت‌ها</option>
          <option value="urgent">فوری</option>
          <option value="high">زیاد</option>
          <option value="normal">عادی</option>
          <option value="low">کم</option>
        </select>
        <button type="button" className="pf-btn gold" onClick={openNew}><Plus size={16} /> ثبت تیکت جدید</button>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!items ? <Spinner label="در حال دریافت تیکت‌ها…" /> : items.length === 0 ? (
        <div className="pf-empty"><LifeBuoy size={22} /> هنوز تیکتی در این محدوده ثبت نشده است. با دکمه‌ی «ثبت تیکت جدید» اولین تیکت را ارسال کنید.</div>
      ) : (
        <div className="pf-ticket-list">
          {items.map((t) => (
            <article key={t.id} className="pf-panel pf-ticket-card">
              <button type="button" className="pf-ticket-card-main" onClick={() => navigate(`/tickets/${t.id}`)}>
                <div className="pf-ticket-card-top">
                  <span className="pf-ticket-code" dir="ltr">{t.code}</span>
                  <TicketStatusBadge status={t.status} label={t.status_label} />
                  <TicketPriorityBadge priority={t.priority} label={`اولویت ${t.priority_label}`} />
                  <Badge tone="violet">{t.category_label}</Badge>
                </div>
                <h3>{t.subject}</h3>
                {t.last_message && (
                  <p className="pf-ticket-preview">
                    <b>{t.last_message.author_name}:</b> {t.last_message.preview}
                  </p>
                )}
                <div className="pf-ticket-card-meta">
                  <span><User size={13} /> فرستنده: {t.created_by_name}</span>
                  <span><LifeBuoy size={13} /> گیرنده: {t.recipient_name}</span>
                  <span><MessageSquare size={13} /> {fa(t.messages_count)} پیام</span>
                  <span><Clock size={13} /> آخرین به‌روزرسانی: {fmtDate(t.last_reply_at || t.updated_at || t.created_at, true)}</span>
                </div>
              </button>
            </article>
          ))}
        </div>
      )}

      {creating && (
        <Modal
          title="ثبت تیکت جدید"
          subtitle="گیرنده (بخش، سرپرست یا عضو)، دسته‌بندی و اولویت را مشخص کنید."
          onClose={() => setCreating(false)}
          wide
          footer={
            <>
              <button type="button" className="pf-btn ghost" onClick={() => setCreating(false)}>انصراف</button>
              <button type="submit" form="ticket-new-form" className="pf-btn gold" disabled={saving}>{saving ? 'در حال ارسال…' : 'ارسال تیکت'}</button>
            </>
          }
        >
          <form id="ticket-new-form" className="pf-form grid-2" onSubmit={submitNew}>
            <Field label="موضوع تیکت" full>
              <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="مثلاً خطا در نمایش کارت عضو" required minLength={3} />
            </Field>
            <Field label="دسته‌بندی">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {(meta?.categories || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="اولویت">
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} aria-label="اولویت تیکت">
                {(meta?.priorities || []).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </Field>
            <Field label="گیرنده‌ی تیکت">
              <select value={form.recipient_type} onChange={(e) => setForm({ ...form, recipient_type: e.target.value as typeof form.recipient_type, recipient_user_id: '' })} aria-label="نوع گیرنده‌ی تیکت">
                <option value="department">بخش / دپارتمان</option>
                <option value="supervisor">سرپرست (مدیر کل)</option>
                <option value="member">عضو / کاربر پلتفرم</option>
              </select>
            </Field>
            {form.recipient_type === 'department' && (
              <Field label="بخش مقصد">
                <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} aria-label="بخش مقصد">
                  {(meta?.departments || []).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
              </Field>
            )}
            {form.recipient_type === 'supervisor' && (
              <Field label="سرپرست مقصد">
                <select value={form.recipient_user_id} onChange={(e) => setForm({ ...form, recipient_user_id: e.target.value })} aria-label="سرپرست مقصد">
                  <option value="">همه‌ی سرپرستان (مدیران کل)</option>
                  {(meta?.recipients.supervisors || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
            )}
            {form.recipient_type === 'member' && (
              <Field label="عضو مقصد">
                <select value={form.recipient_user_id} onChange={(e) => setForm({ ...form, recipient_user_id: e.target.value })} aria-label="عضو مقصد" required>
                  <option value="">انتخاب عضو…</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.roles.length ? ` (${m.roles.join('، ')})` : ''}</option>)}
                </select>
              </Field>
            )}
            {form.recipient_type === 'department' && (
              <div className="is-full pf-note">
                {meta?.departments.find((d) => d.key === form.department)?.description || ''}
              </div>
            )}
            <Field label="متن تیکت" full>
              <textarea rows={5} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="مشکل یا درخواست خود را با جزئیات بنویسید…" required minLength={5} />
            </Field>
            {formErr && <div className="pf-error is-full">{formErr}</div>}
          </form>
        </Modal>
      )}
    </div>
  );
}

function TicketDetail({ id, meta }: { id: number; meta: TicketMeta | null }) {
  const { user, can } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState('');

  const load = useCallback(() => {
    setError('');
    api<{ ticket: Ticket }>(`/api/tickets/${id}`)
      .then((r) => setTicket(r.ticket))
      .catch((e) => setError(e.message || 'خطا در دریافت تیکت'));
  }, [id]);
  useEffect(load, [load]);

  // v1.24 access standard: ticket management (status/priority/department/assignment) is only for ticket managers (creator & super admin);
  // other users can only follow their own tickets (creator, recipient or assignee — enforced by the API)
  const staff = Boolean(user && (user.is_top || user.is_super || can('tickets:manage')));
  const manager = staff;

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    setActionErr('');
    try {
      const r = await api<{ ticket: Ticket }>(`/api/tickets/${id}`, { method: 'PATCH', body });
      setTicket(r.ticket);
    } catch (e) {
      setActionErr((e as Error).message || 'به‌روزرسانی تیکت ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (reply.trim().length < 2) return;
    setBusy(true);
    setActionErr('');
    try {
      const r = await api<{ ticket: Ticket }>(`/api/tickets/${id}/messages`, { method: 'POST', body: { body: reply } });
      setTicket(r.ticket);
      setReply('');
    } catch (e2) {
      setActionErr((e2 as Error).message || 'ارسال پاسخ ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="pf-page"><a className="pf-back-link" href="#/tickets"><ArrowRight size={15} /> بازگشت به تیکت‌ها</a><ErrorBox message={error} onRetry={load} /></div>;
  if (!ticket) return <div className="pf-page"><Spinner label="در حال دریافت تیکت…" /></div>;

  return (
    <div className="pf-page pf-tickets-page pf-ticket-detail">
      <a className="pf-back-link" href="#/tickets"><ArrowRight size={15} /> بازگشت به فهرست تیکت‌ها</a>

      <header className="pf-panel pf-ticket-head">
        <div className="pf-ticket-head-top">
          <span className="pf-ticket-code" dir="ltr">{ticket.code}</span>
          <TicketStatusBadge status={ticket.status} label={ticket.status_label} />
          <TicketPriorityBadge priority={ticket.priority} label={`اولویت ${ticket.priority_label}`} />
          <Badge tone="violet">{ticket.category_label}</Badge>
        </div>
        <h1>{ticket.subject}</h1>
        <div className="pf-ticket-card-meta">
          <span><User size={13} /> فرستنده: {ticket.created_by_name}{ticket.created_email ? ` (${ticket.created_email})` : ''}</span>
          <span><LifeBuoy size={13} /> گیرنده: {ticket.recipient_name}</span>
          {ticket.assigned_to_name && <span><ShieldAlert size={13} /> مسئول پیگیری: {ticket.assigned_to_name}</span>}
          <span><Clock size={13} /> ثبت: {fmtDate(ticket.created_at, true)}</span>
          <span><MessageSquare size={13} /> {fa(ticket.messages_count)} پیام</span>
        </div>
      </header>

      <div className="pf-ticket-layout">
        <section className="pf-panel pf-ticket-thread" aria-label="تاریخچه گفتگو">
          <h2><MessageSquare size={17} /> تاریخچه گفتگو</h2>
          <div className="pf-ticket-messages">
            {(ticket.messages || []).map((m) => {
              if (m.author_role === 'system') {
                return (
                  <div key={m.id} className="pf-ticket-sys">
                    <CheckCircle2 size={13} /> <span>{m.body}</span> <small>{fmtDate(m.created_at, true)}</small>
                  </div>
                );
              }
              const mine = m.author_user_id === user?.id;
              return (
                <article key={m.id} className={`pf-ticket-msg ${mine ? 'is-mine' : ''} ${m.author_role === 'staff' ? 'is-staff' : ''}`}>
                  <div className="pf-ticket-msg-head">
                    <b>{m.author_name}</b>
                    <Badge tone={m.author_role === 'staff' ? 'gold' : 'blue'}>{ROLE_LABELS[m.author_role] || m.author_role}</Badge>
                    <small>{fmtDate(m.created_at, true)}</small>
                  </div>
                  <p>{m.body}</p>
                </article>
              );
            })}
          </div>

          {ticket.can_reply ? (
            <form className="pf-ticket-reply" onSubmit={sendReply}>
              <textarea rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={staff && !ticket.is_creator ? 'پاسخ خود را برای فرستنده بنویسید…' : 'پاسخ یا توضیح خود را بنویسید…'} aria-label="متن پاسخ" />
              <div className="pf-row gap-sm" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="pf-btn gold" disabled={busy || reply.trim().length < 2}><Send size={15} /> {busy ? 'در حال ارسال…' : 'ارسال پاسخ'}</button>
              </div>
            </form>
          ) : (
            <div className="pf-note">این تیکت بسته شده است. برای ادامه‌ی گفتگو، آن را بازگشایی کنید.</div>
          )}
        </section>

        <aside className="pf-panel pf-ticket-side" aria-label="مدیریت تیکت">
          <h2><Filter size={16} /> مدیریت و پیگیری</h2>
          {actionErr && <div className="pf-error">{actionErr}</div>}

          {(staff || ticket.is_creator) && (
            <Field label="وضعیت پیگیری">
              {staff ? (
                <select value={ticket.status} disabled={busy} onChange={(e) => patch({ status: e.target.value })} aria-label="تغییر وضعیت تیکت">
                  {(meta?.statuses || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              ) : (
                <div className="pf-row gap-sm" style={{ flexWrap: 'wrap' }}>
                  {ticket.status === 'closed' ? (
                    <button type="button" className="pf-btn ghost sm" disabled={busy} onClick={() => patch({ status: 'open' })}>بازگشایی تیکت</button>
                  ) : (
                    <button type="button" className="pf-btn ghost sm" disabled={busy} onClick={() => patch({ status: 'closed' })}>بستن تیکت</button>
                  )}
                </div>
              )}
            </Field>
          )}

          {(staff || ticket.is_creator) && (
            <Field label="اولویت">
              <select value={ticket.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value })} aria-label="تغییر اولویت تیکت">
                {(meta?.priorities || []).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </Field>
          )}

          {staff && (
            <>
              <Field label="دسته‌بندی">
                <select value={ticket.category} disabled={busy} onChange={(e) => patch({ category: e.target.value })} aria-label="تغییر دسته‌بندی تیکت">
                  {(meta?.categories || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="بخش مقصد">
                <select value={ticket.department} disabled={busy} onChange={(e) => patch({ department: e.target.value })} aria-label="تغییر بخش مقصد">
                  {(meta?.departments || []).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
              </Field>
            </>
          )}

          {manager && (
            <Field label="مسئول پیگیری" hint="سپردن تیکت به یک کارشناس">
              <select value={ticket.assigned_to ? String(ticket.assigned_to) : ''} disabled={busy} onChange={(e) => patch({ assigned_to: e.target.value ? Number(e.target.value) : null })} aria-label="مسئول پیگیری تیکت">
                <option value="">بدون مسئول</option>
                {(meta?.recipients.members || []).map((m) => <option key={m.id} value={m.id}>{m.name}{m.roles.length ? ` (${m.roles.join('، ')})` : ''}</option>)}
              </select>
            </Field>
          )}

          <div className="pf-ticket-side-meta">
            <div><small>کد پیگیری</small><b dir="ltr">{ticket.code}</b></div>
            <div><small>گیرنده</small><b>{ticket.recipient_name}</b></div>
            <div><small>آخرین پاسخ</small><b>{fmtDate(ticket.last_reply_at || ticket.created_at, true)}</b></div>
            {ticket.closed_at && <div><small>زمان بسته‌شدن</small><b>{fmtDate(ticket.closed_at, true)}</b></div>}
          </div>
        </aside>
      </div>
    </div>
  );
}
