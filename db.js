'use strict';
// Banco SQLite (node:sqlite, sem dependências externas) + utilitários de senha + carga inicial.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const scrypt = promisify(crypto.scrypt);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'triagem.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','reviewer')),
  tiebreaker INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  pass_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS articles(
  id INTEGER PRIMARY KEY,
  rayyan_id TEXT, art_code TEXT, title TEXT NOT NULL, year TEXT, journal TEXT,
  doi TEXT, source TEXT, url TEXT, scholar TEXT
);
CREATE TABLE IF NOT EXISTS decisions(
  article_id INTEGER NOT NULL REFERENCES articles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  dec TEXT NOT NULL CHECK(dec IN ('I','E','M')),
  codes TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(article_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments(
  id INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES articles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS log(
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  actor_id INTEGER,
  on_behalf_id INTEGER,
  article_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS log_ts ON log(id DESC);
CREATE INDEX IF NOT EXISTS log_article ON log(article_id);
CREATE INDEX IF NOT EXISTS comments_article ON comments(article_id);
`);

const now = () => new Date().toISOString();

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return `s1:${salt.toString('hex')}:${h.toString('hex')}`;
}
async function verifyPassword(pw, stored) {
  const [v, s, h] = String(stored).split(':');
  if (v !== 's1' || !s || !h) return false;
  const calc = await scrypt(pw, Buffer.from(s, 'hex'), 64);
  const want = Buffer.from(h, 'hex');
  return calc.length === want.length && crypto.timingSafeEqual(calc, want);
}

function getSetting(key, def = null) {
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? r.value : def;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}

function addLog({ actor = null, behalf = null, article = null, action, detail = {}, ts = null }) {
  db.prepare('INSERT INTO log(ts,actor_id,on_behalf_id,article_id,action,detail) VALUES(?,?,?,?,?,?)')
    .run(ts || now(), actor, behalf, article, action, JSON.stringify(detail));
}

function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// Carga inicial: artigos, usuários e decisões/comentários vindos do Rayyan. Só roda uma vez.
async function seedIfEmpty(log = console.log) {
  if (getSetting('seeded') === '1') return;
  const seedPath = path.join(__dirname, 'seed', 'seed.json');
  if (!fs.existsSync(seedPath)) { log('seed/seed.json não encontrado; banco iniciado vazio.'); setSetting('seeded', '1'); return; }
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const ts = now();
  const names = ['João', 'Daniel', 'Artur'];
  const adminPw = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const created = [];
  const userIds = {};
  db.exec('BEGIN');
  try {
    for (const n of names) {
      const pw = n === 'João' ? adminPw : crypto.randomBytes(12).toString('base64url');
      const username = n === 'João' ? (process.env.ADMIN_USER || 'joao') : slug(n);
      const r = db.prepare('INSERT INTO users(username,name,role,tiebreaker,active,pass_hash,created_at) VALUES(?,?,?,?,1,?,?)')
        .run(username, n, n === 'João' ? 'admin' : 'reviewer', n === 'Artur' ? 1 : 0, await hashPassword(pw), ts);
      userIds[n] = Number(r.lastInsertRowid);
      created.push({ username, name: n, password: pw, generated: !(n === 'João' && process.env.ADMIN_PASSWORD) });
    }
    const insA = db.prepare('INSERT INTO articles(rayyan_id,art_code,title,year,journal,doi,source,url,scholar) VALUES(?,?,?,?,?,?,?,?,?)');
    const insD = db.prepare('INSERT INTO decisions(article_id,user_id,dec,codes,updated_at) VALUES(?,?,?,?,?)');
    const insC = db.prepare('INSERT INTO comments(article_id,user_id,text,created_at) VALUES(?,?,?,?)');
    for (const a of seed) {
      const r = insA.run(a.id, a.art, a.title, a.year || '', a.journal || '', a.doi || '', a.source || '', a.url || '', a.scholar || '');
      const aid = Number(r.lastInsertRowid);
      for (const n of names) {
        const rv = a.rev && a.rev[n];
        if (rv && rv.dec) {
          insD.run(aid, userIds[n], rv.dec, JSON.stringify(rv.codes || []), ts);
          addLog({ behalf: userIds[n], article: aid, action: 'importacao', ts, detail: { campo: 'decisao', de: null, para: rv.dec, codigos: rv.codes || [] } });
        }
        const key = n === 'Daniel' ? ['Daniel', 'Daniel Akio'] : [n];
        for (const k of key) for (const t of ((a.notes && a.notes[k]) || [])) {
          const cr = insC.run(aid, userIds[n], t, ts);
          addLog({ behalf: userIds[n], article: aid, action: 'importacao', ts, detail: { campo: 'comentario', comentario_id: Number(cr.lastInsertRowid), texto: t } });
        }
      }
    }
    addLog({ action: 'importacao', ts, detail: { campo: 'carga', artigos: seed.length, origem: 'Exportação do Rayyan (RIS + log de customizações)' } });
    setSetting('seeded', '1');
    setSetting('published', '0');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  log('\n=== Carga inicial concluída: ' + seed.length + ' artigos ===');
  log('Usuários criados (anote agora; as senhas geradas não serão mostradas de novo):');
  for (const c of created) log(`  ${c.name.padEnd(7)} usuário: ${c.username.padEnd(8)} senha: ${c.generated ? c.password : '(a definida em ADMIN_PASSWORD)'}`);
  log('');
}

module.exports = { db, now, hashPassword, verifyPassword, getSetting, setSetting, addLog, seedIfEmpty };
