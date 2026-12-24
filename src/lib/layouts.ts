import type { Bounds, EdgeLayout, LayoutResult, NodeLayout, Person, ThemeId } from '../types';
import { birthYear, indexPeople, maxGeneration } from './genealogy';

type Vec3 = [number, number, number];

/* ------------------------------------------------------------------ */
/*  Small deterministic helpers                                        */
/* ------------------------------------------------------------------ */

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function jitter(id: string, salt: string, amp: number): number {
  const h = hashStr(`${id}:${salt}`);
  return ((h % 10000) / 10000 - 0.5) * 2 * amp;
}

function quadratic(a: Vec3, b: Vec3, c: Vec3, segments = 22): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    pts.push([
      u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
      u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
      u * u * a[2] + 2 * u * t * c[2] + t * t * b[2],
    ]);
  }
  return pts;
}

function boundsFor(nodes: Record<string, NodeLayout>, halfW: number, halfH: number, halfZ: number): Bounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const n of Object.values(nodes)) {
    const [cx, cy, cz] = n.cardPos;
    minX = Math.min(minX, cx - halfW);
    maxX = Math.max(maxX, cx + halfW);
    minY = Math.min(minY, cy - halfH);
    maxY = Math.max(maxY, cy + halfH);
    minZ = Math.min(minZ, cz - halfZ, n.pos[2] - halfZ);
    maxZ = Math.max(maxZ, cz + halfZ, n.pos[2] + halfZ);
  }
  if (!Number.isFinite(minX)) {
    return { minX: -6, maxX: 6, minY: -4, maxY: 4, minZ: -3, maxZ: 3 };
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function shiftLayout(nodes: Record<string, NodeLayout>, edges: EdgeLayout[], dx: number, dy: number, dz: number) {
  for (const n of Object.values(nodes)) {
    n.pos = [n.pos[0] + dx, n.pos[1] + dy, n.pos[2] + dz];
    n.cardPos = [n.cardPos[0] + dx, n.cardPos[1] + dy, n.cardPos[2] + dz];
  }
  for (const e of edges) {
    e.points = e.points.map((p) => [p[0] + dx, p[1] + dy, p[2] + dz] as Vec3);
  }
}

/* ------------------------------------------------------------------ */
/*  Generation ordering (couples stay together, siblings stay near)    */
/* ------------------------------------------------------------------ */

interface OrderedGenerations {
  gens: Person[][];
  slot: Record<string, number>;
  maxGen: number;
}

function orderGenerations(people: Person[], generations: Record<string, number>): OrderedGenerations {
  const maxGen = maxGeneration(generations);
  const gens: Person[][] = Array.from({ length: maxGen + 1 }, () => []);
  for (const p of people) gens[Math.min(maxGen, generations[p.id] ?? 0)].push(p);

  const prevX: Record<string, number> = {};
  const slot: Record<string, number> = {};
  const ordered: Person[][] = [];

  for (let g = 0; g <= maxGen; g++) {
    const list = gens[g];
    const uf = new Map(list.map((p) => [p.id, p.id]));
    const find = (x: string): string => {
      let r = x;
      while (uf.get(r) !== r) r = uf.get(r)!;
      while (uf.get(x) !== r) {
        const next = uf.get(x)!;
        uf.set(x, r);
        x = next;
      }
      return r;
    };
    const union = (a: string, b: string) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) uf.set(ra, rb);
    };
    for (const p of list) for (const s of p.spouses) if (uf.has(s)) union(p.id, s);

    const groups = new Map<string, Person[]>();
    for (const p of list) {
      const r = find(p.id);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push(p);
    }

    const units = [...groups.values()].map((members) => {
      const orderedMembers = [...members].sort((a, b) => {
        const ap = a.parents.length ? 1 : 0;
        const bp = b.parents.length ? 1 : 0;
        return bp - ap || (a.order ?? 999) - (b.order ?? 999) || a.id.localeCompare(b.id);
      });
      const xs: number[] = [];
      for (const m of members) {
        for (const pid of m.parents) if (prevX[pid] !== undefined) xs.push(prevX[pid]);
      }
      const anchor = xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
      const orderVal = Math.min(...members.map((m) => m.order ?? 999));
      return { members: orderedMembers, anchor, orderVal };
    });

    const anchored = units.filter((u) => u.anchor !== null).sort((a, b) => a.anchor! - b.anchor! || a.orderVal - b.orderVal);
    const loose = units.filter((u) => u.anchor === null).sort((a, b) => a.orderVal - b.orderVal);
    const finalUnits = [...anchored, ...loose];

    const flat: Person[] = [];
    for (const u of finalUnits) for (const m of u.members) flat.push(m);
    ordered.push(flat);
    flat.forEach((p, i) => {
      slot[p.id] = i;
      prevX[p.id] = i - (flat.length - 1) / 2;
    });
  }

  return { gens: ordered, slot, maxGen };
}

/* ------------------------------------------------------------------ */
/*  Edge builder                                                       */
/* ------------------------------------------------------------------ */

interface EdgeStyle {
  lift: number;
  radial: number;
  zBias?: number;
  spouseLift?: number;
  spouseRadial?: number;
  spouseZBias?: number;
}

function buildEdges(people: Person[], pos: Record<string, Vec3>, style: EdgeStyle, generations: Record<string, number>): EdgeLayout[] {
  const byId = indexPeople(people);
  const edges: EdgeLayout[] = [];
  const controlFor = (a: Vec3, b: Vec3, lift: number, radial: number, zBias: number): Vec3 => {
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const mz = (a[2] + b[2]) / 2;
    let ox = 0;
    let oz = 0;
    if (radial !== 0) {
      const len = Math.hypot(mx, mz);
      if (len > 0.4) {
        ox = (mx / len) * radial;
        oz = (mz / len) * radial;
      }
    }
    return [mx + ox, my + lift, mz + oz + zBias];
  };

  for (const p of people) {
    for (const pid of p.parents) {
      if (!byId.has(pid) || pid === p.id) continue;
      const a = pos[pid];
      const b = pos[p.id];
      if (!a || !b) continue;
      edges.push({
        id: `${pid}->${p.id}`,
        from: pid,
        to: p.id,
        kind: 'parent',
        gen: generations[p.id] ?? 0,
        points: quadratic(a, b, controlFor(a, b, style.lift, style.radial, style.zBias ?? 0)),
      });
    }
  }
  const seenSpouse = new Set<string>();
  for (const p of people) {
    for (const sid of p.spouses) {
      if (!byId.has(sid) || sid === p.id) continue;
      const key = [p.id, sid].sort().join('|');
      if (seenSpouse.has(key)) continue;
      seenSpouse.add(key);
      const a = pos[p.id];
      const b = pos[sid];
      if (!a || !b) continue;
      edges.push({
        id: `s:${key}`,
        from: p.id,
        to: sid,
        kind: 'spouse',
        gen: Math.max(generations[p.id] ?? 0, generations[sid] ?? 0),
        points: quadratic(
          a,
          b,
          controlFor(a, b, style.spouseLift ?? style.lift * 0.6, style.spouseRadial ?? style.radial * 0.4, style.spouseZBias ?? 0),
        ),
      });
    }
  }
  return edges;
}

function lifeLength(p: Person): number {
  const b = p.birth ? new Date(`${p.birth}T00:00:00Z`).getUTCFullYear() : null;
  if (b === null || Number.isNaN(b)) return 55;
  const d = p.death ? new Date(`${p.death}T00:00:00Z`).getUTCFullYear() : new Date().getUTCFullYear();
  return Math.max(5, Math.min(100, d - b));
}

/* ------------------------------------------------------------------ */
/*  Layouts                                                            */
/* ------------------------------------------------------------------ */

/**
 * Force-directed refinement on one free axis (v1.6):
 * close relatives (parent/child/spouse/sibling) are pulled toward each other while
 * every pair keeps a minimum gap, so tightly connected branches sit closer and
 * weakly connected branches spread further apart — the standard stress/force
 * heuristic used by graph drawers (Fruchterman–Reingold style).
 */
function refineKinAxis(people: Person[], coords: Record<string, Vec3>, axis: 'x' | 'y' | 'z', minDist = 3.4, iterations = 70): void {
  const get = (c: Vec3) => (axis === 'x' ? c[0] : axis === 'y' ? c[1] : c[2]);
  const set = (c: Vec3, v: number) => { if (axis === 'x') c[0] = v; else if (axis === 'y') c[1] = v; else c[2] = v; };
  const adj = new Map<string, Map<string, number>>();
  const link = (a: string, b: string, w: number) => {
    if (!coords[a] || !coords[b]) return;
    if (!adj.has(a)) adj.set(a, new Map());
    if (!adj.has(b)) adj.set(b, new Map());
    adj.get(a)!.set(b, Math.max(adj.get(a)!.get(b) || 0, w));
    adj.get(b)!.set(a, Math.max(adj.get(b)!.get(a) || 0, w));
  };
  for (const p of people) {
    for (const pid of p.parents || []) link(p.id, pid, 1.0);
    for (const sid of p.spouses || []) link(p.id, sid, 1.25);
  }
  const kids = new Map<string, string[]>();
  for (const p of people) for (const pid of p.parents || []) { if (!kids.has(pid)) kids.set(pid, []); kids.get(pid)!.push(p.id); }
  for (const arr of kids.values()) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) link(arr[i], arr[j], 0.55);
  const ids = people.map((p) => p.id).filter((id) => coords[id]);
  const init = new Map(ids.map((id) => [id, get(coords[id])]));
  for (let it = 0; it < iterations; it++) {
    for (const id of ids) {
      let cur = get(coords[id]);
      let force = (init.get(id)! - cur) * 0.015;
      const near = adj.get(id);
      if (near) for (const [nid, w] of near) force += (get(coords[nid]) - cur) * 0.045 * w;
      for (const oid of ids) {
        if (oid === id) continue;
        const dx = get(coords[oid]) - cur;
        const d = Math.abs(dx);
        if (d < minDist) force -= Math.sign(dx || 0.001) * (minDist - d) * 0.11;
      }
      cur += Math.max(-0.5, Math.min(0.5, force));
      set(coords[id], cur);
    }
  }
}

function enforceKinGap(ids: string[], coords: Record<string, Vec3>, axis: 'x' | 'y' | 'z', gap: number): void {
  const get = (c: Vec3) => (axis === 'x' ? c[0] : axis === 'y' ? c[1] : c[2]);
  const set = (c: Vec3, v: number) => { if (axis === 'x') c[0] = v; else if (axis === 'y') c[1] = v; else c[2] = v; };
  const arr = ids.filter((id) => coords[id]).sort((a, b) => get(coords[a]) - get(coords[b]));
  if (arr.length < 2) return;
  const mean0 = arr.reduce((sum, id) => sum + get(coords[id]), 0) / arr.length;
  for (let i = 1; i < arr.length; i++) {
    const prev = get(coords[arr[i - 1]]);
    const cur = get(coords[arr[i]]);
    if (cur - prev < gap) set(coords[arr[i]], prev + gap);
  }
  const mean1 = arr.reduce((sum, id) => sum + get(coords[id]), 0) / arr.length;
  const shift = mean0 - mean1;
  for (const id of arr) set(coords[id], get(coords[id]) + shift);
}

/** Builds couple blocks inside a generation, ordered by the average position of their parents. */
function coupleBlocks(list: Person[], generations: Record<string, number>, g: number, parentPos: Record<string, number>) {
  const byId = new Map(list.map((p) => [p.id, p]));
  const placed = new Set<string>();
  const ordered = [...list].sort((a, b) => {
    const ax = (a.parents || []).map((pid) => parentPos[pid]).filter((v) => v !== undefined);
    const bx = (b.parents || []).map((pid) => parentPos[pid]).filter((v) => v !== undefined);
    const av = ax.length ? ax.reduce((s2, v) => s2 + v, 0) / ax.length : (a.order ?? 0) * 4;
    const bv = bx.length ? bx.reduce((s2, v) => s2 + v, 0) / bx.length : (b.order ?? 0) * 4;
    return av - bv || (a.order ?? 0) - (b.order ?? 0);
  });
  const blocks: { ids: string[]; center: number }[] = [];
  for (const p of ordered) {
    if (placed.has(p.id)) continue;
    const spouse = (p.spouses || []).map((sid) => byId.get(sid)).find((sp) => sp && !placed.has(sp.id) && (generations[sp.id] ?? g) === g);
    placed.add(p.id);
    if (spouse) placed.add(spouse.id);
    const parents = (p.parents || []).map((pid) => parentPos[pid]).filter((v) => v !== undefined);
    blocks.push({ ids: spouse ? [p.id, spouse.id] : [p.id], center: parents.length ? parents.reduce((s2, v) => s2 + v, 0) / parents.length : (p.order ?? 0) * 4 });
  }
  return blocks;
}

function layoutVertical(people: Person[], generations: Record<string, number>, aspect = 1.6): LayoutResult {
  const { gens, maxGen } = orderGenerations(people, generations);
  const tight = aspect < 1.5;
  const spacingX = tight ? 5.4 : 5.8;
  const pairGap = 0.35;
  const blockGap = tight ? 1.6 : 1.9;
  const genGap = tight ? 4.3 : 3.6;
  const offsetY = (maxGen * genGap) / 2;
  const coords: Record<string, Vec3> = {};
  const xOf: Record<string, number> = {};
  gens.forEach((list, g) => {
    const blocks = coupleBlocks(list, generations, g, xOf);
    const total = blocks.reduce((sum, bl) => sum + (bl.ids.length === 2 ? 2 * spacingX + pairGap : spacingX), 0) + blockGap * Math.max(0, blocks.length - 1);
    let cursor = -total / 2;
    for (const bl of blocks) {
      const w = bl.ids.length === 2 ? 2 * spacingX + pairGap : spacingX;
      const cx = cursor + w / 2;
      bl.ids.forEach((pid, i) => {
        const x = bl.ids.length === 2 ? cx + (i === 0 ? -(spacingX + pairGap) / 2 : (spacingX + pairGap) / 2) : cx;
        coords[pid] = [x, g * genGap - offsetY, jitter(pid, 'z', 0.18)];
        xOf[pid] = x;
      });
      cursor += w + blockGap;
    }
  });
  const nodes: Record<string, NodeLayout> = {};
  for (const p of people) {
    const c = coords[p.id];
    if (!c) continue;
    nodes[p.id] = { id: p.id, gen: generations[p.id] ?? 0, pos: [c[0], c[1], c[2]], cardPos: [c[0], c[1] + 1.62, c[2] + 0.12] };
  }
  const edges = buildEdges(people, coords, { lift: 0.1, radial: 0, zBias: 1.35, spouseLift: 0.65, spouseZBias: -0.9 }, generations);
  return { nodes, edges, bounds: boundsFor(nodes, 2.5, 2.0, 2.2), meta: {} };
}

function layoutHorizontal(people: Person[], generations: Record<string, number>, compact = false): LayoutResult {
  const { gens } = orderGenerations(people, generations);
  const spacingY = 4.9;
  const genGap = 9.4;
  const colGap = 8.4;
  const maxPerCol = compact ? 4 : 6;
  const nodes: Record<string, NodeLayout> = {};
  const pos: Record<string, Vec3> = {};
  let cursor = 0;
  gens.forEach((list, g) => {
    const n = list.length;
    const cols = Math.max(1, Math.ceil(n / maxPerCol));
    list.forEach((p, i) => {
      const col = Math.floor(i / maxPerCol);
      const idx = i % maxPerCol;
      const rows = Math.min(maxPerCol, n - col * maxPerCol);
      const x = cursor + col * colGap;
      const y = -(idx - (rows - 1) / 2) * spacingY + jitter(p.id, 'y', 0.14);
      const z = jitter(p.id, 'z', 0.22);
      pos[p.id] = [x, y, z];
      nodes[p.id] = { id: p.id, gen: g, pos: [x, y, z], cardPos: [x + 2.35, y + 0.1, z + 0.08] };
    });
    cursor += (cols - 1) * colGap + genGap;
  });
  const edges = buildEdges(people, pos, { lift: 0.35, radial: 0, zBias: 1.0, spouseLift: 0.2, spouseZBias: -1.0 }, generations);
  let bounds = boundsFor(nodes, 2.6, 2.0, 2.2);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  shiftLayout(nodes, edges, -cx, -cy, 0);
  bounds = boundsFor(nodes, 2.6, 2.0, 2.2);
  return { nodes, edges, bounds, meta: {} };
}

/* ------------------------------------------------------------------ */
/*  Screen-space ring packing (solar / galaxy / city / forest)         */
/* ------------------------------------------------------------------ */

/**
 * Ring themes are designed in a 2D "screen" space (u right, v down, in design
 * pixels) where every card occupies a 192x120 box (171x105 card + breathing
 * room). Cards are placed on concentric elliptical rings with equal arc-length
 * spacing, and each ring picks the angular phase that avoids overlaps with all
 * previously placed cards; any residue is nudged radially outward. The design
 * is then mapped to world space for a camera elevated 58 degrees, so what the
 * designer sees is what the user sees (no card pile-ups).
 */
const RING_PX = 20; // design pixels per world unit
const RING_ELEV = (58 * Math.PI) / 180;
const RING_SIN = Math.sin(RING_ELEV);
const RING_COS = Math.cos(RING_ELEV);
// Margins are generous because perspective enlarges cards near the camera by up to ~20%.
const RING_HW = 95; // half of 152px ring card + margin (design px)
const RING_HH = 61; // half of 94px ring card + margin (design px)

function ringRadii(g: number): { a: number; b: number; n: number } {
  const table = [
    { a: 318, b: 140, n: 3.0 },
    { a: 462, b: 200, n: 3.2 },
    { a: 586, b: 258, n: 3.4 },
    { a: 592, b: 264, n: 3.4 },
  ];
  if (g >= 1 && g <= table.length) return table[g - 1];
  const last = table[table.length - 1];
  return { a: Math.min(590, last.a + (g - table.length) * 6), b: Math.min(276, last.b + (g - table.length) * 3), n: 3.4 };
}

/** Superellipse point: |u/a|^n + |v/b|^n = 1 (rounded rectangle, uses screen corners). */
function superPoint(a: number, b: number, n: number, ang: number): { u: number; v: number } {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const e = 2 / n;
  return {
    u: a * Math.sign(c) * Math.pow(Math.abs(c), e),
    v: b * Math.sign(s) * Math.pow(Math.abs(s), e),
  };
}

function evenArcAngles(count: number, a: number, b: number, n: number, phase: number): number[] {
  const M = 720;
  const cum = new Float64Array(M + 1);
  let prev = superPoint(a, b, n, 0);
  let total = 0;
  for (let i = 1; i <= M; i++) {
    const pt = superPoint(a, b, n, (i / M) * Math.PI * 2);
    total += Math.hypot(pt.u - prev.u, pt.v - prev.v);
    cum[i] = total;
    prev = pt;
  }
  const out: number[] = [];
  for (let k = 0; k < count; k++) {
    const target = ((((k / count + phase) % 1) + 1) % 1) * total;
    let lo = 0;
    let hi = M;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    out.push((lo / M) * Math.PI * 2);
  }
  return out;
}

interface DesignCard {
  id: string;
  u: number;
  v: number;
  gen: number;
}

const DESIGN_U_MAX = 600;
const DESIGN_V_MAX = 272;

/**
 * Packs cards on concentric superelliptical orbits in design space:
 * 1) each generation gets equal-arc slots, trying 48 phases to avoid earlier cards;
 * 2) a box-relaxation pass separates any remaining overlaps (axis-aligned
 *    minimum translation) while softly pulling cards back to their orbit slot
 *    and clamping them to the usable screen rectangle.
 */
function packDesign(people: Person[], generations: Record<string, number>): { cards: Record<string, DesignCard>; rings: { a: number; b: number; gen: number }[] } {
  const { gens, maxGen } = orderGenerations(people, generations);
  const placed: DesignCard[] = [];
  const targets: DesignCard[] = [];
  const rings: { a: number; b: number; gen: number }[] = [];

  const roots = gens[0] ?? [];
  roots.forEach((p, i) => {
    const card = { id: p.id, u: (i - (roots.length - 1) / 2) * (2 * RING_HW + 12), v: 0, gen: 0 };
    placed.push(card);
    targets.push({ ...card });
  });

  const overlapArea = (u: number, v: number) => {
    let score = 0;
    for (const c of placed) {
      const ox = 2 * RING_HW - Math.abs(c.u - u);
      const oy = 2 * RING_HH - Math.abs(c.v - v);
      if (ox > 0 && oy > 0) score += ox * oy;
    }
    return score;
  };

  for (let g = 1; g <= maxGen; g++) {
    const list = gens[g] ?? [];
    if (!list.length) continue;
    const { a, b, n } = ringRadii(g);
    rings.push({ a, b, gen: g });
    const count = list.length;

    let bestPts: { u: number; v: number }[] = [];
    let bestScore = Infinity;
    for (let k = 0; k < 48; k++) {
      const angles = evenArcAngles(count, a, b, n, k / 48);
      const pts = angles.map((ang) => superPoint(a, b, n, ang));
      let score = 0;
      for (const pt of pts) score += overlapArea(pt.u, pt.v);
      if (score < bestScore) {
        bestScore = score;
        bestPts = pts;
        if (score === 0) break;
      }
    }

    list.forEach((p, i) => {
      const pt = bestPts[i] ?? { u: 0, v: 0 };
      const card = { id: p.id, u: pt.u, v: pt.v, gen: g };
      targets.push({ ...card });
      placed.push(card);
    });
  }

  // --- box relaxation in design space ---
  const P = placed.map((c) => ({ u: c.u, v: c.v }));
  const T = targets.map((c) => ({ u: c.u, v: c.v }));
  const N = P.length;
  const relax = (iterations: number, anchor: number) => {
    for (let it = 0; it < iterations; it++) {
      for (let i = 0; i < N; i++) {
        for (let j = i + 1; j < N; j++) {
          const du = P[j].u - P[i].u;
          const dv = P[j].v - P[i].v;
          const ox = 2 * RING_HW - Math.abs(du);
          const oy = 2 * RING_HH - Math.abs(dv);
          if (ox > 0 && oy > 0) {
            if (ox < oy) {
              const push = (ox / 2 + 0.35) * (du >= 0 ? 1 : -1);
              P[i].u -= push;
              P[j].u += push;
            } else {
              const push = (oy / 2 + 0.35) * (dv >= 0 ? 1 : -1);
              P[i].v -= push;
              P[j].v += push;
            }
          }
        }
      }
      for (let i = 0; i < N; i++) {
        P[i].u += (T[i].u - P[i].u) * anchor;
        P[i].v += (T[i].v - P[i].v) * anchor;
        if (anchor > 0) {
          P[i].u = Math.max(-DESIGN_U_MAX, Math.min(DESIGN_U_MAX, P[i].u));
          P[i].v = Math.max(-DESIGN_V_MAX, Math.min(DESIGN_V_MAX, P[i].v));
        }
      }
    }
  };
  relax(300, 0.012);
  // final pass with no anchor: pure separation guarantees the boxes clear each other
  relax(1600, 0);

  const cards: Record<string, DesignCard> = {};
  placed.forEach((c, i) => {
    cards[c.id] = { id: c.id, u: P[i].u, v: P[i].v, gen: c.gen };
  });
  return { cards, rings };
}

/** Maps a design-space card to world x/z for a node top at height nodeY. */
function designToWorld(card: DesignCard, nodeY: number, yRef: number): { x: number; z: number } {
  return {
    x: card.u / RING_PX,
    z: (card.v / RING_PX + (nodeY - yRef) * RING_COS) / RING_SIN,
  };
}

/* ------------------------------------------------------------------ */
/*  3. Solar system                                                    */
/* ------------------------------------------------------------------ */

function layoutSolar(people: Person[], generations: Record<string, number>): LayoutResult {
  const { cards } = packDesign(people, generations);
  const sunY = -2.6;
  const yRef = -0.6;
  const nodes: Record<string, NodeLayout> = {};
  const pos: Record<string, Vec3> = {};
  const nodeY: Record<string, number> = {};
  for (const p of people) {
    const c = cards[p.id];
    if (!c) continue;
    nodeY[p.id] = c.gen === 0 ? sunY + 1.05 : sunY + 0.85 + c.gen * 0.5;
  }
  // orbit ellipses follow each generation's mean height
  const orbits: { r: number; rx: number; rz: number; cz: number; y: number; gen: number }[] = [];
  const gensSeen = new Set<number>();
  for (const p of people) {
    const c = cards[p.id];
    if (!c || c.gen === 0 || gensSeen.has(c.gen)) continue;
    gensSeen.add(c.gen);
    const { a, b } = ringRadii(c.gen);
    const ys = people.filter((q) => cards[q.id]?.gen === c.gen).map((q) => nodeY[q.id]);
    const y = ys.reduce((s, v) => s + v, 0) / Math.max(1, ys.length);
    orbits.push({ r: a / RING_PX, rx: a / RING_PX, rz: b / (RING_PX * RING_SIN), cz: ((y - yRef) * RING_COS) / RING_SIN, y, gen: c.gen });
  }
  orbits.sort((x, y) => x.gen - y.gen);

  for (const p of people) {
    const c = cards[p.id];
    if (!c) continue;
    const y = nodeY[p.id];
    const { x, z } = designToWorld(c, y, yRef);
    pos[p.id] = [x, y, z];
    nodes[p.id] = { id: p.id, gen: c.gen, pos: [x, y, z], cardPos: [x, y + 1.72, z], baseAngle: Math.atan2(c.v, c.u), radius: Math.hypot(x, z) };
  }

  const edges = buildEdges(people, pos, { lift: 1.5, radial: 0.45, spouseLift: 0.9, spouseRadial: 0.2 }, generations);
  return { nodes, edges, bounds: boundsFor(nodes, 2.6, 2.0, 2.4), meta: { sunY, sunZ: 1.9, orbits } };
}

/* ------------------------------------------------------------------ */
/*  4. Galaxy                                                          */
/* ------------------------------------------------------------------ */

function layoutGalaxy(people: Person[], generations: Record<string, number>, compact = false): LayoutResult {
  // v1.11: concentric circular layers — elder at the centre, children on the next
  // ring, grandchildren on wider rings; couples are placed next to each other.
  const { gens } = orderGenerations(people, generations);
  const byId = new Map(people.map((p) => [p.id, p]));
  const coords: Record<string, Vec3> = {};
  const angleOf: Record<string, number> = {};
  const placed = new Set<string>();
  gens.forEach((list, g) => {
    const blocks: { ids: string[]; base: number }[] = [];
    const ordered = [...list].sort((x, y) => {
      const ax = (x.parents || []).map((pid) => angleOf[pid]).filter((v) => v !== undefined);
      const bx = (y.parents || []).map((pid) => angleOf[pid]).filter((v) => v !== undefined);
      const av = ax.length ? ax.reduce((s2, v) => s2 + v, 0) / ax.length : (x.order ?? 0) * 0.8;
      const bv = bx.length ? bx.reduce((s2, v) => s2 + v, 0) / bx.length : (y.order ?? 0) * 0.8;
      return av - bv || (x.order ?? 0) - (y.order ?? 0);
    });
    for (const p of ordered) {
      if (placed.has(p.id)) continue;
      const spouse = (p.spouses || []).map((sid) => byId.get(sid)).find((sp) => sp && !placed.has(sp.id) && (generations[sp.id] ?? g) === g);
      placed.add(p.id);
      if (spouse) placed.add(spouse.id);
      const parents = (p.parents || []).map((pid) => angleOf[pid]).filter((v) => v !== undefined);
      blocks.push({ ids: spouse ? [p.id, spouse.id] : [p.id], base: parents.length ? parents.reduce((s2, v) => s2 + v, 0) / parents.length : (p.order ?? 0) * 0.6 });
    }
    blocks.sort((x, y) => x.base - y.base || x.ids.length - y.ids.length);
    const seq: string[] = [];
    for (const bl of blocks) seq.push(...bl.ids);
    const n = seq.length;
    const R = g === 0 ? 0 : Math.max(compact ? 10.5 : 9.8, (n * (compact ? 9.6 : 9.0)) / (Math.PI * 2)) + (g - 1) * 6.6;
    // v1.16: every generation sits on the same flat plane as the centre star (no vertical lift)
    const lift = 0;
    seq.forEach((pid, i) => {
      if (g === 0) {
        const step = compact ? 5.6 : 6.2;
        const x = (i - (n - 1) / 2) * step;
        coords[pid] = [x, 0, 0];
        angleOf[pid] = 0;
        return;
      }
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      coords[pid] = [Math.cos(angle) * R, lift, Math.sin(angle) * R];
      angleOf[pid] = angle;
    });
  });
  const nodes: Record<string, NodeLayout> = {};
  for (const p of people) {
    const c = coords[p.id];
    if (!c) continue;
    nodes[p.id] = { id: p.id, gen: generations[p.id] ?? 0, pos: [c[0], c[1], c[2]], cardPos: [c[0], c[1] + 1.62, c[2] + 0.1], baseAngle: angleOf[p.id] ?? 0, radius: Math.hypot(c[0], c[2]) };
  }
  // edges also stay in the flat plane (no vertical arc between generations)
  const edges = buildEdges(people, coords, { lift: 0, radial: 0.4, zBias: 0.8, spouseLift: 0, spouseZBias: -0.8 }, generations);
  return { nodes, edges, bounds: boundsFor(nodes, 2.8, 2.0, 2.4), meta: { coreY: -1.4, coreZ: 0 } };
}

/* ------------------------------------------------------------------ */
/*  5. 3D timeline (swim lanes)                                        */
/* ------------------------------------------------------------------ */

function layoutTimeline(people: Person[], generations: Record<string, number>): LayoutResult {
  const { gens, maxGen } = orderGenerations(people, generations);
  // Swim-lane timeline: each generation is a lane (older at the top), and inside
  // a lane people are ordered by birth year from right (oldest) to left (newest),
  // matching the RTL reading direction. Ranks — not raw years — drive x so dense
  // decades never pile cards on top of each other.
  const slotGap = 6.4;
  const laneGap = 4.3;
  const zGap = 1.45;
  const mid = maxGen / 2;
  const nodes: Record<string, NodeLayout> = {};
  const pos: Record<string, Vec3> = {};
  const lanes: { gen: number; y: number; z: number; minYear: number | null; maxYear: number | null; count: number; rightX: number }[] = [];

  gens.forEach((list, g) => {
    const sorted = [...list].sort((a, b) => (birthYear(a) ?? 0) - (birthYear(b) ?? 0) || (a.order ?? 0) - (b.order ?? 0));
    const n = sorted.length;
    const y = (mid - g) * laneGap;
    const z = (g - mid) * zGap;
    const years = sorted.map((p) => birthYear(p)).filter((v): v is number => v !== null);
    sorted.forEach((p, rank) => {
      const x = -(rank - (n - 1) / 2) * slotGap;
      const zz = z + jitter(p.id, 'z', 0.18);
      const yy = y + jitter(p.id, 'y', 0.08);
      pos[p.id] = [x, yy, zz];
      nodes[p.id] = { id: p.id, gen: g, pos: [x, yy, zz], cardPos: [x, yy + 1.55, zz + 0.06] };
    });
    lanes.push({
      gen: g,
      y,
      z,
      minYear: years.length ? Math.min(...years) : null,
      maxYear: years.length ? Math.max(...years) : null,
      count: n,
      rightX: ((n - 1) / 2) * slotGap,
    });
  });

  const edges = buildEdges(people, pos, { lift: 1.15, radial: 0, zBias: 0.35, spouseLift: 0.65, spouseZBias: 0.15 }, generations);
  const bounds = boundsFor(nodes, 2.6, 2.0, 2.4);
  return { nodes, edges, bounds, meta: { lanes, slotGap, laneGap } };
}

/* ------------------------------------------------------------------ */
/*  6. City of generations                                             */
/* ------------------------------------------------------------------ */

function layoutCity(people: Person[], generations: Record<string, number>): LayoutResult {
  const { cards, rings } = packDesign(people, generations);
  const groundY = -3.8;
  const terraceStep = 1.65;
  const terraceY = (g: number) => groundY + 0.45 + g * terraceStep;

  const nodeY: Record<string, number> = {};
  const heights: Record<string, number> = {};
  for (const p of people) {
    const c = cards[p.id];
    if (!c) continue;
    const len = lifeLength(p);
    const h = 2.2 + ((Math.min(95, Math.max(18, len)) - 18) / 77) * 2.1 + jitter(p.id, 'h', 0.12);
    heights[p.id] = h;
    nodeY[p.id] = terraceY(c.gen) + h;
  }
  const ys = Object.values(nodeY);
  const yRef = ys.length ? ys.reduce((s, v) => s + v, 0) / ys.length : 0;

  const nodes: Record<string, NodeLayout> = {};
  const pos: Record<string, Vec3> = {};
  for (const p of people) {
    const c = cards[p.id];
    if (!c) continue;
    const y = nodeY[p.id];
    const { x, z } = designToWorld(c, y, yRef);
    pos[p.id] = [x, y, z];
    nodes[p.id] = {
      id: p.id,
      gen: c.gen,
      pos: [x, y, z],
      cardPos: [x, y + 3.5, z],
      baseAngle: Math.atan2(c.v, c.u),
      radius: Math.hypot(x, z),
      towerHeight: heights[p.id],
      towerBaseY: terraceY(c.gen),
    };
  }

  // terraces follow the mean z of each generation's towers
  const meanZ = (gen: number) => {
    const zs = people.filter((q) => cards[q.id]?.gen === gen).map((q) => pos[q.id]?.[2] ?? 0);
    return zs.length ? zs.reduce((s, v) => s + v, 0) / zs.length : 0;
  };
  const terraces = rings.map((r) => ({
    rx: (r.a + 62) / RING_PX,
    rz: (r.b + 62) / (RING_PX * RING_SIN),
    y: terraceY(r.gen),
    cz: meanZ(r.gen),
    gen: r.gen,
  }));
  const lastRing = rings[rings.length - 1] ?? ringRadii(1);
  const allZ = Object.values(pos).map((q) => q[2]);
  const plazaCz = allZ.length ? allZ.reduce((s, v) => s + v, 0) / allZ.length : 0;

  const edges = buildEdges(people, pos, { lift: 1.35, radial: 0.4, spouseLift: 0.85, spouseRadial: 0.2 }, generations);
  return {
    nodes,
    edges,
    bounds: boundsFor(nodes, 2.6, 2.0, 2.4),
    meta: {
      terraces,
      groundY,
      plazaRx: (lastRing.a + 118) / RING_PX,
      plazaRz: (lastRing.b + 118) / (RING_PX * RING_SIN),
      plazaCz,
      terrace0: { rx: 14.2, rz: 6.6, y: terraceY(0), cz: meanZ(0) },
    },
  };
}

/* ------------------------------------------------------------------ */
/*  7. Forest / garden                                                 */
/* ------------------------------------------------------------------ */

function layoutForest(people: Person[], generations: Record<string, number>): LayoutResult {
  const { cards, rings } = packDesign(people, generations);
  const nodes: Record<string, NodeLayout> = {};
  const pos: Record<string, Vec3> = {};
  const yRef = 1.0;

  for (const p of people) {
    const c = cards[p.id];
    if (!c) continue;
    const treeScale = 1.9 - c.gen * 0.1 + jitter(p.id, 's', 0.08);
    const { x, z } = designToWorld(c, yRef, yRef);
    pos[p.id] = [x, yRef, z];
    nodes[p.id] = {
      id: p.id,
      gen: c.gen,
      pos: [x, yRef, z],
      cardPos: [x, 7.3 + (treeScale - 1) * 0.4, z],
      baseAngle: Math.atan2(c.v, c.u),
      radius: Math.hypot(x, z),
      treeScale,
    };
  }

  const edges = buildEdges(people, pos, { lift: 0.7, radial: 0.3, spouseLift: 0.45, spouseRadial: 0.18 }, generations);
  const gardenRings = rings.map((r) => ({ rx: r.a / RING_PX, rz: r.b / (RING_PX * RING_SIN) }));
  const pond: [number, number, number] = [-23.5, 0.05, 16.5];
  return { nodes, edges, bounds: boundsFor(nodes, 2.6, 2.0, 2.4), meta: { pond, groundY: 0, gardenRings } };
}

function layoutCarousel(people: Person[], generations: Record<string, number>): LayoutResult {
  const { gens } = orderGenerations(people, generations);
  const order = gens.flat().map((p) => p.id);
  const n = Math.max(1, order.length);
  const radius = Math.max(8.4, (n * 4.16) / (Math.PI * 2));
  const nodes: Record<string, NodeLayout> = {};
  const pos: Record<string, Vec3> = {};
  order.forEach((id, i) => {
    const a = (i / n) * Math.PI * 2;
    const x = radius * Math.sin(a);
    const z = radius * Math.cos(a);
    pos[id] = [x, 0.15, z];
    nodes[id] = {
      id,
      gen: generations[id] ?? 0,
      pos: [x, 0.15, z],
      cardPos: [x, 1.75, z],
      baseAngle: a,
      radius,
    };
  });

  const byId = indexPeople(people);
  const edges: EdgeLayout[] = [];
  const addEdge = (aId: string, bId: string, kind: 'parent' | 'spouse') => {
    const a = pos[aId];
    const b = pos[bId];
    if (!a || !b) return;
    const mid: Vec3 = [(a[0] + b[0]) / 2, 0.15, (a[2] + b[2]) / 2];
    const control: Vec3 = [mid[0] * 0.55, 1.05 + (kind === 'spouse' ? 0.35 : 0), mid[2] * 0.55];
    edges.push({
      id: kind === 'parent' ? `${aId}->${bId}` : `s:${[aId, bId].sort().join('|')}`,
      from: aId,
      to: bId,
      kind,
      gen: generations[bId] ?? 0,
      points: quadratic(a, b, control, 22),
    });
  };
  for (const p of people) {
    for (const pid of p.parents) if (byId.has(pid) && pid !== p.id) addEdge(pid, p.id, 'parent');
  }
  const seen = new Set<string>();
  for (const p of people) {
    for (const sid of p.spouses) {
      if (!byId.has(sid) || sid === p.id) continue;
      const key = [p.id, sid].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      addEdge(p.id, sid, 'spouse');
    }
  }

  const bounds: Bounds = { minX: -radius - 3, maxX: radius + 3, minY: -3, maxY: 6, minZ: -radius - 2, maxZ: radius + 2 };
  return { nodes, edges, bounds, meta: { carousel: { radius, count: n, order } } };
}

/* ------------------------------------------------------------------ */
/*  Public API                                                         */
/* ------------------------------------------------------------------ */

export interface LayoutOptions {
  compact?: boolean;
  aspect?: number;
}

export function computeLayout(people: Person[], generations: Record<string, number>, theme: ThemeId, options: LayoutOptions = {}): LayoutResult {
  const { compact = false, aspect = 1.6 } = options;
  switch (theme) {
    case 'tree-horizontal':
      return layoutHorizontal(people, generations, compact);
    case 'solar':
      return layoutSolar(people, generations);
    case 'galaxy':
      return layoutGalaxy(people, generations, compact);
    case 'timeline':
      return layoutTimeline(people, generations);
    case 'city':
      return layoutCity(people, generations);
    case 'forest':
      return layoutForest(people, generations);
    case 'carousel':
      return layoutCarousel(people, generations);
    case 'tree-vertical':
    default:
      return layoutVertical(people, generations, aspect);
  }
}
