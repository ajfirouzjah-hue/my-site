import { describe, expect, it } from 'vitest';
import { SAMPLE_PEOPLE } from '../src/data/family';
import {
  computeGenerations,
  describeRelation,
  formatJalali,
  getChildren,
  getParents,
  getSiblings,
  getSpouses,
  lifeSpanShort,
  matchesQuery,
  maxGeneration,
  normalizePeople,
  normalizeText,
  relationTo,
  toPersianDigits,
  uniqueId,
} from '../src/lib/genealogy';
import { computeLayout } from '../src/lib/layouts';
import { parseGedcom, toGedcom } from '../src/lib/gedcom';
import { THEMES, THEME_MAP } from '../src/lib/themes';
import type { ThemeId } from '../src/types';

const gens = computeGenerations(SAMPLE_PEOPLE);

describe('genealogy', () => {
  it('computes five generations and aligns spouses', () => {
    expect(maxGeneration(gens)).toBe(4);
    expect(gens.p1).toBe(0);
    expect(gens.p2).toBe(0);
    // spouses without parents join their partner's generation
    expect(gens.p4).toBe(1);
    expect(gens.p17).toBe(2);
    expect(gens.p27).toBe(3);
    expect(gens.p26).toBe(4);
    const counts = [0, 1, 2, 3, 4].map((g) => SAMPLE_PEOPLE.filter((p) => gens[p.id] === g).length);
    expect(counts).toEqual([2, 6, 7, 6, 1]);
  });

  it('indexes parents, children, siblings and spouses', () => {
    expect(getParents(SAMPLE_PEOPLE, 'p10').map((p) => p.id).sort()).toEqual(['p3', 'p4']);
    expect(getChildren(SAMPLE_PEOPLE, 'p10').map((p) => p.id).sort()).toEqual(['p21', 'p22']);
    expect(getSiblings(SAMPLE_PEOPLE, 'p10').map((p) => p.id)).toEqual(['p11']);
    expect(getSpouses(SAMPLE_PEOPLE, 'p21').map((p) => p.id)).toEqual(['p27']);
  });

  it('labels Persian kinship terms', () => {
    const rel = (a: string, b: string) => describeRelation(SAMPLE_PEOPLE, a, b);
    expect(rel('p10', 'p3')).toBe('پدر');
    expect(rel('p10', 'p4')).toBe('مادر');
    expect(rel('p10', 'p17')).toBe('همسر');
    expect(rel('p10', 'p21')).toBe('دختر');
    expect(rel('p10', 'p22')).toBe('پسر');
    expect(rel('p10', 'p11')).toBe('خواهر');
    expect(rel('p10', 'p1')).toBe('پدربزرگ');
    expect(rel('p10', 'p26')).toBe('نوه‌دختر');
    expect(rel('p10', 'p5')).toBe('عمه');
    expect(rel('p10', 'p6')).toBe('خویشاوند سببی');
    expect(rel('p10', 'p12')).toBe('پسرعمه');
    expect(rel('p10', 'p14')).toBe('پسرعمو');
    expect(rel('p3', 'p10')).toBe('پسر');
    expect(rel('p10', 'p10')).toBe('خودش');
  });

  it('classifies direct relations for highlighting', () => {
    expect(relationTo(SAMPLE_PEOPLE, 'p10', 'p3')).toBe('parent');
    expect(relationTo(SAMPLE_PEOPLE, 'p10', 'p21')).toBe('child');
    expect(relationTo(SAMPLE_PEOPLE, 'p10', 'p17')).toBe('spouse');
    expect(relationTo(SAMPLE_PEOPLE, 'p10', 'p11')).toBe('sibling');
    expect(relationTo(SAMPLE_PEOPLE, 'p10', 'p14')).toBe('other');
    expect(relationTo(SAMPLE_PEOPLE, null, 'p14')).toBe('other');
    expect(relationTo(SAMPLE_PEOPLE, 'p10', 'p10')).toBe('self');
  });

  it('normalises Persian text and searches by name', () => {
    expect(normalizeText('نَسَبی')).toBe('نسبی');
    expect(normalizeText('علي')).toBe('علی');
    const arash = SAMPLE_PEOPLE.find((p) => p.id === 'p10')!;
    expect(matchesQuery(arash, 'آرش')).toBe(true);
    expect(matchesQuery(arash, 'نسبی')).toBe(true);
    expect(matchesQuery(arash, 'نسب')).toBe(true);
    expect(matchesQuery(arash, 'شیرین')).toBe(false);
    expect(matchesQuery(arash, '   ')).toBe(true);
  });

  it('formats Jalali dates, lifespans and Persian digits', () => {
    expect(toPersianDigits(1405)).toBe('۱۴۰۵');
    expect(formatJalali('1972-02-11')).toContain('۱۳۵۰');
    expect(formatJalali('1972-02-11')).toContain('بهمن');
    expect(formatJalali(null)).toBe('—');
    const arash = SAMPLE_PEOPLE.find((p) => p.id === 'p10')!;
    expect(lifeSpanShort(arash)).toContain('زنده');
    expect(lifeSpanShort(arash)).toContain('۱۳۵۰');
    const mahmoud = SAMPLE_PEOPLE.find((p) => p.id === 'p1')!;
    expect(lifeSpanShort(mahmoud)).toMatch(/۱۳۷۷/);
  });

  it('normalises people: removes dangling ids and mirrors spouses', () => {
    const cleaned = normalizePeople([
      { id: 'a', name: 'الف', gender: 'male', parents: ['x', 'a'], spouses: ['b', 'ghost'], order: 0 },
      { id: 'b', name: 'ب', gender: 'female', parents: [], spouses: [], order: 1 },
    ]);
    expect(cleaned[0].parents).toEqual([]);
    expect(cleaned[0].spouses).toEqual(['b']);
    expect(cleaned[1].spouses).toEqual(['a']);
    expect(uniqueId(cleaned)).toBe('p3');
  });
});

describe('layouts', () => {
  const themes = THEMES.map((t) => t.id);

  it('defines eight distinct themes with valid configuration', () => {
    expect(THEMES).toHaveLength(8);
    expect(new Set(themes).size).toBe(8);
    for (const t of THEMES) {
      expect(THEME_MAP[t.id]).toBe(t);
      expect(t.fogFar).toBeGreaterThan(t.fogNear);
      expect(t.cameraDir).toHaveLength(3);
      expect(t.label.length).toBeGreaterThan(2);
    }
  });

  it.each(themes)('produces a finite, complete layout for %s', (theme) => {
    const layout = computeLayout(SAMPLE_PEOPLE, gens, theme as ThemeId);
    expect(Object.keys(layout.nodes)).toHaveLength(SAMPLE_PEOPLE.length);
    expect(layout.edges.length).toBeGreaterThanOrEqual(30);
    for (const n of Object.values(layout.nodes)) {
      for (const v of [...n.pos, ...n.cardPos]) expect(Number.isFinite(v)).toBe(true);
      expect(n.cardPos[1]).toBeGreaterThan(n.pos[1]);
    }
    for (const e of layout.edges) {
      expect(e.points.length).toBeGreaterThan(5);
      expect(e.points.every((p) => p.every(Number.isFinite))).toBe(true);
    }
  });

  it('builds parent edges for every parent link and spouse edges once', () => {
    const layout = computeLayout(SAMPLE_PEOPLE, gens, 'tree-vertical');
    const parentEdges = layout.edges.filter((e) => e.kind === 'parent');
    const expectedParents = SAMPLE_PEOPLE.reduce((s, p) => s + p.parents.length, 0);
    expect(parentEdges).toHaveLength(expectedParents);
    const spouseEdges = layout.edges.filter((e) => e.kind === 'spouse');
    expect(spouseEdges).toHaveLength(8);
    expect(new Set(layout.edges.map((e) => e.id)).size).toBe(layout.edges.length);
  });

  it('keeps couples together and rows evenly spaced in the vertical tree', () => {
    const layout = computeLayout(SAMPLE_PEOPLE, gens, 'tree-vertical');
    const gen1 = SAMPLE_PEOPLE.filter((p) => gens[p.id] === 1).map((p) => layout.nodes[p.id]);
    expect(gen1.every((n) => Math.abs(n.pos[1] - gen1[0].pos[1]) < 1e-6)).toBe(true);
    const xs = gen1.map((n) => n.pos[0]).sort((a, b) => a - b);
    const gaps = xs.slice(1).map((x, i) => +(x - xs[i]).toFixed(1));
    // v1.12 couple blocks: spouses sit close (6.15) while different families get a wider gap (7.7)
    expect(new Set(xs).size).toBe(xs.length);
    for (const g of gaps) {
      expect(g).toBeGreaterThan(5.5);
      expect(g).toBeLessThan(8.5);
    }
  });

  it('places every clan-galaxy member on the same flat plane as the centre star', () => {
    const layout = computeLayout(SAMPLE_PEOPLE, gens, 'galaxy');
    const nodes = Object.values(layout.nodes);
    expect(nodes.length).toBe(SAMPLE_PEOPLE.length);
    expect(nodes.every((n) => n.pos[1] === 0)).toBe(true);
    expect(layout.edges.every((e) => e.points.every((p) => Math.abs(p[1]) < 1e-6))).toBe(true);
    const maxR = (g: number) => Math.max(...SAMPLE_PEOPLE.filter((p) => gens[p.id] === g).map((p) => layout.nodes[p.id].radius ?? 0));
    for (let g = 1; g <= 4; g++) expect(maxR(g)).toBeGreaterThan(maxR(g - 1));
  });

  it('orders timeline lanes chronologically from right (oldest) to left (newest)', () => {
    const layout = computeLayout(SAMPLE_PEOPLE, gens, 'timeline');
    for (let g = 0; g <= 4; g++) {
      const row = SAMPLE_PEOPLE.filter((p) => gens[p.id] === g && p.birth).sort((a, b) => (a.birth! < b.birth! ? -1 : 1));
      for (let i = 1; i < row.length; i++) {
        expect(layout.nodes[row[i].id].pos[0]).toBeLessThan(layout.nodes[row[i - 1].id].pos[0]);
      }
    }
  });

  it('wraps wide generations into extra columns on compact horizontal layout', () => {
    const normal = computeLayout(SAMPLE_PEOPLE, gens, 'tree-horizontal', { compact: false });
    const compact = computeLayout(SAMPLE_PEOPLE, gens, 'tree-horizontal', { compact: true });
    const cols = (l: typeof normal) => new Set(Object.values(l.nodes).map((n) => Math.round(n.pos[0] * 10))).size;
    expect(cols(compact)).toBeGreaterThan(cols(normal));
  });

  it('packs ring themes without overlapping card boxes in design space', () => {
    // Reconstruct design-space positions from world coordinates and check boxes (190x122 design px).
    // galaxy is excluded: it is now a flat concentric-ring layout verified separately below
    const themesRing: ThemeId[] = ['solar', 'city', 'forest'];
    const SIN = Math.sin((58 * Math.PI) / 180);
    const COS = Math.cos((58 * Math.PI) / 180);
    for (const theme of themesRing) {
      const layout = computeLayout(SAMPLE_PEOPLE, gens, theme);
      const yRefs: Record<string, number> = {
        solar: -0.6,
        galaxy: -0.7,
        city: Object.values(layout.nodes).reduce((s, n) => s + n.pos[1], 0) / SAMPLE_PEOPLE.length,
        forest: 1.0,
      };
      const rows = Object.values(layout.nodes).map((n) => ({
        u: n.pos[0] * 20,
        v: (n.pos[2] * SIN - (n.pos[1] - yRefs[theme]) * COS) * 20,
      }));
      for (let i = 0; i < rows.length; i++) {
        for (let j = i + 1; j < rows.length; j++) {
          const overlap = Math.abs(rows[i].u - rows[j].u) < 190 - 0.5 && Math.abs(rows[i].v - rows[j].v) < 122 - 0.5;
          expect(overlap, `${theme}: cards ${i} & ${j} overlap in design space`).toBe(false);
        }
      }
    }
  });

  it('gives the carousel a stable ring order and radius', () => {
    const layout = computeLayout(SAMPLE_PEOPLE, gens, 'carousel');
    const c = layout.meta.carousel!;
    expect(c.order).toHaveLength(22);
    expect(new Set(c.order).size).toBe(22);
    expect(c.radius).toBeGreaterThan(13);
    const first = layout.nodes[c.order[0]];
    expect(first.baseAngle).toBeCloseTo(0, 6);
    expect(first.pos[2]).toBeCloseTo(c.radius, 3);
  });
});

describe('GEDCOM', () => {
  it('exports valid GEDCOM 5.5.1 with individuals, families and events', () => {
    const ged = toGedcom(SAMPLE_PEOPLE);
    expect(ged.startsWith('0 HEAD')).toBe(true);
    expect(ged.trimEnd().endsWith('0 TRLR')).toBe(true);
    expect((ged.match(/^0 @I\d+@ INDI$/gm) || []).length).toBe(22);
    const famRecords = (ged.match(/^0 @F\d+@ FAM$/gm) || []).length;
    expect(famRecords).toBeGreaterThanOrEqual(8);
    expect(ged).toContain('1 NAME آرش /نَسَبی/');
    expect(ged).toContain('2 DATE 11 FEB 1972');
    expect(ged).toContain('1 OCCU طراح گرافیک و تصویرساز');
  });

  it('round-trips the sample family', () => {
    const parsed = parseGedcom(toGedcom(SAMPLE_PEOPLE));
    expect(parsed).toHaveLength(22);
    const arash = parsed.find((p) => p.name.includes('آرش'))!;
    expect(arash).toBeTruthy();
    expect(arash.birth).toBe('1972-02-11');
    expect(arash.parents).toHaveLength(2);
    expect(arash.spouses).toHaveLength(1);
    expect(arash.occupation).toContain('طراح گرافیک');
    const p1 = parsed.find((p) => p.name.includes('محمود'))!;
    expect(p1.death).toBe('1998-11-02');
    const gensParsed = computeGenerations(parsed);
    expect(maxGeneration(gensParsed)).toBe(4);
  });

  it('imports a minimal hand-written GEDCOM with a single-parent family', () => {
    const ged = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '0 @I1@ INDI', '1 NAME Ali /Test/', '1 SEX M', '1 BIRT', '2 DATE 1950', '0 @I2@ INDI', '1 NAME Sara /Test/', '1 SEX F', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '0 TRLR'].join('\n');
    const people = parseGedcom(ged);
    expect(people).toHaveLength(2);
    expect(people[0].name).toBe('Ali Test');
    expect(people[0].spouses).toEqual([people[1].id]);
    expect(people[0].birth).toBe('1950-01-01');
  });
});
