// v1.2 kinship utilities: unique codes, relation paths and person-level stats.
import crypto from 'node:crypto';
import { all, get } from './db.mjs';

export const memberCode = (clanId, memberId) =>
  `BP-${clanId}-${memberId}-${crypto.createHash('sha256').update(`nasab:${memberId}`).digest('hex').slice(0, 4).toUpperCase()}`;

export function nameOf(id) {
  const m = get('SELECT first_name, last_name FROM members WHERE id = ?', id);
  return m ? `${m.first_name} ${m.last_name}` : String(id);
}

function faNum(n) {
  return String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function kinshipGraph() {
  const edges = new Map();
  const add = (a, b, step) => {
    if (!edges.has(a)) edges.set(a, []);
    edges.get(a).push({ to: b, step });
  };
  for (const r of all('SELECT from_member, to_member, type FROM relations')) {
    if (r.type === 'parent') {
      add(r.from_member, r.to_member, 'down');
      add(r.to_member, r.from_member, 'up');
    } else {
      add(r.from_member, r.to_member, 'spouse');
      add(r.to_member, r.from_member, 'spouse');
    }
  }
  return edges;
}

function genderOf(id) {
  return get('SELECT gender FROM members WHERE id = ?', id)?.gender || 'male';
}

export function relationBetween(fromId, toId) {
  if (fromId === toId) return { label: 'خودش', distance: 0, path: [fromId], path_names: [nameOf(fromId)] };
  const graph = kinshipGraph();
  const queue = [{ id: fromId, path: [fromId], steps: [] }];
  const seen = new Set([fromId]);
  let fallback = null;
  while (queue.length) {
    const cur = queue.shift();
    if (cur.id === toId) {
      const g = genderOf(toId);
      const st = cur.steps;
      const n = st.length;
      let label = `خویشاوند (فاصله ${faNum(n)})`;
      if (n === 1) {
        if (st[0] === 'down') label = g === 'female' ? 'دختر' : 'پسر';
        else if (st[0] === 'up') label = g === 'female' ? 'مادر' : 'پدر';
        else label = 'همسر';
      } else if (n === 2) {
        const key = st.join('');
        if (key === 'upup') label = g === 'female' ? 'مادربزرگ' : 'پدربزرگ';
        else if (key === 'downdown') label = g === 'female' ? 'نوه‌دختر' : 'نوه‌پسر';
        else if (key === 'updown') label = g === 'female' ? 'خواهر' : 'برادر';
        else if (key === 'downup') label = 'پیوند خانوادگی نزدیک';
        else if (key === 'upspouse') label = g === 'female' ? 'مادرهمسر' : 'پدرهمسر';
        else if (key === 'spouseup') label = g === 'female' ? 'مادر همسر' : 'پدر همسر';
        else label = 'خویشاوند نزدیک';
      } else if (st.every((x) => x === 'up')) {
        // ancestors: 3rd = جد/جده, then جد اعلی / نیای nسل
        if (n === 3) label = g === 'female' ? 'جده (مادرِ پدربزرگ/مادربزرگ)' : 'جد (پدرِ پدربزرگ/مادربزرگ)';
        else label = `${g === 'female' ? 'جده' : 'جد'} اعلی — نسل ${faNum(n)} به عقب`;
      } else if (st.every((x) => x === 'down')) {
        // descendants: نوه، نتیجه، نویره، نبیره ... up to 50 generations
        const names = ['', '', 'نوه', 'نتیجه', 'نویره', 'نبیره', 'ندیده', 'نتیجهٔ دور'];
        if (n <= 6) label = `${names[n]}${g === 'female' ? '‌دختر' : '‌پسر'}`;
        else label = `نوهٔ نسل ${faNum(n)} (نسل ${faNum(n)} به جلو)`;
      } else if (st.every((x) => x === 'up' || x === 'spouse') || st.every((x) => x === 'down' || x === 'spouse')) {
        label = `خویشاوند سببی (فاصله ${faNum(n)})`;
      }
      return { label, distance: n, path: cur.path, path_names: cur.path.map(nameOf) };
    }
    for (const e of graph.get(cur.id) || []) {
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      queue.push({ id: e.to, path: [...cur.path, e.to], steps: [...cur.steps, e.step] });
    }
  }
  return fallback || { label: 'بدون نسبت ثبت‌شده', distance: null, path: [], path_names: [] };
}

export function memberStats(id) {
  const graph = kinshipGraph();
  const seen = new Set([id]);
  let frontier = [id];
  for (let depth = 0; depth < 4; depth++) {
    const next = [];
    for (const cur of frontier) {
      for (const e of graph.get(cur) || []) {
        if (!seen.has(e.to)) {
          seen.add(e.to);
          next.push(e.to);
        }
      }
    }
    frontier = next;
  }
  const clanId = get('SELECT clan_id FROM members WHERE id = ?', id)?.clan_id;
  const linked = all('SELECT clan_a, clan_b FROM tribe_links WHERE clan_a = ? OR clan_b = ?', clanId, clanId).map((r) =>
    r.clan_a === clanId ? r.clan_b : r.clan_a,
  );
  const totalClans = get('SELECT COUNT(*) AS c FROM clans').c;
  const relatedClans = new Set([clanId, ...linked]);
  const roots = [];
  const walk = (mid, guard) => {
    if (guard > 60) return;
    const parents = all("SELECT from_member FROM relations WHERE to_member = ? AND type = 'parent'", mid);
    if (!parents.length) {
      roots.push(nameOf(mid));
      return;
    }
    for (const p of parents) walk(p.from_member, guard + 1);
  };
  walk(id, 0);
  return {
    relatives_count: seen.size - 1,
    related_clans: relatedClans.size,
    connection_percent: Math.round((relatedClans.size / Math.max(1, totalClans)) * 1000) / 10,
    roots: [...new Set(roots)],
    clan_id: clanId,
  };
}
