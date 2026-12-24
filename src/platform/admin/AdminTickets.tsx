import { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, Mail, MessageSquare, RefreshCw, Search, Send } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, ErrorBox, fa, Field, fmtDate, Modal, Spinner } from '../ui';
import { TicketPriorityBadge, TicketStatusBadge, type Ticket, type TicketMessage, type TicketMeta } from '../pages/TicketsPage';

interface ContactMessage {
  id: number; name: string; email: string; phone: string; subject: string; message: string; status: string; created_at: string;
}
const CONTACT_STATUS: Record<string, { label: string; tone: 'gold' | 'blue' | 'green' }> = {
  new: { label: 'جدید', tone: 'gold' },
  read: { label: 'خوانده‌شده', tone: 'blue' },
  replied: { label: 'پاسخ داده‌شده', tone: 'green' },
};

export function AdminTicketsTab() {
  const { user } = useAuth();
  // v1.24 access standard: contact-form messages are only visible to the creator and super admin;
  // every other staff member only sees the tickets they own / are assigned to.
  const isTop = Boolean(user?.is_top);
  const canManageTickets = Boolean(user && (user.is_top || user.is_super || user.permissions.includes('tickets:manage')));
  const [view, setView] = useState<'tickets' | 'contact'>('tickets');
  const [contactNew, setContactNew] = useState(0);

  const refreshContactCount = useCallback(() => {
    if (!isTop) { setContactNew(0); return; }
    api<{ new_count: number }>('/api/contact-messages').then((r) => setContactNew(r.new_count)).catch(() => undefined);
  }, [isTop]);
  useEffect(refreshContactCount, [refreshContactCount]);

  return (
    <div className="pf-tab pf-admin-tickets">
      <div className="pf-toolbar">
        <div className="pf-tabs" role="tablist" aria-label="بخش‌های پشتیبانی">
          <button type="button" className={view === 'tickets' ? 'is-active' : ''} onClick={() => setView('tickets')}><LifeBuoy size={14} /> تیکت‌های پشتیبانی</button>
          {isTop && (
            <button type="button" className={view === 'contact' ? 'is-active' : ''} onClick={() => { setView('contact'); refreshContactCount(); }}>
              <Mail size={14} /> پیام‌های فرم تماس {contactNew > 0 && <span className="pf-ticket-count">{fa(contactNew)}</span>}
            </button>
          )}
        </div>
      </div>
      {!canManageTickets && (
        <div className="pf-privacy-note" role="note">فهرست تیکت‌ها فقط شامل تیکت‌هایی است که خودتان ثبت کرده‌اید یا مسئول پاسخ‌گویی به آن‌ها هستید.</div>
      )}
      {view === 'tickets' || !isTop ? <AdminTickets onChanged={refreshContactCount} /> : <AdminContactMessages onChanged={refreshContactCount} />}
    </div>
  );
}

function AdminTickets({ onChanged }: { onChanged: () => void }) {
  const { user } = useAuth();
  const [meta, setMeta] = useState<TicketMeta | null>(null);
  const [items, setItems] = useState<Ticket[] | null>(null);
  const [stats, setStats] = useState<{ total: number; by_status: Record<string, number>; by_priority: Record<string, number> } | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');
  const [department, setDepartment] = useState('');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    // v1.24: ticket metadata (recipient directory etc.) requires a signed-in session
    api<TicketMeta>('/api/tickets/meta').then(setMeta).catch(() => undefined);
  }, []);

  const load = useCallback(() => {
    setError('');
    const params = new URLSearchParams({ limit: '100' });
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (category) params.set('category', category);
    if (department) params.set('department', department);
    if (q) params.set('q', q);
    api<{ items: Ticket[] }>(`/api/tickets?${params.toString()}`).then((r) => setItems(r.items)).catch((e) => setError(e.message || 'خطا در دریافت تیکت‌ها'));
    api<{ total: number; by_status: Record<string, number>; by_priority: Record<string, number> }>('/api/tickets/stats').then(setStats).catch(() => undefined);
  }, [status, priority, category, department, q]);
  useEffect(load, [load]);

  const manager = Boolean(user && (user.is_top || user.is_super || user.permissions.includes('tickets:manage')));

  return (
    <>
      <div className="pf-stat-grid" style={{ marginBottom: 14 }}>
        <div className="pf-stat-card tone-gold"><span>{manager ? 'همه‌ی تیکت‌ها' : 'تیکت‌های من'}</span><b>{fa(stats?.total ?? 0)}</b></div>
        <div className="pf-stat-card tone-blue"><span>باز</span><b>{fa(stats?.by_status?.open ?? 0)}</b></div>
        <div className="pf-stat-card tone-violet"><span>در حال بررسی</span><b>{fa(stats?.by_status?.in_review ?? 0)}</b></div>
        <div className="pf-stat-card tone-green"><span>بسته‌شده</span><b>{fa(stats?.by_status?.closed ?? 0)}</b></div>
      </div>
      <div className="pf-toolbar">
        <div className="pf-search-box sm">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setQ(query)} placeholder="جستجو: موضوع، کد تیکت، فرستنده…" aria-label="جستجوی تیکت در پنل مدیریت" />
          <button type="button" className="pf-btn ghost sm" onClick={() => setQ(query)}>جستجو</button>
        </div>
        <select className="pf-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="فیلتر وضعیت تیکت مدیریت">
          <option value="">همه‌ی وضعیت‌ها</option>
          {(meta?.statuses || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select className="pf-select" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="فیلتر اولویت تیکت مدیریت">
          <option value="">همه‌ی اولویت‌ها</option>
          {(meta?.priorities || []).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <select className="pf-select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="فیلتر دسته‌بندی تیکت">
          <option value="">همه‌ی دسته‌بندی‌ها</option>
          {(meta?.categories || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <select className="pf-select" value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="فیلتر بخش تیکت">
          <option value="">همه‌ی بخش‌ها</option>
          {(meta?.departments || []).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
        </select>
        <button type="button" className="pf-btn ghost sm" onClick={load}><RefreshCw size={14} /> به‌روزرسانی</button>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!items ? <Spinner label="در حال دریافت تیکت‌ها…" /> : items.length === 0 ? (
        <div className="pf-empty"><LifeBuoy size={20} /> تیکتی با این فیلترها وجود ندارد.</div>
      ) : (
        <div className="pf-table-wrap">
          <table className="pf-table pf-ticket-table">
            <thead>
              <tr><th>کد</th><th>موضوع</th><th>فرستنده</th><th>گیرنده</th><th>دسته‌بندی</th><th>اولویت</th><th>وضعیت</th><th>پیام‌ها</th><th>آخرین به‌روزرسانی</th><th></th></tr>
            </thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id}>
                  <td><span className="pf-ticket-code" dir="ltr">{t.code}</span></td>
                  <td>{t.subject}</td>
                  <td>{t.created_by_name}</td>
                  <td>{t.recipient_name}</td>
                  <td><Badge tone="violet">{t.category_label}</Badge></td>
                  <td><TicketPriorityBadge priority={t.priority} label={t.priority_label} /></td>
                  <td><TicketStatusBadge status={t.status} label={t.status_label} /></td>
                  <td>{fa(t.messages_count)}</td>
                  <td>{fmtDate(t.last_reply_at || t.updated_at || t.created_at, true)}</td>
                  <td><button type="button" className="pf-btn gold sm" onClick={() => setOpenId(t.id)}>مشاهده و پاسخ</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openId && (
        <AdminTicketModal
          id={openId}
          meta={meta}
          manager={manager}
          onClose={() => setOpenId(null)}
          onChanged={() => { load(); onChanged(); }}
        />
      )}
    </>
  );
}

function AdminTicketModal({ id, meta, manager, onClose, onChanged }: { id: number; meta: TicketMeta | null; manager: boolean; onClose: () => void; onChanged: () => void }) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState('');

  const load = useCallback(() => {
    api<{ ticket: Ticket }>(`/api/tickets/${id}`).then((r) => setTicket(r.ticket)).catch((e) => setError(e.message || 'خطا در دریافت تیکت'));
  }, [id]);
  useEffect(load, [load]);

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true); setActionErr('');
    try {
      const r = await api<{ ticket: Ticket }>(`/api/tickets/${id}`, { method: 'PATCH', body });
      setTicket(r.ticket);
      onChanged();
    } catch (e) { setActionErr((e as Error).message || 'به‌روزرسانی ناموفق بود.'); } finally { setBusy(false); }
  };

  const sendReply = async () => {
    if (reply.trim().length < 2) return;
    setBusy(true); setActionErr('');
    try {
      const r = await api<{ ticket: Ticket }>(`/api/tickets/${id}/messages`, { method: 'POST', body: { body: reply } });
      setTicket(r.ticket);
      setReply('');
      onChanged();
    } catch (e) { setActionErr((e as Error).message || 'ارسال پاسخ ناموفق بود.'); } finally { setBusy(false); }
  };

  return (
    <Modal title={ticket ? `تیکت ${ticket.code} — ${ticket.subject}` : 'جزئیات تیکت'} subtitle="تاریخچه گفتگو، پاسخ‌دهی و مدیریت وضعیت، اولویت و مسئول پیگیری" onClose={onClose} wide footer={<button type="button" className="pf-btn ghost" onClick={onClose}>بستن</button>}>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!ticket ? <Spinner label="در حال دریافت تیکت…" /> : (
        <div className="pf-ticket-layout is-modal">
          <section className="pf-ticket-thread">
            <div className="pf-ticket-card-meta" style={{ marginBottom: 8 }}>
              <span>فرستنده: {ticket.created_by_name}{ticket.created_email ? ` (${ticket.created_email})` : ''}</span>
              <span>گیرنده: {ticket.recipient_name}</span>
              <span>ثبت: {fmtDate(ticket.created_at, true)}</span>
            </div>
            <div className="pf-ticket-messages">
              {(ticket.messages || []).map((m: TicketMessage) => m.author_role === 'system' ? (
                <div key={m.id} className="pf-ticket-sys"><span>{m.body}</span><small>{fmtDate(m.created_at, true)}</small></div>
              ) : (
                <article key={m.id} className={`pf-ticket-msg ${m.author_role === 'staff' ? 'is-staff' : ''}`}>
                  <div className="pf-ticket-msg-head">
                    <b>{m.author_name}</b>
                    <Badge tone={m.author_role === 'staff' ? 'gold' : 'blue'}>{m.author_role === 'staff' ? 'کارشناس پشتیبانی' : 'فرستنده'}</Badge>
                    <small>{fmtDate(m.created_at, true)}</small>
                  </div>
                  <p>{m.body}</p>
                </article>
              ))}
            </div>
            {actionErr && <div className="pf-error">{actionErr}</div>}
            <div className="pf-ticket-reply">
              <textarea rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="پاسخ خود را برای فرستنده بنویسید…" aria-label="متن پاسخ مدیر" />
              <div className="pf-row gap-sm" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="pf-btn gold" disabled={busy || reply.trim().length < 2} onClick={sendReply}><Send size={15} /> {busy ? 'در حال ارسال…' : 'ارسال پاسخ'}</button>
              </div>
            </div>
          </section>
          <aside className="pf-ticket-side">
            <Field label="وضعیت پیگیری">
              <select value={ticket.status} disabled={busy} onChange={(e) => patch({ status: e.target.value })} aria-label="تغییر وضعیت تیکت مدیریت">
                {(meta?.statuses || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
            <Field label="اولویت">
              <select value={ticket.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value })} aria-label="تغییر اولویت تیکت مدیریت">
                {(meta?.priorities || []).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </Field>
            <Field label="دسته‌بندی">
              <select value={ticket.category} disabled={busy} onChange={(e) => patch({ category: e.target.value })} aria-label="تغییر دسته‌بندی تیکت مدیریت">
                {(meta?.categories || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="بخش مقصد">
              <select value={ticket.department} disabled={busy} onChange={(e) => patch({ department: e.target.value })} aria-label="تغییر بخش تیکت مدیریت">
                {(meta?.departments || []).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select>
            </Field>
            {manager && (
              <Field label="مسئول پیگیری">
                <select value={ticket.assigned_to ? String(ticket.assigned_to) : ''} disabled={busy} onChange={(e) => patch({ assigned_to: e.target.value ? Number(e.target.value) : null })} aria-label="مسئول پیگیری تیکت مدیریت">
                  <option value="">بدون مسئول</option>
                  {(meta?.recipients.members || []).map((m) => <option key={m.id} value={m.id}>{m.name}{m.roles.length ? ` (${m.roles.join('، ')})` : ''}</option>)}
                </select>
              </Field>
            )}
            <div className="pf-ticket-side-meta">
              <div><small>کد پیگیری</small><b dir="ltr">{ticket.code}</b></div>
              <div><small>پیام‌ها</small><b>{fa(ticket.messages_count)}</b></div>
              <div><small>آخرین پاسخ</small><b>{fmtDate(ticket.last_reply_at || ticket.created_at, true)}</b></div>
              {ticket.closed_at && <div><small>زمان بسته‌شدن</small><b>{fmtDate(ticket.closed_at, true)}</b></div>}
            </div>
          </aside>
        </div>
      )}
    </Modal>
  );
}

function AdminContactMessages({ onChanged }: { onChanged: () => void }) {
  const [items, setItems] = useState<ContactMessage[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(() => {
    setError('');
    api<{ items: ContactMessage[] }>('/api/contact-messages').then((r) => setItems(r.items)).catch((e) => setError(e.message || 'خطا در دریافت پیام‌ها'));
  }, []);
  useEffect(load, [load]);

  const setStatus = async (id: number, status: string) => {
    setBusyId(id);
    try {
      await api(`/api/contact-messages/${id}`, { method: 'PATCH', body: { status } });
      load();
      onChanged();
    } catch (e) {
      setError((e as Error).message || 'تغییر وضعیت ناموفق بود.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <div className="pf-toolbar">
        <div className="pf-note" style={{ margin: 0 }}><MessageSquare size={14} /> پیام‌هایی که از فرم «ارتباط با مدیر سایت» در صفحه‌ی درباره ما ارسال شده‌اند.</div>
        <button type="button" className="pf-btn ghost sm" onClick={load}><RefreshCw size={14} /> به‌روزرسانی</button>
      </div>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!items ? <Spinner label="در حال دریافت پیام‌ها…" /> : items.length === 0 ? (
        <div className="pf-empty"><Mail size={20} /> هنوز پیامی از فرم تماس دریافت نشده است.</div>
      ) : (
        <div className="pf-ticket-list">
          {items.map((m) => {
            const st = CONTACT_STATUS[m.status] || CONTACT_STATUS.new;
            return (
              <article key={m.id} className="pf-panel pf-contact-card">
                <div className="pf-contact-head">
                  <div>
                    <h3>{m.subject || 'پیام از فرم تماس'}</h3>
                    <div className="pf-ticket-card-meta">
                      <span>{m.name}</span>
                      <a href={`mailto:${m.email}`} dir="ltr">{m.email}</a>
                      {m.phone && <a href={`tel:${m.phone}`} dir="ltr">{m.phone}</a>}
                      <span>{fmtDate(m.created_at, true)}</span>
                    </div>
                  </div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </div>
                <p className="pf-contact-body">{m.message}</p>
                <div className="pf-row gap-sm" style={{ flexWrap: 'wrap' }}>
                  {m.status === 'new' && <button type="button" className="pf-btn ghost sm" disabled={busyId === m.id} onClick={() => setStatus(m.id, 'read')}>علامت‌گذاری به‌عنوان خوانده‌شده</button>}
                  {m.status !== 'replied' && <button type="button" className="pf-btn gold sm" disabled={busyId === m.id} onClick={() => setStatus(m.id, 'replied')}>پاسخ داده شد</button>}
                  <a className="pf-btn ghost sm" href={`mailto:${m.email}?subject=${encodeURIComponent(`پاسخ: ${m.subject || 'پیام شما'}`)}`}>پاسخ با ایمیل</a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
