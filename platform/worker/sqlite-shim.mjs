// Synchronous DatabaseSync-compatible shim backed by Durable Object SQLite storage.
// Installed in globalThis.__NASAB_SQLITE_SHIM__ by platform/worker/worker.mjs before
// platform/server/db.mjs is imported, so the whole existing server (get/all/run/tx) runs
// unchanged inside a Durable Object.
export function makeSqliteShim(storage) {
  const sql = storage.sql;
  const clean = (params) => params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : p));

  // Durable Object SQLite allows at most 100 bound parameters per statement, while several
  // aggregate queries here use `IN (?,?,… )` over all 123 clans. For larger parameter lists
  // we inline properly escaped SQL literals (strings: quote doubling; numbers: validated).
  const lit = (p) => {
    if (p === null || p === undefined) return 'NULL';
    if (typeof p === 'number') return Number.isFinite(p) ? String(p) : 'NULL';
    if (typeof p === 'boolean') return p ? '1' : '0';
    if (p instanceof Uint8Array) return `X'${Buffer.from(p).toString('hex')}'`;
    return `'${String(p).replace(/'/g, "''")}'`;
  };
  const inline = (query, params) => {
    let out = '';
    let i = 0;
    let pi = 0;
    let inS = false;
    let inD = false;
    while (i < query.length) {
      const ch = query[i];
      if (inS) {
        out += ch;
        if (ch === "'") {
          if (query[i + 1] === "'") { out += "'"; i += 2; continue; }
          inS = false;
        }
        i += 1;
        continue;
      }
      if (inD) {
        out += ch;
        if (ch === '"') inD = false;
        i += 1;
        continue;
      }
      if (ch === "'") { inS = true; out += ch; i += 1; continue; }
      if (ch === '"') { inD = true; out += ch; i += 1; continue; }
      if (ch === '?' && pi < params.length) {
        out += lit(params[pi++]);
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  };
  const exec = (query, params) => {
    const ps = clean(params);
    if (ps.length <= 90) return sql.exec(query, ...ps);
    return sql.exec(inline(query, ps));
  };

  class ShimStatement {
    constructor(query) {
      this.query = query;
    }
    all(...params) {
      return exec(this.query, params).toArray();
    }
    get(...params) {
      const rows = exec(this.query, params).toArray();
      return rows.length ? rows[0] : undefined;
    }
    run(...params) {
      exec(this.query, params);
      const info = sql.exec('SELECT changes() AS c, last_insert_rowid() AS id').one();
      return { changes: Number(info.c), lastInsertRowid: Number(info.id) };
    }
  }

  class DatabaseSyncShim {
    prepare(query) {
      return new ShimStatement(query);
    }
    exec(query) {
      const q = String(query || '').trim();
      if (!q) return;
      // raw transaction statements are forbidden in Durable Objects — tx() uses transactionSync
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(q)) return;
      // node:sqlite-only pragmas are not applicable to DO storage
      if (/^PRAGMA\s+(journal_mode|synchronous|busy_timeout)\b/i.test(q)) return;
      sql.exec(q);
    }
    transactionSync(fn) {
      return storage.transactionSync(() => fn());
    }
    close() {}
  }

  return DatabaseSyncShim;
}
