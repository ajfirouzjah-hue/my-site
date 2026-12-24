import { useEffect, type ReactNode } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react';

const FA = '۰۱۲۳۴۵۶۷۸۹';
export const fa = (v: string | number | null | undefined): string => String(v ?? '').replace(/\d/g, (d) => FA[Number(d)]);

export function fmtDate(value?: string | null, withTime = false): string {
  if (!value) return '—';
  const d = new Date(String(value).includes('T') || String(value).includes('Z') ? value : `${String(value).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
      timeZone: 'Asia/Tehran',
    }).format(d);
  } catch {
    return String(value);
  }
}

export function fmtBytes(n: number): string {
  if (!n) return '۰';
  if (n < 1024) return `${fa(n)} بایت`;
  if (n < 1024 * 1024) return `${fa((n / 1024).toFixed(1))} کیلوبایت`;
  return `${fa((n / 1024 / 1024).toFixed(2))} مگابایت`;
}

export function Spinner({ label = 'در حال بارگذاری…' }: { label?: string }) {
  return (
    <div className="pf-spinner" role="status">
      <span className="pf-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="pf-error" role="alert">
      <AlertTriangle size={18} />
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="pf-btn ghost sm" onClick={onRetry}>
          <RefreshCw size={14} /> تلاش دوباره
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="pf-empty">{children}</div>;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'gold' | 'green' | 'red' | 'blue' | 'violet' }) {
  return <span className={`pf-badge pf-badge-${tone}`}>{children}</span>;
}

export function Pagination({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  if (pages <= 1) return <div className="pf-pagination"><span className="pf-muted">مجموع: {fa(total)} مورد</span></div>;
  return (
    <div className="pf-pagination">
      <button type="button" className="pf-btn ghost sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronRight size={15} /> قبلی
      </button>
      <span className="pf-page-info">
        صفحه‌ی {fa(page)} از {fa(pages)} · {fa(total)} مورد
      </span>
      <button type="button" className="pf-btn ghost sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        بعدی <ChevronLeft size={15} />
      </button>
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="pf-modal-backdrop" onMouseDown={onClose} role="presentation">
      <div className={`pf-modal ${wide ? 'is-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()} dir="rtl">
        <div className="pf-modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="pf-icon-btn" onClick={onClose} aria-label="بستن">
            <X size={18} />
          </button>
        </div>
        <div className="pf-modal-body">{children}</div>
        {footer && <div className="pf-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, full = false }: { label: string; children: ReactNode; hint?: string; full?: boolean }) {
  return (
    <label className={`pf-field ${full ? 'is-full' : ''}`}>
      <span className="pf-field-label">{label}</span>
      {children}
      {hint && <span className="pf-field-hint">{hint}</span>}
    </label>
  );
}

export const STATUS_LABELS: Record<string, string> = { verified: 'تأییدشده', pending: 'در انتظار تأیید', archived: 'بایگانی‌شده' };
export const PRIVACY_LABELS: Record<string, string> = { public: 'عمومی', members: 'اعضای طایفه', private: 'خصوصی' };
export const ROLE_LABELS: Record<string, string> = {
  creator: 'سازنده',
  super_admin: 'مدیر کل',
  security: 'تیم حراست',
  clan_admin: 'مدیر طایفه',
  editor: 'ویرایشگر',
  verifier: 'تأییدکننده',
  member: 'عضو',
};
export const ROLE_LEVELS: Record<string, number> = {
  creator: 5,
  super_admin: 4,
  security: 3,
  clan_admin: 2,
  editor: 2,
  verifier: 2,
  member: 1,
};
export const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'ورود موفق',
  'auth.login_failed': 'تلاش ناموفق ورود',
  'auth.register': 'ثبت‌نام با ایمیل',
  'auth.register_phone': 'ثبت‌نام با شماره موبایل',
  'auth.otp_request': 'درخواست کد ورود با موبایل',
  'auth.otp_login': 'ورود با کد موبایل',
  'auth.otp_failed': 'کد تأیید موبایل نادرست',
  'auth.google_login': 'ورود با گوگل',
  'auth.google_signup': 'ثبت‌نام با گوگل',
  'auth.change_password': 'تغییر گذرواژه',
  'clan.create': 'ایجاد طایفه',
  'clan.update': 'ویرایش طایفه',
  'clan.delete': 'حذف طایفه',
  'member.create': 'افزودن عضو',
  'member.update': 'ویرایش عضو',
  'member.verify': 'تأیید عضو',
  'member.archive': 'بایگانی عضو',
  'user.create': 'ایجاد کاربر',
  'user.update': 'ویرایش کاربر',
  'role.permissions_update': 'تغییر دسترسی نقش',
  'role.create': 'ایجاد نقش جدید',
  'page.create': 'ایجاد صفحه',
  'page.update': 'ویرایش صفحه',
  'page.delete': 'حذف صفحه',
  'notification.send': 'ارسال اطلاعیه',
  'report.export_csv': 'خروجی CSV گزارش',
  'backup.create': 'ایجاد پشتیبان',
  'backup.verify': 'بررسی پشتیبان',
  'ticket.create': 'ثبت تیکت پشتیبانی',
  'ticket.reply': 'پاسخ به تیکت',
  'ticket.update': 'به‌روزرسانی تیکت',
  'contact.message': 'پیام فرم تماس',
  'contact.update': 'به‌روزرسانی پیام تماس',
  'settings.sms_update': 'به‌روزرسانی تنظیمات ورود و پنل پیامک',
  'profile.request': 'درخواست اصلاح مشخصات',
  'profile.approve': 'تأیید درخواست اصلاح مشخصات',
  'profile.reject': 'رد درخواست اصلاح مشخصات',
};
export const PERMISSION_LABELS: Record<string, string> = {
  'dashboard:read': 'مشاهده داشبورد',
  'clans:read': 'مشاهده طوایف',
  'clans:write': 'مدیریت طوایف',
  'members:read': 'مشاهده اعضا',
  'members:write': 'افزودن/ویرایش اعضا',
  'members:verify': 'تأیید اعضا',
  'members:pii': 'مشاهده اطلاعات حساس',
  'users:read': 'مشاهده کاربران',
  'users:manage': 'مدیریت کاربران',
  'roles:read': 'مشاهده نقش‌ها',
  'roles:manage': 'مدیریت نقش‌ها',
  'content:read': 'مشاهده محتوا',
  'content:manage': 'مدیریت محتوا',
  'notifications:read': 'مشاهده اطلاعیه‌ها',
  'notifications:send': 'ارسال اطلاعیه',
  'reports:read': 'مشاهده گزارش‌ها',
  'audit:read': 'مشاهده لاگ ممیزی',
  'backups:read': 'مشاهده پشتیبان‌ها',
  'backups:manage': 'ایجاد/بررسی پشتیبان',
  'settings:manage': 'مدیریت تنظیمات',
  'tickets:read': 'مشاهده و پاسخ تیکت‌ها',
  'tickets:manage': 'مدیریت کامل تیکت‌ها',
  'privacy:read': 'مشاهده‌ی گزارش بازدیدها و حریم خصوصی',
};

/**
 * v1.24 — برچسب داده‌ی تست/نمایشی.
 * رکوردهایی که پیش از راه‌اندازی واقعی در پایگاه داده بوده‌اند با is_demo=1 علامت خورده‌اند
 * تا به‌روشنی از داده‌های تأییدشده‌ی واقعی جدا باشند.
 */
export function DemoBadge({ small = false, title }: { small?: boolean; title?: string }) {
  return (
    <span
      className={`pf-badge pf-badge-demo${small ? ' is-sm' : ''}`}
      title={title || 'این رکورد داده‌ی تست/نمایشی است و تأییدشده نیست'}
    >
      داده‌ی تست
    </span>
  );
}
