// Smoke test for the full-stack Cloudflare Worker (platform/worker/worker.mjs) and any Node platform server:
//   node scripts/worker-smoke.mjs [baseUrl]
// Works against `npx wrangler dev` (default http://127.0.0.1:8787), a deployed worker, or the Node server.
// Read-only checks + a few harmless writes (ticket, upload, about edit that is restored).
// Admin password comes from the git-ignored platform/data/local-secrets.json (via scripts/_creds.mjs) or NASAB_SEED_PASSWORD.
import { seedPw } from './_creds.mjs';

const B = (process.argv[2] || process.env.PLATFORM_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
let pass = 0;
let fail = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  cond ? pass++ : fail++;
};
const j = async (path, opts = {}) => {
  const init = {
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab' } : {}),
      ...(opts.token ? { Authorization: 'Bearer ' + opts.token } : {}),
      ...(opts.headers || {}),
    },
  };
  // retry transient network drops (e.g. corporate proxies closing keep-alive sockets)
  let lastErr = null;
  let r = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      r = await fetch(B + path, init);
      break;
    } catch (err) {
      lastErr = err;
      await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
    }
  }
  if (!r) throw lastErr;
  let d = null;
  try { d = await r.json(); } catch { /* non-JSON */ }
  return { s: r.status, d };
};

// static assets
const getText = async (url, tries = 4) => {
  let lastErr = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try { return await fetch(url); } catch (err) { lastErr = err; await new Promise((res) => setTimeout(res, 400 * (attempt + 1))); }
  }
  throw lastErr;
};
let r = await getText(B + '/');
const html = await r.text();
ok('static SPA served (HTML, not an API error)', r.status === 200 && html.includes('<div id="root">') && html.includes('نَسَب'));
r = await getText(B + '/favicon.svg');
ok('favicon served', r.status === 200 && (r.headers.get('content-type') || '').includes('svg'));

// public API
let x = await j('/api/health');
ok('health returns JSON (db ok, seeded)', x.s === 200 && x.d && x.d.ok === true && x.d.db === 'ok' && x.d.seeded === true, x.d ? 'v' + x.d.version : '');
ok('health reports version 1.24.0', x.d && x.d.version === '1.24.0', x.d ? String(x.d.version) : '');
x = await j('/api/meta');
ok('meta: clans, public members and places present', x.s === 200 && x.d.stats.clans >= 1 && x.d.stats.public_members >= 50 && x.d.stats.villages >= 181, JSON.stringify(x.d.stats));
const metaStats = x.d && x.d.stats;
x = await j('/api/galaxy');
ok('galaxy data', x.s === 200 && x.d.clans.length >= 1 && x.d.planets.length >= 50, 'clans=' + (x.d.clans || []).length + ' planets=' + (x.d.planets || []).length);

// v1.24 access standard: guests must not reach private pages or personal data
x = await j('/api/about');
ok('guest: «درباره سازنده» is login-only (401)', x.s === 401);
x = await j('/api/active-users');
ok('guest: active users list is login-only (401)', x.s === 401);
x = await j('/api/members/1');
ok('guest: member details are login-only (401)', x.s === 401);
x = await j('/api/privacy/summary');
ok('guest: privacy reports are login-only (401)', x.s === 401);

// removed demo login — allowed methods are email+password, phone OTP, Google
x = await j('/api/auth/demo-accounts');
ok('removed: /api/auth/demo-accounts returns 404', x.s === 404);
x = await j('/api/auth/demo-login', { method: 'POST', body: JSON.stringify({ key: 'admin' }) });
ok('removed: /api/auth/demo-login returns 404', x.s === 404);
x = await j('/api/auth/google/status');
ok('google login status endpoint responds', x.s === 200 && typeof x.d.enabled === 'boolean');
x = await j('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'admin@nasab.local', password: 'definitely-wrong-password' }) });
ok('wrong password rejected (401)', x.s === 401);
x = await j('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'x', email: 'not-an-email', password: 'StrongPass123' }) });
ok('email registration validates input (400)', x.s === 400);

// phone OTP: production default — no debug code unless explicitly enabled by the top-level admin (or NASAB_OTP_DEBUG=1 in test runs)
x = await j('/api/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone: '09120000000' }) });
ok('OTP request for an unknown phone returns register purpose', x.s === 200 && x.d.purpose === 'register' && Boolean(x.d.phone_masked), x.d ? x.d.phone_masked : '');
const otpLeaksCode = Boolean(x.d && x.d.debug_code);
if (otpLeaksCode) console.log('  (note: OTP test mode is enabled on this server via env/admin setting — debug_code present)');

// real login (email + password) with the local seed secret
const adminPw = seedPw('admin@nasab.local');
if (!adminPw) {
  ok('admin seed password available (platform/data/local-secrets.json)', false, 'missing — run the server once to generate local-secrets.json');
  console.log(`\nSUMMARY: ${pass} passed, ${fail} failed`);
  process.exit(1);
}
x = await j('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'admin@nasab.local', password: adminPw }) });
const token = x.d && x.d.access_token;
ok('creator (سازنده) login with password', x.s === 200 && Boolean(token) && x.d.user.is_super === true && x.d.user.is_creator === true && x.d.user.is_top === true && x.d.user.level === 5 && x.d.user.permissions.length === 23, `status=${x.s} perms=${x.d && x.d.user ? x.d.user.permissions.length : '-'}`);

// OTP verify path: when test mode is on we can complete the OTP login; otherwise we only check a wrong code is rejected
if (otpLeaksCode) {
  x = await j('/api/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone: '09110000000' }) });
  const otpCode = x.d && x.d.debug_code;
  ok('OTP request for existing admin returns login purpose + code (test mode)', x.s === 200 && x.d.ok === true && x.d.purpose === 'login' && Boolean(x.d.phone_masked) && /^\d{6}$/.test(otpCode || ''), x.d ? x.d.phone_masked : '');
  x = await j('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: '09110000000', code: '000000' === otpCode ? '111111' : '000000' }) });
  ok('wrong OTP code rejected (401)', x.s === 401 && x.d.error.code === 'invalid_code');
  x = await j('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: '09110000000', code: otpCode }) });
  ok('phone OTP login succeeds as creator', x.s === 200 && Boolean(x.d.access_token) && x.d.user.is_creator === true && x.d.user.is_top === true);
  const again = await j('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: '09110000000', code: otpCode }) });
  ok('OTP code is single-use (second verify rejected)', again.s === 400);
} else {
  x = await j('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: '09110000000', code: '123456' }) });
  ok('OTP verify without a requested code is rejected (400)', x.s === 400);
}

// protected routes
x = await j('/api/users');
ok('protected route requires auth', x.s === 401);
x = await j('/api/about', { token });
ok('about content (creator)', x.s === 200 && x.d.about.name.includes('امین جباری') && x.d.about.rights.includes('تمامی حقوق'));
x = await j('/api/active-users', { token });
ok('active users (creator gets the detailed view)', x.s === 200 && x.d.detailed === true && x.d.stats.total_users >= 5 && x.d.most_active);
x = await j('/api/reports/overview', { token });
ok('overview + demographics (IN query with 123 params)', x.s === 200 && x.d.demographics && x.d.demographics.average_age > 0 && x.d.demographics.age_groups.length === 5);
x = await j('/api/audit?limit=5', { token });
ok('audit log', x.s === 200 && x.d.items.length > 0);

// privacy reports + visit/member-view logging (creator)
x = await j('/api/visits', { method: 'POST', token, body: JSON.stringify({ path: '/clan/1' }) });
ok('visit is recorded', x.s === 200 && x.d.ok === true);
// resolve a real public member from the first clan (IDs differ between the seeded demo DB and the production DB)
const firstClanId = metaStats && metaStats.first_clan_id ? metaStats.first_clan_id : (await j('/api/clans?limit=1')).d.items[0].id;
const tree = await j('/api/clans/' + firstClanId + '/tree');
const pid = Number(tree.d && tree.d.people && tree.d.people.length ? tree.d.people[0].id : 0);
x = await j('/api/members/' + pid, { token });
ok('member details for logged-in creator', x.s === 200 && x.d.member && x.d.member.id === pid && (x.d.member.can_edit === true || x.d.can_edit === true), 'id=' + pid + ' status=' + x.s + ' can_edit=' + (x.d.member && x.d.member.can_edit) + '/' + x.d.can_edit);
x = await j('/api/privacy/summary', { token });
ok('privacy summary', x.s === 200 && typeof x.d.total_visits === 'number' && typeof x.d.total_member_views === 'number' && Array.isArray(x.d.top_viewed));
x = await j('/api/privacy/member-views?limit=5', { token });
ok('member-views report lists who viewed whom', x.s === 200 && Array.isArray(x.d.items) && x.d.items.some((it) => it.member_id === pid && it.viewer_email === 'admin@nasab.local'), JSON.stringify({ pid, keys: x.d.items && x.d.items[0] ? Object.keys(x.d.items[0]) : null, first: x.d.items && x.d.items[0] && { member_id: x.d.items[0].member_id, viewer_email: x.d.items[0].viewer_email } }));
x = await j('/api/privacy/visits?limit=5', { token });
ok('visits report lists the logged visit', x.s === 200 && Array.isArray(x.d.items) && x.d.items.some((it) => it.path === '/clan/1'));

// SMS / login settings panel (top level only)
x = await j('/api/settings/sms', { token });
ok('SMS/login settings readable by creator', x.s === 200 && typeof x.d.settings.otp_ttl === 'number' && typeof x.d.settings.webhook_url === 'string' && x.d.settings.api_key_set === false && typeof x.d.settings.otp_debug === 'boolean');

// write path: ticket + reply
x = await j('/api/tickets', { method: 'POST', token, body: JSON.stringify({ subject: 'تیکت آزمون ورکر', category: 'technical', recipient_type: 'department', department: 'support', priority: 'high', message: 'متن آزمایشی تیکت در Cloudflare Worker.' }) });
const tid = x.d && x.d.ticket && x.d.ticket.id;
ok('create ticket', x.s === 200 && Boolean(tid) && x.d.ticket.code.startsWith('TK-'));
x = await j(`/api/tickets/${tid}/messages`, { method: 'POST', token, body: JSON.stringify({ body: 'پاسخ کارشناس در ورکر.' }) });
ok('reply ticket', x.s === 200 && ['open', 'in_review'].includes(x.d.ticket.status) && x.d.ticket.messages.length >= 3 && x.d.ticket.messages.some((m) => String(m.body || '').includes('پاسخ کارشناس')));

// upload to DO storage + about edit (restored afterwards)
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
x = await j('/api/uploads', { method: 'POST', token, body: JSON.stringify({ data_url: 'data:image/png;base64,' + PNG }) });
const upUrl = x.d && x.d.url;
ok('upload image', x.s === 200 && /^\/api\/uploads\/up-.*\.png$/.test(upUrl || ''), upUrl || '');
if (upUrl) {
  const ir = await getText(B + upUrl);
  const buf = new Uint8Array(await ir.arrayBuffer());
  ok('serve uploaded image', ir.status === 200 && (ir.headers.get('content-type') || '').includes('image/png') && buf.length > 50);
}
const about0 = (await j('/api/about', { token })).d.about;
x = await j('/api/about', { method: 'PUT', token, body: JSON.stringify({ about: { ...about0, lead: 'متن آزمایشی ویرایش در ورکر' } }) });
ok('update about via PUT', x.s === 200 && x.d.about.lead.includes('ورکر'));
x = await j('/api/about', { method: 'PUT', token, body: JSON.stringify({ about: about0 }) });
ok('restore about content', x.s === 200 && x.d.about.lead === about0.lead);

// backups report a clean 503 on Workers
x = await j('/api/backups', { method: 'POST', token, body: JSON.stringify({ note: 'x' }) });
ok('backup create: 503 not_supported on Workers, or 200 on a local Node server', (x.s === 503 && x.d.error.code === 'not_supported') || x.s === 200, 'status=' + x.s);

console.log(`\nSUMMARY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
