// Local dev/test server: serves the site and a small in-memory imitation of the
// Firestore REST API under /__mock/ (the app uses it automatically on localhost).
// Run: node tests/server.mjs [port]   then open http://localhost:8080
import http from 'node:http';
import { configForTests } from './rules-codes.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

let docs = new Map();
let accounts = 0; // fake sign-ins handed out
let fakeVersion = null; // tests: pretend a newer release is live
// Fake GREEN-API (WhatsApp) for testing the posting job.
let sent = [];
let failSends = 0;
let lastDispatch = null; // tests: when the Google clock last started a run
let waState = 'authorized'; // "days/2026-11-05" -> { fields, createTime, updateTime }
export const stats = { writes: 0, reads: 0 };

const err = (res, code, status, message) => send(res, code, { error: { code, status, message } });
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// Set or delete a dotted path inside Firestore-encoded fields.
function applyPath(target, source, parts) {
  const [head, ...rest] = parts;
  if (!rest.length) {
    if (source && head in source) target[head] = structuredClone(source[head]);
    else delete target[head];
    return;
  }
  const srcChild = source?.[head]?.mapValue?.fields;
  if (!target[head]?.mapValue) target[head] = { mapValue: { fields: {} } };
  target[head].mapValue.fields ??= {};
  applyPath(target[head].mapValue.fields, srcChild, rest);
}

// documents:commit, as the app uses it: one update, optionally with server-time fields.
function handleCommit(req, res, body) {
  const now = new Date().toISOString();
  for (const w of JSON.parse(body || '{}').writes ?? []) {
    stats.writes++;
    const p = w.update.name.split('/documents/')[1];
    const cur = docs.get(p);
    if (w.currentDocument?.exists === false && cur) return err(res, 409, 'ALREADY_EXISTS', 'Document already exists');
    if (w.currentDocument?.exists === true && !cur) return err(res, 404, 'NOT_FOUND', 'No document to update');
    const mask = w.updateMask?.fieldPaths ?? [];
    let fields = mask.length ? structuredClone(cur?.fields ?? {}) : (w.update.fields ?? {});
    for (const fp of mask) applyPath(fields, w.update.fields ?? {}, fp.split('.'));
    const nest = ([head, ...rest], leaf) => ({ [head]: rest.length ? { mapValue: { fields: nest(rest, leaf) } } : leaf });
    for (const t of w.updateTransforms ?? []) {
      const parts = t.fieldPath.split('.');
      applyPath(fields, nest(parts, { timestampValue: now }), parts);
    }
    docs.set(p, { fields, createTime: cur?.createTime ?? now, updateTime: now });
  }
  return send(res, 200, { writeResults: [], commitTime: now });
}

function handleMock(req, res, url, body) {
  if (req.method === 'POST' && url.pathname.endsWith('/documents:commit')) return handleCommit(req, res, body);
  const m = url.pathname.match(/^\/__mock\/v1\/projects\/[^/]+\/databases\/\(default\)\/documents\/(.+)$/);
  if (!m) return err(res, 404, 'NOT_FOUND', 'bad path');
  const p = decodeURIComponent(m[1]);
  const segs = p.split('/');
  const name = `projects/x/databases/(default)/documents/${p}`;

  if (req.method === 'GET' && segs.length % 2 === 1) {
    const prefix = `${p}/`;
    const list = [...docs.entries()]
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, d]) => ({ name: `projects/x/databases/(default)/documents/${k}`, ...d }));
    stats.reads += Math.max(1, list.length); // like Firestore: a list is billed per document returned
    return send(res, 200, list.length ? { documents: list } : {});
  }
  if (req.method === 'GET') {
    stats.reads++;
    const d = docs.get(p);
    return d ? send(res, 200, { name, ...d }) : err(res, 404, 'NOT_FOUND', 'No document');
  }
  if (req.method === 'PATCH') {
    stats.writes++;
    const exists = url.searchParams.get('currentDocument.exists');
    const mask = url.searchParams.getAll('updateMask.fieldPaths');
    const cur = docs.get(p);
    if (exists === 'false' && cur) return err(res, 409, 'ALREADY_EXISTS', 'Document already exists');
    if (exists === 'true' && !cur) return err(res, 404, 'NOT_FOUND', 'No document to update');
    const incoming = JSON.parse(body || '{}').fields ?? {};
    const now = new Date().toISOString();
    let fields;
    if (mask.length) {
      fields = structuredClone(cur?.fields ?? {});
      for (const fp of mask) applyPath(fields, incoming, fp.split('.'));
    } else {
      fields = incoming;
    }
    const d = { fields, createTime: cur?.createTime ?? now, updateTime: now };
    docs.set(p, d);
    return send(res, 200, { name, ...d });
  }
  if (req.method === 'DELETE') {
    stats.writes++;
    docs.delete(p);
    return send(res, 200, {});
  }
  return err(res, 405, 'METHOD', 'nope');
}

// With FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 set, requests go to Google's
// Firestore emulator instead (which also enforces firestore.rules).
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
async function proxy(req, res, url, body) {
  if (url.pathname === '/__mock/stats') return send(res, 200, { reads: 'n/a', writes: 'n/a' });
  if (url.pathname === '/__mock/dump') {
    // Read every collection the app uses, as the owner (bypasses rules).
    const out = {};
    const base = `http://${EMULATOR}/v1/projects/dailyscatter-f0771/databases/(default)/documents`;
    for (const c of ['days', 'players', 'pt_days', 'pt_players', 'pt_meta']) {
      const r = await (await fetch(`${base}/${c}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } })).json();
      for (const d of r.documents ?? []) out[d.name.split('/documents/')[1]] = { fields: d.fields };
    }
    return send(res, 200, out);
  }
  const r = await fetch(`http://${EMULATOR}${url.pathname.replace('/__mock', '')}${url.search}`, {
    method: req.method, body: body || undefined,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}) },
  });
  res.writeHead(r.status, { 'Content-Type': 'application/json' });
  res.end(await r.text());
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let body = '';
    for await (const chunk of req) body += chunk;
    if (url.pathname === '/__mock/reset') { docs = new Map(); sent = []; failSends = 0; waState = 'authorized'; stats.writes = stats.reads = 0; return send(res, 200, {}); }
    // With FIREBASE_AUTH_EMULATOR_HOST set (and FIRESTORE_EMULATOR_HOST), sign-in goes to Google's
    // Auth emulator, so the Firestore emulator checks real tokens against firestore.rules.
    const AUTH_EMU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (AUTH_EMU && url.pathname.startsWith('/__mock/auth/')) {
      const target = url.pathname.endsWith('/token')
        ? `http://${AUTH_EMU}/securetoken.googleapis.com/v1/token${url.search}`
        : `http://${AUTH_EMU}/identitytoolkit.googleapis.com/v1/accounts:${url.pathname.split(/accounts:|\//).pop()}${url.search}`;
      const r = await fetch(target, { method: 'POST', body, headers: { 'Content-Type': req.headers['content-type'] || 'application/json' } });
      res.writeHead(r.status, { 'Content-Type': 'application/json' });
      return res.end(await r.text());
    }
    // Fake Firebase sign-in (js/auth.js): every new phone gets a new anonymous account.
    if (url.pathname === '/__mock/auth/accounts:delete') return send(res, 200, {});
    if (url.pathname === '/__mock/auth/signUp' || url.pathname === '/__mock/auth/accounts:signUp') {
      const uid = `u${++accounts}`;
      return send(res, 200, { localId: uid, idToken: `mock.${uid}`, refreshToken: `refresh.${uid}`, expiresIn: '3600' });
    }
    if (url.pathname === '/__mock/auth/token') {
      const uid = new URLSearchParams(body).get('refresh_token')?.replace(/^refresh\./, '') ?? '';
      return send(res, 200, { user_id: uid, id_token: `mock.${uid}`, refresh_token: `refresh.${uid}`, expires_in: '3600' });
    }
    if (url.pathname === '/__mock/sent') return send(res, 200, sent);
    if (url.pathname === '/__mock/fail-send') { failSends = Number(url.searchParams.get('n') || 0); return send(res, 200, {}); }
    if (url.pathname === '/__mock/wa-state') { waState = url.searchParams.get('s') || 'authorized'; return send(res, 200, {}); }
    if (url.pathname === '/__mock/last-dispatch') { lastDispatch = url.searchParams.get('at'); return send(res, 200, {}); }
    if (url.pathname.startsWith('/github/')) {
      if (/\/actions\/workflows\/post-results\.yml\/runs$/.test(url.pathname)) {
        if (req.headers.authorization !== 'Bearer gh-token') return send(res, 401, {});
        if (lastDispatch === 'glitch') return send(res, 502, {});
        return send(res, 200, { workflow_runs: lastDispatch ? [{ created_at: lastDispatch }] : [] });
      }
      return send(res, 404, {});
    }
    if (url.pathname.startsWith('/green/')) {
      if (/\/sendMessage\//.test(url.pathname)) {
        if (failSends > 0) { failSends--; return send(res, 500, { message: 'pretend WhatsApp is down' }); }
        const { chatId, message } = JSON.parse(body || '{}');
        sent.push({ chatId, message });
        return send(res, 200, { idMessage: `MSG${sent.length}` });
      }
      if (/\/getStateInstance\//.test(url.pathname)) return waState === 'glitch' ? send(res, 404, {}) : send(res, 200, { stateInstance: waState });
      if (/\/getChats\//.test(url.pathname)) return send(res, 200, [{ id: '120363000000000000@g.us', name: 'Petersel Family' }, { id: '15555550123@c.us', name: 'Someone' }]);
      return send(res, 404, {});
    }
    if (url.pathname === '/__mock/fake-version') { fakeVersion = url.searchParams.get('v'); return send(res, 200, {}); }
    if (EMULATOR && url.pathname.startsWith('/__mock/')) return proxy(req, res, url, body);
    if (url.pathname === '/__mock/dump') return send(res, 200, Object.fromEntries(docs));
    if (url.pathname === '/__mock/stats') return send(res, 200, stats);
    if (url.pathname.startsWith('/__mock/')) return handleMock(req, res, url, body);
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    try {
      let data = await fs.readFile(file);
      if (fakeVersion && file.endsWith('.html')) data = data.toString().replace(/\?v=[\w-]+/g, `?v=${fakeVersion}`);
      if (file.endsWith(path.join('js', 'config.js'))) data = configForTests(data.toString());
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +(process.argv[2] ?? 8080);
  createServer().listen(port, () => console.log(`Daily Scatter dev server on http://localhost:${port}`));
}
