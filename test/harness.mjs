// Test muhiti: D1 o'rniga node:sqlite, Telegram API o'rniga soxta fetch.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...a) {
    for (const v of a) if (v === undefined) throw new Error(`D1_TYPE_ERROR: undefined bound in ${this.sql}`);
    this.args = a.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v));
    return this;
  }
  async first(col) {
    const r = this.db.prepare(this.sql).get(...this.args);
    if (!r) return null;
    return col ? r[col] : { ...r };
  }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args).map((r) => ({ ...r })) }; }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function makeDB() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(join(root, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(join(root, 'migrations', f), 'utf8'));
  return { raw: db, prepare: (sql) => new Stmt(db, sql) };
}

export function makeEnv(now) {
  const calls = [];
  let mid = 1000;
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').pop();
    let body;
    if (init.body instanceof FormData) {
      body = Object.fromEntries([...init.body.entries()].filter(([k]) => k !== 'document'));
      const doc = init.body.get('document');
      body.document = new Uint8Array(await doc.arrayBuffer());
      body.filename = doc.name;
    } else body = JSON.parse(init.body);
    calls.push({ method, ...body });
    return new Response(JSON.stringify({ ok: true, result: { message_id: ++mid } }), { headers: { 'content-type': 'application/json' } });
  };
  const env = { DB: makeDB(), BOT_TOKEN: 'TEST', TG_API: 'https://tg.test', WEBHOOK_SECRET: 's3cret', BOT_USERNAME: 'pdp_test_bot', APP_URL: 'https://bot.test', FAKE_NOW: now };
  return { env, calls };
}

let uid = 1;
export function update(extra) { return { update_id: uid++, ...extra }; }

/** Toshkent vaqtini UTC ISO ga: '2026-12-17 07:55' → '2026-12-17T02:55:00Z' */
export function tash(s) {
  const [d, t] = s.split(' ');
  const ms = Date.parse(`${d}T${t}:00Z`) - 5 * 3600_000;
  return new Date(ms).toISOString();
}
