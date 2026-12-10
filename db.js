'use strict';
// Banco SQLite (node:sqlite, sem dependências externas) + senhas + migrações + carga inicial.
// Esquema v2: várias revisões, cada uma com membros (admin/revisor/visualizador), critérios e artigos próprios.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const scrypt = promisify(crypto.scrypt);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'triagem.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  master INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  pass_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  stage INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS members(
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN ('admin','reviewer','viewer')),
  tiebreaker INTEGER NOT NULL DEFAULT 0,
  screens INTEGER NOT NULL DEFAULT 1,
  added_at TEXT NOT NULL,
  PRIMARY KEY(review_id, user_id)
);
CREATE TABLE IF NOT EXISTS criteria(
  id INTEGER PRIMARY KEY,
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('I','E')),
  short TEXT NOT NULL,
  full TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE(review_id, code)
);
CREATE TABLE IF NOT EXISTS articles(
  id INTEGER PRIMARY KEY,
  review_id INTEGER REFERENCES reviews(id),
  rayyan_id TEXT, art_code TEXT, title TEXT NOT NULL, year TEXT, journal TEXT,
  doi TEXT, source TEXT, url TEXT, scholar TEXT,
  abstract TEXT NOT NULL DEFAULT '', authors TEXT NOT NULL DEFAULT '', bibkey TEXT,
  import_id INTEGER, dup_of INTEGER
);
CREATE TABLE IF NOT EXISTS imports(
  id INTEGER PRIMARY KEY,
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  user_id INTEGER,
  files TEXT NOT NULL,
  entries INTEGER NOT NULL,
  added INTEGER NOT NULL,
  skipped INTEGER NOT NULL,
  ts TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dup_ignore(
  review_id INTEGER NOT NULL,
  a INTEGER NOT NULL,
  b INTEGER NOT NULL,
  PRIMARY KEY(a, b)
);
CREATE TABLE IF NOT EXISTS decisions(
  article_id INTEGER NOT NULL REFERENCES articles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  stage INTEGER NOT NULL DEFAULT 1,
  dec TEXT NOT NULL CHECK(dec IN ('I','E','M')),
  codes TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(article_id, user_id, stage)
);
CREATE TABLE IF NOT EXISTS comments(
  id INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES articles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT,
  stage INTEGER NOT NULL DEFAULT 1
);
-- Escolha manual de quem passa para a etapa seguinte: pick=1 entra, pick=0 fica de fora.
-- Sem linha aqui, vale a regra automática (incluídos e talvez da etapa anterior).
CREATE TABLE IF NOT EXISTS stage_picks(
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  stage INTEGER NOT NULL,
  article_id INTEGER NOT NULL REFERENCES articles(id),
  pick INTEGER NOT NULL CHECK(pick IN (0,1)),
  user_id INTEGER REFERENCES users(id),
  ts TEXT NOT NULL,
  PRIMARY KEY(review_id, stage, article_id)
);
-- Texto completo não obtido (PRISMA: "reports not retrieved"): sai da triagem da etapa, com o motivo.
CREATE TABLE IF NOT EXISTS not_retrieved(
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  stage INTEGER NOT NULL,
  article_id INTEGER NOT NULL REFERENCES articles(id),
  reason TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  ts TEXT NOT NULL,
  PRIMARY KEY(review_id, stage, article_id)
);
-- PDF do texto completo de cada artigo (o arquivo fica em DATA_DIR/pdfs/<revisão>/<artigo>.pdf).
CREATE TABLE IF NOT EXISTS article_pdfs(
  article_id INTEGER PRIMARY KEY REFERENCES articles(id),
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  filename TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  source TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT NOT NULL
);
-- Anotações no PDF: trecho marcado (quote + retângulos normalizados 0..1 na página), nota e critério.
CREATE TABLE IF NOT EXISTS annotations(
  id INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES articles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  stage INTEGER NOT NULL,
  page INTEGER NOT NULL,
  quote TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  rects TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  edited_at TEXT
);
CREATE INDEX IF NOT EXISTS annotations_article ON annotations(article_id, stage);
-- Ficha de leitura do texto completo: um texto por pessoa, artigo, etapa e campo (objetivo, metodologia...).
CREATE TABLE IF NOT EXISTS article_fields(
  article_id INTEGER NOT NULL REFERENCES articles(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  stage INTEGER NOT NULL,
  field TEXT NOT NULL,
  text TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(article_id, user_id, stage, field)
);
-- Quem triou cada etapa encerrada e quem fez o desempate nela, guardado ao iniciar a etapa seguinte:
-- mudar o papel depois (ex.: o revisor de desempate passa a ler o texto completo) não muda o resultado já fechado.
CREATE TABLE IF NOT EXISTS stage_roles(
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  stage INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  tiebreaker INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(review_id, stage, user_id)
);
-- Motivo da exclusão no texto completo escolhido pelo admin (fluxograma PRISMA); sem linha, vale o automático.
CREATE TABLE IF NOT EXISTS exclusion_reasons(
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  stage INTEGER NOT NULL,
  article_id INTEGER NOT NULL REFERENCES articles(id),
  code TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  ts TEXT NOT NULL,
  PRIMARY KEY(review_id, stage, article_id)
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS log(
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  actor_id INTEGER,
  on_behalf_id INTEGER,
  article_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  review_id INTEGER
);
CREATE INDEX IF NOT EXISTS log_ts ON log(id DESC);
CREATE INDEX IF NOT EXISTS log_article ON log(article_id);
CREATE INDEX IF NOT EXISTS log_review ON log(review_id);
CREATE INDEX IF NOT EXISTS comments_article ON comments(article_id);
CREATE INDEX IF NOT EXISTS articles_review ON articles(review_id);
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);
CREATE INDEX IF NOT EXISTS criteria_review ON criteria(review_id);
`;

const now = () => new Date().toISOString();
const DEFAULT_REVIEW = {
  name: 'Erros clínicos em laudos de TC de AVC agudo gerados por VLMs',
  description: 'Clinical Severity of Errors in Vision-Language Model-Generated Reports for Acute Stroke CT. Triagem de títulos e resumos importada do Rayyan.',
};
const seedCodes = () => {
  const p = path.join(__dirname, 'seed', 'codes.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : [];
};
const tableExists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
const columns = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);

function getSetting(key, def = null) {
  if (!tableExists('settings')) return def;
  const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? r.value : def;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}

/* ---------- migração do esquema v1 (uma revisão só, papéis globais) para v2 ---------- */
function migrate() {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (!tableExists('users')) { db.exec(SCHEMA); db.exec('PRAGMA user_version=2'); return; }
  if (version >= 2) { db.exec(SCHEMA); return; }
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec('BEGIN');
  try {
    const oldUsers = db.prepare('SELECT * FROM users').all();
    const hasRole = columns('users').includes('role');
    const published = getSetting('published', '0') === '1' ? 1 : 0;
    db.exec(`CREATE TABLE users_v2(
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
      master INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, pass_hash TEXT NOT NULL, created_at TEXT NOT NULL)`);
    const insU = db.prepare('INSERT INTO users_v2(id,username,name,master,active,pass_hash,created_at) VALUES(?,?,?,?,?,?,?)');
    for (const u of oldUsers) insU.run(u.id, u.username, u.name, hasRole && u.role === 'admin' ? 1 : 0, u.active, u.pass_hash, u.created_at);
    db.exec('DROP TABLE users; ALTER TABLE users_v2 RENAME TO users;');
    const ac = columns('articles');
    for (const [c, def] of [['review_id', 'INTEGER'], ['abstract', "TEXT NOT NULL DEFAULT ''"], ['authors', "TEXT NOT NULL DEFAULT ''"], ['bibkey', 'TEXT'], ['import_id', 'INTEGER'], ['dup_of', 'INTEGER']]) {
      if (!ac.includes(c)) db.exec(`ALTER TABLE articles ADD COLUMN ${c} ${def}`);
    }
    if (!columns('log').includes('review_id')) db.exec('ALTER TABLE log ADD COLUMN review_id INTEGER');
    db.exec(SCHEMA);
    const nArt = db.prepare('SELECT COUNT(*) n FROM articles').get().n;
    if (nArt) {
      const master = oldUsers.find(u => u.role === 'admin');
      const rid = Number(db.prepare('INSERT INTO reviews(name,description,published,created_by,created_at) VALUES(?,?,?,?,?)')
        .run(DEFAULT_REVIEW.name, DEFAULT_REVIEW.description, published, master ? master.id : null, now()).lastInsertRowid);
      const insM = db.prepare('INSERT INTO members(review_id,user_id,role,tiebreaker,screens,added_at) VALUES(?,?,?,?,1,?)');
      for (const u of oldUsers) insM.run(rid, u.id, ['admin', 'reviewer', 'viewer'].includes(u.role) ? u.role : 'reviewer', u.role === 'viewer' ? 0 : u.tiebreaker, u.created_at);
      const insC = db.prepare('INSERT INTO criteria(review_id,code,kind,short,full,position) VALUES(?,?,?,?,?,?)');
      seedCodes().forEach((c, i) => insC.run(rid, c.id, c.kind, c.short, c.full, i));
      db.prepare('UPDATE articles SET review_id=?').run(rid);
      db.prepare("UPDATE log SET review_id=? WHERE article_id IS NOT NULL OR action IN ('publicacao','despublicacao','importacao')").run(rid);
    }
    db.exec('PRAGMA user_version=2');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  finally { db.exec('PRAGMA foreign_keys=ON'); }
  const bad = db.prepare('PRAGMA foreign_key_check').all();
  if (bad.length) throw new Error('Migração deixou referências inválidas: ' + JSON.stringify(bad.slice(0, 5)));
}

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

function addLog({ actor = null, behalf = null, article = null, review = null, action, detail = {}, ts = null }) {
  db.prepare('INSERT INTO log(ts,actor_id,on_behalf_id,article_id,action,detail,review_id) VALUES(?,?,?,?,?,?,?)')
    .run(ts || now(), actor, behalf, article, action, JSON.stringify(detail), review);
}

function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

migrate();
// Troca obrigatória da senha gerada (senha inicial ou redefinida pelo admin) no primeiro acesso.
// Bancos antigos: ao criar a coluna, marca quem nunca trocou a própria senha (menos os admins master).
if (!columns('users').includes('must_change')) {
  db.exec('ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0');
  db.exec("UPDATE users SET must_change=1 WHERE master=0 AND id NOT IN (SELECT actor_id FROM log WHERE action='senha_alterada' AND actor_id IS NOT NULL)");
}
// Último momento em que a conta usou o sistema (atualizado com folga de um minuto).
if (!columns('users').includes('last_seen')) {
  db.exec('ALTER TABLE users ADD COLUMN last_seen TEXT');
  db.exec("UPDATE users SET last_seen=(SELECT MAX(ts) FROM log WHERE log.actor_id=users.id AND log.action='login')");
}
// Etapas (1 = título e resumo, 2 = texto completo): decisões, comentários e publicação passam a valer por etapa.
if (!columns('reviews').includes('stage')) db.exec('ALTER TABLE reviews ADD COLUMN stage INTEGER NOT NULL DEFAULT 1');
if (!columns('comments').includes('stage')) db.exec('ALTER TABLE comments ADD COLUMN stage INTEGER NOT NULL DEFAULT 1');
// BibTeX completo do artigo (Crossref, pelo DOI), guardado quando o artigo recebe a primeira anotação.
if (!columns('articles').includes('bibtex')) db.exec("ALTER TABLE articles ADD COLUMN bibtex TEXT NOT NULL DEFAULT ''");
if (!columns('decisions').includes('stage')) {
  // A chave primária muda (artigo, pessoa) → (artigo, pessoa, etapa): o SQLite exige recriar a tabela.
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE decisions_v3(
      article_id INTEGER NOT NULL REFERENCES articles(id), user_id INTEGER NOT NULL REFERENCES users(id),
      stage INTEGER NOT NULL DEFAULT 1, dec TEXT NOT NULL CHECK(dec IN ('I','E','M')), codes TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL, PRIMARY KEY(article_id, user_id, stage))`);
    db.exec('INSERT INTO decisions_v3(article_id,user_id,stage,dec,codes,updated_at) SELECT article_id,user_id,1,dec,codes,updated_at FROM decisions');
    db.exec('DROP TABLE decisions; ALTER TABLE decisions_v3 RENAME TO decisions;');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
db.exec('PRAGMA foreign_keys=ON');
// Anotação ligada a um campo da ficha de leitura (vazio = comentário ou motivo, como antes).
if (!columns('annotations').includes('field')) db.exec("ALTER TABLE annotations ADD COLUMN field TEXT NOT NULL DEFAULT ''");
// Revisões que já passaram da etapa 1 antes de os papéis serem guardados por etapa: guarda os de agora,
// que são os que valeram até aqui, para cada etapa encerrada.
for (const r of db.prepare('SELECT id, stage FROM reviews WHERE stage > 1').all()) {
  for (let s = 1; s < r.stage; s++) {
    if (db.prepare('SELECT 1 FROM stage_roles WHERE review_id=? AND stage=?').get(r.id, s)) continue;
    db.prepare(`INSERT INTO stage_roles(review_id,stage,user_id,tiebreaker) SELECT m.review_id,?,m.user_id,m.tiebreaker FROM members m JOIN users u ON u.id=m.user_id
      WHERE m.review_id=? AND u.active=1 AND (m.role='reviewer' OR (m.role='admin' AND m.screens=1))`).run(s, r.id);
  }
}

// Carga inicial: admin master sempre; a revisão importada do Rayyan, se seed/seed.json existir. Só roda uma vez.
async function seedIfEmpty(log = console.log) {
  if (getSetting('seeded') === '1') return;
  if (db.prepare('SELECT COUNT(*) n FROM users').get().n) { setSetting('seeded', '1'); return; }
  const ts = now();
  const adminPw = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const adminUser = process.env.ADMIN_USER || 'joao';
  const seedPath = path.join(__dirname, 'seed', 'seed.json');
  const seed = fs.existsSync(seedPath) ? JSON.parse(fs.readFileSync(seedPath, 'utf8')) : null;
  const names = seed ? ['João', 'Daniel', 'Artur'] : ['João'];
  const created = [];
  for (const n of names) {
    const pw = n === 'João' ? adminPw : crypto.randomBytes(12).toString('base64url');
    created.push({ username: n === 'João' ? adminUser : slug(n), name: n, password: pw, hash: await hashPassword(pw), generated: !(n === 'João' && process.env.ADMIN_PASSWORD) });
  }
  const userIds = {};
  db.exec('BEGIN');
  try {
    for (const c of created) {
      userIds[c.name] = Number(db.prepare('INSERT INTO users(username,name,master,active,pass_hash,created_at,must_change) VALUES(?,?,?,1,?,?,?)')
        .run(c.username, c.name, c.name === 'João' ? 1 : 0, c.hash, ts, c.generated ? 1 : 0).lastInsertRowid);
    }
    if (seed) {
      const rid = Number(db.prepare('INSERT INTO reviews(name,description,published,created_by,created_at) VALUES(?,?,0,?,?)')
        .run(DEFAULT_REVIEW.name, DEFAULT_REVIEW.description, userIds['João'], ts).lastInsertRowid);
      const insM = db.prepare('INSERT INTO members(review_id,user_id,role,tiebreaker,screens,added_at) VALUES(?,?,?,?,1,?)');
      insM.run(rid, userIds['João'], 'admin', 0, ts);
      insM.run(rid, userIds['Daniel'], 'reviewer', 0, ts);
      insM.run(rid, userIds['Artur'], 'reviewer', 1, ts);
      const insCr = db.prepare('INSERT INTO criteria(review_id,code,kind,short,full,position) VALUES(?,?,?,?,?,?)');
      seedCodes().forEach((c, i) => insCr.run(rid, c.id, c.kind, c.short, c.full, i));
      const insA = db.prepare('INSERT INTO articles(review_id,rayyan_id,art_code,title,year,journal,doi,source,url,scholar) VALUES(?,?,?,?,?,?,?,?,?,?)');
      const insD = db.prepare('INSERT INTO decisions(article_id,user_id,dec,codes,updated_at) VALUES(?,?,?,?,?)');
      const insC = db.prepare('INSERT INTO comments(article_id,user_id,text,created_at) VALUES(?,?,?,?)');
      for (const a of seed) {
        const aid = Number(insA.run(rid, a.id, a.art, a.title, a.year || '', a.journal || '', a.doi || '', a.source || '', a.url || '', a.scholar || '').lastInsertRowid);
        for (const n of names) {
          const rv = a.rev && a.rev[n];
          if (rv && rv.dec) {
            insD.run(aid, userIds[n], rv.dec, JSON.stringify(rv.codes || []), ts);
            addLog({ behalf: userIds[n], article: aid, review: rid, action: 'importacao', ts, detail: { campo: 'decisao', de: null, para: rv.dec, codigos: rv.codes || [] } });
          }
          const key = n === 'Daniel' ? ['Daniel', 'Daniel Akio'] : [n];
          for (const k of key) for (const t of ((a.notes && a.notes[k]) || [])) {
            const cr = insC.run(aid, userIds[n], t, ts);
            addLog({ behalf: userIds[n], article: aid, review: rid, action: 'importacao', ts, detail: { campo: 'comentario', comentario_id: Number(cr.lastInsertRowid), texto: t } });
          }
        }
      }
      addLog({ action: 'importacao', review: rid, ts, detail: { campo: 'carga', artigos: seed.length, origem: 'Exportação do Rayyan (RIS + log de customizações)' } });
    }
    setSetting('seeded', '1');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (seed) log('\n=== Carga inicial concluída: ' + seed.length + ' artigos ===');
  log('Usuários criados (anote agora; as senhas geradas não serão mostradas de novo):');
  for (const c of created) log(`  ${c.name.padEnd(7)} usuário: ${c.username.padEnd(8)} senha: ${c.generated ? c.password : '(a definida em ADMIN_PASSWORD)'}`);
  log('');
}

module.exports = { db, DATA_DIR, now, hashPassword, verifyPassword, getSetting, setSetting, addLog, seedIfEmpty };
