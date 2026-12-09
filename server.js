'use strict';
// Servidor da Triagem (sem dependências externas): API JSON + arquivos estáticos.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { db, now, hashPassword, verifyPassword, getSetting, setSetting, addLog, seedIfEmpty } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const SESSION_MS = 7 * 24 * 3600 * 1000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const CODES = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'codes.json'), 'utf8'));
const CODE_IDS = new Set(CODES.map(c => c.id));
const DECS = new Set(['I', 'E', 'M']);

/* ---------- utilidades ---------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function send(req, res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  let data = isBuf ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { 'Content-Type': isBuf || typeof body === 'string' ? (headers['Content-Type'] || 'text/plain; charset=utf-8') : 'application/json; charset=utf-8', ...headers };
  if (data.length > 1400 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { data = zlib.gzipSync(data); h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding'; }
  res.writeHead(status, { 'Cache-Control': 'no-store', ...h, 'Content-Length': data.length });
  res.end(data);
}

const SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://www.unicamp.br; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function clientIp(req) {
  if (TRUST_PROXY) {
    const h = req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (h) return h;
  }
  return req.socket.remoteAddress || '?';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > 64 * 1024) { reject(new HttpError(413, 'Corpo grande demais')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!n) return resolve({});
      try { const j = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(j && typeof j === 'object' ? j : {}); }
      catch { reject(bad('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

function parseCookies(h) {
  const o = {};
  for (const p of (h || '').split(';')) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }
  return o;
}

const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/* ---------- limite de tentativas de login ---------- */
const attempts = new Map();
function tooMany(key) {
  const a = (attempts.get(key) || []).filter(t => Date.now() - t < 15 * 60 * 1000);
  attempts.set(key, a);
  return a.length >= 8;
}
function noteFail(key) { const a = attempts.get(key) || []; a.push(Date.now()); attempts.set(key, a); }
setInterval(() => { for (const [k, a] of attempts) if (!a.some(t => Date.now() - t < 15 * 60 * 1000)) attempts.delete(k); }, 10 * 60 * 1000).unref();

/* ---------- sessões ---------- */
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token), userId, Date.now() + SESSION_MS);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${COOKIE_SECURE ? '; Secure' : ''}`);
}
function clearCookie(res) { res.setHeader('Set-Cookie', `sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${COOKIE_SECURE ? '; Secure' : ''}`); }

function authUser(req) {
  const tok = parseCookies(req.headers.cookie).sid;
  if (!tok) return null;
  const th = sha(tok);
  const s = db.prepare('SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(th);
  if (!s) return null;
  if (s.expires_at < Date.now() || !s.active) { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(th); return null; }
  if (s.expires_at - Date.now() < SESSION_MS / 2) db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now() + SESSION_MS, th);
  const { pass_hash, expires_at, ...u } = s;
  return u;
}

const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, tiebreaker: !!u.tiebreaker });
const isPublished = () => getSetting('published', '0') === '1';
const seesAll = (u) => u.role === 'admin' || isPublished();

/* ---------- regras de negócio ---------- */
function activeUsers() { return db.prepare('SELECT id,username,name,role,tiebreaker,active FROM users WHERE active=1 ORDER BY id').all(); }

function computeStatus(decs, primaries, tiebreakers) {
  const got = primaries.map(id => decs[id]).filter(Boolean);
  if (!got.length) return { status: 'pendente', conflict: false };
  if (got.length < primaries.length) return { status: 'aguardando_revisor', conflict: false };
  const set = new Set(got);
  if (set.size === 1) {
    const d = got[0];
    return { status: d === 'I' ? 'incluido_consenso' : d === 'E' ? 'excluido_consenso' : 'duvida_consenso', conflict: false };
  }
  const t = tiebreakers.map(id => decs[id]).find(Boolean);
  if (!t) return { status: 'aguardando_desempate', conflict: true };
  return { status: t === 'I' ? 'incluido_desempate' : t === 'E' ? 'excluido_desempate' : 'talvez_desempate', conflict: true };
}

function targetFor(user, asParam) {
  const id = asParam == null || asParam === '' ? user.id : Number(asParam);
  if (id === user.id) return user;
  if (user.role !== 'admin') throw new HttpError(403, 'Apenas o administrador pode agir em nome de outro usuário.');
  const t = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(id);
  if (!t) throw new HttpError(404, 'Usuário não encontrado.');
  return t;
}

function buildArticles(viewer, target, all) {
  const users = activeUsers();
  const primaries = users.filter(u => !u.tiebreaker).map(u => u.id);
  const tbs = users.filter(u => u.tiebreaker).map(u => u.id);
  const names = Object.fromEntries(db.prepare('SELECT id,name FROM users').all().map(u => [u.id, u.name]));
  const arts = db.prepare('SELECT id,art_code AS art,title,year,journal,doi,source,url,scholar FROM articles ORDER BY id').all();
  const decRows = db.prepare('SELECT article_id,user_id,dec,codes,updated_at FROM decisions').all();
  const byArt = new Map();
  for (const r of decRows) { if (!byArt.has(r.article_id)) byArt.set(r.article_id, {}); byArt.get(r.article_id)[r.user_id] = r; }
  const comRows = db.prepare('SELECT id,article_id,user_id,text,created_at,edited_at FROM comments ORDER BY id').all();
  const comByArt = new Map();
  for (const c of comRows) {
    if (!all && c.user_id !== target.id) continue;
    if (!comByArt.has(c.article_id)) comByArt.set(c.article_id, []);
    comByArt.get(c.article_id).push({ id: c.id, user_id: c.user_id, user: names[c.user_id], text: c.text, created_at: c.created_at, edited_at: c.edited_at });
  }
  const canQueue = viewer.tiebreaker || viewer.role === 'admin' || target.tiebreaker;
  return arts.map(a => {
    const m = byArt.get(a.id) || {};
    const simple = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.dec]));
    const st = computeStatus(simple, primaries, tbs);
    const mine = m[target.id] ? { dec: m[target.id].dec, codes: JSON.parse(m[target.id].codes), updated_at: m[target.id].updated_at } : null;
    const o = { ...a, mine, comments: comByArt.get(a.id) || [] };
    if (canQueue && st.conflict) o.queue = true;
    if (all) {
      o.status = st.status;
      o.others = Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== target.id).map(([k, v]) => [k, { dec: v.dec, codes: JSON.parse(v.codes) }]));
    }
    return o;
  });
}

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const csv = (rows) => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/* ---------- rotas ---------- */
const routes = [];
const route = (method, pattern, opts, fn) => routes.push({ method, re: new RegExp('^' + pattern + '$'), opts, fn });
// opts: {auth: bool, admin: bool}

route('GET', '/api/health', { auth: false }, () => ({ ok: true }));

route('POST', '/api/login', { auth: false }, async (c) => {
  const username = String(c.body.username || '').trim().slice(0, 64);
  const password = String(c.body.password || '').slice(0, 200);
  if (!username || !password) throw bad('Informe usuário e senha.');
  const k1 = c.ip + '|' + username.toLowerCase(), k2 = c.ip;
  if (tooMany(k1) || tooMany(k2 + '#ip')) throw new HttpError(429, 'Muitas tentativas. Aguarde 15 minutos.');
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  const ok = u && u.active && await verifyPassword(password, u.pass_hash);
  if (!ok) {
    noteFail(k1); noteFail(k2 + '#ip');
    addLog({ action: 'login_falhou', detail: { usuario: username, ip: c.ip } });
    throw new HttpError(401, 'Usuário ou senha incorretos.');
  }
  createSession(c.res, u.id);
  addLog({ actor: u.id, action: 'login', detail: { ip: c.ip } });
  return { user: publicUser(u) };
});

route('POST', '/api/logout', { auth: true }, (c) => {
  const tok = parseCookies(c.req.headers.cookie).sid;
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(tok));
  clearCookie(c.res);
  return { ok: true };
});

route('GET', '/api/bootstrap', { auth: true }, (c) => {
  const users = db.prepare('SELECT id,name,role,tiebreaker,active FROM users ORDER BY id').all().map(u => ({ ...u, tiebreaker: !!u.tiebreaker, active: !!u.active }));
  return { user: publicUser(c.user), published: isPublished(), seesAll: seesAll(c.user), codes: CODES, users };
});

route('POST', '/api/me/password', { auth: true }, async (c) => {
  const cur = String(c.body.current || ''), nw = String(c.body.new || '');
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(c.user.id);
  if (!(await verifyPassword(cur, u.pass_hash))) throw new HttpError(403, 'Senha atual incorreta.');
  if (nw.length < 10 || nw.length > 200) throw bad('A nova senha deve ter ao menos 10 caracteres.');
  db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(await hashPassword(nw), u.id);
  addLog({ actor: u.id, action: 'senha_alterada' });
  return { ok: true };
});

route('GET', '/api/articles', { auth: true }, (c) => {
  const target = targetFor(c.user, c.query.get('as'));
  return { target: target.id, articles: buildArticles(c.user, target, seesAll(c.user)), published: isPublished() };
});

route('PUT', '/api/articles/(\\d+)/decision', { auth: true }, (c) => {
  const aid = Number(c.params[0]);
  if (!db.prepare('SELECT 1 FROM articles WHERE id=?').get(aid)) throw new HttpError(404, 'Artigo não encontrado.');
  const target = targetFor(c.user, c.body.as);
  const dec = c.body.dec == null || c.body.dec === '' ? null : String(c.body.dec);
  if (dec !== null && !DECS.has(dec)) throw bad('Decisão inválida.');
  let codes = Array.isArray(c.body.codes) ? [...new Set(c.body.codes.map(String))] : [];
  if (codes.some(x => !CODE_IDS.has(x)) || codes.length > 10) throw bad('Código de motivo inválido.');
  if (dec === null) codes = [];
  codes.sort((a, b) => CODES.findIndex(x => x.id === a) - CODES.findIndex(x => x.id === b));
  return tx(() => {
    const old = db.prepare('SELECT dec,codes FROM decisions WHERE article_id=? AND user_id=?').get(aid, target.id);
    const oldCodes = old ? JSON.parse(old.codes) : [];
    const oldDec = old ? old.dec : null;
    if (oldDec === dec && JSON.stringify(oldCodes) === JSON.stringify(codes)) return { changed: false, mine: dec ? { dec, codes } : null };
    if (dec === null) db.prepare('DELETE FROM decisions WHERE article_id=? AND user_id=?').run(aid, target.id);
    else db.prepare(`INSERT INTO decisions(article_id,user_id,dec,codes,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(article_id,user_id) DO UPDATE SET dec=excluded.dec,codes=excluded.codes,updated_at=excluded.updated_at`)
      .run(aid, target.id, dec, JSON.stringify(codes), now());
    addLog({ actor: c.user.id, behalf: target.id !== c.user.id ? target.id : null, article: aid, action: 'decisao',
      detail: { campo: 'decisao', de: oldDec, para: dec, codigos_de: oldCodes, codigos_para: codes } });
    return { changed: true, mine: dec ? { dec, codes } : null };
  });
});

route('POST', '/api/articles/(\\d+)/comments', { auth: true }, (c) => {
  const aid = Number(c.params[0]);
  if (!db.prepare('SELECT 1 FROM articles WHERE id=?').get(aid)) throw new HttpError(404, 'Artigo não encontrado.');
  const target = targetFor(c.user, c.body.as);
  const text = String(c.body.text || '').trim();
  if (!text || text.length > 4000) throw bad('Comentário vazio ou longo demais (máx. 4000 caracteres).');
  return tx(() => {
    const r = db.prepare('INSERT INTO comments(article_id,user_id,text,created_at) VALUES(?,?,?,?)').run(aid, target.id, text, now());
    const id = Number(r.lastInsertRowid);
    addLog({ actor: c.user.id, behalf: target.id !== c.user.id ? target.id : null, article: aid, action: 'comentario_criado', detail: { comentario_id: id, texto: text } });
    return { comment: { id, user_id: target.id, user: target.name, text, created_at: now(), edited_at: null } };
  });
});

function ownComment(c) {
  const row = db.prepare('SELECT * FROM comments WHERE id=?').get(Number(c.params[0]));
  if (!row) throw new HttpError(404, 'Comentário não encontrado.');
  if (row.user_id !== c.user.id && c.user.role !== 'admin') throw new HttpError(403, 'Sem permissão.');
  return row;
}
route('PUT', '/api/comments/(\\d+)', { auth: true }, (c) => {
  const row = ownComment(c);
  const text = String(c.body.text || '').trim();
  if (!text || text.length > 4000) throw bad('Comentário vazio ou longo demais.');
  if (text === row.text) return { changed: false };
  return tx(() => {
    db.prepare('UPDATE comments SET text=?, edited_at=? WHERE id=?').run(text, now(), row.id);
    addLog({ actor: c.user.id, behalf: row.user_id !== c.user.id ? row.user_id : null, article: row.article_id, action: 'comentario_editado', detail: { comentario_id: row.id, de: row.text, para: text } });
    return { changed: true, edited_at: now() };
  });
});
route('DELETE', '/api/comments/(\\d+)', { auth: true }, (c) => {
  const row = ownComment(c);
  return tx(() => {
    db.prepare('DELETE FROM comments WHERE id=?').run(row.id);
    addLog({ actor: c.user.id, behalf: row.user_id !== c.user.id ? row.user_id : null, article: row.article_id, action: 'comentario_removido', detail: { comentario_id: row.id, texto: row.text } });
    return { ok: true };
  });
});

route('GET', '/api/log', { auth: true }, (c) => {
  const q = c.query;
  const limit = Math.min(Math.max(Number(q.get('limit')) || 100, 1), 500);
  const offset = Math.max(Number(q.get('offset')) || 0, 0);
  const where = [], args = [];
  const admin = c.user.role === 'admin';
  if (!admin) {
    where.push("l.action IN ('decisao','comentario_criado','comentario_editado','comentario_removido','importacao') AND l.article_id IS NOT NULL");
    if (!isPublished()) { where.push('(l.actor_id=? OR l.on_behalf_id=?)'); args.push(c.user.id, c.user.id); }
  }
  if (q.get('user')) { where.push('(l.actor_id=? OR l.on_behalf_id=?)'); args.push(Number(q.get('user')), Number(q.get('user'))); }
  if (q.get('action')) { where.push('l.action=?'); args.push(q.get('action')); }
  if (q.get('article')) { where.push('l.article_id=?'); args.push(Number(q.get('article'))); }
  if (q.get('q')) { where.push('(a.title LIKE ? OR a.art_code LIKE ? OR l.detail LIKE ?)'); const l = '%' + q.get('q').slice(0, 80).replace(/[%_]/g, '') + '%'; args.push(l, l, l); }
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const base = `FROM log l LEFT JOIN articles a ON a.id=l.article_id LEFT JOIN users ua ON ua.id=l.actor_id LEFT JOIN users ub ON ub.id=l.on_behalf_id ${W}`;
  const total = db.prepare(`SELECT COUNT(*) n ${base}`).get(...args).n;
  const rows = db.prepare(`SELECT l.id,l.ts,l.action,l.detail,l.article_id,l.actor_id,l.on_behalf_id,a.title,a.art_code AS art,ua.name AS actor,ub.name AS behalf ${base} ORDER BY l.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  return { total, rows: rows.map(r => ({ ...r, detail: JSON.parse(r.detail) })) };
});

/* ----- administração ----- */
route('GET', '/api/admin/users', { auth: true, admin: true }, () => {
  const rows = db.prepare(`SELECT u.id,u.username,u.name,u.role,u.tiebreaker,u.active,u.created_at,
    (SELECT COUNT(*) FROM decisions d WHERE d.user_id=u.id) AS decisions,
    (SELECT COUNT(*) FROM comments m WHERE m.user_id=u.id) AS comments FROM users u ORDER BY u.id`).all();
  return { users: rows.map(u => ({ ...u, tiebreaker: !!u.tiebreaker, active: !!u.active })), total: db.prepare('SELECT COUNT(*) n FROM articles').get().n };
});

const USERNAME_RE = /^[a-z0-9._-]{3,32}$/i;
route('POST', '/api/admin/users', { auth: true, admin: true }, async (c) => {
  const b = c.body;
  const username = String(b.username || '').trim(), name = String(b.name || '').trim();
  if (!USERNAME_RE.test(username)) throw bad('Usuário: 3–32 caracteres (letras, números, ponto, hífen, sublinhado).');
  if (!name || name.length > 80) throw bad('Informe o nome (até 80 caracteres).');
  const role = b.role === 'admin' ? 'admin' : 'reviewer';
  const pw = String(b.password || '');
  if (pw.length < 10) throw bad('A senha deve ter ao menos 10 caracteres.');
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) throw new HttpError(409, 'Esse usuário já existe.');
  const hash = await hashPassword(pw);
  const r = db.prepare('INSERT INTO users(username,name,role,tiebreaker,active,pass_hash,created_at) VALUES(?,?,?,?,1,?,?)').run(username, name, role, b.tiebreaker ? 1 : 0, hash, now());
  addLog({ actor: c.user.id, action: 'usuario_criado', detail: { usuario: username, nome: name, papel: role, desempate: !!b.tiebreaker } });
  return { id: Number(r.lastInsertRowid) };
});

route('PATCH', '/api/admin/users/(\\d+)', { auth: true, admin: true }, async (c) => {
  const id = Number(c.params[0]), b = c.body;
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!u) throw new HttpError(404, 'Usuário não encontrado.');
  const next = { name: u.name, role: u.role, tiebreaker: u.tiebreaker, active: u.active };
  if (b.name !== undefined) { next.name = String(b.name).trim(); if (!next.name || next.name.length > 80) throw bad('Nome inválido.'); }
  if (b.role !== undefined) next.role = b.role === 'admin' ? 'admin' : 'reviewer';
  if (b.tiebreaker !== undefined) next.tiebreaker = b.tiebreaker ? 1 : 0;
  if (b.active !== undefined) next.active = b.active ? 1 : 0;
  if (id === c.user.id && (next.role !== 'admin' || !next.active)) throw bad('Você não pode remover o próprio acesso de administrador.');
  const changes = {};
  for (const k of Object.keys(next)) if (next[k] !== u[k]) changes[k] = { de: u[k], para: next[k] };
  let pwChanged = false;
  if (b.password !== undefined && b.password !== '') {
    const pw = String(b.password);
    if (pw.length < 10 || pw.length > 200) throw bad('A senha deve ter ao menos 10 caracteres.');
    db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(await hashPassword(pw), id);
    pwChanged = true;
  }
  tx(() => {
    db.prepare('UPDATE users SET name=?,role=?,tiebreaker=?,active=? WHERE id=?').run(next.name, next.role, next.tiebreaker, next.active, id);
    if (pwChanged || !next.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    if (Object.keys(changes).length) addLog({ actor: c.user.id, action: 'usuario_alterado', detail: { usuario: u.username, mudancas: changes } });
    if (pwChanged) addLog({ actor: c.user.id, action: 'senha_redefinida', detail: { usuario: u.username } });
  });
  return { ok: true };
});

route('POST', '/api/admin/publish', { auth: true, admin: true }, (c) => {
  const v = c.body.published ? '1' : '0';
  const was = getSetting('published', '0');
  setSetting('published', v);
  if (was !== v) addLog({ actor: c.user.id, action: v === '1' ? 'publicacao' : 'despublicacao', detail: {} });
  return { published: v === '1' };
});

route('GET', '/api/admin/export/decisoes.csv', { auth: true, admin: true }, (c) => {
  const users = activeUsers();
  const primaries = users.filter(u => !u.tiebreaker).map(u => u.id), tbs = users.filter(u => u.tiebreaker).map(u => u.id);
  const arts = db.prepare('SELECT * FROM articles ORDER BY id').all();
  const decs = db.prepare('SELECT * FROM decisions').all();
  const by = new Map();
  for (const d of decs) { if (!by.has(d.article_id)) by.set(d.article_id, {}); by.get(d.article_id)[d.user_id] = d; }
  const nComments = new Map(db.prepare('SELECT article_id,COUNT(*) n FROM comments GROUP BY article_id').all().map(r => [r.article_id, r.n]));
  const head = ['ART', 'Rayyan ID', 'Título', 'Ano', 'Periódico', 'DOI', 'Situação'];
  for (const u of users) head.push(u.name + ' - decisão', u.name + ' - códigos');
  head.push('Comentários');
  const rows = [head];
  for (const a of arts) {
    const m = by.get(a.id) || {};
    const st = computeStatus(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.dec])), primaries, tbs).status;
    const r = [a.art_code, a.rayyan_id, a.title, a.year, a.journal, a.doi, st];
    for (const u of users) { const d = m[u.id]; r.push(d ? { I: 'Incluir', E: 'Excluir', M: 'Talvez' }[d.dec] : '', d ? JSON.parse(d.codes).join('; ') : ''); }
    r.push(nComments.get(a.id) || 0);
    rows.push(r);
  }
  return { __raw: csv(rows), type: 'text/csv; charset=utf-8', name: 'decisoes.csv' };
});

route('GET', '/api/admin/export/log.csv', { auth: true, admin: true }, () => {
  const rows = db.prepare(`SELECT l.id,l.ts,l.action,l.detail,a.art_code,a.title,ua.name actor,ub.name behalf FROM log l
    LEFT JOIN articles a ON a.id=l.article_id LEFT JOIN users ua ON ua.id=l.actor_id LEFT JOIN users ub ON ub.id=l.on_behalf_id ORDER BY l.id`).all();
  return { __raw: csv([['id', 'data_hora_utc', 'quem', 'em_nome_de', 'ação', 'ART', 'título', 'detalhe'], ...rows.map(r => [r.id, r.ts, r.actor || 'Sistema', r.behalf || '', r.action, r.art_code || '', r.title || '', r.detail])]), type: 'text/csv; charset=utf-8', name: 'log.csv' };
});

/* ---------- servidor ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const method = req.method;
  if (url.pathname.startsWith('/api/')) {
    try {
      if (method !== 'GET' && method !== 'HEAD') {
        if (req.headers['x-requested-with'] !== 'review-funnel') throw new HttpError(403, 'Requisição não permitida.');
        const origin = req.headers.origin;
        if (origin) {
          let okOrigin = false;
          try { okOrigin = new URL(origin).host === req.headers.host || ALLOWED_ORIGINS.includes(origin); } catch { /* inválida */ }
          if (!okOrigin) throw new HttpError(403, 'Origem não permitida.');
        }
      }
      const r = routes.find(x => x.method === (method === 'HEAD' ? 'GET' : method) && x.re.test(url.pathname));
      if (!r) throw new HttpError(404, 'Rota não encontrada.');
      const params = url.pathname.match(r.re).slice(1);
      const user = r.opts.auth ? authUser(req) : null;
      if (r.opts.auth && !user) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
      if (r.opts.admin && user.role !== 'admin') throw new HttpError(403, 'Acesso restrito ao administrador.');
      const body = method === 'GET' || method === 'HEAD' ? {} : await readBody(req);
      const out = await r.fn({ req, res, user, params, query: url.searchParams, body, ip: clientIp(req) });
      if (out && out.__raw !== undefined) return send(req, res, 200, Buffer.from(out.__raw), { 'Content-Type': out.type, 'Content-Disposition': `attachment; filename="${out.name}"`, ...SEC_HEADERS });
      return send(req, res, 200, out, SEC_HEADERS);
    } catch (e) {
      if (e instanceof HttpError) return send(req, res, e.status, { error: e.message }, SEC_HEADERS);
      console.error(e);
      return send(req, res, 500, { error: 'Erro interno.' }, SEC_HEADERS);
    }
  }
  if (method !== 'GET' && method !== 'HEAD') return send(req, res, 405, 'Método não permitido', SEC_HEADERS);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' ) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(req, res, 404, 'Não encontrado', SEC_HEADERS);
  }
  const ext = path.extname(file);
  return send(req, res, 200, fs.readFileSync(file), { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SEC_HEADERS });
}

(async () => {
  await seedIfEmpty();
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
  http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); try { res.writeHead(500); res.end(); } catch { /* */ } }); })
    .listen(PORT, () => console.log(`Triagem no ar em http://0.0.0.0:${PORT}`));
})();
