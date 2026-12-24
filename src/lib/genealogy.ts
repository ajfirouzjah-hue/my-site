import type { Person } from '../types';

/* ------------------------------------------------------------------ */
/*  Text helpers                                                       */
/* ------------------------------------------------------------------ */

export function normalizeText(input: string): string {
  return input
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[\u200c-\u200f\u202a-\u202e]/g, '') // ZWNJ & bidi marks
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function matchesQuery(person: Person, query: string): boolean {
  const q = normalizeText(query);
  if (!q) return true;
  const hay = normalizeText(person.name);
  return q.split(' ').every((part) => hay.includes(part));
}

/* ------------------------------------------------------------------ */
/*  Persian digits & Jalali dates (Intl, no heavy dependency)          */
/* ------------------------------------------------------------------ */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function toPersianDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

const jalaliFullFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const jalaliYearFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric',
  timeZone: 'UTC',
});
const gregorianFullFmt = new Intl.DateTimeFormat('fa-IR-u-ca-gregory', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function parseISO(iso?: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatJalali(iso?: string | null): string {
  const d = parseISO(iso);
  if (!d) return '—';
  return jalaliFullFmt.format(d);
}

export function formatGregorian(iso?: string | null): string {
  const d = parseISO(iso);
  if (!d) return '—';
  return gregorianFullFmt.format(d);
}

export function jalaliYear(iso?: string | null): string {
  const d = parseISO(iso);
  if (!d) return '';
  return jalaliYearFmt.format(d);
}

export function lifeSpanShort(p: Person): string {
  const b = jalaliYear(p.birth);
  const d = p.death ? jalaliYear(p.death) : '';
  if (!b && !d) return 'تاریخ نامشخص';
  if (b && !d) return `${b} – زنده`;
  if (!b && d) return `؟ – ${d}`;
  return `${b} – ${d}`;
}

/** Gregorian year of birth (for timeline layout & sorting). */
export function birthYear(p: Person): number | null {
  const d = parseISO(p.birth);
  return d ? d.getUTCFullYear() : null;
}

/** Age for living people, lifespan in years for deceased. */
export function lifeYears(p: Person): string {
  const b = parseISO(p.birth);
  if (!b) return '';
  const end = p.death ? parseISO(p.death) : new Date();
  if (!end) return '';
  let years = end.getUTCFullYear() - b.getUTCFullYear();
  const m = end.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && end.getUTCDate() < b.getUTCDate())) years -= 1;
  years = Math.max(0, years);
  return p.death ? `${toPersianDigits(years)} سال زندگی` : `${toPersianDigits(years)} ساله`;
}

/* ------------------------------------------------------------------ */
/*  Sanitising & generations                                           */
/* ------------------------------------------------------------------ */

export function normalizePeople(input: Person[]): Person[] {
  const seen = new Set<string>();
  const clean: Person[] = [];
  for (const raw of input) {
    if (!raw || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    seen.add(raw.id);
    clean.push({
      ...raw,
      name: (raw.name || 'بی‌نام').trim(),
      gender: raw.gender === 'female' ? 'female' : 'male',
      parents: Array.isArray(raw.parents) ? [...new Set(raw.parents)] : [],
      spouses: Array.isArray(raw.spouses) ? [...new Set(raw.spouses)] : [],
      death: raw.death || null,
    });
  }
  const ids = new Set(clean.map((p) => p.id));
  for (const p of clean) {
    p.parents = p.parents.filter((id) => ids.has(id) && id !== p.id);
    p.spouses = p.spouses.filter((id) => ids.has(id) && id !== p.id);
  }
  // enforce spouse symmetry
  for (const p of clean) {
    for (const sid of p.spouses) {
      const s = clean.find((x) => x.id === sid);
      if (s && !s.spouses.includes(p.id)) s.spouses.push(p.id);
    }
  }
  return clean;
}

/**
 * Generation 0 = roots (no parents). Spouses are aligned to the same
 * generation and every child is strictly younger (deeper) than all parents.
 */
export function computeGenerations(people: Person[]): Record<string, number> {
  const byId = new Map(people.map((p) => [p.id, p]));
  const gen = new Map<string, number>();
  const visiting = new Set<string>();

  const calc = (id: string): number => {
    if (gen.has(id)) return gen.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = (byId.get(id)?.parents ?? []).filter((pid) => byId.has(pid) && pid !== id);
    const g = parents.length ? Math.max(...parents.map(calc)) + 1 : 0;
    visiting.delete(id);
    gen.set(id, g);
    return g;
  };
  people.forEach((p) => calc(p.id));

  const maxIter = people.length * 4 + 4;
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    for (const p of people) {
      for (const sid of p.spouses) {
        if (!byId.has(sid)) continue;
        const a = gen.get(p.id)!;
        const b = gen.get(sid)!;
        if (a !== b) {
          const m = Math.max(a, b);
          if (a !== m) {
            gen.set(p.id, m);
            changed = true;
          }
          if (b !== m) {
            gen.set(sid, m);
            changed = true;
          }
        }
      }
    }
    for (const p of people) {
      const pgs = p.parents.filter((pid) => byId.has(pid) && pid !== p.id).map((pid) => gen.get(pid)!);
      if (pgs.length) {
        const need = Math.max(...pgs) + 1;
        if (gen.get(p.id)! < need) {
          gen.set(p.id, need);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const out: Record<string, number> = {};
  for (const p of people) out[p.id] = gen.get(p.id) ?? 0;
  return out;
}

export function maxGeneration(generations: Record<string, number>): number {
  return Object.values(generations).reduce((a, b) => Math.max(a, b), 0);
}

/* ------------------------------------------------------------------ */
/*  Kinship helpers                                                    */
/* ------------------------------------------------------------------ */

export function indexPeople(people: Person[]): Map<string, Person> {
  return new Map(people.map((p) => [p.id, p]));
}

export function getChildren(people: Person[], id: string): Person[] {
  return people.filter((p) => p.parents.includes(id));
}

export function getSiblings(people: Person[], id: string): Person[] {
  const me = people.find((p) => p.id === id);
  if (!me || me.parents.length === 0) return [];
  return people.filter((p) => p.id !== id && p.parents.some((pid) => me.parents.includes(pid)));
}

export function getSpouses(people: Person[], id: string): Person[] {
  const me = people.find((p) => p.id === id);
  if (!me) return [];
  const byId = indexPeople(people);
  return me.spouses.map((sid) => byId.get(sid)).filter((p): p is Person => Boolean(p));
}

export function getParents(people: Person[], id: string): Person[] {
  const me = people.find((p) => p.id === id);
  if (!me) return [];
  const byId = indexPeople(people);
  return me.parents.map((pid) => byId.get(pid)).filter((p): p is Person => Boolean(p));
}

export type DirectRelation = 'self' | 'parent' | 'child' | 'spouse' | 'sibling' | 'other';

/** Relation of `otherId` to `subjectId` (used for card/edge highlighting). */
export function relationTo(people: Person[], subjectId: string | null, otherId: string): DirectRelation {
  if (!subjectId) return 'other';
  if (subjectId === otherId) return 'self';
  const subject = people.find((p) => p.id === subjectId);
  const other = people.find((p) => p.id === otherId);
  if (!subject || !other) return 'other';
  if (other.parents.includes(subjectId)) return 'child';
  if (subject.parents.includes(otherId)) return 'parent';
  if (subject.spouses.includes(otherId)) return 'spouse';
  if (subject.parents.some((pid) => other.parents.includes(pid))) return 'sibling';
  return 'other';
}

function gendered(p: Person, male: string, female: string): string {
  return p.gender === 'male' ? male : female;
}

/**
 * Persian kinship label for `other` relative to `subject`.
 * Covers parents/children/spouse/siblings, grandparents, grandchildren,
 * uncles/aunts, nephews/nieces, cousins and falls back to a common-ancestor hint.
 */
export function describeRelation(people: Person[], subjectId: string, otherId: string): string {
  if (subjectId === otherId) return 'خودش';
  const byId = indexPeople(people);
  const s = byId.get(subjectId);
  const o = byId.get(otherId);
  if (!s || !o) return 'خویشاوند';
  const kids = (id: string) => people.filter((p) => p.parents.includes(id));
  const sibs = (id: string) => {
    const me = byId.get(id);
    if (!me || !me.parents.length) return [];
    return people.filter((p) => p.id !== id && p.parents.some((pid) => me.parents.includes(pid)));
  };

  if (o.parents.includes(subjectId)) return gendered(o, 'پسر', 'دختر');
  if (s.parents.includes(otherId)) return gendered(o, 'پدر', 'مادر');
  if (s.spouses.includes(otherId)) return 'همسر';
  if (s.parents.some((pid) => o.parents.includes(pid))) return gendered(o, 'برادر', 'خواهر');

  // grandparents / grandchildren
  for (const pid of s.parents) {
    const par = byId.get(pid);
    if (par && par.parents.includes(otherId)) return gendered(o, 'پدربزرگ', 'مادربزرگ');
  }
  for (const child of kids(subjectId)) {
    if (kids(child.id).some((gc) => gc.id === otherId)) return gendered(o, 'نوه‌پسر', 'نوه‌دختر');
  }
  // uncles / aunts
  for (const pid of s.parents) {
    const par = byId.get(pid);
    if (!par) continue;
    if (sibs(pid).some((x) => x.id === otherId)) {
      if (par.gender === 'male') return gendered(o, 'عمو', 'عمه');
      return gendered(o, 'دایی', 'خاله');
    }
  }
  // nephews / nieces
  for (const sib of sibs(subjectId)) {
    if (o.parents.includes(sib.id)) return sib.gender === 'male' ? 'برادرزاده' : 'خواهرزاده';
  }
  // cousins
  for (const pid of s.parents) {
    const par = byId.get(pid);
    if (!par) continue;
    for (const uncle of sibs(pid)) {
      if (o.parents.includes(uncle.id)) {
        if (par.gender === 'male') {
          if (uncle.gender === 'male') return gendered(o, 'پسرعمو', 'دخترعمو');
          return gendered(o, 'پسرعمه', 'دخترعمه');
        }
        if (uncle.gender === 'male') return gendered(o, 'پسردایی', 'دختردایی');
        return gendered(o, 'پسرخاله', 'دخترخاله');
      }
    }
  }
  // common ancestor fallback
  const ancestors = (start: Person): Map<string, number> => {
    const dist = new Map<string, number>();
    const queue: [string, number][] = [[start.id, 0]];
    while (queue.length) {
      const [id, d] = queue.shift()!;
      const p = byId.get(id);
      if (!p) continue;
      for (const pid of p.parents) {
        if (!byId.has(pid) || dist.has(pid)) continue;
        dist.set(pid, d + 1);
        queue.push([pid, d + 1]);
      }
    }
    return dist;
  };
  const a1 = ancestors(s);
  const a2 = ancestors(o);
  let best: { id: string; total: number } | null = null;
  for (const [id, d1] of a1) {
    const d2 = a2.get(id);
    if (d2 !== undefined && (!best || d1 + d2 < best.total)) best = { id, total: d1 + d2 };
  }
  if (best) {
    const anc = byId.get(best.id);
    return `خویشاوند (از تبار ${anc?.name ?? 'نیای مشترک'})`;
  }
  return 'خویشاوند سببی';
}

/** All blood/affinal relatives of a person with labels, sorted by closeness. */
export function relativesOf(people: Person[], id: string): { person: Person; label: string; group: 'up' | 'same' | 'down' | 'other' }[] {
  const subject = people.find((p) => p.id === id);
  if (!subject) return [];
  const direct = new Set<string>([id]);
  for (const pid of subject.parents) direct.add(pid);
  for (const sid of subject.spouses) direct.add(sid);
  for (const p of people) if (p.parents.includes(id)) direct.add(p.id);
  for (const s of getSiblings(people, id)) direct.add(s.id);

  const out: { person: Person; label: string; group: 'up' | 'same' | 'down' | 'other' }[] = [];
  for (const p of people) {
    if (p.id === id) continue;
    const rel = relationTo(people, id, p.id);
    let group: 'up' | 'same' | 'down' | 'other' = 'other';
    if (rel === 'parent') group = 'up';
    else if (rel === 'child') group = 'down';
    else if (rel === 'spouse' || rel === 'sibling') group = 'same';
    if (direct.has(p.id)) {
      out.push({ person: p, label: describeRelation(people, id, p.id), group });
    }
  }
  // other relatives (cousins, uncles, grandchildren, ...)
  for (const p of people) {
    if (p.id === id || direct.has(p.id)) continue;
    const label = describeRelation(people, id, p.id);
    if (!label.startsWith('خویشاوند')) {
      const group: 'up' | 'same' | 'down' | 'other' = label.includes('نوه')
        ? 'down'
        : label.includes('پدربزرگ') || label.includes('مادربزرگ')
          ? 'up'
          : 'other';
      out.push({ person: p, label, group });
    }
  }
  const order = { up: 0, same: 1, down: 2, other: 3 } as const;
  return out.sort((a, b) => order[a.group] - order[b.group]);
}

export function uniqueId(people: Person[], prefix = 'p'): string {
  let n = people.length + 1;
  const ids = new Set(people.map((p) => p.id));
  while (ids.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/**
 * BFS over parent/spouse/child edges up to `maxDepth` (default 5 generations of
 * kinship distance). Each entry carries the kinship label relative to `id`.
 */
export function relativesWithinDepth(people: Person[], id: string, maxDepth = 5): { person: Person; depth: number; label: string }[] {
  const byId = indexPeople(people);
  if (!byId.has(id)) return [];
  const dist = new Map<string, number>([[id, 0]]);
  const queue: string[] = [id];
  const childrenOf = new Map<string, string[]>();
  for (const p of people) for (const pid of p.parents) { if (!childrenOf.has(pid)) childrenOf.set(pid, []); childrenOf.get(pid)!.push(p.id); }
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= maxDepth) continue;
    const p = byId.get(cur);
    if (!p) continue;
    const neighbours = [...p.parents, ...p.spouses, ...(childrenOf.get(cur) || [])];
    for (const n of neighbours) {
      if (!byId.has(n) || dist.has(n)) continue;
      dist.set(n, d + 1);
      queue.push(n);
    }
  }
  const out: { person: Person; depth: number; label: string }[] = [];
  for (const [pid, d] of dist) {
    if (pid === id) continue;
    const p = byId.get(pid);
    if (p) out.push({ person: p, depth: d, label: describeRelation(people, id, pid) });
  }
  return out.sort((a, b) => a.depth - b.depth || a.person.name.localeCompare(b.person.name, 'fa'));
}
