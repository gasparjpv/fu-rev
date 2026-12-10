'use strict';
// Chaves de API das bases de resumos, por revisão, guardadas cifradas no banco (AES-256-GCM).
// - A chave-mestra vem de SECRET_KEY (recomendado em produção: fica fora do diretório de dados) ou, se
//   não houver, de DATA_DIR/secret.key, gerada na primeira vez com permissão 0600.
// - Cada valor é cifrado com IV aleatório e autenticado com "revisão:base" (AAD): copiar o valor
//   cifrado para outra revisão ou outra base faz a decifragem falhar.
// - O valor nunca volta para o navegador: a API mostra só se está configurada e os últimos caracteres.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, now } = require('./db');

const PROVIDERS = ['openalex', 'ncbi', 's2', 'crossrefMailto'];
// Chaves de IA (importação de protocolos) ficam na mesma tabela, com o modelo escolhido em review_ai.
const AI_PROVIDERS = ['anthropic', 'openai', 'google'];
const ALL = [...PROVIDERS, ...AI_PROVIDERS];
const ENV_KEYS = {
  openalex: process.env.OPENALEX_API_KEY || '', ncbi: process.env.NCBI_API_KEY || '',
  s2: process.env.S2_API_KEY || '', crossrefMailto: process.env.CROSSREF_MAILTO || '',
  anthropic: process.env.ANTHROPIC_API_KEY || '', openai: process.env.OPENAI_API_KEY || '', google: process.env.GEMINI_API_KEY || '',
};

db.exec(`CREATE TABLE IF NOT EXISTS review_keys(
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  provider TEXT NOT NULL,
  enc TEXT NOT NULL,
  hint TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  PRIMARY KEY(review_id, provider)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS review_ai(
  review_id INTEGER PRIMARY KEY REFERENCES reviews(id),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
)`);

let master = null;
function masterKey() {
  if (master) return master;
  const env = process.env.SECRET_KEY;
  if (env) {
    master = /^[0-9a-f]{64}$/i.test(env) ? Buffer.from(env, 'hex') : crypto.createHash('sha256').update(env).digest();
    return master;
  }
  const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
  const file = path.join(DATA_DIR, 'secret.key');
  try { master = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    const k = crypto.randomBytes(32);
    try { fs.writeFileSync(file, k.toString('hex') + '\n', { mode: 0o600, flag: 'wx' }); master = k; }
    catch (e2) { if (e2.code !== 'EEXIST') throw e2; master = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'); }
  }
  if (master.length !== 32) throw new Error('secret.key inválido: esperado 64 caracteres hexadecimais.');
  return master;
}

const aad = (rid, provider) => Buffer.from('review-funnel:' + rid + ':' + provider);
function encrypt(rid, provider, value) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  c.setAAD(aad(rid, provider));
  const ct = Buffer.concat([c.update(value, 'utf8'), c.final()]);
  return 'v1:' + iv.toString('base64') + ':' + c.getAuthTag().toString('base64') + ':' + ct.toString('base64');
}
function decrypt(rid, provider, enc) {
  const [v, iv, tag, ct] = String(enc).split(':');
  if (v !== 'v1') throw new Error('formato desconhecido');
  const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64'));
  d.setAAD(aad(rid, provider));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

// O que aparece na tela: final da chave, ou o e-mail mascarado.
function hintFor(provider, v) {
  if (provider === 'crossrefMailto') { const [u, dom] = v.split('@'); return u.slice(0, 1) + '•••@' + dom; }
  return '•••' + v.slice(-4);
}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
function validate(provider, v) {
  if (provider === 'crossrefMailto') { if (!EMAIL.test(v) || v.length > 254) return 'Informe um e-mail válido para o Crossref.'; return null; }
  if (v.length < 8 || v.length > 200 || !/^[\x21-\x7e]+$/.test(v)) return 'Chave inválida: use só o texto da chave, sem espaços (8 a 200 caracteres).';
  return null;
}

// Situação das chaves de uma revisão, sem os valores.
function status(rid) {
  const rows = new Map(db.prepare('SELECT k.provider,k.hint,k.updated_at,u.name AS updated_by FROM review_keys k LEFT JOIN users u ON u.id=k.updated_by WHERE k.review_id=?').all(rid).map(r => [r.provider, r]));
  return PROVIDERS.map(p => {
    const r = rows.get(p);
    return { provider: p, set: !!r, hint: r ? r.hint : '', updated_at: r ? r.updated_at : null, updated_by: r ? r.updated_by : null, server: !!ENV_KEYS[p] };
  });
}

// changes: { provider: 'valor' (grava) | '' ou null (remove) }. Devolve o que mudou, sem valores.
function save(rid, userId, changes) {
  const set = [], removed = [];
  const errs = [];
  for (const [p, v] of Object.entries(changes || {})) {
    if (!ALL.includes(p)) { errs.push('Base desconhecida.'); continue; }
    if (v === undefined) continue;
    if (v === null || String(v).trim() === '') { removed.push(p); continue; }
    if (typeof v !== 'string') { errs.push('Chave inválida.'); continue; }
    const val = v.trim();
    const e = validate(p, val); if (e) { errs.push(e); continue; }
    set.push([p, val]);
  }
  if (errs.length) { const e = new Error(errs[0]); e.status = 400; throw e; }
  const up = db.prepare('INSERT INTO review_keys(review_id,provider,enc,hint,updated_at,updated_by) VALUES(?,?,?,?,?,?) ON CONFLICT(review_id,provider) DO UPDATE SET enc=excluded.enc,hint=excluded.hint,updated_at=excluded.updated_at,updated_by=excluded.updated_by');
  const del = db.prepare('DELETE FROM review_keys WHERE review_id=? AND provider=?');
  const really = [];
  for (const [p, val] of set) { up.run(rid, p, encrypt(rid, p, val), hintFor(p, val), now(), userId); }
  for (const p of removed) if (del.run(rid, p).changes) really.push(p);
  return { set: set.map(x => x[0]), removed: really };
}

// Chaves a usar nas consultas desta revisão: as da revisão; na falta, as do servidor.
function keysFor(rid) {
  const out = { ...ENV_KEYS };
  for (const r of db.prepare('SELECT provider,enc FROM review_keys WHERE review_id=?').all(rid)) {
    try { out[r.provider] = decrypt(rid, r.provider, r.enc); }
    catch { console.error(`Chave ${r.provider} da revisão ${rid} não pôde ser decifrada (SECRET_KEY mudou?). Usando a do servidor.`); }
  }
  return out;
}

// Copia as chaves de uma revisão para outra (decifra e cifra de novo, porque o valor cifrado é preso à revisão).
function copy(fromRid, toRid, userId) {
  const changes = {};
  for (const r of db.prepare('SELECT provider,enc FROM review_keys WHERE review_id=?').all(fromRid)) {
    try { changes[r.provider] = decrypt(fromRid, r.provider, r.enc); } catch { /* chave ilegível: fica de fora */ }
  }
  return save(toRid, userId, changes);
}
// IA: fornecedor e modelo escolhidos para a revisão, com a situação da chave de cada fornecedor (sem valores).
function aiStatus(rid) {
  const cfg = db.prepare('SELECT a.provider,a.model,a.updated_at,u.name AS updated_by FROM review_ai a LEFT JOIN users u ON u.id=a.updated_by WHERE a.review_id=?').get(rid) || null;
  const rows = new Map(db.prepare('SELECT provider,hint FROM review_keys WHERE review_id=?').all(rid).map(r => [r.provider, r.hint]));
  return { config: cfg, keys: AI_PROVIDERS.map(p => ({ provider: p, set: rows.has(p), hint: rows.get(p) || '', server: !!ENV_KEYS[p] })) };
}
function setAi(rid, userId, provider, model) {
  db.prepare('INSERT INTO review_ai(review_id,provider,model,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(review_id) DO UPDATE SET provider=excluded.provider,model=excluded.model,updated_at=excluded.updated_at,updated_by=excluded.updated_by')
    .run(rid, provider, model, now(), userId);
}
const aiConfig = (rid) => db.prepare('SELECT provider,model FROM review_ai WHERE review_id=?').get(rid) || null;
// Quais bases têm chave no servidor (variáveis de ambiente), sem os valores.
const serverStatus = () => PROVIDERS.map(p => ({ provider: p, server: !!ENV_KEYS[p] }));
const providersOf = (rid) => db.prepare('SELECT provider FROM review_keys WHERE review_id=?').all(rid).map(r => r.provider);

const removeReview = (rid) => { db.prepare('DELETE FROM review_keys WHERE review_id=?').run(rid); db.prepare('DELETE FROM review_ai WHERE review_id=?').run(rid); };

module.exports = { PROVIDERS, AI_PROVIDERS, aiStatus, setAi, aiConfig, status, save, copy, serverStatus, providersOf, keysFor, removeReview, encrypt, decrypt };
