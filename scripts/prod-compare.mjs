// Compara a versão em produção com o código desta pasta, cada uma rodando numa cópia dos dados de produção.
// Nada é gravado na cópia de origem: cada servidor recebe a sua própria cópia temporária.
//
// Uso: node scripts/prod-compare.mjs [pasta-ou-banco] [ref]
//   pasta-ou-banco  cópia feita por scripts/prod-snapshot.sh (padrão: a mais recente em data/prod/)
//   ref             commit/tag/branch que está em produção (padrão: origin/main, atualizada com git fetch)
// Sai com código 1 se alguma situação, CSV de decisões ou dado já existente mudar.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let SRC = process.argv[2];
const REF = process.argv[3] || 'origin/main';
if (!process.argv[3]) { try { execSync(`git -C "${REPO}" fetch -q origin main`, { stdio: 'ignore' }); } catch { console.warn('Aviso: git fetch falhou; usando a origin/main que já está aqui.'); } }
if (!SRC) {
  const base = path.join(REPO, 'data', 'prod');
  const last = fs.existsSync(base) ? fs.readdirSync(base).filter(n => fs.existsSync(path.join(base, n, 'triagem.db'))).sort().pop() : null;
  if (!last) { console.error('Nenhuma cópia em data/prod/: rode scripts/prod-snapshot.sh antes.'); process.exit(2); }
  SRC = path.join(base, last);
}
const SRC_DB = fs.statSync(SRC).isDirectory() ? path.join(SRC, 'triagem.db') : SRC;
const SRC_PDFS = path.join(path.dirname(SRC_DB), 'pdfs');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'prod-compare-'));
const OLD = path.join(WORK, 'codigo-antes'), A = path.join(WORK, 'dados-antes'), B = path.join(WORK, 'dados-depois');
const PW = crypto.randomBytes(12).toString('base64url');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// Tabelas que o próprio servidor altera ao entrar (sessões, registro do login) e colunas trocadas só na cópia.
const VOLATILE = new Set(['sessions', 'log']);
const SKIP_COLS = { users: new Set(['pass_hash', 'must_change', 'last_seen']) };

let master;
try {
  fs.mkdirSync(OLD);
  execSync(`git -C "${REPO}" archive ${REF} | tar -x -C "${OLD}"`, { stdio: ['ignore', 'ignore', 'inherit'] });
  for (const d of [A, B]) {
    fs.mkdirSync(d);
    fs.copyFileSync(SRC_DB, path.join(d, 'triagem.db'));
    if (fs.existsSync(SRC_PDFS)) fs.cpSync(SRC_PDFS, path.join(d, 'pdfs'), { recursive: true });
    // Só na cópia: senha temporária para o admin master, para consultar pela API.
    const db = new DatabaseSync(path.join(d, 'triagem.db'));
    master = db.prepare('SELECT username FROM users WHERE master=1 AND active=1 ORDER BY id LIMIT 1').get();
    if (!master) throw new Error('A cópia não tem admin master ativo.');
    const salt = crypto.randomBytes(16), h = crypto.scryptSync(PW, salt, 64);
    const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
    db.prepare(`UPDATE users SET pass_hash=?${cols.includes('must_change') ? ', must_change=0' : ''} WHERE username=?`)
      .run(`s1:${salt.toString('hex')}:${h.toString('hex')}`, master.username);
    db.close();
  }

  const before = await collect(OLD, A, 3981), after = await collect(REPO, B, 3982);
  let problems = 0;
  console.log(`Produção (${REF}) v${before.health.release} → esta pasta v${after.health.release} · cópia: ${path.relative(REPO, SRC_DB)}`);
  const meta = path.join(path.dirname(SRC_DB), 'origem.json');
  const prodRel = fs.existsSync(meta) ? (JSON.parse(fs.readFileSync(meta, 'utf8')).health || {}).release : null;
  if (prodRel && prodRel !== before.health.release) { console.log(`ATENÇÃO: a produção roda v${prodRel}, mas ${REF} é v${before.health.release}: passe o ref certo.`); problems++; }

  // 1. Situações e decisões de cada revisão, etapa por etapa.
  for (const id of Object.keys(before.reviews)) {
    const o = before.reviews[id], n = after.reviews[id];
    if (!n) { console.log(`Revisão ${id}: SUMIU na versão nova`); problems++; continue; }
    console.log(`\nRevisão ${id} · ${o.name} · etapa ${o.stage}${o.published ? ' (publicada)' : ''}${n.stage !== o.stage || n.published !== o.published ? ` → etapa ${n.stage}${n.published ? ' (publicada)' : ''} MUDOU` : ''}`);
    if (n.stage !== o.stage || n.published !== o.published) problems++;
    for (const s of Object.keys(o.stages)) {
      const os_ = o.stages[s], ns = n.stages[s] || { status: {}, csv: '' };
      const changed = Object.keys(os_.status).filter(a => os_.status[a] !== ns.status[a]);
      const csvSame = os_.csv === ns.csv;
      if (changed.length || !csvSame) problems++;
      console.log(`  etapa ${s}: ${Object.keys(os_.status).length} artigos ${JSON.stringify(count(os_.status))}`);
      if (changed.length) console.log(`    situações que MUDARAM (${changed.length}): ${changed.slice(0, 20).map(a => `${a} ${os_.status[a]}→${ns.status[a] ?? '(ausente)'}`).join(', ')}`);
      console.log(`    situações iguais: ${changed.length ? 'NÃO' : 'sim'} · CSV de decisões igual: ${csvSame ? 'sim' : 'NÃO'}`);
    }
    const pp = (f) => (f && f.cur ? f.cur.people : []).map(p => `${p.name}${p.tiebreaker ? ' (desempate)' : ''} ${p.done}/${p.total}`).join(', ') || '-';
    console.log(`  quem tem trabalho na etapa atual — antes: ${pp(o.flow)}`);
    console.log(`                                     depois: ${pp(n.flow)}`);
  }

  // 2. Nenhum dado que já existia pode sumir ou mudar (só linhas novas, colunas novas ou tabelas novas).
  console.log('\nDados já existentes, linha a linha (fonte × cópia depois de rodar a versão nova):');
  const src = new DatabaseSync(SRC_DB, { readOnly: true }), dst = new DatabaseSync(path.join(B, 'triagem.db'), { readOnly: true });
  const tables = src.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r => r.name);
  const newTables = dst.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r => r.name).filter(t => !tables.includes(t));
  const lines = [];
  for (const t of tables) {
    const dcols = new Set(dst.prepare(`PRAGMA table_info("${t}")`).all().map(c => c.name));
    if (!dcols.size) { lines.push(`${t}: TABELA SUMIU`); problems++; continue; }
    const cols = src.prepare(`PRAGMA table_info("${t}")`).all().map(c => c.name).filter(c => !(SKIP_COLS[t] && SKIP_COLS[t].has(c)));
    const lost = cols.filter(c => !dcols.has(c));
    const use = cols.filter(c => dcols.has(c)).map(c => `"${c}"`).join(',');
    const rows = (db) => new Map(db.prepare(`SELECT rowid AS _r, ${use} FROM "${t}"`).all().map(r => { const { _r, ...rest } = r; return [_r, JSON.stringify(rest)]; }));
    const a = rows(src), b = rows(dst);
    let gone = 0, changed = 0;
    for (const [k, v] of a) { if (!b.has(k)) gone++; else if (b.get(k) !== v) changed++; }
    const added = [...b.keys()].filter(k => !a.has(k)).length;
    const bad = (gone || changed || lost.length) && !VOLATILE.has(t);
    if (bad) problems++;
    if (gone || changed || added || lost.length) lines.push(`${t}: ${a.size} linhas · ${gone} sumiram · ${changed} mudaram · ${added} novas${lost.length ? ' · colunas sumiram: ' + lost.join(',') : ''}${VOLATILE.has(t) ? ' (esperado)' : bad ? ' ← VERIFICAR' : ''}`);
  }
  src.close(); dst.close();
  console.log('  ' + (lines.length ? lines.join('\n  ') : 'tudo igual'));
  if (newTables.length) console.log(`  tabelas novas: ${newTables.join(', ')}`);

  console.log(problems ? `\nATENÇÃO: ${problems} diferença(s) a verificar antes do deploy.` : '\nOK: nada do que existe em produção muda com a versão nova.');
  process.exitCode = problems ? 1 : 0;
} finally {
  fs.rmSync(WORK, { recursive: true, force: true });
}

function count(o) { return Object.values(o).reduce((m, s) => (m[s] = (m[s] || 0) + 1, m), {}); }

async function collect(cwd, dataDir, port) {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd, env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, BIBTEX_FETCH: 'off', ADMIN_PASSWORD: '' } });
  let err = ''; p.stderr.on('data', d => { err += d; });
  const base = 'http://127.0.0.1:' + port;
  try {
    let health;
    for (let i = 0; i < 150 && !health; i++) { try { const r = await fetch(base + '/api/health'); if (r.ok) health = await r.json(); } catch { /* subindo */ } if (!health) await sleep(100); }
    if (!health) throw new Error(`O servidor (${cwd === REPO ? 'versão nova' : REF}) não subiu:\n${err}`);
    let cookie = '';
    const req = async (url, body) => {
      const r = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { 'X-Requested-With': 'review-funnel', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const out = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
      if (!r.ok) throw new Error(`${url}: ${r.status} ${JSON.stringify(out)}`);
      return out;
    };
    await req('/api/login', { username: master.username, password: PW });
    const reviews = {};
    for (const rv of (await req('/api/reviews')).reviews) {
      const d = await req(`/api/reviews/${rv.id}`);
      const r = { name: d.review.name, stage: d.review.stage, published: !!d.review.published, stages: {}, flow: null };
      for (let s = 1; s <= Math.min(d.review.stage, 2); s++) {
        const arts = (await req(`/api/reviews/${rv.id}/articles?stage=${s}`)).articles;
        r.stages[s] = { status: Object.fromEntries(arts.map(a => [a.art || a.id, a.status || '(sem)'])), csv: await req(`/api/reviews/${rv.id}/export/decisoes.csv?stage=${s}`) };
      }
      try { r.flow = await req(`/api/reviews/${rv.id}/flow`); } catch { /* versão sem /flow */ }
      reviews[rv.id] = r;
    }
    return { health, reviews };
  } finally { p.kill(); await new Promise(r => p.exitCode !== null ? r() : p.once('exit', r)); }
}
