// Local smoke-test harness: runs the real Worker fetch handler on Node 24
// with a node:sqlite-backed D1 shim and the real static assets from /www.
// This is ONLY for tests; production uses Cloudflare D1 + Workers Assets.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker from '../worker/index.js';
import { hashPassword } from '../worker/lib.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WWW = path.join(ROOT, 'www');
const TMP = path.join(ROOT, 'tests', '.tmp');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function normalizeParam(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function makeStatement(db, sql, params = []) {
  return {
    sql,
    params,
    bind(...next) {
      return makeStatement(db, sql, next.map(normalizeParam));
    },
    async first(column) {
      const row = db.prepare(sql).get(...params) ?? null;
      if (row && column !== undefined) return row[column] ?? null;
      return row;
    },
    async all() {
      return { results: db.prepare(sql).all(...params), success: true, meta: {} };
    },
    async run() {
      const r = db.prepare(sql).run(...params);
      return {
        success: true,
        results: [],
        meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) },
      };
    },
  };
}

export function openTestDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.rmSync(file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  const sql = fs.readFileSync(path.join(ROOT, 'migrations', '0001_init.sql'), 'utf8');
  db.exec(sql);
  return db;
}

export function makeEnv(db) {
  const D1 = {
    prepare(sql) {
      return makeStatement(db, sql);
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const st of statements) out.push(await st.run());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
  const ASSETS = {
    async fetch(request) {
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      let file = path.resolve(WWW, `.${rel}`);
      if (!file.startsWith(WWW)) return new Response('Forbidden', { status: 403 });
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        // SPA fallback only for routes without an extension.
        if (path.extname(rel)) return new Response('Not Found', { status: 404 });
        file = path.join(WWW, 'index.html');
      }
      return new Response(fs.readFileSync(file), {
        status: 200,
        headers: {
          'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        },
      });
    },
  };
  return { DB: D1, ASSETS, RATE_SALT: 'local-test-only' };
}

export async function seedAdmin(db, username = 'admin', password = 'AdminPass123', nickname = '测试管理员') {
  const now = Date.now();
  const hash = await hashPassword(password);
  const result = db
    .prepare(
      `INSERT INTO users (username, nickname, password_hash, role, status, created_at, updated_at, password_changed_at)
       VALUES (?, ?, ?, 'admin', 'active', ?, ?, ?)`,
    )
    .run(username, nickname, hash, now, now, now);
  const id = Number(result.lastInsertRowid);
  db.prepare('INSERT INTO settings (user_id, updated_at) VALUES (?, ?)').run(id, now);
  return id;
}

export async function createTestServer({ dbFile, host = '127.0.0.1', port = 0 } = {}) {
  const file = dbFile || path.join(TMP, 'test.sqlite');
  const db = openTestDb(file);
  const env = makeEnv(db);
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const request = new Request(`http://${host}:${server.address().port}${req.url}`, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
      });
      const response = await worker.fetch(request, env);
      res.statusCode = response.status;
      for (const [key, value] of response.headers) {
        if (key.toLowerCase() === 'set-cookie') continue;
        res.setHeader(key, value);
      }
      const cookies = response.headers.getSetCookie?.() || [];
      if (cookies.length) res.setHeader('Set-Cookie', cookies);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.statusCode = 500;
      res.end('local harness error');
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return {
    db,
    env,
    server,
    url: `http://${host}:${server.address().port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8799);
  const app = await createTestServer({ port });
  await seedAdmin(app.db);
  console.log(`Diamond Tracker test server: ${app.url} (admin / AdminPass123)`);
}
