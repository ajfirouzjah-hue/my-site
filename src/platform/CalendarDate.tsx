// Multi-calendar date input with a popup calendar (default: Solar Hijri / شمسی).
// Values are always emitted as ISO Gregorian "YYYY-MM-DD".
import { useEffect, useMemo, useState } from 'react';
import { Calendar } from 'lucide-react';

type Cal = 'jalali' | 'gregorian' | 'hijri';
const div = (a: number, b: number) => ~~(a / b);
const mod = (a: number, b: number) => a - ~~(a / b) * b;

function jalCal(jy: number) {
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  let bl = breaks.length; let gy = jy + 621; let leapJ = -14; let jp = breaks[0];
  if (jy < jp || jy >= breaks[bl - 1]) return null;
  let jump = 0;
  for (let i = 1; i < bl; i++) { const jm = breaks[i]; jump = jm - jp; if (jy < jm) break; leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4); jp = jm; }
  let n = jy - jp; leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4); if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function g2d(gy: number, gm: number, gd: number) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752; return d;
}
function d2g(jdn: number) {
  let j = 4 * jdn + 139361631; j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308; const gd = div(mod(i, 153), 5) + 1; const gm = mod(div(i, 153), 12) + 1; const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}
function j2d(jy: number, jm: number, jd: number) { const r = jalCal(jy); if (!r) return NaN; return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1; }
function d2j(jdn: number) {
  let gy = d2g(jdn).gy; let jy = gy - 621; const r = jalCal(jy); if (!r) return null;
  let k = jdn - g2d(gy, 3, r.march);
  if (k >= 0) { if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 }; k -= 186; }
  else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}
function hijriToJD(y: number, m: number, d: number) { return div((11 * y + 3), 30) + 354 * y + 30 * m - div(m - 1, 2) + d + 1948440 - 385; }
function jdToHijri(jd: number) {
  const l = jd - 1948440 + 10632; const n = div(l - 1, 10631); let l2 = l - 10631 * n + 354;
  const j = div(10985 - l2, 5316) * div(50 * l2, 17719) + div(l2, 5670) * div(43 * l2, 15238);
  l2 = l2 - div(30 - j, 15) * div(17719 * j, 50) - div(j, 16) * div(15238 * j, 43) + 29;
  const m = div(24 * l2, 709); const d = l2 - div(709 * m, 24); const y = 30 * n + j - 30; return { y, m, d };
}
const pad = (n: number) => String(n).padStart(2, '0');
const validIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

function isoParts(iso: string) { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; }
function isoToCalParts(iso: string, cal: Cal) {
  if (!validIso(iso)) return null;
  const { y, m, d } = isoParts(iso);
  if (cal === 'gregorian') return { y, m, d };
  const jdn = g2d(y, m, d);
  if (cal === 'jalali') { const j = d2j(jdn); return j ? { y: j.jy, m: j.jm, d: j.jd } : null; }
  const h = jdToHijri(jdn); return { y: h.y, m: h.m, d: h.d };
}
function calToIso(y: number, m: number, d: number, cal: Cal): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  let jdn: number;
  if (cal === 'gregorian') { const g = new Date(Date.UTC(y, m - 1, d)); if (g.getUTCFullYear() !== y || g.getUTCMonth() !== m - 1 || g.getUTCDate() !== d) return null; jdn = g2d(y, m, d); }
  else if (cal === 'jalali') { if (y < 1200 || y > 1600) return null; jdn = j2d(y, m, d); if (!Number.isFinite(jdn)) return null; }
  else { if (y < 1250 || y > 1600) return null; jdn = hijriToJD(y, m, d); }
  const g = d2g(jdn); return `${g.gy}-${pad(g.gm)}-${pad(g.gd)}`;
}
function monthLength(y: number, m: number, cal: Cal): number {
  if (cal === 'gregorian') return new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (cal === 'jalali') { if (m <= 6) return 31; if (m <= 11) return 30; const r = jalCal(y); return r && r.leap === 0 ? 30 : 29; }
  return calToIso(y, m, 30, 'hijri') ? 30 : 29;
}
function formatText(iso: string, cal: Cal) {
  const p = isoToCalParts(iso, cal); return p ? `${p.y}/${pad(p.m)}/${pad(p.d)}` : '';
}
function parseText(raw: string, cal: Cal): string | null {
  const clean = raw.trim().replace(/[-.]/g, '/');
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(clean);
  if (!m) return null;
  let y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  // smart fallback: an ISO/Gregorian year typed while in Jalali mode is treated as Gregorian
  if (cal === 'jalali' && y >= 1900) return calToIso(y, mo, d, 'gregorian');
  return calToIso(y, mo, d, cal);
}
const CAL_LABELS: Record<Cal, string> = { jalali: 'شمسی', gregorian: 'میلادی', hijri: 'قمری' };
const WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
const MONTHS_FA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const MONTHS_HI = ['محرم', 'صفر', 'ربیع‌الاول', 'ربیع‌الثانی', 'جمادی‌الاول', 'جمادی‌الثانی', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذی‌القعده', 'ذی‌الحجه'];

export function CalendarDateInput({ value, onChange, ariaLabel, required = false, disabled = false }: { value: string; onChange: (iso: string) => void; ariaLabel?: string; required?: boolean; disabled?: boolean }) {
  const [cal, setCal] = useState<Cal>('jalali');
  const [text, setText] = useState(value ? formatText(value, 'jalali') : '');
  const [open, setOpen] = useState(false);
  const today = new Date();
  const baseIso = value && validIso(value) ? value : `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const base = isoToCalParts(baseIso, cal) || { y: cal === 'jalali' ? 1403 : cal === 'hijri' ? 1445 : 2024, m: 1, d: 1 };
  const [view, setView] = useState({ y: base.y, m: base.m });

  useEffect(() => {
    setText(value ? formatText(value, cal) : '');
    if (value && validIso(value)) { const p = isoToCalParts(value, cal); if (p) setView({ y: p.y, m: p.m }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const changeCal = (next: Cal) => {
    setCal(next);
    setText(value ? formatText(value, next) : '');
    if (value && validIso(value)) { const p = isoToCalParts(value, next); if (p) setView({ y: p.y, m: p.m }); }
  };

  const onText = (raw: string) => {
    setText(raw);
    if (!raw.trim()) { onChange(''); return; }
    const iso = parseText(raw, cal);
    if (iso) { onChange(iso); const p = isoToCalParts(iso, cal); if (p) setView({ y: p.y, m: p.m }); }
  };

  const openPopup = () => {
    if (disabled) return;
    if (value && validIso(value)) { const p = isoToCalParts(value, cal); if (p) setView({ y: p.y, m: p.m }); }
    setOpen((v) => !v);
  };

  const days = useMemo(() => {
    const len = monthLength(view.y, view.m, cal);
    const firstIso = calToIso(view.y, view.m, 1, cal);
    let start = 0;
    if (firstIso) { const g = new Date(`${firstIso}T00:00:00Z`); start = (g.getUTCDay() + 1) % 7; }
    const arr: (number | null)[] = Array.from({ length: start }, () => null);
    for (let d = 1; d <= len; d++) arr.push(d);
    return arr;
  }, [view, cal]);

  const monthNames = cal === 'jalali' ? MONTHS_FA : cal === 'hijri' ? MONTHS_HI : Array.from({ length: 12 }, (_, i) => new Date(2020, i, 1).toLocaleString('fa-IR', { month: 'long' }));
  const years = cal === 'jalali' ? Array.from({ length: 100 }, (_, i) => 1350 + i) : cal === 'hijri' ? Array.from({ length: 90 }, (_, i) => 1400 + i) : Array.from({ length: 110 }, (_, i) => 1925 + i);
  const selectedParts = value && validIso(value) ? isoToCalParts(value, cal) : null;

  const move = (dy: number, dm: number) => {
    let y = view.y + dy; let m = view.m + dm;
    while (m < 1) { m += 12; y -= 1; }
    while (m > 12) { m -= 12; y += 1; }
    setView({ y, m });
  };

  const pick = (d: number) => {
    const iso = calToIso(view.y, view.m, d, cal);
    if (!iso) return;
    onChange(iso);
    setText(formatText(iso, cal));
    setOpen(false);
  };

  return (
    <span className="pf-cal-date">
      <select value={cal} onChange={(e) => changeCal(e.target.value as Cal)} aria-label="نوع تقویم" disabled={disabled}>
        {(Object.keys(CAL_LABELS) as Cal[]).map((c) => <option key={c} value={c}>{CAL_LABELS[c]}</option>)}
      </select>
      <span className="pf-cal-field">
        <input
          dir="ltr"
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder={cal === 'gregorian' ? 'YYYY-MM-DD' : cal === 'jalali' ? '1403/01/01' : '1445/09/10'}
          aria-label={ariaLabel || 'تاریخ'}
          required={required}
          disabled={disabled}
        />
        <button type="button" className="pf-cal-btn" onClick={openPopup} aria-label="باز کردن تقویم" title="باز کردن تقویم" disabled={disabled}>
          <Calendar size={15} />
        </button>
        {open && !disabled && (
          <div className="pf-cal-pop" role="dialog" aria-label="تقویم">
            <div className="pf-cal-nav">
              <button type="button" onClick={() => move(-1, 0)} title="سال قبل">«</button>
              <button type="button" onClick={() => move(0, -1)} title="ماه قبل">‹</button>
              <select value={view.m} onChange={(e) => setView({ ...view, m: Number(e.target.value) })} aria-label="ماه">
                {monthNames.map((mn, i) => <option key={mn} value={i + 1}>{mn}</option>)}
              </select>
              <select value={view.y} onChange={(e) => setView({ ...view, y: Number(e.target.value) })} aria-label="سال">
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <button type="button" onClick={() => move(0, 1)} title="ماه بعد">›</button>
              <button type="button" onClick={() => move(1, 0)} title="سال بعد">»</button>
            </div>
            <div className="pf-cal-grid pf-cal-head">{WEEKDAYS.map((w) => <span key={w}>{w}</span>)}</div>
            <div className="pf-cal-grid">
              {days.map((d, i) => d === null ? <span key={`e${i}`} /> : (
                <button key={d} type="button" className={`pf-cal-day ${selectedParts && selectedParts.y === view.y && selectedParts.m === view.m && selectedParts.d === d ? 'is-selected' : ''}`} onClick={() => pick(d)}>{d}</button>
              ))}
            </div>
          </div>
        )}
      </span>
    </span>
  );
}
