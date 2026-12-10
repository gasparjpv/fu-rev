'use strict';
// Servidor da Triagem (sem dependências externas): API JSON + arquivos estáticos.
// Várias revisões; cada uma com membros (admin, revisor, visualizador), critérios, artigos, log e publicação próprios.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { db, DATA_DIR, now, hashPassword, verifyPassword, addLog, seedIfEmpty } = require('./db');
const { parseBib, toArticle } = require('./bib');
const { findPairs, groupPairs } = require('./dedup');
const { findAbstracts, queueWaitMs, GLOBAL_GAP } = require('./abstracts');
const apiKeys = require('./apikeys');
const { findPdf, fetchBibtex, isPdf, MAX_PDF } = require('./pdfs');
const latex = require('./latex');
const ai = require('./ai');
const extraction = require('./extraction');
const prisma = require('./prisma');

const PORT = Number(process.env.PORT) || 3000;
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const TRUST_PROXY = process.env.TRUST_PROXY === 'true';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const SESSION_MS = 7 * 24 * 3600 * 1000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DECS = new Set(['I', 'E', 'M']);
const ROLES = new Set(['admin', 'reviewer', 'viewer']);
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/i;

/* ---------- utilidades ---------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Formatos já comprimidos: gzip só gastaria CPU.
const NO_GZIP = /^(application\/(pdf|octet-stream|zip)|image\/(png|webp)|font\/(woff2|ttf))/;
function send(req, res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  let data = isBuf ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { 'Content-Type': isBuf || typeof body === 'string' ? (headers['Content-Type'] || 'text/plain; charset=utf-8') : 'application/json; charset=utf-8', ...headers };
  if (data.length > 1400 && !NO_GZIP.test(h['Content-Type']) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { data = zlib.gzipSync(data); h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding'; }
  res.writeHead(status, { 'Cache-Control': 'no-store', ...h, 'Content-Length': data.length });
  res.end(data);
}

const SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://www.overleaf.com",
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

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0; let over = false;
    req.on('data', c => { if (over) return; n += c.length; if (n > max) { over = true; reject(new HttpError(413, 'Envio grande demais (máx. ' + Math.round(max / 1048576) + ' MB).')); } else chunks.push(c); });
    req.on('end', () => {
      if (over) return;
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

// Navegador e sistema, de forma resumida, para o registro de acessos (ex.: "Chrome · Windows").
function device(req) {
  const ua = String(req.headers['user-agent'] || '');
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const o = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [b, o].filter(Boolean).join(' · ') || 'Outro';
}
const VISIT_GAP = 30 * 60 * 1000;   // nova "visita" no log depois de 30 min sem usar o sistema
// Marca o uso da conta; se ela estava parada há mais de 30 min, registra uma visita (a sessão dura dias).
function touch(u, req) {
  const t = Date.now(), last = u.last_seen ? Date.parse(u.last_seen) : 0;
  if (t - last < 60 * 1000) return;
  db.prepare('UPDATE users SET last_seen=? WHERE id=?').run(new Date(t).toISOString(), u.id);
  if (t - last > VISIT_GAP) addLog({ actor: u.id, action: 'acesso', detail: { ip: clientIp(req), disp: device(req) } });
}

function authUser(req) {
  const tok = parseCookies(req.headers.cookie).sid;
  if (!tok) return null;
  const th = sha(tok);
  const s = db.prepare('SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(th);
  if (!s) return null;
  if (s.expires_at < Date.now() || !s.active) { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(th); return null; }
  if (s.expires_at - Date.now() < SESSION_MS / 2) db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now() + SESSION_MS, th);
  const { pass_hash, expires_at, ...u } = s;
  touch(u, req);
  return u;
}

const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, master: !!u.master, mustChange: !!u.must_change });
// Enquanto a senha gerada não for trocada, só isto funciona: ver quem é, trocar a senha e sair.
const MUST_CHANGE_OK = new Set(['GET /api/bootstrap', 'POST /api/me/password', 'POST /api/logout']);

/* ---------- acesso por revisão ---------- */
// Quem não é membro (nem admin master) recebe 404: a revisão "não existe" para ele.
function access(user, rid) {
  const r = db.prepare('SELECT * FROM reviews WHERE id=?').get(rid);
  const m = r ? db.prepare('SELECT * FROM members WHERE review_id=? AND user_id=?').get(rid, user.id) : null;
  if (!r || (!m && !user.master)) throw new HttpError(404, 'Revisão não encontrada.');
  const role = m ? m.role : null;
  const canAdmin = !!user.master || role === 'admin';
  const canScreen = !!m && (role === 'reviewer' || (role === 'admin' && !!m.screens));
  return { r, m, role, canAdmin, canScreen, tiebreaker: !!(m && m.tiebreaker && canScreen && r.stage === QUEUE_STAGE), tbRole: !!(m && m.tiebreaker && canScreen), seesAll: canAdmin || role === 'viewer' || !!r.published || r.stage >= SYNTH };
}
const needAdmin = (ax) => { if (!ax.canAdmin) throw new HttpError(403, 'Acesso restrito ao administrador desta revisão.'); };

// Desempate nas duas etapas de triagem, como no protocolo ("records with discordant decisions will be referred to
// a third reviewer, whose decision is final"). Na etapa 1, quem desempata trabalha só na fila de divergências
// (QUEUE_STAGE). No texto completo, lê e decide todos os artigos às cegas, como os demais, e a decisão dele vale
// quando os revisores primários divergem ou ficam ambos no talvez (blindTb).
const QUEUE_STAGE = 1;
const blindTb = (stage) => stage >= 2 && stage < SYNTH;
// No texto completo, excluir exige motivo ("Reasons for full-text exclusion will be recorded"). Uma exclusão sem
// código de exclusão fica incompleta: aparece para quem decidiu, mas não conta na situação nem no progresso.
const needsReason = (stage) => stage >= 2 && stage < SYNTH;
const hasExclCode = (codes) => (typeof codes === 'string' ? JSON.parse(codes || '[]') : codes || []).some(c => String(c)[0] === 'E');
const complete = (stage, dec, codes) => !(needsReason(stage) && dec === 'E' && !hasExclCode(codes));
// Quem faz triagem numa etapa: revisores e admins que também triam, com conta ativa. Numa etapa encerrada,
// só quem triou nela, com o papel que tinha (stage_roles); na etapa aberta, os membros de agora.
function screeners(rid, stage) {
  const list = db.prepare(`SELECT u.id,u.name,m.role,m.tiebreaker FROM members m JOIN users u ON u.id=m.user_id
    WHERE m.review_id=? AND u.active=1 AND (m.role='reviewer' OR (m.role='admin' AND m.screens=1)) ORDER BY u.id`).all(rid)
    .map(s => ({ ...s, tiebreaker: !!s.tiebreaker && stage < SYNTH }));
  const snap = db.prepare('SELECT user_id,tiebreaker FROM stage_roles WHERE review_id=? AND stage=?').all(rid, stage);
  if (!snap.length) return list;
  const was = new Map(snap.map(x => [x.user_id, !!x.tiebreaker && stage < SYNTH]));
  return list.filter(s => was.has(s.id)).map(s => ({ ...s, tiebreaker: was.get(s.id) }));
}
// Papéis de uma etapa: quem decide (primaries), quem desempata (tbs) e se o desempate lê tudo às cegas (full).
function rolesOf(rid, stage) {
  const users = screeners(rid, stage);
  return { users, primaries: users.filter(u => !u.tiebreaker).map(u => u.id), tbs: users.filter(u => u.tiebreaker).map(u => u.id), full: blindTb(stage) };
}
// Guarda quem triou a etapa que se encerra (ao iniciar a seguinte).
function snapRoles(rid, stage) {
  db.prepare('DELETE FROM stage_roles WHERE review_id=? AND stage=?').run(rid, stage);
  const ins = db.prepare('INSERT INTO stage_roles(review_id,stage,user_id,tiebreaker) VALUES(?,?,?,?)');
  for (const s of screeners(rid, stage)) ins.run(rid, stage, s.id, s.tiebreaker ? 1 : 0);
}
const criteriaOf = (rid) => db.prepare("SELECT code AS id, kind, short, full FROM criteria WHERE review_id=? ORDER BY CASE kind WHEN 'I' THEN 0 ELSE 1 END, position, id").all(rid);
const membersOf = (rid) => db.prepare(`SELECT u.id,u.name,u.username,u.active,m.role,m.tiebreaker,m.screens FROM members m JOIN users u ON u.id=m.user_id
  WHERE m.review_id=? ORDER BY CASE m.role WHEN 'admin' THEN 0 WHEN 'reviewer' THEN 1 ELSE 2 END, u.name`).all(rid)
  .map(u => ({ ...u, active: !!u.active, tiebreaker: !!u.tiebreaker, screens: !!u.screens }));

// full (texto completo): talvez dos dois primários também vai ao desempate, que leu o artigo às cegas.
function computeStatus(decs, primaries, tiebreakers, full = false) {
  const got = primaries.map(id => decs[id]).filter(Boolean);
  if (!got.length) return { status: 'pendente', conflict: false };
  if (got.length < primaries.length) return { status: 'aguardando_revisor', conflict: false };
  const set = new Set(got);
  if (set.size === 1 && !(full && got[0] === 'M')) {
    const d = got[0];
    return { status: d === 'I' ? 'incluido_consenso' : d === 'E' ? 'excluido_consenso' : 'duvida_consenso', conflict: false };
  }
  const t = tiebreakers.map(id => decs[id]).find(Boolean);
  if (!t) return { status: 'aguardando_desempate', conflict: true };
  return { status: t === 'I' ? 'incluido_desempate' : t === 'E' ? 'excluido_desempate' : 'talvez_desempate', conflict: true };
}

/* ---------- etapas: 1 = título e resumo, 2 = texto completo, 3 = síntese ---------- */
// A síntese não é de triagem: não tem decisões nem desempate; todos veem os comentários e anotações de todos
// e de lá sai o kit LaTeX (modelo de revista + .bib + rascunho) para o Overleaf.
const MAX_STAGE = 3, SYNTH = 3;
// Passam sozinhos só os incluídos; os em dúvida (talvez) entram um a um, depois de discutidos em colegiado.
const PASS = new Set(['incluido_consenso', 'incluido_desempate']);
// Situação final de cada artigo numa etapa (só entre os artigos da etapa; ids = null → todos).
function stageStatuses(rid, stage, ids) {
  const { users, primaries, tbs, full } = rolesOf(rid, stage), scr = new Set(users.map(u => u.id));
  const by = new Map();
  for (const d of db.prepare('SELECT d.article_id,d.user_id,d.dec,d.codes FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND d.stage=?').all(rid, stage)) {
    if (!scr.has(d.user_id) || !complete(stage, d.dec, d.codes)) continue;
    if (!by.has(d.article_id)) by.set(d.article_id, {});
    by.get(d.article_id)[d.user_id] = d.dec;
  }
  const out = new Map(), nr = notRetrieved(rid, stage);
  for (const { id } of db.prepare('SELECT id FROM articles WHERE review_id=? AND dup_of IS NULL').all(rid)) {
    if (ids && !ids.has(id)) continue;
    out.set(id, nr.has(id) ? 'nao_obtido' : computeStatus(by.get(id) || {}, primaries, tbs, full).status);
  }
  return out;
}
// Quantos artigos da etapa ainda aguardam o desempate (aviso antes de encerrar a etapa).
const pendingTiebreaks = (rid, stage) => [...stageStatuses(rid, stage, stageMembers(rid, stage)).values()].filter(s => s === 'aguardando_desempate').length;
// Pendências de quem abre a revisão, na etapa atual, cada uma com o filtro que leva à tela certa.
// Segue a visibilidade: o revisor comum nunca recebe contagem de desempates (revelaria as divergências);
// o revisor de desempate vê a própria fila; o admin vê as suas e o andamento de cada pessoa.
const MAYBE_ST = new Set(['duvida_consenso', 'talvez_desempate']);
const decidedBy = (rid, uid, stage, ids) => db.prepare('SELECT d.article_id,d.dec,d.codes FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND d.user_id=? AND d.stage=?')
  .all(rid, uid, stage).filter(d => ids.has(d.article_id) && complete(stage, d.dec, d.codes)).length;
// Leitura completa (texto completo): todos os que fazem triagem, inclusive o desempate, decidiram todos os artigos.
const unread = (rid, stage, ids) => screeners(rid, stage).reduce((n, s) => n + ids.size - decidedBy(rid, s.id, stage, ids), 0);
// Números da etapa atual para a aba Etapas (admin): o fluxo passo a passo, do PDF ao início da etapa seguinte.
function flowOf(ax) {
  const r = ax.r, rid = r.id, stage = r.stage;
  if (stage >= SYNTH) return { stage, published: !!r.published, cur: null };
  const ids = toScreen(rid, stage) || new Set(db.prepare('SELECT id FROM articles WHERE review_id=? AND dup_of IS NULL').all(rid).map(a => a.id));
  const st = stageStatuses(rid, stage, ids), vals = [...st.values()];
  const count = (f) => vals.filter(f).length;
  const picks = picksOf(rid, stage + 1);
  const waitTb = count(s => s === 'aguardando_desempate'), doneTb = count(s => s.endsWith('_desempate') && s !== 'aguardando_desempate');
  const cur = {
    total: ids.size, open: count(s => s === 'pendente' || s === 'aguardando_revisor'), waitTb, doneTb,
    included: count(s => PASS.has(s)), excluded: count(s => s.startsWith('excluido')), maybeAll: count(s => MAYBE_ST.has(s)),
    maybe: [...st].filter(([id, s]) => MAYBE_ST.has(s) && !picks.has(id)).length,
    people: screeners(rid, stage).map(s => { const q = s.tiebreaker && !blindTb(stage); return { id: s.id, name: s.name, tiebreaker: s.tiebreaker, done: q ? doneTb : decidedBy(rid, s.id, stage, ids), total: q ? waitTb + doneTb : ids.size }; }),
    pdf: null, next: { num: stage + 1, articles: stageCount(rid, stage + 1) }, full: blindTb(stage), reasons: null,
  };
  if (cur.full) {
    cur.unread = unread(rid, stage, ids);
    if (r.published) { const ex = exclusionsOf(rid, stage); cur.reasons = { excluded: ex.length, missing: ex.filter(e => !e.code).length, chosen: ex.filter(e => e.chosen).length }; }
  }
  if (stage >= 2) {
    const have = new Set(db.prepare('SELECT article_id FROM article_pdfs WHERE review_id=?').all(rid).map(p => p.article_id));
    const withPdf = [...ids].filter(id => have.has(id)).length;
    cur.pdf = { have: withPdf, missing: ids.size - withPdf, na: notRetrieved(rid, stage).size };
  }
  return { stage, published: !!r.published, cur };
}
const OPEN_ST = new Set(['pendente', 'aguardando_revisor', 'aguardando_desempate']);
function pendingOf(ax, user) {
  const r = ax.r, rid = r.id, stage = r.stage, items = [], people = [];
  if (stage >= SYNTH || !(ax.canScreen || ax.canAdmin)) return { stage, items, people, total: 0 };
  const ids = toScreen(rid, stage) || new Set(db.prepare('SELECT id FROM articles WHERE review_id=? AND dup_of IS NULL').all(rid).map(a => a.id));
  const st = stageStatuses(rid, stage, ids);
  const waitTb = [...st.values()].filter(s => s === 'aguardando_desempate').length;
  const decided = (uid) => decidedBy(rid, uid, stage, ids);
  const scr = screeners(rid, stage);
  // Depois de publicar, as decisões travam: não há o que decidir.
  if (ax.canScreen && !r.published) {
    if (ax.tiebreaker) { if (waitTb) items.push({ kind: 'tiebreak', n: waitTb }); }
    else { const n = ids.size - decided(user.id); if (n > 0) items.push({ kind: 'mine', n }); }
  }
  if (ax.canAdmin) {
    if (stage >= 2) {
      const have = new Set(db.prepare('SELECT article_id FROM article_pdfs WHERE review_id=?').all(rid).map(p => p.article_id));
      const n = [...ids].filter(id => !have.has(id)).length;
      if (n) items.push({ kind: 'nopdf', n });
    }
    if (!r.published) {
      for (const s of scr) {
        if (s.id === user.id) continue;
        const n = s.tiebreaker && !blindTb(stage) ? waitTb : ids.size - decided(s.id);
        if (n > 0) people.push({ id: s.id, name: s.name, tiebreaker: s.tiebreaker, n });
      }
      if (ids.size && ![...st.values()].some(s => OPEN_ST.has(s)) && !(blindTb(stage) && unread(rid, stage, ids))) items.push({ kind: 'publish', n: 1 });
    } else if (stage < MAX_STAGE) {
      const picks = picksOf(rid, stage + 1);
      const n = [...st].filter(([id, s]) => MAYBE_ST.has(s) && !picks.has(id)).length;
      const noReason = needsReason(stage) ? exclusionsOf(rid, stage).filter(e => !e.code).length : 0;
      if (n) items.push({ kind: 'maybe', n });
      if (noReason) items.push({ kind: 'reason', n: noReason });
      if (!n && !noReason) items.push({ kind: 'next', n: 1, num: stage + 1 });
    }
  }
  return { stage, items, people, total: items.reduce((s, i) => s + i.n, 0) };
}
// Artigos marcados como "texto completo não obtido" numa etapa: ficam na etapa, mas fora da triagem.
const notRetrieved = (rid, stage) => new Map(db.prepare('SELECT article_id,reason,user_id,ts FROM not_retrieved WHERE review_id=? AND stage=?').all(rid, stage).map(r => [r.article_id, r]));
const picksOf = (rid, stage) => new Map(db.prepare('SELECT article_id,pick FROM stage_picks WHERE review_id=? AND stage=?').all(rid, stage).map(r => [r.article_id, r.pick]));
// Quem entra numa etapa: na 1, todos (null). Nas seguintes, os incluídos da etapa anterior,
// mais os escolhidos um a um (ex.: os talvez decididos em colegiado), menos os retirados um a um.
function stageMembers(rid, stage) {
  if (stage <= 1) return null;
  const prev = stageMembers(rid, stage - 1), st = stageStatuses(rid, stage - 1, prev), picks = picksOf(rid, stage);
  const set = new Set();
  for (const [id, s] of st) { const p = picks.get(id); if (p === 1 || (p !== 0 && PASS.has(s))) set.add(id); }
  return set;
}
const stageCount = (rid, stage) => { const m = stageMembers(rid, stage); return m ? m.size : db.prepare('SELECT COUNT(*) n FROM articles WHERE review_id=? AND dup_of IS NULL').get(rid).n; };
// Etapa pedida (?stage=) ou a atual. Etapas anteriores ficam travadas e visíveis para todos.
function stageFor(ax, q) {
  const s = q == null || q === '' ? ax.r.stage : Number(q);
  if (!Number.isInteger(s) || s < 1 || s > ax.r.stage) throw new HttpError(404, 'Etapa não encontrada.');
  return s;
}
function inStage(rid, stage, aid) { const m = stageMembers(rid, stage); return !m || m.has(aid); }
// Artigos a triar na etapa: os da etapa, menos os de texto completo não obtido (null = todos da revisão).
function toScreen(rid, stage) {
  const m = stageMembers(rid, stage), nr = notRetrieved(rid, stage);
  if (!nr.size) return m;
  const base = m || new Set(db.prepare('SELECT id FROM articles WHERE review_id=? AND dup_of IS NULL').all(rid).map(r => r.id));
  return new Set([...base].filter(id => !nr.has(id)));
}

// Excluídos no texto completo (avaliados que não vão para a etapa seguinte), com o motivo para o PRISMA.
// O motivo automático é o primeiro código de exclusão, na ordem dos critérios, de quem decidiu o artigo
// (os primários no consenso, o desempate nos demais); o admin pode escolher outro (exclusion_reasons).
function exclusionsOf(rid, stage) {
  const ids = toScreen(rid, stage) || new Set(db.prepare('SELECT id FROM articles WHERE review_id=? AND dup_of IS NULL').all(rid).map(a => a.id));
  const next = stageMembers(rid, stage + 1), st = stageStatuses(rid, stage, ids);
  const { primaries, tbs } = rolesOf(rid, stage);
  const order = criteriaOf(rid).filter(c => c.kind === 'E').map(c => c.id);
  const codes = new Map();
  for (const d of db.prepare('SELECT d.article_id,d.user_id,d.dec,d.codes FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND d.stage=?').all(rid, stage)) {
    if (d.dec !== 'E') continue;
    if (!codes.has(d.article_id)) codes.set(d.article_id, {});
    codes.get(d.article_id)[d.user_id] = JSON.parse(d.codes);
  }
  const chosen = new Map(db.prepare('SELECT article_id,code FROM exclusion_reasons WHERE review_id=? AND stage=?').all(rid, stage).map(r => [r.article_id, r.code]));
  const arts = new Map(db.prepare('SELECT id,art_code,title FROM articles WHERE review_id=?').all(rid).map(a => [a.id, a]));
  const out = [];
  for (const id of ids) {
    if (next.has(id)) continue;
    const s = st.get(id), by = codes.get(id) || {};
    const who = s.endsWith('_consenso') ? primaries : s.endsWith('_desempate') ? tbs : [];
    const cand = new Set(who.flatMap(u => by[u] || []));
    const auto = order.find(c => cand.has(c)) || null, ch = chosen.get(id) || null;
    out.push({ id, art: arts.get(id).art_code, title: arts.get(id).title, status: s, auto, chosen: ch, code: ch || auto, candidates: order.filter(c => cand.has(c)) });
  }
  return out.sort((a, b) => a.id - b.id);
}

// Em nome de quem a ação é feita. Só o admin da revisão escolhe outra pessoa, e ela precisa fazer triagem.
function targetFor(user, ax, asParam) {
  const id = asParam == null || asParam === '' ? user.id : Number(asParam);
  const scr = screeners(ax.r.id, ax.r.stage);
  if (id === user.id) return { target: user, screener: scr.find(s => s.id === user.id) || null };
  if (!ax.canAdmin) throw new HttpError(403, 'Apenas o administrador da revisão pode agir em nome de outro usuário.');
  const s = scr.find(x => x.id === id);
  if (!s) throw bad('Essa pessoa não faz triagem nesta revisão.');
  return { target: db.prepare('SELECT * FROM users WHERE id=?').get(id), screener: s };
}

function articleAccess(user, aid) {
  const a = db.prepare('SELECT id,review_id,dup_of,art_code,doi,abstract,authors FROM articles WHERE id=?').get(aid);
  if (!a || !a.review_id) throw new HttpError(404, 'Artigo não encontrado.');
  return { a, ax: access(user, a.review_id) };
}

function buildArticles(ax, target, screener, stage = ax.r.stage) {
  const rid = ax.r.id, all = ax.seesAll || stage < ax.r.stage;
  const members = stageMembers(rid, stage);
  const { users, primaries, tbs, full } = rolesOf(rid, stage);
  const scrIds = new Set(users.map(u => u.id));
  const names = Object.fromEntries(db.prepare('SELECT id,name FROM users').all().map(u => [u.id, u.name]));
  const arts = db.prepare("SELECT id,art_code AS art,title,year,journal,doi,source,url,scholar,abstract,authors,bibtex<>'' AS has_bib FROM articles WHERE review_id=? AND dup_of IS NULL ORDER BY id").all(rid)
    .filter(a => !members || members.has(a.id));
  const decRows = db.prepare('SELECT d.article_id,d.user_id,d.dec,d.codes,d.updated_at FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND d.stage=?').all(rid, stage);
  const byArt = new Map();
  for (const r of decRows) { if (!scrIds.has(r.user_id)) continue; if (!byArt.has(r.article_id)) byArt.set(r.article_id, {}); byArt.get(r.article_id)[r.user_id] = r; }
  const comRows = db.prepare('SELECT c.id,c.article_id,c.user_id,c.text,c.created_at,c.edited_at FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND c.stage=? ORDER BY c.id').all(rid, stage);
  const comByArt = new Map();
  for (const c of comRows) {
    if (!all && c.user_id !== target.id) continue;
    if (!comByArt.has(c.article_id)) comByArt.set(c.article_id, []);
    comByArt.get(c.article_id).push({ id: c.id, user_id: c.user_id, user: names[c.user_id], text: c.text, created_at: c.created_at, edited_at: c.edited_at });
  }
  const pdfs = new Map(db.prepare('SELECT article_id,filename,size,source,uploaded_by,uploaded_at FROM article_pdfs WHERE review_id=?').all(rid).map(p => [p.article_id, p]));
  const notes = new Map();
  for (const n of db.prepare('SELECT n.article_id,n.user_id FROM annotations n JOIN articles a ON a.id=n.article_id WHERE a.review_id=? AND n.stage=?').all(rid, stage)) {
    if (all || n.user_id === target.id) notes.set(n.article_id, (notes.get(n.article_id) || 0) + 1);
  }
  const nr = notRetrieved(rid, stage);
  const synth = stage === SYNTH, history = new Map();
  if (synth) {
    for (const c of db.prepare('SELECT c.id,c.article_id,c.user_id,c.text,c.created_at,c.edited_at,c.stage FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND c.stage<? ORDER BY c.stage, c.id').all(rid, stage)) {
      if (!history.has(c.article_id)) history.set(c.article_id, []);
      history.get(c.article_id).push({ id: c.id, stage: c.stage, user_id: c.user_id, user: names[c.user_id], text: c.text, created_at: c.created_at, edited_at: c.edited_at });
    }
    notes.clear();
    for (const n of db.prepare('SELECT n.article_id FROM annotations n JOIN articles a ON a.id=n.article_id WHERE a.review_id=?').all(rid)) notes.set(n.article_id, (notes.get(n.article_id) || 0) + 1);
  }
  // No texto completo o desempate lê às cegas: a fila de divergências só aparece para quem já vê tudo.
  const canQueue = ax.tiebreaker || ax.canAdmin || ax.role === 'viewer' || !!(screener && screener.tiebreaker && !full);
  // Quem passa para a etapa seguinte (só para quem vê a situação final de todos).
  const picks = all && stage < MAX_STAGE ? picksOf(rid, stage + 1) : null;
  return arts.map(a => {
    const m = byArt.get(a.id) || {};
    const un = nr.get(a.id);
    const st = un ? { status: 'nao_obtido', conflict: false } : computeStatus(Object.fromEntries(Object.entries(m).filter(([, v]) => complete(stage, v.dec, v.codes)).map(([k, v]) => [k, v.dec])), primaries, tbs, full);
    const mine = screener && m[target.id] ? { dec: m[target.id].dec, codes: JSON.parse(m[target.id].codes), updated_at: m[target.id].updated_at } : null;
    const p = pdfs.get(a.id);
    const o = { ...a, mine, unavailable: un ? { reason: un.reason, by: un.user_id, at: un.ts } : null, comments: comByArt.get(a.id) || [], pdf: p ? { name: p.filename, size: p.size, source: p.source, by: p.uploaded_by, at: p.uploaded_at } : null, notes: notes.get(a.id) || 0 };
    if (synth) { o.history = history.get(a.id) || []; o.bib = !!a.has_bib; return o; }
    if (canQueue && st.conflict) o.queue = true;
    if (all) {
      o.status = st.status;
      if (picks) { const p = picks.has(a.id) ? picks.get(a.id) : null; o.next = { auto: PASS.has(st.status), pick: p, in: p === 1 || (p !== 0 && PASS.has(st.status)) }; }
      o.others = Object.fromEntries(Object.entries(m).filter(([k]) => Number(k) !== target.id).map(([k, v]) => [k, { dec: v.dec, codes: JSON.parse(v.codes) }]));
    }
    return o;
  });
}

function reviewSummary(user, r) {
  const m = db.prepare('SELECT * FROM members WHERE review_id=? AND user_id=?').get(r.id, user.id);
  const members = toScreen(r.id, r.stage);
  const n = members ? members.size : db.prepare('SELECT COUNT(*) n FROM articles WHERE review_id=? AND dup_of IS NULL').get(r.id).n;
  const screens = !!m && (m.role === 'reviewer' || (m.role === 'admin' && !!m.screens));
  const done = screens && r.stage !== SYNTH ? db.prepare('SELECT d.article_id FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND d.user_id=? AND d.stage=?').all(r.id, user.id, r.stage).filter(d => !members || members.has(d.article_id)).length : null;
  const people = db.prepare('SELECT COUNT(*) n FROM members m JOIN users u ON u.id=m.user_id WHERE m.review_id=? AND u.active=1').get(r.id).n;
  return { id: r.id, name: r.name, description: r.description, published: !!r.published, stage: r.stage, created_at: r.created_at, role: m ? m.role : null, tiebreaker: !!(m && m.tiebreaker && r.stage === QUEUE_STAGE), tbRole: !!(m && m.tiebreaker), screens, articles: n, done, people, pending: pendingOf(access(user, r.id), user).total };
}
function listReviews(user) {
  const rows = user.master ? db.prepare('SELECT * FROM reviews ORDER BY id DESC').all()
    : db.prepare('SELECT r.* FROM reviews r JOIN members m ON m.review_id=r.id WHERE m.user_id=? ORDER BY r.id DESC').all(user.id);
  return rows.map(r => reviewSummary(user, r));
}

// Substitui a lista de critérios. Códigos existentes se mantêm; novos recebem o próximo número (I8, E11…).
function applyCriteria(rid, list) {
  if (!Array.isArray(list) || list.length > 80) throw bad('Envie até 80 critérios.');
  const cur = db.prepare('SELECT * FROM criteria WHERE review_id=?').all(rid);
  const curBy = new Map(cur.map(c => [c.code, c]));
  const next = { I: 0, E: 0 };
  for (const c of cur) next[c.kind] = Math.max(next[c.kind], Number(c.code.slice(1)) || 0);
  const seen = new Set(); const rows = [];
  list.forEach((c, i) => {
    const kind = c && (c.kind === 'I' || c.kind === 'E') ? c.kind : null;
    if (!kind) throw bad('Tipo de critério inválido.');
    const short = String(c.short || '').trim(), full = String(c.full || '').trim();
    if (!short || short.length > 60) throw bad('Cada critério precisa de um texto curto de até 60 caracteres.');
    if (full.length > 4000) throw bad('O texto do protocolo de um critério passa de 4000 caracteres.');
    let code = c.code && curBy.has(c.code) && curBy.get(c.code).kind === kind && !seen.has(c.code) ? c.code : null;
    if (!code) { next[kind]++; code = kind + next[kind]; }
    seen.add(code); rows.push({ code, kind, short, full, position: i });
  });
  const removed = cur.filter(c => !seen.has(c.code)).map(c => c.code);
  if (removed.length) {
    const used = new Set();
    for (const d of db.prepare('SELECT d.codes FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=?').all(rid)) for (const x of JSON.parse(d.codes)) used.add(x);
    for (const e of db.prepare('SELECT code FROM exclusion_reasons WHERE review_id=?').all(rid)) used.add(e.code);
    const inUse = removed.filter(x => used.has(x));
    if (inUse.length) throw bad('Estes critérios já foram usados em decisões e não podem ser removidos: ' + inUse.join(', ') + '. Edite o texto em vez de remover.');
    const del = db.prepare('DELETE FROM criteria WHERE review_id=? AND code=?');
    for (const x of removed) del.run(rid, x);
  }
  const up = db.prepare(`INSERT INTO criteria(review_id,code,kind,short,full,position) VALUES(?,?,?,?,?,?)
    ON CONFLICT(review_id,code) DO UPDATE SET kind=excluded.kind,short=excluded.short,full=excluded.full,position=excluded.position`);
  for (const r of rows) up.run(rid, r.code, r.kind, r.short, r.full, r.position);
  const before = Object.fromEntries(cur.map(c => [c.code, c.short + '|' + c.full]));
  return { added: rows.filter(r => !curBy.has(r.code)).map(r => r.code), removed, edited: rows.filter(r => curBy.has(r.code) && before[r.code] !== r.short + '|' + r.full).map(r => r.code) };
}

async function createAccount({ username, name, password, master = false }) {
  username = String(username || '').trim(); name = String(name || '').trim(); password = String(password || '');
  if (!USERNAME_RE.test(username)) throw bad('Usuário: 3–32 caracteres (letras, números, ponto, hífen, sublinhado).');
  if (!name || name.length > 80) throw bad('Informe o nome (até 80 caracteres).');
  if (password.length < 8 || password.length > 200) throw bad('A senha deve ter ao menos 8 caracteres.');
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) throw new HttpError(409, 'Esse usuário já existe.');
  const hash = await hashPassword(password);
  // Senha inicial definida por outra pessoa: a conta troca no primeiro acesso.
  return Number(db.prepare('INSERT INTO users(username,name,master,active,pass_hash,created_at,must_change) VALUES(?,?,?,1,?,?,1)').run(username, name, master ? 1 : 0, hash, now()).lastInsertRowid);
}

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const csv = (rows) => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const fileSafe = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).toLowerCase() || 'revisao';

/* ---------- importação de BibTeX ---------- */
function parseFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 50) throw bad('Envie de 1 a 50 arquivos .bib.');
  const items = []; let skipped = 0;
  for (const f of files) {
    const name = String((f && f.name) || 'arquivo.bib').slice(0, 200);
    const { entries, skipped: sk } = parseBib(String((f && f.text) || ''));
    skipped += sk;
    for (const e of entries) { const a = toArticle(e, name); if (a) items.push({ ...a, file: name }); else skipped++; }
  }
  if (!items.length) throw bad('Nenhuma referência com título encontrada. Confira se os arquivos são BibTeX (.bib).');
  if (items.length > 20000) throw bad('São mais de 20.000 referências de uma vez. Divida em envios menores.');
  return { items, skipped };
}
// Para cada referência nova: é duplicada de um artigo já na revisão, ou de outra referência enviada antes?
function analyzeImport(rid, items) {
  const existing = db.prepare('SELECT id,art_code,title,abstract,authors,doi FROM articles WHERE review_id=? AND dup_of IS NULL ORDER BY id').all(rid);
  const exById = new Map(existing.map(e => [e.id, e]));
  const pairs = findPairs([
    ...existing.map(e => ({ id: 'x' + e.id, title: e.title, abstract: e.abstract, doi: e.doi })),
    ...items.map((x, i) => ({ id: 'n' + i, title: x.title, abstract: x.abstract, doi: x.doi })),
  ]);
  const dup = new Array(items.length).fill(null);
  for (const p of pairs) {
    if (p.b[0] !== 'n') continue;
    const bi = Number(p.b.slice(1));
    if (p.a[0] === 'x') {
      const e = exById.get(Number(p.a.slice(1)));
      // fills: a referência nova traz o resumo que falta no artigo já importado
      if (!dup[bi] || dup[bi].kind !== 'existing') dup[bi] = { kind: 'existing', ref: e.art_code, refId: e.id, title: e.title, reason: p.reason, fills: !e.abstract && !!items[bi].abstract, fillsAuthors: !e.authors && !!items[bi].authors };
    } else if (!dup[bi]) {
      const ai = Number(p.a.slice(1));
      dup[bi] = { kind: 'batch', ref: ai, title: items[ai].title, file: items[ai].file, reason: p.reason };
    }
  }
  return dup;
}
function nextArtNumber(rid) {
  let max = 0;
  for (const { art_code } of db.prepare('SELECT art_code FROM articles WHERE review_id=?').all(rid)) { const m = /(\d+)\s*$/.exec(art_code || ''); if (m) max = Math.max(max, Number(m[1])); }
  return max + 1;
}

/* ---------- rotas ---------- */
const routes = [];
// opts: {auth, master (só admin master), body (limite em bytes)}
const route = (method, pattern, opts, fn) => routes.push({ method, re: new RegExp('^' + pattern + '$'), opts, fn });
const ID = '(\\d+)';

// Versão = resumo do código que está rodando (servidor + public/). Serve para conferir se o deploy pegou a versão nova.
const VERSION = (() => {
  const files = ['server.js', 'db.js', 'bib.js', 'dedup.js', 'abstracts.js', 'apikeys.js', 'pdfs.js', 'latex.js', 'ai.js'];
  const walk = (d) => fs.readdirSync(path.join(__dirname, d), { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
  const h = crypto.createHash('sha256');
  for (const f of [...files, ...walk('public'), ...walk('templates')].sort()) h.update(f + '\0').update(fs.readFileSync(path.join(__dirname, f))).update('\0');
  return h.digest('hex').slice(0, 10);
})();
const RELEASE = require('./package.json').version; // versão semântica (tag vX.Y.Z no Git)
route('GET', '/api/health', { auth: false }, () => ({ ok: true, release: RELEASE, versao: VERSION }));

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
    addLog({ action: 'login_falhou', detail: { usuario: username, ip: c.ip, disp: device(c.req) } });
    throw new HttpError(401, 'Usuário ou senha incorretos.');
  }
  createSession(c.res, u.id);
  db.prepare('UPDATE users SET last_seen=? WHERE id=?').run(now(), u.id);
  addLog({ actor: u.id, action: 'login', detail: { ip: c.ip, disp: device(c.req) } });
  return { user: publicUser(u) };
});

route('POST', '/api/logout', { auth: true }, (c) => {
  const tok = parseCookies(c.req.headers.cookie).sid;
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(tok));
  clearCookie(c.res);
  addLog({ actor: c.user.id, action: 'logout', detail: { ip: c.ip, disp: device(c.req) } });
  return { ok: true };
});

route('GET', '/api/bootstrap', { auth: true }, (c) => ({ user: publicUser(c.user), reviews: c.user.must_change ? [] : listReviews(c.user) }));

route('POST', '/api/me/password', { auth: true }, async (c) => {
  const cur = String(c.body.current || ''), nw = String(c.body.new || '');
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(c.user.id);
  if (!(await verifyPassword(cur, u.pass_hash))) throw new HttpError(403, 'Senha atual incorreta.');
  if (nw.length < 8 || nw.length > 200) throw bad('A nova senha deve ter ao menos 8 caracteres.');
  if (nw === cur) throw bad('A nova senha precisa ser diferente da atual.');
  db.prepare('UPDATE users SET pass_hash=?, must_change=0 WHERE id=?').run(await hashPassword(nw), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);   // entra de novo com a senha nova, em todos os aparelhos
  addLog({ actor: u.id, action: 'senha_alterada' });
  return { ok: true };
});

/* ----- revisões ----- */
route('GET', '/api/reviews', { auth: true }, (c) => ({ reviews: listReviews(c.user) }));

route('POST', '/api/reviews', { auth: true }, (c) => {
  const name = String(c.body.name || '').trim(), description = String(c.body.description || '').trim();
  if (name.length < 3 || name.length > 200) throw bad('Dê um nome à revisão (3 a 200 caracteres).');
  if (description.length > 4000) throw bad('A descrição passa de 4000 caracteres.');
  return tx(() => {
    const rid = Number(db.prepare('INSERT INTO reviews(name,description,published,created_by,created_at) VALUES(?,?,0,?,?)').run(name, description, c.user.id, now()).lastInsertRowid);
    db.prepare("INSERT INTO members(review_id,user_id,role,tiebreaker,screens,added_at) VALUES(?,?,'admin',0,?,?)").run(rid, c.user.id, c.body.screens === false ? 0 : 1, now());
    const cr = applyCriteria(rid, c.body.criteria || []);
    addLog({ actor: c.user.id, review: rid, action: 'revisao_criada', detail: { nome: name, criterios: cr.added } });
    // Chaves de API já na criação: copiadas de outra revisão que a pessoa administra e/ou digitadas agora.
    // Chave inválida desfaz a criação inteira (estamos dentro da transação).
    const set = new Set();
    const from = Number(c.body.keysFrom);
    if (from) {
      const fx = access(c.user, from); needAdmin(fx);
      apiKeys.copy(from, rid, c.user.id).set.forEach(p => set.add(p));
    }
    if (c.body.keys && typeof c.body.keys === 'object' && !Array.isArray(c.body.keys)) {
      const typed = Object.fromEntries(Object.entries(c.body.keys).filter(([, v]) => typeof v === 'string' && v.trim()));
      try { apiKeys.save(rid, c.user.id, typed).set.forEach(p => set.add(p)); }
      catch (e) { if (e.status === 400) throw bad(e.message); throw e; }
    }
    if (set.size) addLog({ actor: c.user.id, review: rid, action: 'chaves_api', detail: { gravadas: [...set], removidas: [], copiadas_de: from || undefined } });
    // IA escolhida na criação (fornecedor e modelo), usada depois para o protocolo PROSPERO.
    const aic = c.body.ai;
    if (aic && typeof aic === 'object') {
      if (!ai.modelOf(aic.provider, aic.model)) throw bad('Modelo de IA desconhecido.');
      apiKeys.setAi(rid, c.user.id, aic.provider, aic.model);
      addLog({ actor: c.user.id, review: rid, action: 'ia_config', detail: { fornecedor: aic.provider, modelo: aic.model } });
    }
    if (c.body.protocolUsage && typeof c.body.protocolUsage === 'object') {
      const u = c.body.protocolUsage;
      addLog({ actor: c.user.id, review: rid, action: 'ia_protocolo', detail: { tipo: 'planejamento', fornecedor: String(u.provider || ''), modelo: String(u.model || ''),
        tokens_entrada: +u.input || 0, tokens_saida: +u.output || 0, custo_usd: +u.usd || 0, segundos: +u.seconds || 0 } });
    }
    return { id: rid };
  });
});
// Para a tela de nova revisão: bases com chave no servidor e revisões (que a pessoa administra) com chaves para copiar.
route('GET', '/api/apikeys/sources', { auth: true }, (c) => {
  const revs = listReviews(c.user).filter(r => { try { return access(c.user, r.id).canAdmin; } catch { return false; } });
  return { server: apiKeys.serverStatus(), reviews: revs.map(r => ({ id: r.id, name: r.name, providers: apiKeys.providersOf(r.id) })).filter(r => r.providers.length) };
});

route('GET', `/api/reviews/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0]));
  const { r } = ax;
  return {
    review: { id: r.id, name: r.name, description: r.description, published: !!r.published, created_at: r.created_at, stage: r.stage },
    stages: Array.from({ length: r.stage }, (_, i) => ({ num: i + 1, articles: stageCount(r.id, i + 1), published: i + 1 < r.stage || !!r.published })),
    next: ax.canAdmin && r.stage < MAX_STAGE ? { num: r.stage + 1, articles: stageCount(r.id, r.stage + 1), tiebreaks: pendingTiebreaks(r.id, r.stage) } : null,
    me: { role: ax.role, canAdmin: ax.canAdmin, canScreen: ax.canScreen, tiebreaker: ax.tiebreaker, tbRole: ax.tbRole, canComment: ax.canScreen || ax.canAdmin },
    seesAll: ax.seesAll, criteria: criteriaOf(r.id), members: membersOf(r.id), screeners: screeners(r.id, r.stage).map(s => s.id),
  };
});

route('GET', `/api/reviews/${ID}/flow`, { auth: true }, (c) => { const ax = access(c.user, Number(c.params[0])); needAdmin(ax); return flowOf(ax); });
route('GET', `/api/reviews/${ID}/pending`, { auth: true }, (c) => pendingOf(access(c.user, Number(c.params[0])), c.user));

route('PATCH', `/api/reviews/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const b = c.body, r = ax.r;
  const next = { name: r.name, description: r.description, published: r.published };
  if (b.name !== undefined) { next.name = String(b.name).trim(); if (next.name.length < 3 || next.name.length > 200) throw bad('Nome da revisão: 3 a 200 caracteres.'); }
  if (b.description !== undefined) { next.description = String(b.description).trim(); if (next.description.length > 4000) throw bad('A descrição passa de 4000 caracteres.'); }
  if (b.published !== undefined) next.published = b.published ? 1 : 0;
  // Texto completo: só publica com a leitura completa de todos (inclusive o desempate) e os desempates resolvidos.
  if (next.published && !r.published && blindTb(r.stage)) {
    const ids = toScreen(r.id, r.stage) || new Set();
    const left = unread(r.id, r.stage, ids), wait = [...stageStatuses(r.id, r.stage, ids).values()].filter(s => OPEN_ST.has(s)).length;
    if (left || wait) throw new HttpError(409, 'Ainda não dá para publicar: todos os revisores, inclusive o de desempate, precisam ler e decidir todos os artigos (com motivo nas exclusões).');
  }
  return tx(() => {
    db.prepare('UPDATE reviews SET name=?,description=?,published=? WHERE id=?').run(next.name, next.description, next.published, r.id);
    if (next.name !== r.name || next.description !== r.description) addLog({ actor: c.user.id, review: r.id, action: 'revisao_alterada', detail: { nome_de: r.name, nome_para: next.name, descricao_alterada: next.description !== r.description } });
    if (next.published !== r.published) addLog({ actor: c.user.id, review: r.id, action: next.published ? 'publicacao' : 'despublicacao', detail: {} });
    return { ok: true, published: !!next.published };
  });
});

// Exclusão definitiva: apaga artigos, decisões, comentários, critérios, membros e importações.
// Os registros de log ficam (trilha de auditoria), e um último registro guarda o que foi apagado.
route('DELETE', `/api/reviews/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const r = ax.r;
  if (String(c.body.confirm || '').trim() !== r.name) throw bad('Para excluir, digite o nome da revisão exatamente como está.');
  return tx(() => {
    const n = (sql) => db.prepare(sql).get(r.id).n;
    const counts = {
      artigos: n('SELECT COUNT(*) n FROM articles WHERE review_id=?'),
      decisoes: n('SELECT COUNT(*) n FROM decisions WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)'),
      comentarios: n('SELECT COUNT(*) n FROM comments WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)'),
      membros: n('SELECT COUNT(*) n FROM members WHERE review_id=?'),
      pdfs: n('SELECT COUNT(*) n FROM article_pdfs WHERE review_id=?'),
      anotacoes: n('SELECT COUNT(*) n FROM annotations WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)'),
    };
    for (const sql of [
      'DELETE FROM decisions WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)',
      'DELETE FROM comments WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)',
      'DELETE FROM annotations WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)', 'DELETE FROM article_fields WHERE article_id IN (SELECT id FROM articles WHERE review_id=?)',
      'DELETE FROM article_pdfs WHERE review_id=?', 'DELETE FROM stage_roles WHERE review_id=?',
      'DELETE FROM stage_picks WHERE review_id=?', 'DELETE FROM exclusion_reasons WHERE review_id=?', 'DELETE FROM not_retrieved WHERE review_id=?', 'DELETE FROM dup_ignore WHERE review_id=?', 'DELETE FROM imports WHERE review_id=?', 'DELETE FROM review_keys WHERE review_id=?', 'DELETE FROM review_ai WHERE review_id=?', 'DELETE FROM review_protocol WHERE review_id=?', 'DELETE FROM extraction_forms WHERE review_id=?', 'DELETE FROM prisma_extra WHERE review_id=?', 'DELETE FROM criteria WHERE review_id=?',
      'DELETE FROM members WHERE review_id=?', 'DELETE FROM articles WHERE review_id=?', 'DELETE FROM reviews WHERE id=?',
    ]) db.prepare(sql).run(r.id);
    addLog({ actor: c.user.id, review: r.id, action: 'revisao_excluida', detail: { nome: r.name, ...counts } });
    fs.rmSync(path.join(PDF_DIR, String(r.id)), { recursive: true, force: true });
    return { ok: true, ...counts };
  });
});

route('PUT', `/api/reviews/${ID}/criteria`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return tx(() => {
    const r = applyCriteria(ax.r.id, c.body.criteria);
    if (r.added.length || r.removed.length || r.edited.length) addLog({ actor: c.user.id, review: ax.r.id, action: 'criterios_alterados', detail: { incluidos: r.added, removidos: r.removed, editados: r.edited } });
    return { ...r, criteria: criteriaOf(ax.r.id) };
  });
});

/* ----- membros ----- */
const adminsLeft = (rid, exceptUser) => db.prepare("SELECT COUNT(*) n FROM members m JOIN users u ON u.id=m.user_id WHERE m.review_id=? AND m.role='admin' AND u.active=1 AND m.user_id<>?").get(rid, exceptUser).n;

route('GET', `/api/reviews/${ID}/members`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id;
  const stage = ax.r.stage, inS = toScreen(rid, stage);
  const dec = new Map();
  for (const d of db.prepare('SELECT d.user_id,d.article_id FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND a.dup_of IS NULL AND d.stage=?').all(rid, stage)) {
    if (!inS || inS.has(d.article_id)) dec.set(d.user_id, (dec.get(d.user_id) || 0) + 1);
  }
  const com = new Map(db.prepare('SELECT c.user_id, COUNT(*) n FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? AND c.stage=? GROUP BY c.user_id').all(rid, stage).map(r => [r.user_id, r.n]));
  const masters = new Set(db.prepare('SELECT id FROM users WHERE master=1').all().map(r => r.id));
  return { members: membersOf(rid).map(m => ({ ...m, master: masters.has(m.id), decisions: dec.get(m.id) || 0, comments: com.get(m.id) || 0 })), total: inS ? inS.size : stageCount(rid, stage) };
});

// Adiciona uma conta existente (pelo usuário) ou cria uma nova, se vierem nome e senha.
route('POST', `/api/reviews/${ID}/members`, { auth: true }, async (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const b = c.body, rid = ax.r.id;
  const role = ROLES.has(b.role) ? b.role : 'reviewer';
  const username = String(b.username || '').trim();
  if (!username) throw bad('Informe o usuário.');
  let u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  let created = false;
  if (!u) {
    if (!b.name && !b.password) throw new HttpError(404, `Não existe conta "${username}". Para criar uma, preencha também nome e senha inicial.`);
    const id = await createAccount({ username, name: b.name, password: b.password });
    u = db.prepare('SELECT * FROM users WHERE id=?').get(id); created = true;
    addLog({ actor: c.user.id, review: rid, action: 'usuario_criado', detail: { usuario: u.username, nome: u.name } });
  }
  if (!u.active) throw bad('Essa conta está desativada. Peça ao admin master para reativá-la.');
  if (db.prepare('SELECT 1 FROM members WHERE review_id=? AND user_id=?').get(rid, u.id)) throw new HttpError(409, `${u.name} já participa desta revisão.`);
  const tb = role !== 'viewer' && b.tiebreaker ? 1 : 0;
  db.prepare('INSERT INTO members(review_id,user_id,role,tiebreaker,screens,added_at) VALUES(?,?,?,?,?,?)').run(rid, u.id, role, tb, b.screens === false ? 0 : 1, now());
  addLog({ actor: c.user.id, review: rid, action: 'membro_adicionado', detail: { usuario: u.username, papel: role, desempate: !!tb } });
  return { id: u.id, created };
});

route('PATCH', `/api/reviews/${ID}/members/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, uid = Number(c.params[1]), b = c.body;
  const m = db.prepare('SELECT m.*, u.username, u.name, u.master FROM members m JOIN users u ON u.id=m.user_id WHERE m.review_id=? AND m.user_id=?').get(rid, uid);
  if (!m) throw new HttpError(404, 'Essa pessoa não participa desta revisão.');
  // Nome da conta (o usuário de acesso não muda). Conta de admin master só um admin master renomeia.
  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name || name.length > 80) throw bad('Nome inválido.');
    if (m.master && !c.user.master) throw new HttpError(403, 'Só um admin master pode mudar o nome de um admin master.');
    if (name !== m.name) {
      db.prepare('UPDATE users SET name=? WHERE id=?').run(name, uid);
      addLog({ actor: c.user.id, review: rid, action: 'usuario_alterado', detail: { usuario: m.username, mudancas: { name: { de: m.name, para: name } } } });
    }
  }
  const next = { role: m.role, tiebreaker: m.tiebreaker, screens: m.screens };
  if (b.role !== undefined) { if (!ROLES.has(b.role)) throw bad('Papel inválido.'); next.role = b.role; }
  if (b.tiebreaker !== undefined) next.tiebreaker = b.tiebreaker ? 1 : 0;
  if (b.screens !== undefined) next.screens = b.screens ? 1 : 0;
  if (next.role === 'viewer') next.tiebreaker = 0;
  if (m.role === 'admin' && next.role !== 'admin' && !adminsLeft(rid, uid)) throw bad('A revisão precisa de pelo menos um administrador. Promova outra pessoa antes.');
  const changes = {};
  for (const k of Object.keys(next)) if (next[k] !== m[k]) changes[k] = { de: m[k], para: next[k] };
  if (!Object.keys(changes).length) return { ok: true };
  db.prepare('UPDATE members SET role=?,tiebreaker=?,screens=? WHERE review_id=? AND user_id=?').run(next.role, next.tiebreaker, next.screens, rid, uid);
  addLog({ actor: c.user.id, review: rid, action: 'membro_alterado', detail: { usuario: m.username, mudancas: changes } });
  return { ok: true };
});

// Nova senha para um revisor ou visualizador. Só vale para quem participa apenas de revisões que este admin
// também administra: assim o admin de uma revisão não toma a conta que alguém usa em outra revisão.
route('POST', `/api/reviews/${ID}/members/${ID}/password`, { auth: true }, async (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, uid = Number(c.params[1]);
  const m = db.prepare('SELECT m.*, u.username, u.master FROM members m JOIN users u ON u.id=m.user_id WHERE m.review_id=? AND m.user_id=?').get(rid, uid);
  if (!m) throw new HttpError(404, 'Essa pessoa não participa desta revisão.');
  if (uid === c.user.id) throw bad('Para mudar a sua senha, use o botão Senha no topo.');
  if (!c.user.master) {
    if (m.master || m.role === 'admin') throw new HttpError(403, 'A senha de um administrador só pode ser redefinida pelo admin master.');
    const other = db.prepare(`SELECT 1 FROM members x WHERE x.user_id=? AND x.review_id<>? AND NOT EXISTS
      (SELECT 1 FROM members y WHERE y.review_id=x.review_id AND y.user_id=? AND y.role='admin')`).get(uid, rid, c.user.id);
    if (other) throw new HttpError(403, 'Essa pessoa também participa de revisões que você não administra. Peça ao admin master para redefinir a senha.');
  }
  const pw = String(c.body.password || '');
  if (pw.length < 8 || pw.length > 200) throw bad('A senha deve ter ao menos 8 caracteres.');
  const hash = await hashPassword(pw);
  tx(() => {
    db.prepare('UPDATE users SET pass_hash=?, must_change=1 WHERE id=?').run(hash, uid);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(uid);
    addLog({ actor: c.user.id, review: rid, action: 'senha_redefinida', detail: { usuario: m.username } });
  });
  return { ok: true };
});

route('DELETE', `/api/reviews/${ID}/members/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, uid = Number(c.params[1]);
  const m = db.prepare('SELECT m.*, u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.review_id=? AND m.user_id=?').get(rid, uid);
  if (!m) throw new HttpError(404, 'Essa pessoa não participa desta revisão.');
  if (m.role === 'admin' && !adminsLeft(rid, uid)) throw bad('A revisão precisa de pelo menos um administrador. Promova outra pessoa antes.');
  db.prepare('DELETE FROM members WHERE review_id=? AND user_id=?').run(rid, uid);
  addLog({ actor: c.user.id, review: rid, action: 'membro_removido', detail: { usuario: m.username, papel: m.role } });
  return { ok: true };
});

/* ----- artigos, decisões e comentários ----- */
route('GET', `/api/reviews/${ID}/articles`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0]));
  const { target, screener } = targetFor(c.user, ax, c.query.get('as'));
  const stage = stageFor(ax, c.query.get('stage'));
  return { target: target.id, stage, articles: buildArticles(ax, target, screener, stage), published: stage < ax.r.stage || !!ax.r.published, closed: stage < ax.r.stage };
});

route('PUT', `/api/articles/${ID}/decision`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  // Publicado = resultado fechado: ninguém altera decisões, nem o administrador. Para mudar, despublica antes.
  const stage = ax.r.stage;
  if (c.body.stage != null && Number(c.body.stage) !== stage) throw new HttpError(409, 'Essa etapa já foi encerrada: as decisões dela estão travadas.');
  if (stage === SYNTH) throw new HttpError(409, 'Na síntese não há decisões: os artigos já foram escolhidos.');
  if (ax.r.published) throw new HttpError(409, 'Resultados publicados: as decisões estão travadas. Para alterar, o administrador precisa desfazer a publicação.');
  if (a.dup_of) throw bad('Este artigo foi marcado como duplicado.');
  if (!inStage(ax.r.id, stage, a.id)) throw new HttpError(409, 'Este artigo não está na etapa atual.');
  if (notRetrieved(ax.r.id, stage).has(a.id)) throw new HttpError(409, 'Texto completo não obtido: este artigo saiu da triagem desta etapa.');
  const { target, screener } = targetFor(c.user, ax, c.body.as);
  if (!screener) throw new HttpError(403, ax.role === 'viewer' ? 'Visualizadores só podem consultar a triagem.' : 'Você não faz triagem nesta revisão.');
  const dec = c.body.dec == null || c.body.dec === '' ? null : String(c.body.dec);
  if (dec !== null && !DECS.has(dec)) throw bad('Decisão inválida.');
  const crit = criteriaOf(ax.r.id), ids = crit.map(x => x.id);
  let codes = Array.isArray(c.body.codes) ? [...new Set(c.body.codes.map(String))] : [];
  if (codes.some(x => !ids.includes(x)) || codes.length > 20) throw bad('Código de motivo inválido.');
  if (dec === null) codes = [];
  codes.sort((x, y) => ids.indexOf(x) - ids.indexOf(y));
  return tx(() => {
    const old = db.prepare('SELECT dec,codes FROM decisions WHERE article_id=? AND user_id=? AND stage=?').get(a.id, target.id, stage);
    const oldCodes = old ? JSON.parse(old.codes) : [];
    const oldDec = old ? old.dec : null;
    if (oldDec === dec && JSON.stringify(oldCodes) === JSON.stringify(codes)) return { changed: false, mine: dec ? { dec, codes } : null };
    if (dec === null) db.prepare('DELETE FROM decisions WHERE article_id=? AND user_id=? AND stage=?').run(a.id, target.id, stage);
    else db.prepare(`INSERT INTO decisions(article_id,user_id,stage,dec,codes,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(article_id,user_id,stage) DO UPDATE SET dec=excluded.dec,codes=excluded.codes,updated_at=excluded.updated_at`)
      .run(a.id, target.id, stage, dec, JSON.stringify(codes), now());
    addLog({ actor: c.user.id, behalf: target.id !== c.user.id ? target.id : null, article: a.id, review: ax.r.id, action: 'decisao',
      detail: { campo: 'decisao', etapa: stage, de: oldDec, para: dec, codigos_de: oldCodes, codigos_para: codes } });
    return { changed: true, mine: dec ? { dec, codes } : null };
  });
});

route('POST', `/api/articles/${ID}/comments`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  const { target, screener } = targetFor(c.user, ax, c.body.as);
  if (!screener && !(target.id === c.user.id && ax.canAdmin)) throw new HttpError(403, ax.role === 'viewer' ? 'Visualizadores só podem consultar a triagem.' : 'Você não pode comentar nesta revisão.');
  const text = String(c.body.text || '').trim();
  if (!text || text.length > 4000) throw bad('Comentário vazio ou longo demais (máx. 4000 caracteres).');
  const stage = ax.r.stage;
  if (c.body.stage != null && Number(c.body.stage) !== stage) throw new HttpError(409, 'Essa etapa já foi encerrada: não recebe novos comentários.');
  if (!inStage(ax.r.id, stage, a.id)) throw new HttpError(409, 'Este artigo não está na etapa atual.');
  return tx(() => {
    const id = Number(db.prepare('INSERT INTO comments(article_id,user_id,text,created_at,stage) VALUES(?,?,?,?,?)').run(a.id, target.id, text, now(), stage).lastInsertRowid);
    addLog({ actor: c.user.id, behalf: target.id !== c.user.id ? target.id : null, article: a.id, review: ax.r.id, action: 'comentario_criado', detail: { comentario_id: id, etapa: stage, texto: text } });
    return { comment: { id, user_id: target.id, user: target.name, text, created_at: now(), edited_at: null } };
  });
});

function ownComment(c) {
  const row = db.prepare('SELECT * FROM comments WHERE id=?').get(Number(c.params[0]));
  if (!row) throw new HttpError(404, 'Comentário não encontrado.');
  const { ax } = articleAccess(c.user, row.article_id);
  if (ax.role === 'viewer' && !ax.canAdmin) throw new HttpError(403, 'Visualizadores só podem consultar a triagem.');
  if (row.user_id !== c.user.id && !ax.canAdmin) throw new HttpError(403, 'Sem permissão.');
  if (row.stage !== ax.r.stage) throw new HttpError(409, 'Comentários de uma etapa encerrada não podem ser alterados.');
  return { row, ax };
}
route('PUT', `/api/comments/${ID}`, { auth: true }, (c) => {
  const { row, ax } = ownComment(c);
  const text = String(c.body.text || '').trim();
  if (!text || text.length > 4000) throw bad('Comentário vazio ou longo demais.');
  if (text === row.text) return { changed: false };
  return tx(() => {
    db.prepare('UPDATE comments SET text=?, edited_at=? WHERE id=?').run(text, now(), row.id);
    addLog({ actor: c.user.id, behalf: row.user_id !== c.user.id ? row.user_id : null, article: row.article_id, review: ax.r.id, action: 'comentario_editado', detail: { comentario_id: row.id, de: row.text, para: text } });
    return { changed: true, edited_at: now() };
  });
});
route('DELETE', `/api/comments/${ID}`, { auth: true }, (c) => {
  const { row, ax } = ownComment(c);
  return tx(() => {
    db.prepare('DELETE FROM comments WHERE id=?').run(row.id);
    addLog({ actor: c.user.id, behalf: row.user_id !== c.user.id ? row.user_id : null, article: row.article_id, review: ax.r.id, action: 'comentario_removido', detail: { comentario_id: row.id, texto: row.text } });
    return { ok: true };
  });
});

/* ----- PDFs do texto completo (arquivo em DATA_DIR/pdfs/<revisão>/<artigo>.pdf) ----- */
const PDF_DIR = path.join(DATA_DIR, 'pdfs');
const pdfFile = (rid, aid) => path.join(PDF_DIR, String(rid), aid + '.pdf');
const pdfRow = (aid) => db.prepare('SELECT * FROM article_pdfs WHERE article_id=?').get(aid);
const pdfView = (p) => p && { name: p.filename, size: p.size, source: p.source, by: p.uploaded_by, at: p.uploaded_at };
const cleanName = (s, fb) => String(s || '').replace(/[\\/\x00-\x1f"<>|:*?]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || fb;
// Anexar, buscar e remover PDF: só o administrador da revisão. Todos os membros leem; quem faz triagem anota.
const needPdfAdmin = (ax) => { if (!ax.canAdmin) throw new HttpError(403, 'Só o administrador da revisão anexa ou remove PDFs.'); };
function storePdf(rid, a, buf, { name, source, url = '' }, actor) {
  if (buf.length > MAX_PDF) throw new HttpError(413, 'PDF maior que 25 MB.');
  if (!isPdf(buf)) throw bad('O arquivo enviado não é um PDF.');
  const file = pdfFile(rid, a.id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, file);
  const old = pdfRow(a.id), ts = now();
  const filename = cleanName(name, (a.art_code || 'artigo') + '.pdf');
  tx(() => {
    db.prepare(`INSERT INTO article_pdfs(article_id,review_id,filename,size,sha256,source,url,uploaded_by,uploaded_at) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(article_id) DO UPDATE SET review_id=excluded.review_id,filename=excluded.filename,size=excluded.size,sha256=excluded.sha256,
      source=excluded.source,url=excluded.url,uploaded_by=excluded.uploaded_by,uploaded_at=excluded.uploaded_at`)
      .run(a.id, rid, filename, buf.length, sha(buf), source, url, actor, ts);
    addLog({ actor, article: a.id, review: rid, action: 'pdf_anexado', detail: { arquivo: filename, tamanho: buf.length, origem: source, ...(url ? { url } : {}), ...(old ? { substituiu: old.filename } : {}) } });
  });
  return { name: filename, size: buf.length, source, by: actor, at: ts };
}
const asciiName = (a) => String(a.art_code || 'artigo').replace(/[^A-Za-z0-9._-]+/g, '_') + '.pdf';

route('GET', `/api/articles/${ID}/pdf`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  let buf = null;
  if (pdfRow(a.id)) { try { buf = fs.readFileSync(pdfFile(ax.r.id, a.id)); } catch { /* arquivo sumiu */ } }
  if (!buf) throw new HttpError(404, 'Este artigo ainda não tem PDF.');
  return { __raw: buf, type: 'application/pdf', name: asciiName(a), inline: c.query.get('download') !== '1' };
});
// Envio manual: JSON {name, data: base64}. Substitui o PDF anterior, se houver.
route('PUT', `/api/articles/${ID}/pdf`, { auth: true, body: 36 * 1024 * 1024 }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0])); needPdfAdmin(ax);
  if (a.dup_of) throw bad('Este artigo foi marcado como duplicado.');
  const data = String(c.body.data || '');
  if (!data) throw bad('Envie o arquivo PDF.');
  if (data.length > Math.ceil(MAX_PDF / 3) * 4 + 8) throw new HttpError(413, 'PDF maior que 25 MB.');
  return { pdf: storePdf(ax.r.id, a, Buffer.from(data, 'base64'), { name: c.body.name, source: 'envio' }, c.user.id) };
});
route('DELETE', `/api/articles/${ID}/pdf`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  needPdfAdmin(ax);
  const p = pdfRow(a.id);
  if (!p) throw new HttpError(404, 'Este artigo não tem PDF.');
  tx(() => {
    db.prepare('DELETE FROM article_pdfs WHERE article_id=?').run(a.id);
    addLog({ actor: c.user.id, article: a.id, review: ax.r.id, action: 'pdf_removido', detail: { arquivo: p.filename, origem: p.source } });
  });
  fs.rmSync(pdfFile(ax.r.id, a.id), { force: true });
  return { ok: true };
});
// Busca em acesso aberto de um artigo só, na hora (alguns segundos, pela fila de 1 chamada/s).
route('POST', `/api/articles/${ID}/pdf/fetch`, { auth: true }, async (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0])); needPdfAdmin(ax);
  if (a.dup_of) throw bad('Este artigo foi marcado como duplicado.');
  const cur = pdfRow(a.id);
  if (cur) return { found: true, pdf: pdfView(cur), errors: [] };
  if (!a.doi) throw bad('Este artigo não tem DOI. Envie o PDF manualmente.');
  const r = await findPdf(a.doi, { keys: apiKeys.keysFor(ax.r.id) });
  if (!r.buf) return { found: false, errors: r.errors };
  return { found: true, pdf: storePdf(ax.r.id, a, r.buf, { name: asciiName(a), source: r.source, url: r.url }, c.user.id), errors: r.errors };
});

// Busca em lote (segundo plano) para os artigos da etapa atual sem PDF e com DOI.
const pdfJobs = new Map();   // review_id → situação da busca em andamento ou da última
const PDF_ETA_EACH = 5;      // segundos por artigo, em média (2 a 6 chamadas na fila de 1/s)
function pdfCounts(r) {
  const members = stageMembers(r.id, r.stage);
  const arts = db.prepare('SELECT a.id,a.art_code,a.doi,p.article_id has FROM articles a LEFT JOIN article_pdfs p ON p.article_id=a.id WHERE a.review_id=? AND a.dup_of IS NULL ORDER BY a.id')
    .all(r.id).filter(x => !members || members.has(x.id));
  const nr = notRetrieved(r.id, r.stage), act = arts.filter(x => !nr.has(x.id));
  const missing = act.filter(x => !x.has);
  return { stage: r.stage, total: act.length, withPdf: act.length - missing.length, missing: missing.length, unavailable: nr.size, todo: missing.filter(x => x.doi) };
}
const pdfJobView = (j) => j && { running: j.running, cancelled: j.cancelled, total: j.total, done: j.done, found: j.found, stats: j.stats, notFound: j.notFound.length,
  errors: j.errors.slice(-20), current: j.current, eta: j.running ? (j.total - j.done) * PDF_ETA_EACH : 0, started_at: j.started_at, finished_at: j.finished_at };
route('GET', `/api/reviews/${ID}/pdfs`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const k = pdfCounts(ax.r);
  // Já houve busca em lote nesta etapa? (o log guarda; a situação da busca em si fica só na memória)
  const searched = !!db.prepare("SELECT 1 FROM log WHERE review_id=? AND action='pdfs_buscados' AND json_extract(detail,'$.etapa')=? LIMIT 1").get(ax.r.id, k.stage);
  return { stage: k.stage, total: k.total, withPdf: k.withPdf, missing: k.missing, unavailable: k.unavailable, withDoi: k.todo.length, eta: k.todo.length * PDF_ETA_EACH, searched, job: pdfJobView(pdfJobs.get(ax.r.id)) };
});
route('POST', `/api/reviews/${ID}/pdfs/fetch`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, cur = pdfJobs.get(rid);
  if (cur && cur.running) return { job: pdfJobView(cur) };
  const items = pdfCounts(ax.r).todo;
  if (!items.length) throw bad('Nenhum artigo da etapa atual está sem PDF e com DOI.');
  const job = { running: true, cancelled: false, total: items.length, done: 0, found: 0, stats: {}, notFound: [], errors: [], current: '', started_at: now(), finished_at: null };
  pdfJobs.set(rid, job);
  (async () => {
    for (const x of items) {
      if (job.cancelled) break;
      job.current = x.art_code;
      try {
        if (!pdfRow(x.id)) {
          const r = await findPdf(x.doi, { keys: apiKeys.keysFor(rid) });
          if (r.buf && !pdfRow(x.id)) { storePdf(rid, x, r.buf, { name: asciiName(x), source: r.source, url: r.url }, c.user.id); job.found++; job.stats[r.source] = (job.stats[r.source] || 0) + 1; }
          else if (!r.buf) job.notFound.push(x.art_code);
        }
      } catch (e) { job.errors.push(x.art_code + ': ' + e.message); }
      job.done++;
    }
    job.running = false; job.current = ''; job.finished_at = now();
    addLog({ actor: c.user.id, review: rid, action: 'pdfs_buscados', detail: { etapa: ax.r.stage, procurados: job.total, verificados: job.done, encontrados: job.found, fontes: job.stats, interrompida: job.cancelled || undefined } });
  })();
  return { job: pdfJobView(job) };
});
route('DELETE', `/api/reviews/${ID}/pdfs/fetch`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const j = pdfJobs.get(ax.r.id);
  if (j && j.running) j.cancelled = true;
  return { job: pdfJobView(j) };
});

/* ----- citação: chave BibTeX de cada artigo e o BibTeX para o texto final ----- */
// Chave: a do .bib importado, se for válida; senão sobrenome + ano + primeira palavra do título (ex.: silva2024deep).
// Repetidas ganham a, b, c… na ordem dos artigos, então a chave de um artigo não muda quando outros entram.
const ascii = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const KEY_STOP = new Set(['the', 'and', 'with', 'from', 'for', 'using', 'based', 'into', 'over', 'that', 'this', 'between']);
const splitAuthors = (s) => String(s || '').split(/\s*;\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
function autoKey(a) {
  const first = ascii(splitAuthors(a.authors)[0] || '');
  const last = ((first.includes(',') ? first.split(',')[0] : first.split(/\s+/).pop()) || '').replace(/[^A-Za-z]/g, '').toLowerCase() || 'anon';
  const word = (ascii(a.title).toLowerCase().match(/[a-z]{3,}/g) || []).find(w => !KEY_STOP.has(w)) || '';
  return last + (a.year || 'sd') + word;
}
function citeKeys(rid) {
  const used = new Set(), out = new Map();
  for (const a of db.prepare('SELECT id,bibkey,authors,year,title FROM articles WHERE review_id=? ORDER BY id').all(rid)) {
    const base = /^[A-Za-z][\w:.-]{1,60}$/.test(a.bibkey || '') ? a.bibkey : autoKey(a);
    let k = base, i = 0;
    while (used.has(k.toLowerCase())) k = base + String.fromCharCode(97 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : ''), i++;
    used.add(k.toLowerCase()); out.set(a.id, k);
  }
  return out;
}
const BIBESC = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#', '_': '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
const bibEsc = (s) => String(s || '').replace(/[\\{}&%$#_~^]/g, c => BIBESC[c]);
// BibTeX do artigo: o do Crossref (com a nossa chave) ou, sem ele, montado com os dados da revisão.
function articleBib(a, key) {
  if (a.bibtex) return a.bibtex.replace(/^(@\w+\s*\{)[^,]*,/, '$1' + key + ',');
  const f = [['author', bibEsc(splitAuthors(a.authors).join(' and '))], ['title', '{' + bibEsc(a.title) + '}'], ['journal', bibEsc(a.journal)],
    ['year', bibEsc(a.year)], ['doi', String(a.doi || '').replace(/[{}\s]/g, '')], ['url', String(a.url || '').replace(/[{}\s]/g, '')]].filter(([, v]) => v);
  return '@article{' + key + ',\n' + f.map(([k, v]) => '  ' + k + ' = {' + v + '}').join(',\n') + '\n}';
}
const BIB_FETCH = process.env.BIBTEX_FETCH !== 'off';
const bibPending = new Set();
// Busca em segundo plano o BibTeX completo de um artigo com DOI que ainda não tem.
function ensureBib(rid, aid) {
  if (!BIB_FETCH || bibPending.has(aid)) return;
  const a = db.prepare('SELECT doi,bibtex FROM articles WHERE id=?').get(aid);
  if (!a || !a.doi || a.bibtex) return;
  bibPending.add(aid);
  fetchBibtex(a.doi, { keys: apiKeys.keysFor(rid) })
    .then(b => { if (b) db.prepare("UPDATE articles SET bibtex=? WHERE id=? AND bibtex=''").run(b, aid); })
    .catch(() => {}).finally(() => bibPending.delete(aid));
}

/* ----- anotações no PDF: trecho marcado, nota e critério; mesma visibilidade dos comentários ----- */
const noteView = (n) => ({ id: n.id, stage: n.stage, user_id: n.user_id, user: n.user, page: n.page, quote: n.quote, note: n.note, code: n.code, field: n.field || '', rects: JSON.parse(n.rects), created_at: n.created_at, edited_at: n.edited_at });
// Ficha de leitura do texto completo: cada campo recebe texto escrito e trechos marcados no PDF (anotação com field).
const NOTE_FIELDS = ['objetivo', 'contribuicoes', 'dataset', 'metodologia', 'resultados', 'achados', 'discussao', 'limitacoes'];
const FIELD_LABEL = { objetivo: 'Objetivo', contribuicoes: 'Contribuições', dataset: 'Dataset', metodologia: 'Metodologia', resultados: 'Resultados',
  achados: 'Achados principais', discussao: 'Discussão', limitacoes: 'Limitações' };
function cleanRects(v) {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > 400) throw bad('Marcação inválida.');
  return v.map(r => {
    const q = Array.isArray(r) && r.length === 4 ? r.map(Number) : null;
    if (!q || q.some(x => !Number.isFinite(x) || x < -0.05 || x > 1.05)) throw bad('Marcação inválida.');
    return q.map(x => Math.round(Math.min(1, Math.max(0, x)) * 10000) / 10000);
  });
}
function noteInput(rid, b) {
  const note = String(b.note ?? '').trim(), field = String(b.field || '');
  const code = field ? '' : String(b.code || '');
  if (note.length > 4000) throw bad('Nota longa demais (máx. 4000 caracteres).');
  if (field && !NOTE_FIELDS.includes(field)) throw bad('Campo da ficha inválido.');
  if (code && !criteriaOf(rid).some(x => x.id === code)) throw bad('Critério inválido.');
  return { note, code, field };
}
// Quem pode anotar (e preencher a ficha) agora, em nome de quem, e em qual etapa.
function noteTarget(c, a, ax) {
  const { target, screener } = targetFor(c.user, ax, c.body.as);
  if (!screener && !(target.id === c.user.id && ax.canAdmin)) throw new HttpError(403, ax.role === 'viewer' ? 'Visualizadores só podem consultar a triagem.' : 'Você não pode anotar nesta revisão.');
  const stage = ax.r.stage;
  if (c.body.stage != null && Number(c.body.stage) !== stage) throw new HttpError(409, 'Essa etapa já foi encerrada: não recebe novas anotações.');
  if (a.dup_of) throw bad('Este artigo foi marcado como duplicado.');
  if (!inStage(ax.r.id, stage, a.id)) throw new HttpError(409, 'Este artigo não está na etapa atual.');
  return { target, stage };
}
const FIELD_SQL = 'SELECT f.*, u.name user FROM article_fields f JOIN users u ON u.id=f.user_id';
const fieldView = (f) => ({ user_id: f.user_id, user: f.user, stage: f.stage, field: f.field, text: f.text, updated_at: f.updated_at });
const NOTE_SQL = 'SELECT n.*, u.name user FROM annotations n JOIN users u ON u.id=n.user_id';
route('GET', `/api/articles/${ID}/annotations`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  const { target } = targetFor(c.user, ax, c.query.get('as'));
  const stage = stageFor(ax, c.query.get('stage')), all = ax.seesAll || stage < ax.r.stage;
  const rows = db.prepare(NOTE_SQL + ' WHERE n.article_id=? AND ' + (stage === SYNTH ? 'n.stage<=?' : 'n.stage=?') + ' ORDER BY n.page, n.id').all(a.id, stage).filter(n => all || n.user_id === target.id);
  const fields = db.prepare(FIELD_SQL + ' WHERE f.article_id=? AND ' + (stage === SYNTH ? 'f.stage<=?' : 'f.stage=?') + ' ORDER BY f.stage, u.name').all(a.id, stage).filter(f => all || f.user_id === target.id);
  return { stage, closed: stage < ax.r.stage, citekey: citeKeys(ax.r.id).get(a.id), annotations: rows.map(noteView), fields: fields.map(fieldView) };
});
route('POST', `/api/articles/${ID}/annotations`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  const { target, stage } = noteTarget(c, a, ax);
  const page = Number(c.body.page);
  if (!Number.isInteger(page) || page < 1 || page > 10000) throw bad('Página inválida.');
  const quote = String(c.body.quote || '').replace(/\s+/g, ' ').trim();
  if (quote.length > 3000) throw bad('Trecho longo demais (máx. 3000 caracteres).');
  const { note, code, field } = noteInput(ax.r.id, c.body), rects = cleanRects(c.body.rects);
  if (!quote && !note) throw bad('Marque um trecho ou escreva uma nota.');
  return tx(() => {
    const id = Number(db.prepare('INSERT INTO annotations(article_id,user_id,stage,page,quote,note,code,field,rects,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(a.id, target.id, stage, page, quote, note, code, field, JSON.stringify(rects), now()).lastInsertRowid);
    addLog({ actor: c.user.id, behalf: target.id !== c.user.id ? target.id : null, article: a.id, review: ax.r.id, action: 'anotacao_criada',
      detail: { anotacao_id: id, etapa: stage, pagina: page, trecho: quote, nota: note, criterio: code, campo: field || undefined } });
    ensureBib(ax.r.id, a.id);
    return { annotation: noteView(db.prepare(NOTE_SQL + ' WHERE n.id=?').get(id)) };
  });
});
function ownNote(c) {
  const row = db.prepare(NOTE_SQL + ' WHERE n.id=?').get(Number(c.params[0]));
  if (!row) throw new HttpError(404, 'Anotação não encontrada.');
  const { ax } = articleAccess(c.user, row.article_id);
  if (ax.role === 'viewer' && !ax.canAdmin) throw new HttpError(403, 'Visualizadores só podem consultar a triagem.');
  if (row.user_id !== c.user.id && !ax.canAdmin) throw new HttpError(403, 'Sem permissão.');
  if (row.stage !== ax.r.stage) throw new HttpError(409, 'Anotações de uma etapa encerrada não podem ser alteradas.');
  return { row, ax };
}
route('PUT', `/api/annotations/${ID}`, { auth: true }, (c) => {
  const { row, ax } = ownNote(c);
  const { note, code, field } = noteInput(ax.r.id, c.body);
  if (!row.quote && !note) throw bad('Sem trecho marcado, a nota não pode ficar vazia.');
  if (note === row.note && code === row.code && field === row.field) return { annotation: noteView(row) };
  return tx(() => {
    db.prepare('UPDATE annotations SET note=?, code=?, field=?, edited_at=? WHERE id=?').run(note, code, field, now(), row.id);
    addLog({ actor: c.user.id, behalf: row.user_id !== c.user.id ? row.user_id : null, article: row.article_id, review: ax.r.id, action: 'anotacao_editada',
      detail: { anotacao_id: row.id, nota_de: row.note, nota_para: note, criterio_de: row.code, criterio_para: code, campo_de: row.field, campo_para: field } });
    return { annotation: noteView(db.prepare(NOTE_SQL + ' WHERE n.id=?').get(row.id)) };
  });
});
route('DELETE', `/api/annotations/${ID}`, { auth: true }, (c) => {
  const { row, ax } = ownNote(c);
  return tx(() => {
    db.prepare('DELETE FROM annotations WHERE id=?').run(row.id);
    addLog({ actor: c.user.id, behalf: row.user_id !== c.user.id ? row.user_id : null, article: row.article_id, review: ax.r.id, action: 'anotacao_removida',
      detail: { anotacao_id: row.id, pagina: row.page, trecho: row.quote, nota: row.note, criterio: row.code, campo: row.field || undefined } });
    return { ok: true };
  });
});
// Texto escrito num campo da ficha de leitura (vazio apaga). Mesmas regras de quem anota.
route('PUT', `/api/articles/${ID}/fields`, { auth: true }, (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0]));
  const { target, stage } = noteTarget(c, a, ax);
  const field = String(c.body.field || '');
  if (!NOTE_FIELDS.includes(field)) throw bad('Campo da ficha inválido.');
  const text = String(c.body.text ?? '').replace(/\r\n?/g, '\n').trim();
  if (text.length > 20000) throw bad('Texto longo demais (máx. 20000 caracteres).');
  return tx(() => {
    const old = db.prepare('SELECT text FROM article_fields WHERE article_id=? AND user_id=? AND stage=? AND field=?').get(a.id, target.id, stage, field);
    const de = old ? old.text : '';
    if (de !== text) {
      if (!text) db.prepare('DELETE FROM article_fields WHERE article_id=? AND user_id=? AND stage=? AND field=?').run(a.id, target.id, stage, field);
      else db.prepare(`INSERT INTO article_fields(article_id,user_id,stage,field,text,updated_at) VALUES(?,?,?,?,?,?)
        ON CONFLICT(article_id,user_id,stage,field) DO UPDATE SET text=excluded.text,updated_at=excluded.updated_at`).run(a.id, target.id, stage, field, text, now());
      addLog({ actor: c.user.id, behalf: target.id !== c.user.id ? target.id : null, article: a.id, review: ax.r.id, action: 'ficha_campo',
        detail: { etapa: stage, campo: field, de, para: text } });
      if (text) ensureBib(ax.r.id, a.id);
    }
    const row = db.prepare(FIELD_SQL + ' WHERE f.article_id=? AND f.user_id=? AND f.stage=? AND f.field=?').get(a.id, target.id, stage, field);
    return { changed: de !== text, field: row ? fieldView(row) : null };
  });
});
// Anotações de uma etapa. Na síntese: as de todas as etapas, só dos artigos que chegaram à síntese (como na tela).
function stageNotes(rid, stage, cols) {
  const rows = db.prepare(`SELECT ${cols} FROM annotations n JOIN articles a ON a.id=n.article_id JOIN users u ON u.id=n.user_id
    WHERE a.review_id=? AND ${stage >= SYNTH ? 'n.stage<=?' : 'n.stage=?'} ORDER BY a.id, n.page, n.id`).all(rid, stage);
  const m = stage >= SYNTH ? stageMembers(rid, stage) : null;
  return m ? rows.filter(n => m.has(n.article_id)) : rows;
}
route('GET', `/api/reviews/${ID}/export/anotacoes.csv`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const stage = stageFor(ax, c.query.get('stage'));
  const keys = citeKeys(ax.r.id);
  const rows = stageNotes(ax.r.id, stage, 'a.id article_id,a.art_code,a.title,a.doi,u.name,n.stage,n.page,n.code,n.field,n.quote,n.note,n.created_at,n.edited_at');
  return { __raw: csv([['ART', 'Chave BibTeX', 'Título', 'DOI', 'Quem', 'Etapa', 'Página', 'Tipo', 'Critério', 'Trecho', 'Comentário', 'Citação', 'Criada em (UTC)', 'Editada em (UTC)'],
    ...rows.map(r => [r.art_code, keys.get(r.article_id), r.title, r.doi, r.name, r.stage, r.page, r.field ? FIELD_LABEL[r.field] || r.field : r.code ? 'Motivo' : 'Comentário', r.code, r.quote, r.note, '[@' + keys.get(r.article_id) + ', p. ' + r.page + ']', r.created_at, r.edited_at || ''])]),
    type: 'text/csv; charset=utf-8', name: (stage >= SYNTH ? 'anotacoes-sintese-' : 'anotacoes-etapa' + stage + '-') + fileSafe(ax.r.name) + '.csv' };
});

// Para o texto final: anotações em Markdown com citações no formato Pandoc ([@chave, p. N]) e as referências em BibTeX.
// Qualquer membro baixa; cada um recebe só as anotações que pode ver (as mesmas regras da tela).
function notesForText(c) {
  const ax = access(c.user, Number(c.params[0]));
  const stage = stageFor(ax, c.query.get('stage')), all = ax.seesAll || stage < ax.r.stage;
  const rows = stageNotes(ax.r.id, stage, 'n.*, u.name user, a.art_code, a.title, a.authors, a.year, a.journal, a.doi, a.url, a.bibtex')
    .filter(n => all || n.user_id === c.user.id);
  return { ax, stage, rows, keys: citeKeys(ax.r.id) };
}
route('GET', `/api/reviews/${ID}/export/anotacoes.md`, { auth: true }, (c) => {
  const { ax, stage, rows, keys } = notesForText(c);
  const crit = new Map(criteriaOf(ax.r.id).map(x => [x.id, x.short]));
  const out = ['# Anotações: ' + ax.r.name, '', (stage >= SYNTH ? 'Síntese: anotações de todas as etapas dos artigos escolhidos.' : 'Etapa ' + stage + '.') + ' Citações no formato Pandoc ([@chave, p. N]); as referências estão em referencias.bib.', ''];
  let cur = null;
  for (const n of rows) {
    const k = keys.get(n.article_id);
    if (n.article_id !== cur) { cur = n.article_id; out.push('## ' + n.title + ' (' + n.art_code + ') [@' + k + ']', ''); }
    const who = n.user + (n.field ? ' · ' + (FIELD_LABEL[n.field] || n.field).toLowerCase() : n.code ? ' · motivo ' + n.code + ' ' + (crit.get(n.code) || '') : ' · comentário');
    if (n.quote) out.push('> "' + n.quote + '" [@' + k + ', p. ' + n.page + ']', '');
    else out.push('Página ' + n.page + ' [@' + k + ', p. ' + n.page + ']', '');
    if (n.note) out.push(n.note, '');
    out.push('*' + who.trim() + '*', '');
  }
  if (!rows.length) out.push('Nenhuma anotação nesta etapa.');
  return { __raw: out.join('\n'), type: 'text/markdown; charset=utf-8', name: (stage >= SYNTH ? 'anotacoes-sintese-' : 'anotacoes-etapa' + stage + '-') + fileSafe(ax.r.name) + '.md' };
});
route('GET', `/api/reviews/${ID}/export/referencias.bib`, { auth: true }, (c) => {
  const { ax, stage, rows, keys } = notesForText(c);
  const seen = new Map();
  for (const n of rows) if (!seen.has(n.article_id)) seen.set(n.article_id, n);
  for (const id of seen.keys()) ensureBib(ax.r.id, id);   // os que faltam ficam completos na próxima exportação
  const body = [...seen.values()].map(a => articleBib(a, keys.get(a.article_id))).join('\n\n');
  return { __raw: '% Referências dos artigos anotados: ' + ax.r.name.replace(/[\r\n]+/g, ' ') + (stage >= SYNTH ? ', síntese' : ', etapa ' + stage) + '\n\n' + body + '\n', type: 'application/x-bibtex; charset=utf-8', name: (stage >= SYNTH ? 'referencias-sintese-' : 'referencias-etapa' + stage + '-') + fileSafe(ax.r.name) + '.bib' };
});

/* ----- síntese: kit LaTeX para o Overleaf ----- */
// Números do fluxograma PRISMA 2020 a partir das etapas. O que aconteceu antes da importação (total da busca, números
// por base, duplicados removidos fora daqui) o admin informa em Etapas → Fluxograma PRISMA (tabela prisma_extra).
db.exec(`CREATE TABLE IF NOT EXISTS prisma_extra(
  review_id INTEGER PRIMARY KEY REFERENCES reviews(id),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
)`);
function prismaExtra(rid) {
  const r = db.prepare('SELECT x.data,x.updated_at,u.name AS updated_by FROM prisma_extra x LEFT JOIN users u ON u.id=x.updated_by WHERE x.review_id=?').get(rid);
  return r ? { ...JSON.parse(r.data), updated_at: r.updated_at, updated_by: r.updated_by } : null;
}
const PRISMA_MAX = 10_000_000;
function cleanPrismaExtra(b) {
  const int = (v, opt) => {
    if (v === null || v === undefined || v === '') { if (opt) return null; v = 0; }
    const x = Number(v);
    if (!Number.isInteger(x) || x < 0 || x > PRISMA_MAX) throw bad('Os números do PRISMA precisam ser inteiros de 0 a 10.000.000.');
    return x;
  };
  let databases = null;
  if (Array.isArray(b.databases)) {
    if (b.databases.length > 40) throw bad('No máximo 40 bases.');
    databases = b.databases.map(d => ({ name: String((d && d.name) || '').replace(/\s+/g, ' ').trim().slice(0, 100), n: int(d && d.n) }))
      .filter(d => d.name);
  }
  return { total: int(b.total, true), databases, registers: int(b.registers), duplicates: int(b.duplicates), automation: int(b.automation), otherRemoved: int(b.otherRemoved) };
}
function prismaCounts(rid) {
  const all = db.prepare('SELECT COUNT(*) n, SUM(dup_of IS NOT NULL) d FROM articles WHERE review_id=?').get(rid);
  const bySource = db.prepare("SELECT COALESCE(NULLIF(TRIM(source),''),'Sem base') AS name, COUNT(*) n FROM articles WHERE review_id=? GROUP BY 1 ORDER BY n DESC, name").all(rid).map(r => ({ name: r.name, n: r.n }));
  const x = prismaExtra(rid) || {};
  const r = db.prepare('SELECT stage,published FROM reviews WHERE id=?').get(rid);
  const ready = { screening: r.stage >= 2, fulltext: r.stage > 2 || (r.stage === 2 && !!r.published) };
  const screened = stageCount(rid, 1);
  const sought = ready.screening ? stageCount(rid, 2) : null, notRet = ready.screening ? notRetrieved(rid, 2).size : null;
  // Motivos das exclusões no texto completo (um por artigo), quando a etapa 2 já tem resultado.
  const crit = new Map(criteriaOf(rid).map(c => [c.id, c.short]));
  const reasons = [];
  if (ready.fulltext) {
    const by = new Map();
    for (const e of exclusionsOf(rid, 2)) by.set(e.code, (by.get(e.code) || 0) + 1);
    for (const [code, n] of by) reasons.push({ code: code || '', short: code ? crit.get(code) || '' : 'Sem motivo', n });
    reasons.sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
  }
  // Incluídos: relatórios (artigos) e estudos (códigos ART distintos: preprint e versão publicada do mesmo estudo contam uma vez).
  let reports = null, studies = null;
  if (ready.fulltext) {
    const ids = stageMembers(rid, SYNTH);
    reports = ids.size;
    const arts = db.prepare('SELECT id,art_code FROM articles WHERE review_id=? AND dup_of IS NULL').all(rid).filter(a => ids.has(a.id));
    studies = new Set(arts.map(a => a.art_code || 'id' + a.id)).size;
  }
  const databases = x.databases || bySource;
  const dbTotal = x.total ?? (x.databases ? x.databases.reduce((s, d) => s + d.n, 0) : all.n);
  const registers = x.registers || 0, automation = x.automation || 0, otherRemoved = x.otherRemoved || 0;
  const duplicates = (x.duplicates || 0) + (all.d || 0);
  const identified = dbTotal + registers;
  const expected = identified - duplicates - automation - otherRemoved;
  return { identified, dbTotal, databases, bySource, registers, duplicates, duplicatesOutside: x.duplicates || 0, duplicatesHere: all.d || 0, automation, otherRemoved,
    screened, excludedScreening: ready.screening ? screened - sought : null, sought, notRetrieved: notRet,
    assessed: ready.screening ? sought - notRet : null, excludedFullText: ready.fulltext ? Math.max(0, sought - notRet - reports) : null,
    included: ready.fulltext ? studies : null, studies, reports, fullTextReasons: reasons, ready,
    check: { expected, screened, ok: expected === screened }, extra: prismaExtra(rid) };
}
function synthData(ax) {
  const rid = ax.r.id, ids = stageMembers(rid, SYNTH), keys = citeKeys(rid);
  const crit = new Map(criteriaOf(rid).map(x => [x.id, x.short]));
  const names = Object.fromEntries(db.prepare('SELECT id,name FROM users').all().map(u => [u.id, u.name]));
  const arts = db.prepare('SELECT id,art_code,title,authors,year,journal,doi,url,bibtex FROM articles WHERE review_id=? AND dup_of IS NULL ORDER BY id').all(rid).filter(a => ids.has(a.id));
  const com = new Map(), notes = new Map();
  for (const c of db.prepare('SELECT c.article_id,c.user_id,c.text,c.stage FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? ORDER BY c.stage, c.id').all(rid)) {
    if (!com.has(c.article_id)) com.set(c.article_id, []);
    com.get(c.article_id).push({ user: names[c.user_id], stage: c.stage, text: c.text });
  }
  for (const n of db.prepare(NOTE_SQL + ' JOIN articles a ON a.id=n.article_id WHERE a.review_id=? ORDER BY n.page, n.id').all(rid)) {
    if (!notes.has(n.article_id)) notes.set(n.article_id, []);
    notes.get(n.article_id).push({ user: n.user, page: n.page, quote: n.quote, note: n.note, code: n.code, codeName: crit.get(n.code) || '' });
  }
  const shortAuthors = (s) => { const l = splitAuthors(s); return l.length ? l[0].split(',')[0] + (l.length > 1 ? ' et al.' : '') : ''; };
  return {
    review: ax.r.name, date: now().slice(0, 10), prisma: prismaCounts(rid),
    authors: membersOf(rid).filter(m => m.active && m.role !== 'viewer').map(m => m.name),
    protocol: (protocolOf(rid) || {}).data || null,
    articles: arts.map(a => ({ id: a.id, key: keys.get(a.id), art: a.art_code, title: a.title, authorsShort: shortAuthors(a.authors), journal: a.journal, year: a.year,
      bib: articleBib(a, keys.get(a.id)), hasBib: !!a.bibtex, comments: com.get(a.id) || [], notes: notes.get(a.id) || [] })),
  };
}
route('GET', '/api/latex/templates', { auth: true }, () => ({ templates: latex.templateList() }));
route('GET', `/api/reviews/${ID}/synthesis`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0]));
  if (ax.r.stage !== SYNTH) throw new HttpError(409, 'A revisão ainda não chegou à síntese.');
  const d = synthData(ax);
  for (const a of d.articles) if (!a.hasBib) ensureBib(ax.r.id, a.id);
  return { prisma: d.prisma, authors: d.authors, articles: d.articles.length, withBib: d.articles.filter(a => a.hasBib).length,
    comments: d.articles.reduce((n, a) => n + a.comments.length, 0), notes: d.articles.reduce((n, a) => n + a.notes.length, 0), templates: latex.templateList() };
});
// Fluxograma PRISMA 2020 (Etapas, só admin): números, desenho em SVG e TikZ, e o que aconteceu antes da importação.
route('GET', `/api/reviews/${ID}/prisma`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const p = prismaCounts(ax.r.id);
  return { prisma: p, svg: prisma.svg(p) };
});
route('PUT', `/api/reviews/${ID}/prisma`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const before = prismaExtra(ax.r.id), data = cleanPrismaExtra(c.body || {});
  tx(() => {
    db.prepare(`INSERT INTO prisma_extra(review_id,data,updated_at,updated_by) VALUES(?,?,?,?)
      ON CONFLICT(review_id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(ax.r.id, JSON.stringify(data), now(), c.user.id);
    const strip = (x) => x ? { total: x.total, databases: x.databases, registers: x.registers, duplicates: x.duplicates, automation: x.automation, otherRemoved: x.otherRemoved } : null;
    addLog({ actor: c.user.id, review: ax.r.id, action: 'prisma_numeros', detail: { antes: strip(before), depois: data } });
  });
  const p = prismaCounts(ax.r.id);
  return { prisma: p, svg: prisma.svg(p) };
});
route('GET', `/api/reviews/${ID}/export/prisma.svg`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { __raw: prisma.svg(prismaCounts(ax.r.id)), type: 'image/svg+xml; charset=utf-8', name: 'prisma-' + fileSafe(ax.r.name) + '.svg' };
});
route('GET', `/api/reviews/${ID}/export/prisma.tex`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { __raw: latex.prismaTex(prismaCounts(ax.r.id), now().slice(0, 10)), type: 'application/x-tex; charset=utf-8', name: 'prisma-' + fileSafe(ax.r.name) + '.tex' };
});
// Qualquer membro baixa o kit (ou o envia ao Overleaf pelo navegador, com ?para=overleaf).
route('GET', `/api/reviews/${ID}/export/latex.zip`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0]));
  if (ax.r.stage !== SYNTH) throw new HttpError(409, 'O kit LaTeX fica disponível na síntese.');
  const d = synthData(ax);
  const kit = latex.buildKit(String(c.query.get('modelo') || ''), d);
  if (!kit) throw bad('Modelo desconhecido.');
  for (const a of d.articles) if (!a.hasBib) ensureBib(ax.r.id, a.id);
  const dest = c.query.get('para') === 'overleaf' ? 'overleaf' : 'download';
  addLog({ actor: c.user.id, review: ax.r.id, action: 'latex_exportado', detail: { modelo: kit.template.id, destino: dest, artigos: d.articles.length } });
  return { __raw: kit.zip, type: 'application/zip', name: 'overleaf-' + kit.template.id + '-' + fileSafe(ax.r.name) + '.zip' };
});

/* ----- etapas ----- */
// Escolha um a um: põe (pick=true) ou tira (pick=false) um artigo da etapa seguinte; null volta à regra automática.
route('PUT', `/api/reviews/${ID}/stages/${ID}/picks/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, stage = Number(c.params[1]), aid = Number(c.params[2]);
  if (stage < 2 || stage > MAX_STAGE || stage > ax.r.stage + 1) throw new HttpError(404, 'Etapa não encontrada.');
  const prev = stageMembers(rid, stage - 1);
  const a = db.prepare('SELECT id FROM articles WHERE id=? AND review_id=? AND dup_of IS NULL').get(aid, rid);
  if (!a || (prev && !prev.has(aid))) throw new HttpError(404, 'Artigo não encontrado nesta etapa.');
  const pick = c.body.pick == null ? null : c.body.pick ? 1 : 0;
  const old = picksOf(rid, stage).get(aid);
  return tx(() => {
    if (pick === null) db.prepare('DELETE FROM stage_picks WHERE review_id=? AND stage=? AND article_id=?').run(rid, stage, aid);
    else db.prepare(`INSERT INTO stage_picks(review_id,stage,article_id,pick,user_id,ts) VALUES(?,?,?,?,?,?)
      ON CONFLICT(review_id,stage,article_id) DO UPDATE SET pick=excluded.pick,user_id=excluded.user_id,ts=excluded.ts`).run(rid, stage, aid, pick, c.user.id, now());
    const isIn = stageMembers(rid, stage).has(aid);
    if ((old ?? null) !== pick) addLog({ actor: c.user.id, article: aid, review: rid, action: 'etapa_escolha', detail: { etapa: stage, de: old ?? null, para: pick, entra: isIn } });
    return { in: isIn, pick, count: stageCount(rid, stage) };
  });
});
// Motivos das exclusões no texto completo (fluxograma PRISMA): lista e escolha do motivo pelo admin.
function exclStage(ax, s) {
  const stage = Number(s);
  if (!needsReason(stage) || stage > ax.r.stage) throw new HttpError(404, 'Etapa não encontrada.');
  return stage;
}
route('GET', `/api/reviews/${ID}/stages/${ID}/exclusions`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const stage = exclStage(ax, c.params[1]);
  return { stage, final: stage < ax.r.stage || !!ax.r.published, exclusions: exclusionsOf(ax.r.id, stage) };
});
route('PUT', `/api/reviews/${ID}/stages/${ID}/exclusions/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, stage = exclStage(ax, c.params[1]), aid = Number(c.params[2]);
  if (stage === ax.r.stage && !ax.r.published) throw new HttpError(409, 'Os motivos das exclusões são escolhidos depois de publicar os resultados.');
  const e = exclusionsOf(rid, stage).find(x => x.id === aid);
  if (!e) throw new HttpError(404, 'Este artigo não foi excluído nesta etapa.');
  const code = c.body.code == null || c.body.code === '' ? null : String(c.body.code);
  if (code && !criteriaOf(rid).some(x => x.kind === 'E' && x.id === code)) throw bad('Escolha um critério de exclusão.');
  if (code === e.chosen) return { changed: false, exclusion: e };
  return tx(() => {
    if (code === null) db.prepare('DELETE FROM exclusion_reasons WHERE review_id=? AND stage=? AND article_id=?').run(rid, stage, aid);
    else db.prepare(`INSERT INTO exclusion_reasons(review_id,stage,article_id,code,user_id,ts) VALUES(?,?,?,?,?,?)
      ON CONFLICT(review_id,stage,article_id) DO UPDATE SET code=excluded.code,user_id=excluded.user_id,ts=excluded.ts`).run(rid, stage, aid, code, c.user.id, now());
    addLog({ actor: c.user.id, article: aid, review: rid, action: 'motivo_exclusao', detail: { etapa: stage, de: e.code, para: code || e.auto, automatico: !code } });
    return { changed: true, exclusion: exclusionsOf(rid, stage).find(x => x.id === aid) };
  });
});
// Texto completo não obtido: o admin tira o artigo da triagem da etapa atual (a partir da 2), com o motivo.
// As decisões já feitas ficam guardadas; desfazer devolve o artigo à triagem.
function unavailableTarget(c) {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, stage = Number(c.params[1]), aid = Number(c.params[2]);
  if (stage !== ax.r.stage || stage < 2 || stage >= SYNTH) throw new HttpError(409, 'Só dá para marcar texto não obtido na etapa atual de texto completo.');
  const a = db.prepare('SELECT id FROM articles WHERE id=? AND review_id=? AND dup_of IS NULL').get(aid, rid);
  if (!a || !inStage(rid, stage, aid)) throw new HttpError(404, 'Artigo não encontrado nesta etapa.');
  return { ax, rid, stage, aid };
}
route('PUT', `/api/reviews/${ID}/stages/${ID}/unavailable/${ID}`, { auth: true }, (c) => {
  const { rid, stage, aid } = unavailableTarget(c);
  const reason = String(c.body.reason || '').replace(/\s+/g, ' ').trim();
  if (reason.length < 3 || reason.length > 500) throw bad('Informe o motivo (até 500 caracteres).');
  const old = notRetrieved(rid, stage).get(aid), ts = now();
  return tx(() => {
    db.prepare(`INSERT INTO not_retrieved(review_id,stage,article_id,reason,user_id,ts) VALUES(?,?,?,?,?,?)
      ON CONFLICT(review_id,stage,article_id) DO UPDATE SET reason=excluded.reason,user_id=excluded.user_id,ts=excluded.ts`).run(rid, stage, aid, reason, c.user.id, ts);
    addLog({ actor: c.user.id, article: aid, review: rid, action: 'texto_nao_obtido', detail: { etapa: stage, motivo: reason, ...(old ? { motivo_anterior: old.reason } : {}) } });
    return { unavailable: { reason, by: c.user.id, at: ts } };
  });
});
route('DELETE', `/api/reviews/${ID}/stages/${ID}/unavailable/${ID}`, { auth: true }, (c) => {
  const { rid, stage, aid } = unavailableTarget(c);
  const old = notRetrieved(rid, stage).get(aid);
  if (!old) return { ok: true };
  return tx(() => {
    db.prepare('DELETE FROM not_retrieved WHERE review_id=? AND stage=? AND article_id=?').run(rid, stage, aid);
    addLog({ actor: c.user.id, article: aid, review: rid, action: 'texto_nao_obtido_desfeito', detail: { etapa: stage, motivo: old.reason } });
    return { ok: true };
  });
});
// Inicia a etapa seguinte: a atual precisa estar publicada (resultado fechado) e ter quem passe.
route('POST', `/api/reviews/${ID}/stages`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const r = ax.r, next = r.stage + 1;
  if (next > MAX_STAGE) throw bad('Esta revisão já está na última etapa.');
  if (!r.published) throw new HttpError(409, 'Publique os resultados desta etapa antes de iniciar a seguinte.');
  const n = stageCount(r.id, next);
  if (!n) throw bad('Nenhum artigo foi selecionado para a próxima etapa.');
  if (needsReason(r.stage)) {
    const miss = exclusionsOf(r.id, r.stage).filter(e => !e.code).length;
    if (miss) throw new HttpError(409, miss === 1 ? '1 artigo excluído no texto completo está sem motivo: escolha o motivo antes de iniciar a etapa seguinte.' : `${miss} artigos excluídos no texto completo estão sem motivo: escolha os motivos antes de iniciar a etapa seguinte.`);
  }
  return tx(() => {
    snapRoles(r.id, r.stage);
    db.prepare('UPDATE reviews SET stage=?, published=0 WHERE id=?').run(next, r.id);
    addLog({ actor: c.user.id, review: r.id, action: 'etapa_iniciada', detail: { etapa: next, artigos: n } });
    if (next === SYNTH) for (const id of stageMembers(r.id, next)) ensureBib(r.id, id);
    return { stage: next, articles: n };
  });
});
// Desfaz o início da etapa atual, enquanto ela não tiver decisões nem comentários.
route('DELETE', `/api/reviews/${ID}/stages/${ID}`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const r = ax.r, stage = Number(c.params[1]);
  if (stage !== r.stage || stage < 2) throw bad('Só dá para desfazer o início da etapa atual.');
  const used = db.prepare(`SELECT (SELECT COUNT(*) FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND d.stage=?) + (SELECT COUNT(*) FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? AND c.stage=?)
    + (SELECT COUNT(*) FROM annotations n JOIN articles a ON a.id=n.article_id WHERE a.review_id=? AND n.stage=?)
    + (SELECT COUNT(*) FROM article_fields f JOIN articles a ON a.id=f.article_id WHERE a.review_id=? AND f.stage=?)
    + (SELECT COUNT(*) FROM not_retrieved WHERE review_id=? AND stage=?) n`).get(r.id, stage, r.id, stage, r.id, stage, r.id, stage, r.id, stage).n;
  if (used) throw new HttpError(409, 'A etapa já tem decisões, comentários ou anotações; não dá mais para desfazer o início.');
  return tx(() => {
    db.prepare('UPDATE reviews SET stage=?, published=1 WHERE id=?').run(stage - 1, r.id);
    // A etapa reaberta volta a usar os papéis de agora.
    db.prepare('DELETE FROM stage_roles WHERE review_id=? AND stage=?').run(r.id, stage - 1);
    addLog({ actor: c.user.id, review: r.id, action: 'etapa_desfeita', detail: { etapa: stage } });
    return { stage: stage - 1 };
  });
});

/* ----- log da revisão: só o administrador ----- */
route('GET', `/api/reviews/${ID}/log`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const q = c.query;
  const limit = Math.min(Math.max(Number(q.get('limit')) || 100, 1), 500);
  const offset = Math.max(Number(q.get('offset')) || 0, 0);
  const where = ['l.review_id=?'], args = [ax.r.id];
  if (q.get('user')) { where.push('(l.actor_id=? OR l.on_behalf_id=?)'); args.push(Number(q.get('user')), Number(q.get('user'))); }
  if (q.get('action')) { where.push('l.action=?'); args.push(q.get('action')); }
  if (q.get('article')) { where.push('l.article_id=?'); args.push(Number(q.get('article'))); }
  if (q.get('q')) { where.push('(a.title LIKE ? OR a.art_code LIKE ? OR l.detail LIKE ?)'); const l = '%' + q.get('q').slice(0, 80).replace(/[%_]/g, '') + '%'; args.push(l, l, l); }
  const W = 'WHERE ' + where.join(' AND ');
  const base = `FROM log l LEFT JOIN articles a ON a.id=l.article_id LEFT JOIN users ua ON ua.id=l.actor_id LEFT JOIN users ub ON ub.id=l.on_behalf_id ${W}`;
  const total = db.prepare(`SELECT COUNT(*) n ${base}`).get(...args).n;
  const rows = db.prepare(`SELECT l.id,l.ts,l.action,l.detail,l.article_id,l.actor_id,l.on_behalf_id,a.title,a.art_code AS art,ua.name AS actor,ub.name AS behalf ${base} ORDER BY l.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  return { total, rows: rows.map(r => ({ ...r, detail: JSON.parse(r.detail) })) };
});

/* ----- importação e duplicados ----- */
const BIG = 30 * 1024 * 1024;
route('POST', `/api/reviews/${ID}/import/preview`, { auth: true, body: BIG }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const { items, skipped } = parseFiles(c.body.files);
  const dup = analyzeImport(ax.r.id, items);
  return {
    total: items.length, skipped,
    entries: items.map((x, i) => ({ i, file: x.file, title: x.title, year: x.year, journal: x.journal, doi: x.doi,
      authors: x.authors.split('; ').slice(0, 3).join('; ') + (x.authors.split('; ').length > 3 ? ' et al.' : ''),
      abstract: x.abstract.slice(0, 280), dup: dup[i] })),
  };
});

route('POST', `/api/reviews/${ID}/import`, { auth: true, body: BIG }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id;
  const { items, skipped } = parseFiles(c.body.files);
  const skip = new Set(Array.isArray(c.body.skip) ? c.body.skip.map(Number) : []);
  const files = [...new Set(items.map(x => x.file))];
  const dup = analyzeImport(rid, items);
  // Depois da etapa 1, artigos novos não entram (a triagem de título e resumo já foi encerrada);
  // completar resumo e autores dos que já estão continua valendo.
  if (ax.r.stage > 1 && items.some((x, i) => !skip.has(i))) throw new HttpError(409, 'A revisão já passou da etapa de título e resumo: artigos novos não podem mais entrar. Dá para usar o .bib só para completar os que já estão nela.');
  const out = tx(() => {
    const imp = Number(db.prepare('INSERT INTO imports(review_id,user_id,files,entries,added,skipped,ts) VALUES(?,?,?,?,0,0,?)').run(rid, c.user.id, JSON.stringify(files), items.length, now()).lastInsertRowid);
    const ins = db.prepare('INSERT INTO articles(review_id,art_code,title,year,journal,doi,source,url,scholar,abstract,authors,bibkey,import_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
    let n = nextArtNumber(rid), added = 0;
    items.forEach((x, i) => {
      if (skip.has(i)) return;
      ins.run(rid, 'ART-' + String(n++).padStart(4, '0'), x.title, x.year, x.journal, x.doi, x.source, x.url, x.scholar, x.abstract, x.authors, x.bibkey, imp);
      added++;
    });
    const ignored = items.length - added;
    // Duplicados de artigos já importados completam resumo e autores que estiverem faltando.
    let completed = 0;
    const fillAbs = db.prepare("UPDATE articles SET abstract=? WHERE id=? AND abstract=''");
    const fillAut = db.prepare("UPDATE articles SET authors=? WHERE id=? AND authors=''");
    dup.forEach((d, i) => {
      if (!d || d.kind !== 'existing' || !skip.has(i)) return;
      if (d.fills && fillAbs.run(items[i].abstract, d.refId).changes) completed++;
      if (d.fillsAuthors) fillAut.run(items[i].authors, d.refId);
    });
    db.prepare('UPDATE imports SET added=?, skipped=? WHERE id=?').run(added, ignored, imp);
    const withAbs = db.prepare("SELECT COUNT(*) n FROM articles WHERE import_id=? AND abstract<>''").get(imp).n;
    addLog({ actor: c.user.id, review: rid, action: 'importacao_bib', detail: { arquivos: files, referencias: items.length, importados: added, ignorados: ignored, sem_titulo: skipped, resumos_completados: completed, com_resumo_no_bib: withAbs } });
    return { added, ignored, skipped, completed, withAbstract: withAbs, imp };
  });
  // Opcional: o resumo veio do .bib quando havia; os que faltaram são buscados pelo DOI em segundo plano.
  let queued = 0, eta = 0, noDoi = 0;
  if (c.body.fetchMissing) {
    const miss = db.prepare("SELECT id,doi FROM articles WHERE import_id=? AND abstract=''").all(out.imp);
    const items2 = miss.filter(x => x.doi);
    noDoi = miss.length - items2.length;
    if (items2.length) { startAbsJob(rid, c.user.id, items2, 'importacao'); queued = items2.length; eta = absEta(queued); }
  }
  const { imp: _imp, ...res } = out;
  return { ...res, queued, eta, noDoi };
});

/* ----- resumos pelo DOI (OpenAlex, PubMed, Semantic Scholar, Crossref) ----- */
const absJobs = new Map();   // review_id → situação da busca em andamento ou da última
const absCounts = (rid) => db.prepare(`SELECT COUNT(*) n, SUM(abstract='') missing, SUM(abstract='' AND doi<>'') with_doi FROM articles WHERE review_id=? AND dup_of IS NULL`).get(rid);
// Tempo máximo esperado, em segundos, para n DOIs, com a fila de 1 chamada/s: no pior caso o Crossref
// consulta cada DOI (n chamadas), mais os lotes de OpenAlex e PubMed (50 por lote; o PubMed faz 2 chamadas
// por lote) e do Semantic Scholar (400 por lote). Na prática costuma sair antes.
const absEta = (n) => n ? Math.ceil(5 + (n + 3 * Math.ceil(n / 50) + Math.ceil(n / 400)) * Math.max(GLOBAL_GAP, 250) / 1000) : 0;
const setAbsStmt = () => db.prepare("UPDATE articles SET abstract=? WHERE id=? AND abstract=''");
const setAutStmt = () => db.prepare("UPDATE articles SET authors=? WHERE id=? AND authors=''");

// Busca em segundo plano. Se já houver uma rodando na revisão, os novos artigos entram na fila e
// são buscados logo depois, na mesma busca (o total e o contador continuam valendo).
function startAbsJob(rid, actorId, items, origin) {
  const cur = absJobs.get(rid);
  if (cur && cur.running) {
    const seen = new Set([...cur.ids, ...cur.queue.map(x => x.id)]);
    const add = items.filter(x => !seen.has(x.id));
    cur.queue.push(...add); cur.total += add.length; cur.eta += absEta(add.length);
    return cur;
  }
  const job = { running: true, phase: '', origin, total: items.length, found: 0, stats: {}, errors: [], eta: absEta(items.length),
    started_at: now(), finished_at: null, ids: items.map(x => x.id), queue: [] };
  absJobs.set(rid, job);
  const setAbs = setAbsStmt(), setAut = setAutStmt();
  (async () => {
    let batch = items;
    while (batch.length) {
      try {
        const r = await findAbstracts(batch, {
          keys: apiKeys.keysFor(rid),
          onPhase: (name) => { job.phase = name; },
          onFound: (ids, v) => { for (const id of ids) { if (v.abstract && setAbs.run(v.abstract, id).changes) job.found++; if (v.authors) setAut.run(v.authors, id); } },
        });
        for (const [k, v] of Object.entries(r.stats)) job.stats[k] = (job.stats[k] || 0) + v;
        job.errors.push(...r.errors);
      } catch (e) { job.errors.push(e.message); }
      batch = job.queue.splice(0); job.ids.push(...batch.map(x => x.id));
    }
    job.running = false; job.phase = ''; job.finished_at = now();
    addLog({ actor: actorId, review: rid, action: 'resumos_buscados', detail: { origem: origin, procurados: job.total, encontrados: job.found, fontes: job.stats, erros: job.errors } });
  })();
  return job;
}
const jobView = (j) => j && { running: j.running, phase: j.phase, origin: j.origin, total: j.total, found: j.found, stats: j.stats, errors: j.errors,
  eta: j.eta, started_at: j.started_at, finished_at: j.finished_at };

route('GET', `/api/reviews/${ID}/abstracts`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const k = absCounts(ax.r.id);
  return { total: k.n, missing: k.missing || 0, withDoi: k.with_doi || 0, eta: absEta(k.with_doi || 0), job: jobView(absJobs.get(ax.r.id)) };
});
// Um artigo só, na hora: o admin espera a resposta (alguns segundos, respeitando os mesmos limites).
route('POST', `/api/articles/${ID}/abstract/fetch`, { auth: true }, async (c) => {
  const { a, ax } = articleAccess(c.user, Number(c.params[0])); needAdmin(ax);
  if (a.abstract) return { found: true, abstract: a.abstract, authors: a.authors, source: null };
  if (!a.doi) throw bad('Este artigo não tem DOI. O resumo só pode vir de um .bib.');
  let got = null;
  const waited = queueWaitMs();
  const r = await findAbstracts([{ id: a.id, doi: a.doi }], { keys: apiKeys.keysFor(ax.r.id), onFound: (ids, v) => { if (v.abstract || !got) got = v; } });
  if (got && got.abstract) setAbsStmt().run(got.abstract, a.id);
  if (got && got.authors) setAutStmt().run(got.authors, a.id);
  const now2 = db.prepare('SELECT abstract,authors FROM articles WHERE id=?').get(a.id);
  if (now2.abstract) addLog({ actor: c.user.id, review: ax.r.id, article: a.id, action: 'resumo_buscado', detail: { fonte: got && got.source } });
  return { found: !!now2.abstract, abstract: now2.abstract, authors: now2.authors, source: got && got.source, errors: r.errors, queuedMs: waited };
});

/* ----- chaves de API das bases, por revisão (cifradas; o valor nunca volta ao navegador) ----- */
route('GET', `/api/reviews/${ID}/apikeys`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { keys: apiKeys.status(ax.r.id), gapMs: GLOBAL_GAP, queueMs: queueWaitMs() };
});
route('PUT', `/api/reviews/${ID}/apikeys`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  if (!c.body || typeof c.body.keys !== 'object' || Array.isArray(c.body.keys)) throw bad('Envie as chaves.');
  let r;
  try { r = tx(() => apiKeys.save(ax.r.id, c.user.id, c.body.keys)); }
  catch (e) { if (e.status === 400) throw bad(e.message); throw e; }
  if (r.set.length || r.removed.length) addLog({ actor: c.user.id, review: ax.r.id, action: 'chaves_api', detail: { gravadas: r.set, removidas: r.removed } });
  return { keys: apiKeys.status(ax.r.id) };
});

/* ----- IA: importação de protocolos (planejamento na criação; PROSPERO na configuração) ----- */
db.exec(`CREATE TABLE IF NOT EXISTS review_protocol(
  review_id INTEGER PRIMARY KEY REFERENCES reviews(id),
  data TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  usage TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
)`);
const MAX_PROTOCOL = 32 * 1024 * 1024;
function protocolPdf(body) {
  const data = String(body.data || '');
  if (!data) throw bad('Envie o PDF do protocolo.');
  if (data.length > Math.ceil(MAX_PROTOCOL / 3) * 4 + 8) throw new HttpError(413, 'PDF maior que 32 MB.');
  const buf = Buffer.from(data, 'base64');
  if (!isPdf(buf)) throw bad('O arquivo não é um PDF.');
  return buf;
}
function protocolOf(rid) {
  const p = db.prepare('SELECT p.*,u.name AS updated_by_name FROM review_protocol p LEFT JOIN users u ON u.id=p.updated_by WHERE p.review_id=?').get(rid);
  return p ? { data: JSON.parse(p.data), file_name: p.file_name, provider: p.provider, model: p.model, usage: JSON.parse(p.usage),
    created_at: p.created_at, updated_at: p.updated_at, updated_by: p.updated_by_name } : null;
}

route('GET', '/api/ai/catalog', { auth: true }, () => ({ providers: ai.catalog() }));
// Protocolo de planejamento na tela de nova revisão: a revisão ainda não existe, então a chave vem digitada,
// de outra revisão que a pessoa administra ou do servidor. Nada é gravado: o resultado preenche o formulário.
route('POST', '/api/ai/plan', { auth: true, body: 44 * 1024 * 1024 }, (c) => {
  const { provider, model } = c.body;
  if (!ai.modelOf(provider, model)) throw bad('Escolha o fornecedor e o modelo de IA.');
  let key = typeof c.body.key === 'string' ? c.body.key.trim() : '';
  const from = Number(c.body.keysFrom);
  if (!key && from) { needAdmin(access(c.user, from)); key = apiKeys.keysFor(from)[provider] || ''; }
  if (!key) key = ai.serverKey(provider);
  if (!key) throw bad('Informe a chave de API de ' + ai.CATALOG[provider].name + '.');
  const pdf = protocolPdf(c.body);
  return { job: ai.startJob(c.user.id, () => ai.run('planejamento', { provider, model, key, pdf })) };
});
route('GET', '/api/ai/jobs/([a-z0-9-]{1,40})', { auth: true }, (c) => {
  const j = ai.getJob(c.params[0], c.user.id);
  if (!j) throw new HttpError(404, 'Tarefa não encontrada (o servidor pode ter reiniciado). Envie o PDF de novo.');
  if (j.state === 'error') return { state: 'error', error: j.error };
  return { state: j.state, seconds: Math.round((Date.now() - j.started) / 1000), result: j.state === 'done' ? j.result : undefined };
});

// Fornecedor, modelo e chave de IA da revisão.
route('GET', `/api/reviews/${ID}/ai`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { ...apiKeys.aiStatus(ax.r.id), providers: ai.catalog() };
});
route('PUT', `/api/reviews/${ID}/ai`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const { provider, model } = c.body;
  if (!ai.modelOf(provider, model)) throw bad('Escolha o fornecedor e o modelo de IA.');
  tx(() => {
    if (typeof c.body.key === 'string' && c.body.key.trim()) {
      try { apiKeys.save(ax.r.id, c.user.id, { [provider]: c.body.key }); } catch (e) { if (e.status === 400) throw bad(e.message); throw e; }
      addLog({ actor: c.user.id, review: ax.r.id, action: 'chaves_api', detail: { gravadas: [provider], removidas: [] } });
    }
    if (c.body.removeKey === true) {
      const r = apiKeys.save(ax.r.id, c.user.id, { [provider]: null });
      if (r.removed.length) addLog({ actor: c.user.id, review: ax.r.id, action: 'chaves_api', detail: { gravadas: [], removidas: r.removed } });
    }
    apiKeys.setAi(ax.r.id, c.user.id, provider, model);
    addLog({ actor: c.user.id, review: ax.r.id, action: 'ia_config', detail: { fornecedor: provider, modelo: model } });
  });
  return { ...apiKeys.aiStatus(ax.r.id), providers: ai.catalog() };
});

// Protocolo PROSPERO: vira a parte metodológica (no passado), editável, e vai para o kit LaTeX.
route('GET', `/api/reviews/${ID}/protocol`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { protocol: protocolOf(ax.r.id), ai: apiKeys.aiConfig(ax.r.id) };
});
route('POST', `/api/reviews/${ID}/protocol`, { auth: true, body: 44 * 1024 * 1024 }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const cfg = apiKeys.aiConfig(ax.r.id);
  if (!cfg || !ai.modelOf(cfg.provider, cfg.model)) throw bad('Escolha antes o fornecedor e o modelo de IA desta revisão.');
  const key = apiKeys.keysFor(ax.r.id)[cfg.provider];
  if (!key) throw bad('Cadastre a chave de API de ' + ai.CATALOG[cfg.provider].name + ' antes de enviar o protocolo.');
  const pdf = protocolPdf(c.body), rid = ax.r.id, uid = c.user.id, fileName = String(c.body.name || 'protocolo.pdf').slice(0, 200);
  return { job: ai.startJob(uid, async () => {
    const r = await ai.run('prospero', { ...cfg, key, pdf });
    tx(() => {
      db.prepare(`INSERT INTO review_protocol(review_id,data,file_name,provider,model,usage,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(review_id) DO UPDATE SET data=excluded.data,file_name=excluded.file_name,provider=excluded.provider,model=excluded.model,usage=excluded.usage,
        created_at=excluded.created_at,created_by=excluded.created_by,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
        .run(rid, JSON.stringify(r.data), fileName, cfg.provider, cfg.model, JSON.stringify(r.usage), now(), uid, now(), uid);
      addLog({ actor: uid, review: rid, action: 'ia_protocolo', detail: { tipo: 'prospero', arquivo: fileName, fornecedor: cfg.provider, modelo: cfg.model,
        tokens_entrada: r.usage.input, tokens_saida: r.usage.output, custo_usd: r.usage.usd, segundos: r.usage.seconds, notas: r.data.notes.length } });
    });
    // Primeira leitura: monta também o formulário de extração. Se já houver um, fica como está (o admin pode gerar de novo).
    let formError = null;
    if (!formOf(rid)) {
      try { await generateForm(rid, uid, cfg, key); } catch (e) { formError = e.message || String(e); if (!(e instanceof ai.AiError)) console.error(e); }
    }
    return { protocol: protocolOf(rid), form: formOf(rid), formError };
  }) };
});
route('PUT', `/api/reviews/${ID}/protocol`, { auth: true, body: 4 * 1024 * 1024 }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  if (!db.prepare('SELECT 1 FROM review_protocol WHERE review_id=?').get(ax.r.id)) throw new HttpError(404, 'Esta revisão ainda não tem protocolo importado.');
  if (!c.body.data || typeof c.body.data !== 'object') throw bad('Envie o protocolo.');
  const data = ai.cleanProspero(c.body.data);
  tx(() => {
    db.prepare('UPDATE review_protocol SET data=?,updated_at=?,updated_by=? WHERE review_id=?').run(JSON.stringify(data), now(), c.user.id, ax.r.id);
    addLog({ actor: c.user.id, review: ax.r.id, action: 'protocolo_editado', detail: { notas_pendentes: data.notes.length } });
  });
  return { protocol: protocolOf(ax.r.id) };
});
route('DELETE', `/api/reviews/${ID}/protocol`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  tx(() => {
    if (db.prepare('DELETE FROM review_protocol WHERE review_id=?').run(ax.r.id).changes) addLog({ actor: c.user.id, review: ax.r.id, action: 'protocolo_removido' });
  });
  return { ok: true };
});

/* ----- formulário de extração: gerado do protocolo pela IA, revisto pelo admin, com o QUADAS-2 fixo ----- */
db.exec(`CREATE TABLE IF NOT EXISTS extraction_forms(
  review_id INTEGER PRIMARY KEY REFERENCES reviews(id),
  data TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'manual',
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  usage TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
)`);
function formOf(rid) {
  const f = db.prepare('SELECT f.*,u.name AS updated_by_name FROM extraction_forms f LEFT JOIN users u ON u.id=f.updated_by WHERE f.review_id=?').get(rid);
  const m = f && ai.modelOf(f.provider, f.model);
  return f ? { data: JSON.parse(f.data), origin: f.origin, provider: f.provider, model: f.model, model_name: m ? m.name : f.model, usage: JSON.parse(f.usage),
    created_at: f.created_at, updated_at: f.updated_at, updated_by: f.updated_by_name } : null;
}
function saveForm(rid, uid, data, origin, cfg, usage) {
  db.prepare(`INSERT INTO extraction_forms(review_id,data,origin,provider,model,usage,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(review_id) DO UPDATE SET data=excluded.data,origin=excluded.origin,provider=excluded.provider,model=excluded.model,usage=excluded.usage,
    created_at=excluded.created_at,created_by=excluded.created_by,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
    .run(rid, JSON.stringify(data), origin, cfg ? cfg.provider : '', cfg ? cfg.model : '', JSON.stringify(usage || {}), now(), uid, now(), uid);
}
// Gera o formulário a partir do texto do protocolo guardado (não do PDF): mais barato e igual ao que o admin revisou.
async function generateForm(rid, uid, cfg, key) {
  const prot = protocolOf(rid);
  const text = prot ? extraction.protocolText(prot.data) : '';
  if (!text) throw new ai.AiError('O protocolo guardado não tem as seções de coleta, itens de dados nem desfechos.', 400);
  const r = await ai.run('formulario', { ...cfg, key, text });
  tx(() => {
    saveForm(rid, uid, r.data, 'ia', cfg, r.usage);
    addLog({ actor: uid, review: rid, action: 'ia_formulario', detail: { fornecedor: cfg.provider, modelo: cfg.model, campos: r.data.fields.length, quadas2: r.data.quadas2,
      notas: r.data.notes.length, tokens_entrada: r.usage.input, tokens_saida: r.usage.output, custo_usd: r.usage.usd, segundos: r.usage.seconds } });
  });
  return formOf(rid);
}
route('GET', `/api/reviews/${ID}/form`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { form: formOf(ax.r.id), hasProtocol: !!db.prepare('SELECT 1 FROM review_protocol WHERE review_id=?').get(ax.r.id), ai: apiKeys.aiConfig(ax.r.id),
    quadas2: extraction.QUADAS2, quadasOverall: extraction.OVERALL, quadasItems: extraction.quadasItems() };
});
route('POST', `/api/reviews/${ID}/form`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const cfg = apiKeys.aiConfig(ax.r.id);
  if (!cfg || !ai.modelOf(cfg.provider, cfg.model)) throw bad('Escolha antes o fornecedor e o modelo de IA desta revisão.');
  const key = apiKeys.keysFor(ax.r.id)[cfg.provider];
  if (!key) throw bad('Cadastre a chave de API de ' + ai.CATALOG[cfg.provider].name + ' antes de gerar o formulário.');
  if (!db.prepare('SELECT 1 FROM review_protocol WHERE review_id=?').get(ax.r.id)) throw bad('Leia antes o protocolo PROSPERO, em Protocolo e IA.');
  const rid = ax.r.id, uid = c.user.id;
  return { job: ai.startJob(uid, async () => ({ form: await generateForm(rid, uid, cfg, key) })) };
});
route('PUT', `/api/reviews/${ID}/form`, { auth: true, body: 2 * 1024 * 1024 }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  if (!c.body.data || typeof c.body.data !== 'object') throw bad('Envie o formulário.');
  const data = extraction.cleanForm(c.body.data), old = formOf(ax.r.id);
  tx(() => {
    if (old) {
      db.prepare('UPDATE extraction_forms SET data=?,updated_at=?,updated_by=? WHERE review_id=?').run(JSON.stringify(data), now(), c.user.id, ax.r.id);
    } else saveForm(ax.r.id, c.user.id, data, 'manual', null, null);
    const before = new Set(old ? old.data.fields.map(f => f.id) : []), after = new Set(data.fields.map(f => f.id));
    addLog({ actor: c.user.id, review: ax.r.id, action: 'formulario_extracao', detail: { campos: data.fields.length, quadas2: data.quadas2,
      novos: [...after].filter(id => !before.has(id)), removidos: [...before].filter(id => !after.has(id)) } });
  });
  return { form: formOf(ax.r.id) };
});
route('DELETE', `/api/reviews/${ID}/form`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  tx(() => {
    if (db.prepare('DELETE FROM extraction_forms WHERE review_id=?').run(ax.r.id).changes) addLog({ actor: c.user.id, review: ax.r.id, action: 'formulario_removido' });
  });
  return { ok: true };
});
function needForm(rid) {
  const f = formOf(rid);
  if (!f) throw new HttpError(404, 'Esta revisão ainda não tem formulário de extração.');
  return f.data;
}
route('GET', `/api/reviews/${ID}/export/formulario.csv`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { __raw: csv(extraction.dictionaryRows(needForm(ax.r.id))), type: 'text/csv; charset=utf-8', name: 'formulario-extracao-' + fileSafe(ax.r.name) + '.csv' };
});
// Planilha para extrair fora do sistema: uma linha por artigo do texto completo (na etapa 2) ou da síntese, com os mesmos ART e chaves BibTeX.
route('GET', `/api/reviews/${ID}/export/extracao.csv`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const form = needForm(ax.r.id), rid = ax.r.id, stage = ax.r.stage;
  const ids = stage < 2 ? new Set() : stage >= SYNTH ? stageMembers(rid, stage) : toScreen(rid, stage);
  const keys = citeKeys(rid), head = extraction.templateHeader(form);
  const arts = db.prepare('SELECT id,art_code,title FROM articles WHERE review_id=? AND dup_of IS NULL ORDER BY id').all(rid).filter(a => ids.has(a.id));
  const blank = head.length - 3;
  return { __raw: csv([head, ...arts.map(a => [a.art_code, keys.get(a.id), a.title, ...Array(blank).fill('')])]), type: 'text/csv; charset=utf-8',
    name: 'extracao-' + fileSafe(ax.r.name) + '.csv' };
});

route('GET', `/api/reviews/${ID}/imports`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { imports: db.prepare('SELECT i.id,i.files,i.entries,i.added,i.skipped,i.ts,u.name AS user FROM imports i LEFT JOIN users u ON u.id=i.user_id WHERE i.review_id=? ORDER BY i.id DESC').all(ax.r.id).map(r => ({ ...r, files: JSON.parse(r.files) })) };
});

route('GET', `/api/reviews/${ID}/duplicates`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id;
  const arts = db.prepare('SELECT id,art_code AS art,title,abstract,doi,year,journal,authors,source FROM articles WHERE review_id=? AND dup_of IS NULL ORDER BY id').all(rid);
  const ign = new Set(db.prepare('SELECT a,b FROM dup_ignore WHERE review_id=?').all(rid).map(r => r.a + '|' + r.b));
  const pairs = findPairs(arts).filter(p => !ign.has(Math.min(p.a, p.b) + '|' + Math.max(p.a, p.b)));
  const byId = new Map(arts.map(a => [a.id, a]));
  const dec = new Map(db.prepare('SELECT d.article_id, COUNT(*) n FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? GROUP BY d.article_id').all(rid).map(r => [r.article_id, r.n]));
  const com = new Map(db.prepare('SELECT c.article_id, COUNT(*) n FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? GROUP BY c.article_id').all(rid).map(r => [r.article_id, r.n]));
  const groups = groupPairs(pairs).map(g => ({
    articles: g.ids.sort((x, y) => x - y).map(id => { const a = byId.get(id); return { ...a, abstract: a.abstract.slice(0, 400), decisions: dec.get(id) || 0, comments: com.get(id) || 0 }; }),
    reasons: [...new Set(g.pairs.map(p => p.reason))],
  }));
  const hidden = db.prepare('SELECT a.id,a.art_code AS art,a.title,k.art_code AS keep_art FROM articles a LEFT JOIN articles k ON k.id=a.dup_of WHERE a.review_id=? AND a.dup_of IS NOT NULL ORDER BY a.id').all(rid);
  return { groups, hidden };
});

route('POST', `/api/reviews/${ID}/duplicates`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, b = c.body;
  const ids = (b.ignore || [b.keep, ...(b.remove || [])]).map(Number);
  if (ids.length < 2 || ids.some(x => !Number.isInteger(x))) throw bad('Escolha pelo menos dois artigos.');
  const rows = ids.map(id => db.prepare('SELECT id,art_code,dup_of FROM articles WHERE id=? AND review_id=?').get(id, rid));
  if (rows.some(r => !r || r.dup_of)) throw bad('Algum artigo não está mais disponível. Atualize a lista.');
  return tx(() => {
    if (b.ignore) {
      const ins = db.prepare('INSERT OR IGNORE INTO dup_ignore(review_id,a,b) VALUES(?,?,?)');
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) ins.run(rid, Math.min(ids[i], ids[j]), Math.max(ids[i], ids[j]));
      addLog({ actor: c.user.id, review: rid, action: 'nao_duplicado', detail: { artigos: rows.map(r => r.art_code) } });
      return { ok: true };
    }
    const keep = rows[0];
    for (const r of rows.slice(1)) {
      db.prepare('UPDATE articles SET dup_of=? WHERE id=?').run(keep.id, r.id);
      addLog({ actor: c.user.id, review: rid, article: r.id, action: 'duplicado_marcado', detail: { duplicado: r.art_code, mantido: keep.art_code } });
    }
    return { ok: true };
  });
});

route('POST', `/api/reviews/${ID}/duplicates/restore`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const a = db.prepare('SELECT id,art_code,dup_of FROM articles WHERE id=? AND review_id=?').get(Number(c.body.id), ax.r.id);
  if (!a || !a.dup_of) throw bad('Esse artigo não está marcado como duplicado.');
  db.prepare('UPDATE articles SET dup_of=NULL WHERE id=?').run(a.id);
  addLog({ actor: c.user.id, review: ax.r.id, article: a.id, action: 'duplicado_desfeito', detail: { artigo: a.art_code } });
  return { ok: true };
});

/* ----- exportação da revisão ----- */
route('GET', `/api/reviews/${ID}/export/decisoes.csv`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  const rid = ax.r.id, stage = stageFor(ax, c.query.get('stage')), members = stageMembers(rid, stage);
  if (stage >= SYNTH) throw new HttpError(409, 'Na síntese não há decisões: baixe as das etapas anteriores.');
  const { users, primaries, tbs, full } = rolesOf(rid, stage);
  const arts = db.prepare('SELECT * FROM articles WHERE review_id=? AND dup_of IS NULL ORDER BY id').all(rid).filter(a => !members || members.has(a.id));
  const by = new Map();
  for (const d of db.prepare('SELECT d.* FROM decisions d JOIN articles a ON a.id=d.article_id WHERE a.review_id=? AND d.stage=?').all(rid, stage)) { if (!by.has(d.article_id)) by.set(d.article_id, {}); by.get(d.article_id)[d.user_id] = d; }
  const nComments = new Map(db.prepare('SELECT c.article_id,COUNT(*) n FROM comments c JOIN articles a ON a.id=c.article_id WHERE a.review_id=? AND c.stage=? GROUP BY c.article_id').all(rid, stage).map(r => [r.article_id, r.n]));
  const next = stage < MAX_STAGE ? stageMembers(rid, stage + 1) : null;
  const head = ['ART', 'Rayyan ID', 'Chave BibTeX', 'Título', 'Autores', 'Ano', 'Periódico', 'DOI', 'Situação'];
  for (const u of users) head.push(u.name + ' - decisão', u.name + ' - códigos');
  head.push('Comentários');
  const nr = notRetrieved(rid, stage);
  if (stage > 1) head.push('Texto completo não obtido (motivo)');
  if (next) head.push('Vai para a etapa ' + (stage + 1));
  const excl = next && needsReason(stage) && (stage < ax.r.stage || ax.r.published) ? new Map(exclusionsOf(rid, stage).map(e => [e.id, e])) : null;
  if (excl) head.push('Motivo da exclusão (PRISMA)');
  const rows = [head];
  for (const a of arts) {
    const m = by.get(a.id) || {};
    const st = nr.has(a.id) ? 'nao_obtido' : computeStatus(Object.fromEntries(Object.entries(m).filter(([k, v]) => users.some(u => u.id === Number(k)) && complete(stage, v.dec, v.codes)).map(([k, v]) => [k, v.dec])), primaries, tbs, full).status;
    const r = [a.art_code, a.rayyan_id, a.bibkey, a.title, a.authors, a.year, a.journal, a.doi, st];
    for (const u of users) { const d = m[u.id]; r.push(d ? { I: 'Incluir', E: 'Excluir', M: 'Talvez' }[d.dec] : '', d ? JSON.parse(d.codes).join('; ') : ''); }
    r.push(nComments.get(a.id) || 0);
    if (stage > 1) r.push(nr.has(a.id) ? nr.get(a.id).reason : '');
    if (next) r.push(next.has(a.id) ? 'sim' : 'não');
    if (excl) r.push(excl.has(a.id) ? excl.get(a.id).code || '' : '');
    rows.push(r);
  }
  return { __raw: csv(rows), type: 'text/csv; charset=utf-8', name: 'decisoes-' + (ax.r.stage > 1 ? 'etapa' + stage + '-' : '') + fileSafe(ax.r.name) + '.csv' };
});

const logCsv = (rows) => csv([['id', 'data_hora_utc', 'revisão', 'quem', 'em_nome_de', 'ação', 'ART', 'título', 'detalhe'], ...rows.map(r => [r.id, r.ts, r.review || '', r.actor || 'Sistema', r.behalf || '', r.action, r.art_code || '', r.title || '', r.detail])]);
const LOG_SQL = `SELECT l.id,l.ts,l.action,l.detail,a.art_code,a.title,ua.name actor,ub.name behalf,r.name review FROM log l
  LEFT JOIN articles a ON a.id=l.article_id LEFT JOIN users ua ON ua.id=l.actor_id LEFT JOIN users ub ON ub.id=l.on_behalf_id LEFT JOIN reviews r ON r.id=l.review_id`;
route('GET', `/api/reviews/${ID}/export/log.csv`, { auth: true }, (c) => {
  const ax = access(c.user, Number(c.params[0])); needAdmin(ax);
  return { __raw: logCsv(db.prepare(LOG_SQL + ' WHERE l.review_id=? ORDER BY l.id').all(ax.r.id)), type: 'text/csv; charset=utf-8', name: 'log-' + fileSafe(ax.r.name) + '.csv' };
});

/* ----- admin master: contas ----- */
route('GET', '/api/admin/users', { auth: true, master: true }, () => {
  const users = db.prepare('SELECT id,username,name,master,active,created_at FROM users ORDER BY id').all();
  const mem = db.prepare('SELECT m.user_id,m.role,r.id,r.name FROM members m JOIN reviews r ON r.id=m.review_id ORDER BY r.id').all();
  return { users: users.map(u => ({ ...u, master: !!u.master, active: !!u.active, reviews: mem.filter(m => m.user_id === u.id).map(m => ({ id: m.id, name: m.name, role: m.role })) })) };
});
route('POST', '/api/admin/users', { auth: true, master: true }, async (c) => {
  const id = await createAccount({ ...c.body, master: !!c.body.master });
  addLog({ actor: c.user.id, action: 'usuario_criado', detail: { usuario: String(c.body.username).trim(), nome: String(c.body.name).trim(), master: !!c.body.master } });
  return { id };
});
route('PATCH', `/api/admin/users/${ID}`, { auth: true, master: true }, async (c) => {
  const id = Number(c.params[0]), b = c.body;
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!u) throw new HttpError(404, 'Usuário não encontrado.');
  const next = { name: u.name, master: u.master, active: u.active };
  if (b.name !== undefined) { next.name = String(b.name).trim(); if (!next.name || next.name.length > 80) throw bad('Nome inválido.'); }
  if (b.master !== undefined) next.master = b.master ? 1 : 0;
  if (b.active !== undefined) next.active = b.active ? 1 : 0;
  if (id === c.user.id && (!next.master || !next.active)) throw bad('Você não pode remover o próprio acesso de admin master.');
  const changes = {};
  for (const k of Object.keys(next)) if (next[k] !== u[k]) changes[k] = { de: u[k], para: next[k] };
  let hash = null;
  if (b.password !== undefined && b.password !== '') {
    const pw = String(b.password);
    if (pw.length < 8 || pw.length > 200) throw bad('A senha deve ter ao menos 8 caracteres.');
    hash = await hashPassword(pw);
  }
  tx(() => {
    db.prepare('UPDATE users SET name=?,master=?,active=? WHERE id=?').run(next.name, next.master, next.active, id);
    if (hash) db.prepare('UPDATE users SET pass_hash=?, must_change=1 WHERE id=?').run(hash, id);
    if (hash || !next.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    if (Object.keys(changes).length) addLog({ actor: c.user.id, action: 'usuario_alterado', detail: { usuario: u.username, mudancas: changes } });
    if (hash) addLog({ actor: c.user.id, action: 'senha_redefinida', detail: { usuario: u.username } });
  });
  return { ok: true };
});
/* ----- acessos: entradas, visitas, saídas e senhas ----- */
// O admin master vê todas as contas; o admin de uma revisão vê só as pessoas dessa revisão.
const ACCESS_ACTIONS = ['login', 'acesso', 'logout', 'login_falhou', 'senha_alterada', 'senha_redefinida'];
// "De quem" é o evento: na senha errada e na senha redefinida, a pessoa está no detalhe; nos demais, é quem agiu.
const SUBJ = `CASE WHEN l.action IN ('login_falhou','senha_redefinida') THEN json_extract(l.detail,'$.usuario') ELSE ua.username END`;
function accessScope(c) {
  const rid = Number(c.query.get('review'));
  if (rid) {
    const ax = access(c.user, rid); needAdmin(ax);
    return { rid, users: db.prepare('SELECT u.id,u.username,u.name,u.active,u.must_change,u.last_seen,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.review_id=? ORDER BY u.name').all(rid) };
  }
  if (!c.user.master) throw new HttpError(403, 'Só o admin master vê os acessos de todas as contas.');
  return { rid: null, users: db.prepare('SELECT id,username,name,active,must_change,last_seen,master FROM users ORDER BY name').all() };
}
function accessQuery(c, sc) {
  const q = c.query, where = [`l.action IN (${ACCESS_ACTIONS.map(() => '?').join(',')})`], args = [...ACCESS_ACTIONS];
  const names = sc.users.map(u => u.username.toLowerCase());
  if (sc.rid) { where.push(`lower(${SUBJ}) IN (${names.map(() => '?').join(',') || "''"})`); args.push(...names); }
  if (q.get('user')) { where.push(`lower(${SUBJ})=?`); args.push(q.get('user').toLowerCase()); }
  if (q.get('type')) { where.push('l.action=?'); args.push(q.get('type')); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '')) { where.push('l.ts>=?'); args.push(q.get('from')); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '')) { where.push('l.ts<?'); args.push(new Date(Date.parse(q.get('to')) + 86400000).toISOString().slice(0, 10)); }
  return { base: `FROM log l LEFT JOIN users ua ON ua.id=l.actor_id WHERE ${where.join(' AND ')}`, args };
}
const accessRow = (r) => { const d = JSON.parse(r.detail); return { id: r.id, ts: r.ts, action: r.action, username: r.subj, by: r.action === 'senha_redefinida' ? r.actor : null, ip: d.ip || '', disp: d.disp || '' }; };
const ACCESS_COLS = `l.id,l.ts,l.action,l.detail,${SUBJ} AS subj,ua.name AS actor`;
route('GET', '/api/access', { auth: true }, (c) => {
  const sc = accessScope(c), { base, args } = accessQuery(c, sc), q = c.query;
  const limit = Math.min(Math.max(Number(q.get('limit')) || 100, 1), 500), offset = Math.max(Number(q.get('offset')) || 0, 0);
  const total = db.prepare(`SELECT COUNT(*) n ${base}`).get(...args).n;
  const rows = db.prepare(`SELECT ${ACCESS_COLS} ${base} ORDER BY l.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset).map(accessRow);
  // Resumo por pessoa: último uso, entradas e visitas nos últimos 30 dias e senhas erradas.
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const cnt = db.prepare(`SELECT lower(${SUBJ}) AS who, SUM(l.action IN ('login','acesso')) AS visits, SUM(l.action='login_falhou') AS fails
    FROM log l LEFT JOIN users ua ON ua.id=l.actor_id WHERE l.ts>=? AND l.action IN ('login','acesso','login_falhou') GROUP BY who`).all(since);
  const by = new Map(cnt.map(r => [r.who, r]));
  const people = sc.users.map(u => { const k = by.get(u.username.toLowerCase()) || {};
    return { username: u.username, name: u.name, role: u.role || null, master: !!u.master, active: !!u.active, mustChange: !!u.must_change, lastSeen: u.last_seen, visits: k.visits || 0, fails: k.fails || 0 }; });
  return { total, rows, people };
});
route('GET', '/api/access.csv', { auth: true }, (c) => {
  const sc = accessScope(c), { base, args } = accessQuery(c, sc);
  const name = new Map(sc.users.map(u => [u.username.toLowerCase(), u.name]));
  const rows = db.prepare(`SELECT ${ACCESS_COLS} ${base} ORDER BY l.id`).all(...args).map(accessRow);
  const file = sc.rid ? 'acessos-' + fileSafe(db.prepare('SELECT name FROM reviews WHERE id=?').get(sc.rid).name) + '.csv' : 'acessos-todas-as-contas.csv';
  return { __raw: csv([['data_hora_utc', 'usuário', 'nome', 'evento', 'feito_por', 'ip', 'navegador'],
    ...rows.map(r => [r.ts, r.username || '', name.get(String(r.username || '').toLowerCase()) || '', r.action, r.by || '', r.ip, r.disp])]), type: 'text/csv; charset=utf-8', name: file };
});

route('GET', '/api/admin/export/log.csv', { auth: true, master: true }, () => ({ __raw: logCsv(db.prepare(LOG_SQL + ' ORDER BY l.id').all()), type: 'text/csv; charset=utf-8', name: 'log-completo.csv' }));

/* ---------- servidor ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8' };

// "Ver como": o admin da revisão enxerga exatamente o que outro membro enxerga, só para leitura.
// Vale apenas para leituras da própria revisão (dados e artigos); qualquer escrita é recusada.
// O log é só do administrador, então não existe na visão de outro membro.
const VIEW_AS_PATH = /^\/api\/reviews\/(\d+)(?:\/articles|\/pending)?$/;
const VIEW_AS_ART = /^\/api\/articles\/(\d+)\/(?:pdf|annotations)$/;
function viewAsUser(real, raw, method, pathname) {
  if (method !== 'GET' && method !== 'HEAD') throw new HttpError(403, 'Modo "Ver como": só visualização, nada pode ser alterado.');
  const m = VIEW_AS_PATH.exec(pathname), ma = VIEW_AS_ART.exec(pathname);
  if (!m && !ma) throw new HttpError(403, 'Modo "Ver como": esta tela não está disponível.');
  const art = ma ? db.prepare('SELECT review_id FROM articles WHERE id=?').get(Number(ma[1])) : null;
  if (ma && !art) throw new HttpError(404, 'Artigo não encontrado.');
  const rid = m ? Number(m[1]) : art.review_id, tid = Number(raw);
  if (!Number.isInteger(tid) || tid <= 0) throw new HttpError(400, 'Usuário inválido.');
  if (!access(real, rid).canAdmin) throw new HttpError(403, 'Só o administrador da revisão pode ver como outro membro.');
  const t = db.prepare('SELECT u.* FROM users u JOIN members m ON m.user_id=u.id WHERE u.id=? AND m.review_id=?').get(tid, rid);
  if (!t) throw new HttpError(404, 'Essa pessoa não participa desta revisão.');
  const { pass_hash, ...u } = t;
  return u;
}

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
      let user = r.opts.auth ? authUser(req) : null;
      if (r.opts.auth && !user) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
      if (user && user.must_change && !MUST_CHANGE_OK.has(method + ' ' + url.pathname)) throw new HttpError(403, 'Troque a senha gerada antes de continuar.');
      if (r.opts.master && !user.master) throw new HttpError(403, 'Acesso restrito ao admin master.');
      if (user && req.headers['x-view-as']) user = viewAsUser(user, req.headers['x-view-as'], method, url.pathname);
      const body = method === 'GET' || method === 'HEAD' ? {} : await readBody(req, r.opts.body || 64 * 1024);
      const out = await r.fn({ req, res, user, params, query: url.searchParams, body, ip: clientIp(req) });
      if (out && out.__raw !== undefined) return send(req, res, 200, Buffer.isBuffer(out.__raw) ? out.__raw : Buffer.from(out.__raw), { 'Content-Type': out.type, 'Content-Disposition': `${out.inline ? 'inline' : 'attachment'}; filename="${out.name}"`, ...SEC_HEADERS });
      return send(req, res, 200, out, SEC_HEADERS);
    } catch (e) {
      if (e instanceof HttpError) { res.setHeader('Connection', 'close'); return send(req, res, e.status, { error: e.message }, SEC_HEADERS); }
      console.error(e);
      return send(req, res, 500, { error: 'Erro interno.' }, SEC_HEADERS);
    }
  }
  if (method !== 'GET' && method !== 'HEAD') return send(req, res, 405, 'Método não permitido', SEC_HEADERS);
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(req, res, 400, 'Endereço inválido', SEC_HEADERS); }
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(req, res, 404, 'Não encontrado', SEC_HEADERS);
  }
  const ext = path.extname(file);
  // Bibliotecas em public/vendor/<nome-versão>/ não mudam: o navegador pode guardar por um ano.
  const cache = rel.startsWith('/vendor/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  return send(req, res, 200, fs.readFileSync(file), { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, ...SEC_HEADERS });
}

(async () => {
  await seedIfEmpty();
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
  http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); try { res.writeHead(500); res.end(); } catch { /* */ } }); })
    .listen(PORT, () => console.log(`Triagem no ar em http://0.0.0.0:${PORT}`));
})();
