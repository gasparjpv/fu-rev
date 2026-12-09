// Testes de API: node --test tests/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triagem-'));
let proc; const pw = {};

async function until(fn, ms = 8000) { const t = Date.now(); for (;;) { try { return await fn(); } catch (e) { if (Date.now() - t > ms) throw e; await new Promise(r => setTimeout(r, 100)); } } }
class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body, extra = {}) {
    const r = await fetch(BASE + url, { method, redirect: 'manual', headers: { 'X-Requested-With': 'review-funnel', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* */ }
    return { status: r.status, json: j, text: txt, headers: r.headers };
  }
  login(u) { return this.req('POST', '/api/login', { username: u, password: pw[u] }); }
}

before(async () => {
  pw.joao = 'senha-do-admin-123';
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: path.resolve('.'), env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: pw.joao } });
  let out = ''; proc.stdout.on('data', d => { out += d; });
  await until(async () => { const r = await fetch(BASE + '/api/health'); if (!r.ok) throw new Error('x'); });
  for (const u of ['daniel', 'artur']) pw[u] = new RegExp(`usuário: ${u}\\s+senha: (\\S+)`).exec(out)[1];
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('login: senha errada → 401; sem cabeçalho CSRF → 403', async () => {
  const c = new Client();
  assert.equal((await c.req('POST', '/api/login', { username: 'joao', password: 'errada' })).status, 401);
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  assert.equal((await c.req('GET', '/api/articles')).status, 401);
});

test('antes de publicar, revisor só vê o que é seu', async () => {
  const d = new Client(); assert.equal((await d.login('daniel')).status, 200);
  const a = (await d.req('GET', '/api/articles')).json.articles;
  assert.equal(a.length, 557);
  assert.ok(a.every(x => x.others === undefined && x.status === undefined), 'não pode vazar decisões nem situação');
  assert.ok(a.every(x => x.comments.every(c => c.user === 'Daniel')), 'só comentários próprios');
  assert.ok(!a.some(x => x.queue), 'revisor comum não vê fila de desempate');
  assert.equal((await d.req('GET', '/api/admin/users')).status, 403);
  assert.equal((await d.req('PUT', '/api/articles/1/decision', { dec: 'I', as: 1 })).status, 403, 'não pode agir em nome de outro');
  const log = (await d.req('GET', '/api/log?limit=500')).json;
  assert.ok(log.rows.length > 0 && log.rows.every(r => r.behalf === 'Daniel' || r.actor === 'Daniel'), 'log só dele');
  assert.ok(!log.rows.some(r => r.action === 'login'), 'sem registros de acesso');
});

test('Artur (desempate) vê a fila, mas não as decisões dos outros', async () => {
  const c = new Client(); await c.login('artur');
  const a = (await c.req('GET', '/api/articles')).json.articles;
  assert.equal(a.filter(x => x.queue).length, 35);
  assert.ok(a.every(x => x.others === undefined));
});

test('decisão grava, registra no log e valida entrada', async () => {
  const d = new Client(); await d.login('daniel');
  assert.equal((await d.req('PUT', '/api/articles/2/decision', { dec: 'X' })).status, 400);
  assert.equal((await d.req('PUT', '/api/articles/2/decision', { dec: 'I', codes: ['ZZ'] })).status, 400);
  const r = await d.req('PUT', '/api/articles/2/decision', { dec: 'I', codes: ['I3', 'I1'] });
  assert.deepEqual(r.json, { changed: true, mine: { dec: 'I', codes: ['I1', 'I3'] } });
  assert.equal((await d.req('PUT', '/api/articles/2/decision', { dec: 'I', codes: ['I1', 'I3'] })).json.changed, false);
  const l = (await d.req('GET', '/api/log?limit=1&action=decisao')).json.rows[0];
  assert.equal(l.actor, 'Daniel'); assert.equal(l.detail.para, 'I');
  const c = new Client(); await c.login('artur');
  const lg = (await c.req('GET', '/api/log?limit=500&action=decisao')).json.rows;
  assert.ok(!lg.some(x => x.actor === 'Daniel'), 'Artur não vê log do Daniel antes de publicar');
});

test('comentários: criar, editar, remover; terceiros não mexem', async () => {
  const d = new Client(); await d.login('daniel'); const a = new Client(); await a.login('artur');
  const r = await d.req('POST', '/api/articles/3/comments', { text: 'Teste <b>x</b>' });
  assert.equal(r.status, 200);
  assert.equal((await a.req('PUT', '/api/comments/' + r.json.comment.id, { text: 'hack' })).status, 403);
  assert.equal((await d.req('PUT', '/api/comments/' + r.json.comment.id, { text: 'editado' })).status, 200);
  assert.equal((await d.req('POST', '/api/articles/3/comments', { text: '  ' })).status, 400);
  assert.equal((await d.req('DELETE', '/api/comments/' + r.json.comment.id)).status, 200);
});

test('administrador: atua em nome de outro e o log mostra os dois', async () => {
  const j = new Client(); await j.login('joao');
  const users = (await j.req('GET', '/api/admin/users')).json.users;
  const art = users.find(u => u.username === 'artur');
  assert.equal((await j.req('PUT', '/api/articles/4/decision', { dec: 'E', codes: ['E10'], as: art.id })).json.changed, true);
  const l = (await j.req('GET', '/api/log?limit=1&action=decisao')).json.rows[0];
  assert.equal(l.actor, 'João'); assert.equal(l.behalf, 'Artur');
  const all = (await j.req('GET', '/api/articles')).json.articles;
  assert.ok(all.every(x => x.status && x.others), 'admin enxerga tudo mesmo sem publicar');
});

test('publicar libera tudo; despublicar fecha de novo', async () => {
  const j = new Client(); await j.login('joao'); const d = new Client(); await d.login('daniel');
  assert.equal((await d.req('POST', '/api/admin/publish', { published: true })).status, 403);
  assert.equal((await j.req('POST', '/api/admin/publish', { published: true })).json.published, true);
  const a = (await d.req('GET', '/api/articles')).json.articles;
  assert.ok(a.every(x => x.status && x.others));
  assert.ok(a.some(x => x.comments.some(c => c.user !== 'Daniel')));
  assert.ok((await d.req('GET', '/api/log?limit=500')).json.rows.some(r => r.actor === 'João'));
  await j.req('POST', '/api/admin/publish', { published: false });
  assert.ok((await d.req('GET', '/api/articles')).json.articles.every(x => x.others === undefined));
});

test('usuários: criar, desativar encerra sessão, regras do último admin', async () => {
  const j = new Client(); await j.login('joao');
  const c = await j.req('POST', '/api/admin/users', { username: 'maria', name: 'Maria', password: 'umasenhalonga1', role: 'reviewer' });
  assert.equal(c.status, 200);
  assert.equal((await j.req('POST', '/api/admin/users', { username: 'maria', name: 'Outra', password: 'umasenhalonga1' })).status, 409);
  assert.equal((await j.req('POST', '/api/admin/users', { username: 'x', name: 'Curto', password: 'umasenhalonga1' })).status, 400);
  const m = new Client(); pw.maria = 'umasenhalonga1'; assert.equal((await m.login('maria')).status, 200);
  assert.equal((await j.req('PATCH', '/api/admin/users/' + c.json.id, { active: false })).status, 200);
  assert.equal((await m.req('GET', '/api/bootstrap')).status, 401);
  assert.equal((await j.req('PATCH', '/api/admin/users/1', { active: false })).status, 400);
  assert.equal((await j.req('PATCH', '/api/admin/users/1', { role: 'reviewer' })).status, 400);
});

test('CSV exporta e protege contra fórmulas; arquivos fora de public/ não saem', async () => {
  const j = new Client(); await j.login('joao');
  const r = await j.req('GET', '/api/admin/export/decisoes.csv');
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.equal(r.text.trim().split('\r\n').length, 558);
  assert.equal((await j.req('GET', '/api/admin/export/log.csv')).status, 200);
  assert.equal((await fetch(BASE + '/..%2fserver.js')).status, 404);
  assert.equal((await fetch(BASE + '/%2e%2e/db.js')).status, 404);
  const h = (await fetch(BASE + '/')).headers; assert.match(h.get('content-security-policy'), /script-src 'self'/);
});

test('limite de tentativas de login', async () => {
  const c = new Client(); let last;
  for (let i = 0; i < 10; i++) last = await c.req('POST', '/api/login', { username: 'ninguem', password: 'x' });
  assert.equal(last.status, 429);
});
