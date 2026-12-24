import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, LogIn, Mail, RefreshCw, ShieldCheck, Smartphone, UserPlus } from 'lucide-react';
import { useAuth } from '../AuthContext';
import { googleAuthStatus, googleStartUrl, otpRequestCode } from '../api';
import { navigate } from '../router';
import { fa, Field } from '../ui';

type Method = 'email' | 'phone' | 'google';
type Mode = 'login' | 'register';

function nextPath(): string {
  const qs = (window.location.hash.split('?')[1] || '') || '';
  const next = new URLSearchParams(qs).get('next');
  return next && next.startsWith('/') ? next : '/admin';
}

function hasAdmin(u: { is_super: boolean; permissions: string[] }): boolean {
  return (
    u.is_super ||
    u.permissions.some((p) => ['dashboard:read', 'users:read', 'roles:read', 'content:manage', 'notifications:send', 'reports:read', 'audit:read', 'backups:read'].includes(p))
  );
}

function hashParams(): URLSearchParams {
  const qs = (window.location.hash.split('?')[1] || '') || '';
  return new URLSearchParams(qs);
}

const GOOGLE_ERRORS: Record<string, string> = {
  not_configured: 'ورود با گوگل هنوز پیکربندی نشده است.',
  cancelled: 'عملیات با گوگل لغو شد.',
  invalid_request: 'درخواست گوگل نامعتبر بود؛ دوباره تلاش کنید.',
  state_expired: 'نشست گوگل منقضی شد؛ دوباره تلاش کنید.',
  token_exchange_failed: 'تأیید حساب گوگل ناموفق بود؛ دوباره تلاش کنید.',
  userinfo_failed: 'دریافت اطلاعات حساب گوگل ناموفق بود؛ دوباره تلاش کنید.',
  unreachable: 'ارتباط با سرور گوگل برقرار نشد؛ دوباره تلاش کنید.',
  email_not_verified: 'ایمیل حساب گوگل شما تأیید نشده است.',
  account_disabled: 'این حساب کاربری غیرفعال شده است.',
};

function GoogleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.6 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

const passwordOk = (pw: string) => pw.length >= 10 && /[A-Za-z]/.test(pw) && /\d/.test(pw);

export function LoginPage() {
  const { login, otpLogin, register, user, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [method, setMethod] = useState<Method>('email');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // login with email + password
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // registration shared name + email registration fields
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // phone + OTP (login or registration)
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [purpose, setPurpose] = useState<'login' | 'register'>('login');
  const [maskedPhone, setMaskedPhone] = useState('');
  const [devCode, setDevCode] = useState('');
  const [resendIn, setResendIn] = useState(0);

  // google
  const [googleEnabled, setGoogleEnabled] = useState(false);

  const [busy, setBusy] = useState('');
  const redirectedRef = useRef(false);

  const googleResult = useMemo(() => {
    const q = hashParams();
    return { ok: q.get('google') === 'ok', error: q.get('google_error') || '' };
  }, []);

  useEffect(() => {
    let alive = true;
    googleAuthStatus().then((s) => {
      if (alive) setGoogleEnabled(s.enabled);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (googleResult.error) {
      setError(GOOGLE_ERRORS[googleResult.error] || 'عملیات با گوگل ناموفق بود.');
      setMode('login');
      setMethod('google');
    } else if (googleResult.ok) {
      setMethod('google');
    }
  }, [googleResult]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setInterval(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [resendIn]);

  const enter = (u: { is_super: boolean; permissions: string[] }) => {
    if (redirectedRef.current) return;
    redirectedRef.current = true;
    navigate(hasAdmin(u) ? nextPath() : '/');
  };

  // after a successful Google callback the refresh cookie is set; wait for the restored session
  useEffect(() => {
    if (googleResult.ok && user && !redirectedRef.current) enter(user);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleResult.ok, user]);

  const resetPhone = () => {
    setCodeSent(false);
    setCode('');
    setDevCode('');
    setMaskedPhone('');
    setResendIn(0);
    setError('');
    setInfo('');
  };

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setMethod(next === 'register' ? 'phone' : 'email');
    setError('');
    setInfo('');
    resetPhone();
  };

  const submitEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy('email');
    try {
      enter(await login(email.trim(), password));
    } catch (err) {
      setError((err as Error).message || 'ورود ناموفق بود.');
    } finally {
      setBusy('');
    }
  };

  const submitEmailRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (regName.trim().length < 2) {
      setError('نام و نام خانوادگی را وارد کنید.');
      return;
    }
    if (!passwordOk(regPassword)) {
      setError('گذرواژه باید حداقل ۱۰ نویسه و شامل حرف و رقم باشد.');
      return;
    }
    setBusy('register');
    try {
      enter(await register(regName.trim(), regEmail.trim(), regPassword));
    } catch (err) {
      setError((err as Error).message || 'ثبت‌نام ناموفق بود.');
    } finally {
      setBusy('');
    }
  };

  const requestCode = async () => {
    setError('');
    setInfo('');
    setBusy('otp-send');
    try {
      const r = await otpRequestCode(phone.trim());
      setCodeSent(true);
      setPurpose(r.purpose);
      setMaskedPhone(r.phone_masked || '');
      setDevCode(r.debug_code || '');
      setResendIn(60);
      setCode('');
      if (r.purpose === 'register') {
        if (mode === 'login') {
          setMode('register');
          setMethod('phone');
          setInfo(`حسابی با شماره‌ی ${r.phone_masked || phone.trim()} یافت نشد؛ کد ثبت‌نام ارسال شد. برای ساخت حساب، نام و نام خانوادگی را وارد و کد را تأیید کنید.`);
        } else {
          setInfo(`کد تأیید ثبت‌نام به شماره‌ی ${r.phone_masked || phone.trim()} ارسال شد.`);
        }
      } else {
        setInfo(`کد تأیید ورود به شماره‌ی ${r.phone_masked || phone.trim()} ارسال شد.`);
      }
    } catch (err) {
      setError((err as Error).message || 'ارسال کد تأیید ناموفق بود.');
    } finally {
      setBusy('');
    }
  };

  const verifyCode = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (purpose === 'register' && regName.trim().length < 2) {
      setError('برای ثبت‌نام، نام و نام خانوادگی را وارد کنید.');
      return;
    }
    setBusy('otp-verify');
    try {
      enter(await otpLogin(phone.trim(), code.trim(), purpose === 'register' ? regName.trim() : undefined));
    } catch (err) {
      setError((err as Error).message || 'کد تأیید نادرست است.');
    } finally {
      setBusy('');
    }
  };

  const startGoogle = () => {
    setError('');
    if (!googleEnabled) {
      setError('ورود با گوگل هنوز پیکربندی نشده است. (GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET در سرور تنظیم نشده‌اند)');
      return;
    }
    window.location.href = googleStartUrl();
  };

  const isRegister = mode === 'register';
  // Registration methods priority: phone → Google → email. Login keeps its usual order.
  const tabs: { id: Method; label: string; icon: React.ReactNode }[] = isRegister
    ? [
        { id: 'phone', label: 'شماره موبایل', icon: <Smartphone size={15} /> },
        { id: 'google', label: 'حساب گوگل', icon: <GoogleIcon /> },
        { id: 'email', label: 'ایمیل', icon: <Mail size={15} /> },
      ]
    : [
        { id: 'email', label: 'ایمیل و گذرواژه', icon: <Mail size={15} /> },
        { id: 'phone', label: 'شماره موبایل', icon: <Smartphone size={15} /> },
        { id: 'google', label: 'گوگل', icon: <GoogleIcon /> },
      ];

  return (
    <div className="pf-login-wrap">
      <div className="pf-login-card">
        <div className="pf-login-head">
          <span className="pf-feature-ico">{isRegister ? <UserPlus size={22} /> : <ShieldCheck size={22} />}</span>
          <div>
            <span className="pf-kicker">پنل کاربری نَسَب بندپی</span>
            <h1>{isRegister ? 'ساخت حساب کاربری' : 'ورود به حساب کاربری'}</h1>
          </div>
        </div>

        {user && (
          <div className="pf-note green">
            شما با نام «{user.name}» وارد شده‌اید. <a href="#/admin">رفتن به پنل مدیریت</a>
          </div>
        )}
        {googleResult.ok && !user && authLoading && <div className="pf-note">در حال ورود با حساب گوگل…</div>}

        <div className="pf-auth-mode" role="tablist" aria-label="ورود یا ثبت‌نام">
          <button type="button" role="tab" aria-selected={!isRegister} className={`pf-auth-mode-btn ${!isRegister ? 'is-active' : ''}`} onClick={() => switchMode('login')}>
            <LogIn size={15} /> ورود
          </button>
          <button type="button" role="tab" aria-selected={isRegister} className={`pf-auth-mode-btn ${isRegister ? 'is-active' : ''}`} onClick={() => switchMode('register')}>
            <UserPlus size={15} /> ثبت‌نام
          </button>
        </div>

        <div className="pf-auth-tabs" role="tablist" aria-label={isRegister ? 'روش ثبت‌نام' : 'روش ورود'}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={method === t.id}
              className={`pf-auth-tab ${method === t.id ? 'is-active' : ''}`}
              onClick={() => {
                setMethod(t.id);
                setError('');
              }}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="pf-error" role="alert">
            <Lock size={16} /> {error}
          </div>
        )}

        {/* ---------------- email: login ---------------- */}
        {method === 'email' && !isRegister && (
          <form onSubmit={submitEmailLogin} className="pf-form pf-auth-pane" role="tabpanel" aria-label="ورود با ایمیل و گذرواژه">
            <Field label="ایمیل">
              <input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" placeholder="name@example.com" required />
            </Field>
            <Field label="گذرواژه">
              <input type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" required />
            </Field>
            <button type="submit" className="pf-btn gold lg full" disabled={Boolean(busy)}>
              {busy === 'email' ? 'در حال ورود…' : 'ورود با ایمیل و گذرواژه'}
            </button>
            <p className="pf-hint">
              <KeyRound size={12} /> گذرواژه‌ها در مخزن گیت ذخیره نمی‌شوند و فقط در فایل محلی سیستم مدیر
              (<code dir="ltr">platform/data/local-secrets.json</code>، خارج از گیت) نگهداری می‌شوند.
            </p>
          </form>
        )}

        {/* ---------------- email: registration ---------------- */}
        {method === 'email' && isRegister && (
          <form onSubmit={submitEmailRegister} className="pf-form pf-auth-pane" role="tabpanel" aria-label="ثبت‌نام با ایمیل">
            <Field label="نام و نام خانوادگی">
              <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} autoComplete="name" placeholder="مثال: علی رضایی" required />
            </Field>
            <Field label="ایمیل">
              <input type="email" dir="ltr" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} autoComplete="email" placeholder="name@example.com" required />
            </Field>
            <Field label="گذرواژه" hint="حداقل ۱۰ نویسه، شامل حرف و رقم">
              <input type="password" dir="ltr" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} autoComplete="new-password" placeholder="••••••••••" required />
            </Field>
            <button type="submit" className="pf-btn gold lg full" disabled={Boolean(busy)}>
              {busy === 'register' ? 'در حال ساخت حساب…' : 'ثبت‌نام با ایمیل'}
            </button>
            <p className="pf-hint">حساب جدید با نقش «عضو» ساخته می‌شود؛ بعد از ثبت‌نام می‌توانید وارد پنل کاربری خود شوید.</p>
          </form>
        )}

        {/* ---------------- phone: login or registration ---------------- */}
        {method === 'phone' && (
          <div className="pf-auth-pane" role="tabpanel" aria-label={isRegister ? 'ثبت‌نام با شماره موبایل' : 'ورود با شماره موبایل'}>
            {info && (
              <div className="pf-note green" role="status">
                <CheckCircle2 size={15} /> {info}
              </div>
            )}
            {!codeSent ? (
              <form
                className="pf-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  requestCode();
                }}
              >
                {isRegister && (
                  <Field label="نام و نام خانوادگی">
                    <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} autoComplete="name" placeholder="مثال: علی رضایی" required />
                  </Field>
                )}
                <Field label="شماره موبایل" hint="مثال: ۰۹۱۲۱۲۳۴۵۶۷">
                  <input type="tel" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09121234567" required />
                </Field>
                <button type="submit" className="pf-btn gold lg full" disabled={Boolean(busy)}>
                  <Smartphone size={15} /> {busy === 'otp-send' ? 'در حال ارسال کد…' : 'ارسال کد تأیید'}
                </button>
                <p className="pf-hint">
                  {isRegister
                    ? 'با تأیید کد، حساب کاربری شما با نقش «عضو» ساخته می‌شود. کد تأیید ۵ دقیقه اعتبار دارد.'
                    : 'کد تأیید یک‌بارمصرف به شماره‌ی ثبت‌شده‌ی حساب شما ارسال می‌شود و ۵ دقیقه اعتبار دارد.'}
                </p>
              </form>
            ) : (
              <form className="pf-form" onSubmit={verifyCode}>
                <div className="pf-otp-sent">
                  <span>{purpose === 'register' ? 'کد ثبت‌نام به شماره‌ی' : 'کد تأیید به شماره‌ی'}</span> <b dir="ltr">{maskedPhone || phone}</b> <span>ارسال شد.</span>
                  <button type="button" className="pf-link-btn" onClick={resetPhone}>تغییر شماره</button>
                </div>
                {devCode && (
                  <div className="pf-code-hint" role="status">
                    کد تأیید (حالت آزمایشی که مدیر کل فعال کرده، بدون درگاه پیامک): <b dir="ltr">{fa(devCode)}</b>
                  </div>
                )}
                {purpose === 'register' && (
                  <Field label="نام و نام خانوادگی">
                    <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} autoComplete="name" placeholder="مثال: علی رضایی" required />
                  </Field>
                )}
                <Field label="کد تأیید ۶ رقمی">
                  <input
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^0-9۰-۹٠-٩]/g, '').slice(0, 6))}
                    placeholder="------"
                    className="pf-otp-input"
                    autoFocus
                    required
                  />
                </Field>
                <button type="submit" className="pf-btn gold lg full" disabled={Boolean(busy) || code.replace(/\D/g, '').length < 6}>
                  {busy === 'otp-verify' ? 'در حال بررسی…' : purpose === 'register' ? 'تأیید کد و ساخت حساب' : 'تأیید کد و ورود'}
                </button>
                <div className="pf-otp-actions">
                  <button type="button" className="pf-btn ghost sm" disabled={resendIn > 0 || busy === 'otp-send'} onClick={requestCode}>
                    <RefreshCw size={13} /> {resendIn > 0 ? `ارسال مجدد کد (${fa(resendIn)} ثانیه)` : 'ارسال مجدد کد'}
                  </button>
                  <button type="button" className="pf-btn ghost sm" onClick={resetPhone}>تغییر شماره موبایل</button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ---------------- google: login or registration ---------------- */}
        {method === 'google' && (
          <div className="pf-auth-pane pf-google-pane" role="tabpanel" aria-label={isRegister ? 'ثبت‌نام با حساب گوگل' : 'ورود با گوگل'}>
            <p className="pf-hint" style={{ marginTop: 0 }}>
              {isRegister
                ? 'با حساب گوگل خود ثبت‌نام کنید؛ یک حساب «عضو» با ایمیل تأییدشده‌ی گوگل ساخته می‌شود. اگر قبلاً ثبت‌نام کرده باشید، مستقیم وارد می‌شوید.'
                : 'با حساب گوگل خود وارد شوید. اگر حساب کاربری ندارید، با ایمیل تأییدشده‌ی گوگل یک حساب پایه (عضو) ساخته می‌شود.'}
            </p>
            <button type="button" className="pf-btn google-btn lg full" onClick={startGoogle} disabled={Boolean(busy)}>
              <GoogleIcon /> {googleEnabled ? (isRegister ? 'ثبت‌نام با حساب گوگل' : 'ورود با حساب گوگل') : 'ورود با گوگل (پیکربندی نشده)'}
            </button>
            {!googleEnabled && (
              <p className="pf-hint">
                برای فعال‌سازی، مدیر سرور باید <code dir="ltr">GOOGLE_CLIENT_ID</code> و <code dir="ltr">GOOGLE_CLIENT_SECRET</code> را تنظیم کند و
                نشانی بازگشت <code dir="ltr">/api/auth/google/callback</code> را در Google Cloud Console ثبت نماید.
              </p>
            )}
          </div>
        )}

        <div className="pf-auth-switch">
          {isRegister ? (
            <>
              قبلاً ثبت‌نام کرده‌اید؟{' '}
              <button type="button" className="pf-link-btn" onClick={() => switchMode('login')}>
                وارد شوید
              </button>
            </>
          ) : (
            <>
              حساب کاربری ندارید؟{' '}
              <button type="button" className="pf-link-btn pf-auth-register-link" onClick={() => switchMode('register')}>
                همین حالا ثبت‌نام کنید
              </button>
            </>
          )}
        </div>

        <a className="pf-back-link" href="#/">
          <ArrowLeft size={15} /> بازگشت به صفحه‌ی اصلی
        </a>
      </div>
    </div>
  );
}
