import type { Person } from '../types';
import { computeGenerations, normalizePeople } from './genealogy';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function gedDate(iso?: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : null;
}

function parseGedDate(value: string): string | null {
  const v = value.trim().toUpperCase().replace(/\s+/g, ' ');
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (iso) return v;
  const m = /^(?:(\d{1,2}) )?([A-Z]{3}) (\d{4})$/.exec(v);
  if (m) {
    const mi = MONTHS.indexOf(m[2]);
    if (mi >= 0) return `${m[3]}-${String(mi + 1).padStart(2, '0')}-${String(m[1] ? Number(m[1]) : 1).padStart(2, '0')}`;
  }
  const y = /^(\d{4})$/.exec(v);
  if (y) return `${y[1]}-01-01`;
  return null;
}

function escapeNote(text: string): string {
  return text.replace(/\r?\n/g, ' ').trim();
}

function splitName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return `/${parts[0]}/`;
  const surname = parts[parts.length - 1];
  const given = parts.slice(0, -1).join(' ');
  return `${given} /${surname}/`;
}

/** Export the family as GEDCOM 5.5.1 (UTF-8). */
export function toGedcom(people: Person[]): string {
  const lines: string[] = [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const iNum = new Map<string, number>();
  people.forEach((p, i) => iNum.set(p.id, i + 1));
  const ref = (id: string) => `@I${iNum.get(id) ?? 0}@`;

  // families: spouse couples + single parents
  interface Fam {
    id: string;
    husb?: string;
    wife?: string;
    children: string[];
  }
  const fams: Fam[] = [];
  const famByKey = new Map<string, Fam>();
  const keyOf = (a: string, b: string) => [a, b].sort().join('|');

  for (const p of people) {
    for (const sid of p.spouses) {
      if (!byId.has(sid) || p.id === sid) continue;
      const key = keyOf(p.id, sid);
      if (famByKey.has(key)) continue;
      const a = byId.get(p.id)!;
      const b = byId.get(sid)!;
      const fam: Fam = { id: `@F${fams.length + 1}@`, children: [] };
      if (a.gender === 'female' && b.gender === 'male') {
        fam.wife = a.id;
        fam.husb = b.id;
      } else {
        fam.husb = a.id;
        fam.wife = b.id;
      }
      famByKey.set(key, fam);
      fams.push(fam);
    }
  }
  const singleFam = new Map<string, Fam>();
  const famForChild = (p: Person): Fam | null => {
    const parents = p.parents.filter((pid) => byId.has(pid));
    if (!parents.length) return null;
    if (parents.length >= 2) {
      const key = keyOf(parents[0], parents[1]);
      if (famByKey.has(key)) return famByKey.get(key)!;
    }
    const parent = byId.get(parents[0])!;
    // prefer the parent's couple family when they have a spouse
    const spouse = parent.spouses.find((sid) => byId.has(sid));
    if (spouse) {
      const key = keyOf(parent.id, spouse);
      if (famByKey.has(key)) return famByKey.get(key)!;
    }
    if (!singleFam.has(parent.id)) {
      const fam: Fam = { id: `@F${fams.length + 1}@`, children: [] };
      if (parent.gender === 'female') fam.wife = parent.id;
      else fam.husb = parent.id;
      singleFam.set(parent.id, fam);
      fams.push(fam);
    }
    return singleFam.get(parent.id)!;
  };
  const famcOf = new Map<string, Fam>();
  for (const p of people) {
    const fam = famForChild(p);
    if (fam) {
      fam.children.push(p.id);
      famcOf.set(p.id, fam);
    }
  }

  lines.push('0 HEAD');
  lines.push('1 SOUR NASAB');
  lines.push('2 NAME Nasab 3D Family Tree');
  lines.push('2 VERS 1.0.0');
  lines.push('1 GEDC');
  lines.push('2 VERS 5.5.1');
  lines.push('2 FORM LINEAGE-LINKED');
  lines.push('1 CHAR UTF-8');
  lines.push('1 DATE ' + gedDate(new Date().toISOString().slice(0, 10)));

  for (const p of people) {
    lines.push(`0 ${ref(p.id)} INDI`);
    lines.push(`1 NAME ${splitName(p.name)}`);
    lines.push(`1 SEX ${p.gender === 'male' ? 'M' : 'F'}`);
    if (p.birth) lines.push('1 BIRT', `2 DATE ${gedDate(p.birth)}`);
    if (p.death) lines.push('1 DEAT', `2 DATE ${gedDate(p.death)}`);
    if (p.residence) lines.push('1 RESI', `2 PLAC ${escapeNote(p.residence)}`);
    if (p.occupation) lines.push(`1 OCCU ${escapeNote(p.occupation)}`);
    if (p.note) lines.push(`1 NOTE ${escapeNote(p.note)}`);
    const famc = famcOf.get(p.id);
    if (famc) lines.push(`1 FAMC ${famc.id}`);
    const famsOf = fams.filter((f) => f.husb === p.id || f.wife === p.id);
    for (const f of famsOf) lines.push(`1 FAMS ${f.id}`);
  }

  for (const f of fams) {
    lines.push(`0 ${f.id} FAM`);
    if (f.husb) lines.push(`1 HUSB ${ref(f.husb)}`);
    if (f.wife) lines.push(`1 WIFE ${ref(f.wife)}`);
    for (const c of f.children) lines.push(`1 CHIL ${ref(c)}`);
  }
  lines.push('0 TRLR');
  return lines.join('\n') + '\n';
}

interface RawIndi {
  xref: string;
  name: string;
  gender: 'male' | 'female';
  birth?: string;
  death?: string;
  residence?: string;
  occupation?: string;
  note?: string;
  famc: string[];
  fams: string[];
}
interface RawFam {
  xref: string;
  husb?: string;
  wife?: string;
  children: string[];
}

/** Basic GEDCOM 5.5.1 / 7 import: INDI + FAM records, names, dates, places, notes. */
export function parseGedcom(text: string): Person[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = clean.split('\n');
  const indis = new Map<string, RawIndi>();
  const fams = new Map<string, RawFam>();

  let current: RawIndi | RawFam | null = null;
  let currentType: 'INDI' | 'FAM' | null = null;
  let event: string | null = null;
  let lastTag: string | null = null;

  for (const raw of lines) {
    const m = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/.exec(raw);
    if (!m) continue;
    const level = Number(m[1]);
    const xref = m[2];
    const tag = m[3].toUpperCase();
    const value = (m[4] ?? '').trim();
    if (level === 0) {
      event = null;
      lastTag = null;
      if (tag === 'INDI' && xref) {
        const indi: RawIndi = { xref, name: '', gender: 'male', famc: [], fams: [] };
        indis.set(xref, indi);
        current = indi;
        currentType = 'INDI';
      } else if (tag === 'FAM' && xref) {
        const fam: RawFam = { xref, children: [] };
        fams.set(xref, fam);
        current = fam;
        currentType = 'FAM';
      } else {
        current = null;
        currentType = null;
      }
      continue;
    }
    if (!current) continue;
    if (currentType === 'INDI') {
      const indi = current as RawIndi;
      if (level === 1) {
        event = null;
        if (tag === 'NAME' && !indi.name) {
          indi.name = value.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
        } else if (tag === 'SEX') {
          indi.gender = value.toUpperCase().startsWith('F') ? 'female' : 'male';
        } else if (['BIRT', 'DEAT', 'RESI', 'OCCU', 'NOTE'].includes(tag)) {
          event = tag;
          if (tag === 'OCCU' && value) indi.occupation = value;
          if (tag === 'NOTE' && value) indi.note = value;
          if (tag === 'RESI' && value) indi.residence = value;
        } else if (tag === 'FAMC') indi.famc.push(value);
        else if (tag === 'FAMS') indi.fams.push(value);
      } else if (level === 2 && event) {
        if (event === 'BIRT' && tag === 'DATE') indi.birth = parseGedDate(value) ?? indi.birth;
        else if (event === 'DEAT' && tag === 'DATE') indi.death = parseGedDate(value) ?? indi.death;
        else if (event === 'RESI' && tag === 'PLAC') indi.residence = value;
        else if (event === 'NOTE' && (tag === 'CONT' || tag === 'CONC')) {
          indi.note = `${indi.note ?? ''}${tag === 'CONT' ? ' ' : ''}${value}`;
        }
      }
    } else {
      const fam = current as RawFam;
      if (level === 1) {
        if (tag === 'HUSB') fam.husb = value;
        else if (tag === 'WIFE') fam.wife = value;
        else if (tag === 'CHIL') fam.children.push(value);
      }
    }
    lastTag = tag;
  }
  void lastTag;

  // build people
  const idMap = new Map<string, string>();
  const people: Person[] = [];
  let n = 0;
  for (const [xref, indi] of indis) {
    n += 1;
    const id = `p${n}`;
    idMap.set(xref, id);
    people.push({
      id,
      name: indi.name || `فرد ${n}`,
      gender: indi.gender,
      birth: indi.birth,
      death: indi.death || null,
      residence: indi.residence,
      occupation: indi.occupation,
      note: indi.note,
      parents: [],
      spouses: [],
      order: n,
    });
  }
  const byId = new Map(people.map((p) => [p.id, p]));

  for (const indi of indis.values()) {
    const person = byId.get(idMap.get(indi.xref)!);
    if (!person) continue;
    // parents come from the family where this person is a CHIL
    for (const fx of indi.famc) {
      const fam = fams.get(fx);
      if (!fam) continue;
      for (const px of [fam.husb, fam.wife]) {
        if (!px) continue;
        const pid = idMap.get(px);
        if (pid && pid !== person.id && !person.parents.includes(pid)) person.parents.push(pid);
      }
    }
  }
  for (const fam of fams.values()) {
    const h = fam.husb ? idMap.get(fam.husb) : undefined;
    const w = fam.wife ? idMap.get(fam.wife) : undefined;
    if (h && w && h !== w) {
      const hp = byId.get(h);
      const wp = byId.get(w);
      if (hp && wp) {
        if (!hp.spouses.includes(w)) hp.spouses.push(w);
        if (!wp.spouses.includes(h)) wp.spouses.push(h);
      }
    }
  }

  // stable generation-friendly ordering: roots first, then by birth year
  const gens = computeGenerations(people);
  const sorted = [...people].sort((a, b) => {
    const ga = gens[a.id] ?? 0;
    const gb = gens[b.id] ?? 0;
    if (ga !== gb) return ga - gb;
    return (a.birth ?? '9999').localeCompare(b.birth ?? '9999') || a.id.localeCompare(b.id);
  });
  const orderCounter: Record<number, number> = {};
  for (const p of sorted) {
    const g = gens[p.id] ?? 0;
    orderCounter[g] = (orderCounter[g] ?? 0) + 1;
    p.order = orderCounter[g];
  }
  return normalizePeople(sorted);
}
