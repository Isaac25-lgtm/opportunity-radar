/**
 * D1 and KV stand-ins backed by Node's built-in SQLite, in memory. The integration tests run the real Worker
 * routes and the real migrations against this, without starting a local Cloudflare runtime (which needs far
 * more memory). Behaviour that matters is kept: positional and numbered parameters, transactions in batch(),
 * foreign keys, and change counts.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Row = Record<string, unknown>;

class Statement {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private args: unknown[] = [],
  ) {}
  bind(...args: unknown[]) {
    if (args.some((a) => a === undefined)) throw new Error(`D1_TYPE_ERROR: undefined bound in: ${this.sql}`);
    return new Statement(this.db, this.sql, args);
  }
  exec() {
    const values = this.args.map((a) => (typeof a === 'boolean' ? Number(a) : a)) as SQLInputValue[];
    const st = this.db.prepare(this.sql);
    // Node treats "?1" as a named parameter, so numbered statements are bound by name.
    const params: any[] = /\?\d/.test(this.sql)
      ? [
          Object.fromEntries(
            values.map((v, i) => [`?${i + 1}`, v]).filter(([k]) => this.sql.includes(k as string)),
          ),
        ]
      : values;
    if (st.columns().length) {
      const results = st.all(...params).map((r) => ({ ...(r as Row) }));
      const changes = /^\s*(insert|update|delete)/i.test(this.sql) ? results.length : 0;
      return { results, success: true, meta: { changes } };
    }
    const r = st.run(...params);
    return { results: [] as Row[], success: true, meta: { changes: Number(r.changes) } };
  }
  async all() {
    return this.exec();
  }
  async run() {
    return this.exec();
  }
  async first(col?: string) {
    const row = this.exec().results[0] ?? null;
    return col && row ? row[col] : row;
  }
}

export function memoryEnv() {
  const db = new DatabaseSync(':memory:');
  const DB = {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(list: Statement[]) {
      db.exec('BEGIN');
      try {
        const out = list.map((s) => s.exec());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const kv = new Map<string, unknown>();
  const DOCS = {
    async put(k: string, v: unknown) {
      kv.set(k, v);
    },
    async get(k: string) {
      return kv.get(k) ?? null;
    },
    async delete(k: string) {
      kv.delete(k);
    },
  };
  return { env: { DB, DOCS } as any, dispose: async () => db.close() };
}
