// Testes de API: node --test tests/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triagem-'));
let proc; const pw = {};
const R1 = '/api/reviews/1';

async function until(fn, ms = 8000) { const t = Date.now(); for (;;) { try { return await fn(); } catch (e) { if (Date.now() - t > ms) throw e; await new Promise(r => setTimeout(r, 100)); } } }
// Lê um .zip (deflate) em {nome: texto}, pelo diretório central.
function unzip(buf) {
  const out = {}; const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) {
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), size = buf.readUInt32LE(p + 20), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    const lo = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    out[name] = zlib.inflateRawSync(buf.subarray(lo, lo + size)).toString('utf8');
    p += 46 + nl + el + cl;
  }
  return out;
}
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
// Entra como u. Conta com senha gerada: faz a troca obrigatória (como a pessoa faria) e entra de novo.
const as = async (u) => {
  const c = new Client(); let r = await c.login(u); assert.equal(r.status, 200, 'login ' + u);
  if (r.json.user.mustChange) {
    const nw = pw[u] + '-propria';
    assert.equal((await c.req('POST', '/api/me/password', { current: pw[u], new: nw })).status, 200);
    pw[u] = nw; r = await c.login(u); assert.equal(r.status, 200); assert.equal(r.json.user.mustChange, false);
  }
  return c;
};

before(async () => {
  pw.joao = 'senha-do-admin-123';
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: path.resolve('.'), env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: pw.joao, BIBTEX_FETCH: 'off' } });
  let out = ''; proc.stdout.on('data', d => { out += d; }); proc.stderr.on('data', d => { process.stderr.write(d); });
  await until(async () => { const r = await fetch(BASE + '/api/health'); if (!r.ok) throw new Error('x'); });
  for (const u of ['daniel', 'artur']) pw[u] = new RegExp(`usuário: ${u}\\s+senha: (\\S+)`).exec(out)[1];
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('health: release do package.json e resumo do código, sem login', async () => {
  const h = await (await fetch(BASE + '/api/health')).json();
  assert.equal(h.release, JSON.parse(fs.readFileSync('package.json', 'utf8')).version);
  assert.match(h.release, /^\d+\.\d+\.\d+$/);
  assert.match(h.versao, /^[0-9a-f]{10}$/);
});

test('login: senha errada → 401; sem cabeçalho CSRF → 403', async () => {
  const c = new Client();
  assert.equal((await c.req('POST', '/api/login', { username: 'joao', password: 'errada' })).status, 401);
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  assert.equal((await c.req('GET', R1 + '/articles')).status, 401);
});

test('carga inicial: revisão 1 com critérios e papéis', async () => {
  const j = await as('joao');
  const b = (await j.req('GET', '/api/bootstrap')).json;
  assert.equal(b.user.master, true);
  assert.equal(b.reviews.length, 1);
  const r = (await j.req('GET', R1)).json;
  assert.equal(r.criteria.length, 17);
  assert.deepEqual(r.members.map(m => m.role).sort(), ['admin', 'reviewer', 'reviewer']);
});

test('antes de publicar, revisor só vê o que é seu', async () => {
  const d = await as('daniel');
  const a = (await d.req('GET', R1 + '/articles')).json.articles;
  assert.equal(a.length, 557);
  assert.ok(a.every(x => x.others === undefined && x.status === undefined), 'não pode vazar decisões nem situação');
  assert.ok(a.every(x => x.comments.every(c => c.user === 'Daniel')), 'só comentários próprios');
  assert.ok(!a.some(x => x.queue), 'revisor comum não vê fila de desempate');
  assert.equal((await d.req('GET', R1 + '/members')).status, 403);
  assert.equal((await d.req('PUT', '/api/articles/1/decision', { dec: 'I', as: 1 })).status, 403, 'não pode agir em nome de outro');
  assert.equal((await d.req('GET', R1 + '/log?limit=500')).status, 403, 'log é só do administrador');
});

test('Artur (desempate) vê a fila, mas não as decisões dos outros', async () => {
  const c = await as('artur');
  const a = (await c.req('GET', R1 + '/articles')).json.articles;
  assert.equal(a.filter(x => x.queue).length, 35);
  assert.ok(a.every(x => x.others === undefined));
});

test('decisão grava, registra no log e valida códigos da revisão', async () => {
  const d = await as('daniel');
  assert.equal((await d.req('PUT', '/api/articles/2/decision', { dec: 'X' })).status, 400);
  assert.equal((await d.req('PUT', '/api/articles/2/decision', { dec: 'I', codes: ['ZZ'] })).status, 400);
  const r = await d.req('PUT', '/api/articles/2/decision', { dec: 'I', codes: ['I3', 'I1'] });
  assert.deepEqual(r.json, { changed: true, mine: { dec: 'I', codes: ['I1', 'I3'] } });
  assert.equal((await d.req('PUT', '/api/articles/2/decision', { dec: 'I', codes: ['I1', 'I3'] })).json.changed, false);
  const l = (await (await as('joao')).req('GET', R1 + '/log?limit=1&action=decisao')).json.rows[0];
  assert.equal(l.actor, 'Daniel'); assert.equal(l.detail.para, 'I');
});

test('comentários: criar, editar, remover; terceiros não mexem', async () => {
  const d = await as('daniel'); const a = await as('artur');
  const r = await d.req('POST', '/api/articles/3/comments', { text: 'Teste <b>x</b>' });
  assert.equal(r.status, 200);
  assert.equal((await a.req('PUT', '/api/comments/' + r.json.comment.id, { text: 'hack' })).status, 403);
  assert.equal((await d.req('PUT', '/api/comments/' + r.json.comment.id, { text: 'editado' })).status, 200);
  assert.equal((await d.req('DELETE', '/api/comments/' + r.json.comment.id)).status, 200);
});

test('admin da revisão atua em nome de outro e o log mostra os dois', async () => {
  const j = await as('joao');
  const art = (await j.req('GET', R1)).json.members.find(u => u.username === 'artur');
  assert.equal((await j.req('PUT', '/api/articles/4/decision', { dec: 'E', codes: ['E10'], as: art.id })).json.changed, true);
  const l = (await j.req('GET', R1 + '/log?limit=1&action=decisao')).json.rows[0];
  assert.equal(l.actor, 'João'); assert.equal(l.behalf, 'Artur');
  assert.ok((await j.req('GET', R1 + '/articles')).json.articles.every(x => x.status && x.others));
});

test('publicar libera tudo; despublicar fecha de novo', async () => {
  const j = await as('joao'); const d = await as('daniel');
  assert.equal((await d.req('PATCH', R1, { published: true })).status, 403);
  assert.equal((await j.req('PATCH', R1, { published: true })).json.published, true);
  const a = (await d.req('GET', R1 + '/articles')).json.articles;
  assert.ok(a.every(x => x.status && x.others));
  assert.ok(a.some(x => x.comments.some(c => c.user !== 'Daniel')));
  // publicado: decisões travadas para todos, inclusive o admin e em nome de outro
  const dan = (await j.req('GET', R1)).json.members.find(u => u.username === 'daniel');
  assert.equal((await d.req('PUT', '/api/articles/5/decision', { dec: 'I', codes: [] })).status, 409);
  assert.equal((await j.req('PUT', '/api/articles/5/decision', { dec: 'E', codes: [] })).status, 409);
  assert.equal((await j.req('PUT', '/api/articles/5/decision', { dec: 'E', codes: [], as: dan.id })).status, 409);
  assert.equal((await d.req('PUT', '/api/articles/5/decision', { dec: null })).status, 409, 'nem limpar');
  await j.req('PATCH', R1, { published: false });
  assert.equal((await d.req('PUT', '/api/articles/5/decision', { dec: 'I', codes: [] })).status, 200, 'despublicado, volta a poder');
  assert.ok((await d.req('GET', R1 + '/articles')).json.articles.every(x => x.others === undefined));
});

test('qualquer pessoa cria revisão e vira admin só dela; os outros nem a enxergam', async () => {
  const d = await as('daniel'); const a = await as('artur'); const j = await as('joao');
  const c = await d.req('POST', '/api/reviews', { name: 'Revisão do Daniel', description: 'Pergunta PICO', criteria: [
    { kind: 'I', short: 'Adultos', full: 'Pacientes com 18 anos ou mais.' },
    { kind: 'E', short: 'Animais', full: 'Estudos em animais.' },
    { kind: 'E', short: 'Revisões', full: '' }] });
  assert.equal(c.status, 200);
  const rid = c.json.id, R = '/api/reviews/' + rid;
  const r = (await d.req('GET', R)).json;
  assert.equal(r.me.role, 'admin'); assert.equal(r.me.canAdmin, true);
  assert.deepEqual(r.criteria.map(x => x.id), ['I1', 'E1', 'E2']);
  assert.equal((await a.req('GET', R)).status, 404, 'quem não é membro recebe 404');
  assert.ok(!(await a.req('GET', '/api/bootstrap')).json.reviews.some(x => x.id === rid));
  assert.ok((await j.req('GET', '/api/bootstrap')).json.reviews.some(x => x.id === rid), 'admin master vê tudo');
  assert.equal((await d.req('GET', R1 + '/members')).status, 403, 'segue sem ser admin da revisão 1');
  assert.equal((await d.req('POST', '/api/reviews', { name: 'x' })).status, 400);
});

test('membros: adicionar existente, criar conta, visualizador e último admin', async () => {
  const d = await as('daniel');
  const rid = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.name === 'Revisão do Daniel').id, R = '/api/reviews/' + rid;
  assert.equal((await d.req('POST', R + '/members', { username: 'artur', role: 'reviewer' })).status, 200);
  assert.equal((await d.req('POST', R + '/members', { username: 'artur', role: 'reviewer' })).status, 409);
  assert.equal((await d.req('POST', R + '/members', { username: 'ninguem', role: 'viewer' })).status, 404);
  const nv = await d.req('POST', R + '/members', { username: 'orientador', name: 'Orientador', password: 'senha-do-viewer-1', role: 'viewer', tiebreaker: true });
  assert.equal(nv.status, 200); assert.equal(nv.json.created, true);
  pw.orientador = 'senha-do-viewer-1';
  const v = await as('orientador');
  const bs = (await v.req('GET', '/api/bootstrap')).json.reviews;
  assert.deepEqual(bs.map(x => x.id), [rid], 'conta nova só vê a revisão em que foi incluída');
  const mem = (await d.req('GET', R + '/members')).json.members;
  assert.equal(mem.find(m => m.username === 'orientador').tiebreaker, false, 'visualizador nunca é desempate');
  const me = mem.find(m => m.username === 'daniel');
  assert.equal((await d.req('PATCH', R + '/members/' + me.id, { role: 'reviewer' })).status, 400, 'precisa sobrar um admin');
  assert.equal((await d.req('DELETE', R + '/members/' + me.id)).status, 400);
  const art = mem.find(m => m.username === 'artur');
  assert.equal((await d.req('PATCH', R + '/members/' + art.id, { tiebreaker: true })).status, 200);
  // Nome: o admin da revisão muda o nome dos membros; o usuário de acesso continua o mesmo.
  const ori = mem.find(m => m.username === 'orientador');
  assert.equal((await d.req('PATCH', R + '/members/' + ori.id, { name: '  ' })).status, 400);
  assert.equal((await d.req('PATCH', R + '/members/' + ori.id, { name: 'Prof. Orientador' })).status, 200);
  const ori2 = (await d.req('GET', R + '/members')).json.members.find(m => m.id === ori.id);
  assert.equal(ori2.name, 'Prof. Orientador'); assert.equal(ori2.username, 'orientador'); assert.equal(ori2.role, 'viewer');
  assert.equal((await v.req('GET', '/api/bootstrap')).json.user.name, 'Prof. Orientador');
  // Conta de admin master: só um admin master renomeia.
  assert.equal((await d.req('POST', R + '/members', { username: 'joao', role: 'viewer' })).status, 200);
  const jm = (await d.req('GET', R + '/members')).json.members.find(m => m.username === 'joao');
  assert.equal(jm.master, true);
  assert.equal((await d.req('PATCH', R + '/members/' + jm.id, { name: 'Outro' })).status, 403);
  // Nova senha pela revisão: vale para quem só participa de revisões deste admin; nunca para admin, master ou si mesmo.
  assert.equal((await d.req('POST', R + '/members/' + jm.id + '/password', { password: 'senha-nova-123' })).status, 403, 'master');
  assert.equal((await d.req('POST', R + '/members/' + me.id + '/password', { password: 'senha-nova-123' })).status, 400, 'a própria');
  assert.equal((await d.req('POST', R + '/members/' + art.id + '/password', { password: 'senha-nova-123' })).status, 403, 'Artur está em outra revisão');
  assert.equal((await d.req('POST', R + '/members/' + ori.id + '/password', { password: 'curta' })).status, 400);
  assert.equal((await d.req('POST', R + '/members/' + ori.id + '/password', { password: 'senha-nova-123' })).status, 200);
  assert.equal((await v.req('GET', '/api/bootstrap')).status, 401, 'sessões encerradas');
  pw.orientador = 'senha-nova-123';
  const v2 = new Client(); const lg = await v2.login('orientador');
  assert.equal(lg.status, 200); assert.equal(lg.json.user.mustChange, true, 'terá de criar a própria senha');
  await as('orientador');
  assert.equal((await d.req('DELETE', R + '/members/' + jm.id)).status, 200);
});

const BIB_A = String.raw`
@string{jrad = "Radiology"}
@article{silva2024,
  title = {Deep Learning for {CT} Stroke Detection},
  author = {Silva, Jo{\~a}o and M{\"u}ller, Anna and Garc{\'\i}a, Luis},
  journal = jrad, year = 2024, doi = {https://doi.org/10.1000/abc1},
  abstract = {We present a convolutional network that detects acute ischemic stroke on non-contrast CT with high accuracy in a multicenter cohort of 1200 patients.}
}
@inproceedings{silva2024dup,
  title = "Deep learning for CT stroke detection.",
  author = {Silva, J.},
  booktitle = {MICCAI}, year = {2024},
  abstract = {We present a convolutional network that detects acute ischemic stroke on non-contrast CT with high accuracy in a multicenter cohort of 1200 patients.}
}
@article{other2023, title = {Vision-language models write radiology reports}, year = {2023}, journal = {Nature Medicine},
  abstract = {Large multimodal models were evaluated on report generation for head CT examinations across three hospitals.}}
@comment{ignorar isto}
@misc{semtitulo, author = {Ninguém}}
`;

test('importar BibTeX: lê LaTeX, aponta duplicados no envio e contra a base', async () => {
  const d = await as('daniel'); const a = await as('artur');
  const rid = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.name === 'Revisão do Daniel').id, R = '/api/reviews/' + rid;
  assert.equal((await a.req('POST', R + '/import/preview', { files: [{ name: 'a.bib', text: BIB_A }] })).status, 403, 'revisor não importa');
  const p = (await d.req('POST', R + '/import/preview', { files: [{ name: 'a.bib', text: BIB_A }] })).json;
  assert.equal(p.total, 3); assert.equal(p.skipped, 1);
  assert.equal(p.entries[0].authors, 'Silva, João; Müller, Anna; García, Luis');
  assert.equal(p.entries[0].journal, 'Radiology'); assert.equal(p.entries[0].doi, '10.1000/abc1');
  assert.equal(p.entries[1].dup.kind, 'batch'); assert.equal(p.entries[1].dup.ref, 0);
  assert.equal(p.entries[0].dup, null); assert.equal(p.entries[2].dup, null);
  const imp = (await d.req('POST', R + '/import', { files: [{ name: 'a.bib', text: BIB_A }], skip: [1] })).json;
  assert.equal(imp.added, 2);
  const arts = (await d.req('GET', R + '/articles')).json.articles;
  assert.deepEqual(arts.map(x => x.art), ['ART-0001', 'ART-0002']);
  assert.match(arts[0].abstract, /convolutional network/);
  const again = (await d.req('POST', R + '/import/preview', { files: [{ name: 'a.bib', text: BIB_A }] })).json;
  assert.ok(again.entries.every(e => e.dup && e.dup.kind === 'existing'), 'tudo já está na revisão');
  // importa sem pular: cria duplicados para testar a ferramenta
  assert.equal((await d.req('POST', R + '/import', { files: [{ name: 'b.bib', text: BIB_A }], skip: [] })).json.added, 3);
  const dd = (await d.req('GET', R + '/duplicates')).json;
  assert.equal(dd.groups.length, 2);
  const g = dd.groups.find(x => x.articles.length === 3);
  assert.ok(g, 'grupo com os três "Deep learning…"');
  assert.equal((await d.req('POST', R + '/duplicates', { keep: g.articles[0].id, remove: g.articles.slice(1).map(x => x.id) })).status, 200);
  const g2 = (await d.req('GET', R + '/duplicates')).json.groups[0];
  assert.equal((await d.req('POST', R + '/duplicates', { ignore: g2.articles.map(x => x.id) })).status, 200);
  const after = (await d.req('GET', R + '/duplicates')).json;
  assert.equal(after.groups.length, 0); assert.equal(after.hidden.length, 2);
  assert.equal((await d.req('GET', R + '/articles')).json.articles.length, 3);
  assert.equal((await d.req('PUT', '/api/articles/' + after.hidden[0].id + '/decision', { dec: 'I' })).status, 400, 'duplicado não entra na triagem');
  assert.equal((await d.req('POST', R + '/duplicates/restore', { id: after.hidden[0].id })).status, 200);
  assert.equal((await d.req('GET', R + '/articles')).json.articles.length, 4);
});

test('critérios: editar mantém códigos, novos ganham número, usados não somem', async () => {
  const d = await as('daniel');
  const rid = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.name === 'Revisão do Daniel').id, R = '/api/reviews/' + rid;
  const cur = (await d.req('GET', R)).json.criteria;
  const aid = (await d.req('GET', R + '/articles')).json.articles[0].id;
  assert.equal((await d.req('PUT', '/api/articles/' + aid + '/decision', { dec: 'E', codes: ['E1'] })).status, 200);
  assert.equal((await d.req('PUT', '/api/articles/' + aid + '/decision', { dec: 'E', codes: ['E7'] })).status, 400, 'código de outra revisão não vale');
  const r = await d.req('PUT', R + '/criteria', { criteria: [...cur.filter(c => c.id !== 'E1'), { kind: 'E', short: 'Sem TC', full: '' }] });
  assert.equal(r.status, 400); assert.match(r.json.error, /E1/);
  const ok = await d.req('PUT', R + '/criteria', { criteria: [...cur.map(c => ({ code: c.id, kind: c.kind, short: c.id === 'I1' ? 'Adultos (≥18)' : c.short, full: c.full })).filter(c => c.code !== 'E2'), { kind: 'E', short: 'Sem TC', full: '' }] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.criteria.map(c => c.id), ['I1', 'E1', 'E3']);
  assert.deepEqual(ok.json.removed, ['E2']); assert.deepEqual(ok.json.edited, ['I1']);
});

test('visualizador: vê tudo sem publicar e não altera nada', async () => {
  const d = await as('daniel'); const v = await as('orientador');
  const rid = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.name === 'Revisão do Daniel').id, R = '/api/reviews/' + rid;
  const a = (await v.req('GET', R + '/articles')).json.articles;
  assert.ok(a.every(x => x.status && x.others && x.mine === null));
  assert.equal((await v.req('PUT', '/api/articles/' + a[0].id + '/decision', { dec: 'I' })).status, 403);
  assert.equal((await v.req('POST', '/api/articles/' + a[0].id + '/comments', { text: 'oi' })).status, 403);
  assert.equal((await v.req('GET', R + '/members')).status, 403);
  assert.equal((await v.req('GET', R1 + '/articles')).status, 404, 'não enxerga outra revisão');
  assert.equal((await v.req('GET', R + '/log?limit=50')).status, 403, 'visualizador não vê o log');
  assert.ok((await d.req('GET', R + '/log?limit=50')).json.rows.some(r => r.actor === 'Daniel'), 'o admin da revisão vê');
});

test('admin master: contas e permissões globais', async () => {
  const j = await as('joao'); const d = await as('daniel');
  assert.equal((await d.req('GET', '/api/admin/users')).status, 403);
  const c = await j.req('POST', '/api/admin/users', { username: 'maria', name: 'Maria', password: 'umasenhalonga1' });
  assert.equal(c.status, 200);
  assert.equal((await j.req('POST', '/api/admin/users', { username: 'maria', name: 'Outra', password: 'umasenhalonga1' })).status, 409);
  pw.maria = 'umasenhalonga1'; const m = await as('maria');
  assert.deepEqual((await m.req('GET', '/api/bootstrap')).json.reviews, [], 'conta nova sem revisões');
  assert.equal((await j.req('PATCH', '/api/admin/users/' + c.json.id, { active: false })).status, 200);
  assert.equal((await m.req('GET', '/api/bootstrap')).status, 401);
  assert.equal((await j.req('PATCH', '/api/admin/users/1', { master: false })).status, 400);
  const u = (await j.req('GET', '/api/admin/users')).json.users.find(x => x.username === 'daniel');
  assert.ok(u.reviews.length === 2);
});

test('CSV por revisão; arquivos fora de public/ não saem', async () => {
  const j = await as('joao');
  const r = await j.req('GET', R1 + '/export/decisoes.csv');
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.equal(r.text.trim().split('\r\n').length, 558);
  assert.equal((await j.req('GET', R1 + '/export/log.csv')).status, 200);
  assert.equal((await j.req('GET', '/api/admin/export/log.csv')).status, 200);
  assert.equal((await fetch(BASE + '/..%2fserver.js')).status, 404);
  assert.equal((await fetch(BASE + '/%2e%2e/db.js')).status, 404);
  const h = (await fetch(BASE + '/')).headers; assert.match(h.get('content-security-policy'), /script-src 'self'/);
});

test('reimportar .bib completa resumo e autores de artigos que já estão na revisão', async () => {
  const j = await as('joao');
  const bib = `@article{x, title={A diagnostic assistant system for hemorrhage classification using CT scans and OpenRouter API integration},
    author={Costa, Bia and Reis, Caio}, doi={10.1007/s42452-026-08658-2}, year={2026},
    abstract={An assistant built on a large language model classified intracranial hemorrhage subtypes on CT with expert-level agreement.}}`;
  const p = (await j.req('POST', R1 + '/import/preview', { files: [{ name: 'enriquece.bib', text: bib }] })).json;
  assert.equal(p.entries[0].dup.kind, 'existing'); assert.equal(p.entries[0].dup.fills, true);
  const r = (await j.req('POST', R1 + '/import', { files: [{ name: 'enriquece.bib', text: bib }], skip: [0] })).json;
  assert.equal(r.added, 0); assert.equal(r.completed, 1);
  const a = (await j.req('GET', R1 + '/articles')).json.articles.find(x => x.art === 'ART-0001');
  assert.match(a.abstract, /intracranial hemorrhage/); assert.equal(a.authors, 'Costa, Bia; Reis, Caio');
  const s = (await j.req('GET', R1 + '/abstracts')).json;
  assert.equal(s.total, 557); assert.equal(s.missing, 556);
  assert.equal((await j.req('POST', R1 + '/abstracts/fetch', {})).status, 404, 'não há busca em massa: só artigo a artigo');
});

test('resumos: o .bib manda; a busca pelo DOI só atua no que falta, artigo a artigo e só para admin', async () => {
  const j = await as('joao');
  const bib = `@article{a, title={Hemorrhage segmentation with a vision transformer on non-contrast head CT}, year={2026},
      abstract={A vision transformer segmented intracranial hemorrhage on non-contrast CT with high agreement against experts.}}
    @article{b, title={Readability of automatically drafted stroke CT reports for emergency physicians}, year={2026}}`;
  const r = (await j.req('POST', R1 + '/import', { files: [{ name: 'resumos.bib', text: bib }], skip: [], fetchMissing: true })).json;
  assert.equal(r.added, 2); assert.equal(r.withAbstract, 1, 'o resumo veio do .bib');
  assert.equal(r.queued, 0, 'sem DOI, nada vai para a busca'); assert.equal(r.noDoi, 1);
  const arts = (await j.req('GET', R1 + '/articles')).json.articles;
  const noDoi = arts.find(x => x.title.startsWith('Readability')), has = arts.find(x => x.art === 'ART-0001');
  assert.equal((await j.req('POST', '/api/articles/' + noDoi.id + '/abstract/fetch', {})).status, 400);
  const same = (await j.req('POST', '/api/articles/' + has.id + '/abstract/fetch', {})).json;
  assert.equal(same.found, true); assert.match(same.abstract, /intracranial hemorrhage/, 'quem já tem resumo não é consultado de novo');
  assert.equal((await (await as('daniel')).req('POST', '/api/articles/' + has.id + '/abstract/fetch', {})).status, 403);
});

test('ver como: o admin vê exatamente o que o membro vê, sem poder alterar nada', async () => {
  const j = await as('joao'), d = await as('daniel');
  const dan = (await j.req('GET', R1)).json.members.find(u => u.username === 'daniel');
  const art = (await j.req('GET', R1)).json.members.find(u => u.username === 'artur');
  const H = { 'X-View-As': String(dan.id) };
  // mesmas permissões e mesmos artigos que o próprio Daniel recebe; o log não existe para ele
  assert.deepEqual((await j.req('GET', R1, null, H)).json, (await d.req('GET', R1)).json);
  assert.deepEqual((await j.req('GET', R1 + '/articles', null, H)).json, (await d.req('GET', R1 + '/articles')).json);
  assert.equal((await j.req('GET', R1 + '/log', null, H)).status, 403);
  // nada de escrita, nem telas de administração
  const a1 = (await j.req('GET', R1 + '/articles')).json.articles[0];
  assert.equal((await j.req('PUT', '/api/articles/' + a1.id + '/decision', { dec: 'I', codes: [] }, H)).status, 403);
  assert.equal((await j.req('POST', '/api/articles/' + a1.id + '/comments', { text: 'x' }, H)).status, 403);
  assert.equal((await j.req('GET', R1 + '/members', null, H)).status, 403);
  // só o admin da revisão pode usar, e só com quem participa dela
  assert.equal((await d.req('GET', R1 + '/articles', null, { 'X-View-As': String(art.id) })).status, 403);
  assert.equal((await j.req('GET', R1 + '/articles', null, { 'X-View-As': '99999' })).status, 404);
});

test('chaves de API: só o admin grava, ficam cifradas e nunca voltam ao navegador', async () => {
  const j = await as('joao'), d = await as('daniel');
  const SECRET = 'oa-secret-ABCD1234';
  const g = (await j.req('GET', R1 + '/apikeys')).json;
  assert.deepEqual(g.keys.map(k => k.provider), ['openalex', 'ncbi', 's2', 'crossrefMailto']);
  assert.equal(g.gapMs, 1000, '1 chamada por segundo');
  const put = await j.req('PUT', R1 + '/apikeys', { keys: { openalex: SECRET, crossrefMailto: 'pesquisa@exemplo.org' } });
  assert.equal(put.status, 200);
  const st = Object.fromEntries(put.json.keys.map(k => [k.provider, k]));
  assert.equal(st.openalex.set, true); assert.equal(st.openalex.hint, '•••1234'); assert.equal(st.openalex.updated_by, 'João');
  assert.equal(st.crossrefMailto.hint, 'p•••@exemplo.org'); assert.equal(st.ncbi.set, false);
  assert.ok(!put.text.includes(SECRET) && !(await j.req('GET', R1 + '/apikeys')).text.includes(SECRET), 'o valor não volta');
  for (const f of fs.readdirSync(dir).filter(f => f.startsWith('triagem.db'))) assert.ok(!fs.readFileSync(path.join(dir, f)).includes(SECRET), 'nada em texto puro em ' + f);
  assert.equal(fs.statSync(path.join(dir, 'secret.key')).mode & 0o777, 0o600);
  assert.equal((await j.req('PUT', R1 + '/apikeys', { keys: { s2: 'tem espaço no meio' } })).status, 400);
  assert.equal((await j.req('PUT', R1 + '/apikeys', { keys: { crossrefMailto: 'nao-e-email' } })).status, 400);
  assert.equal((await j.req('PUT', R1 + '/apikeys', { keys: { outra: 'abcdefghij' } })).status, 400);
  assert.equal((await d.req('GET', R1 + '/apikeys')).status, 403);
  assert.equal((await d.req('PUT', R1 + '/apikeys', { keys: { ncbi: 'abcdefghij' } })).status, 403);
  const dan = (await j.req('GET', R1)).json.members.find(u => u.username === 'daniel');
  assert.equal((await j.req('GET', R1 + '/apikeys', null, { 'X-View-As': String(dan.id) })).status, 403, '"Ver como" não abre as chaves');
  const log = await j.req('GET', R1 + '/log');
  assert.ok(log.text.includes('chaves_api') && !log.text.includes(SECRET), 'o log registra a troca, sem o valor');
  const rm = (await j.req('PUT', R1 + '/apikeys', { keys: { openalex: null } })).json;
  assert.equal(rm.keys.find(k => k.provider === 'openalex').set, false);
});

test('nova revisão: chaves digitadas ou copiadas de outra revisão que a pessoa administra', async () => {
  const j = await as('joao'), d = await as('daniel');
  assert.equal((await j.req('PUT', R1 + '/apikeys', { keys: { ncbi: 'ncbi-key-12345678' } })).status, 200);
  const src = (await j.req('GET', '/api/apikeys/sources')).json;
  assert.deepEqual(src.server.map(x => x.provider), ['openalex', 'ncbi', 's2', 'crossrefMailto']);
  assert.ok(src.reviews.find(r => r.id === 1).providers.includes('ncbi'));
  assert.ok(!JSON.stringify(src).includes('ncbi-key-12345678'), 'sem valores');
  assert.ok(!(await d.req('GET', '/api/apikeys/sources')).json.reviews.some(r => r.id === 1), 'só revisões que a pessoa administra');
  const c = await j.req('POST', '/api/reviews', { name: 'Com chaves', keys: { s2: 's2-key-12345678', openalex: '' }, keysFrom: 1 });
  assert.equal(c.status, 200);
  const st = Object.fromEntries((await j.req('GET', '/api/reviews/' + c.json.id + '/apikeys')).json.keys.map(k => [k.provider, k.set]));
  assert.deepEqual(st, { openalex: false, ncbi: true, s2: true, crossrefMailto: true });
  const names = async (u) => (await u.req('GET', '/api/bootstrap')).json.reviews.map(r => r.name);
  assert.equal((await j.req('POST', '/api/reviews', { name: 'Chave ruim', keys: { crossrefMailto: 'nao-e-email' } })).status, 400);
  assert.ok(!(await names(j)).includes('Chave ruim'), 'chave inválida desfaz a criação');
  assert.equal((await d.req('POST', '/api/reviews', { name: 'Copiando de fora', keysFrom: 1 })).status, 403);
  assert.ok(!(await names(d)).includes('Copiando de fora'), 'não copia de revisão que não administra');
  assert.equal((await j.req('DELETE', '/api/reviews/' + c.json.id, { confirm: 'Com chaves' })).status, 200);
});

test('IA: modelo e chave escolhidos na criação; só o admin vê e troca; protocolo valida o PDF', async () => {
  const j = await as('joao'), d = await as('daniel');
  const cat = (await d.req('GET', '/api/ai/catalog')).json.providers;
  assert.deepEqual(cat.map(p => p.id), ['anthropic', 'openai', 'google']);
  const SECRET = 'sk-teste-ia-1234567890';
  assert.equal((await j.req('POST', '/api/reviews', { name: 'IA ruim', ai: { provider: 'openai', model: 'claude-opus-5-5' } })).status, 400);
  const c = await j.req('POST', '/api/reviews', { name: 'Com IA', keys: { openai: SECRET }, ai: { provider: 'openai', model: 'gpt-6.2-sol' },
    protocolUsage: { provider: 'openai', model: 'gpt-6.2-sol', input: 100, output: 10, usd: 0.0003, seconds: 4 } });
  assert.equal(c.status, 200);
  const RI = '/api/reviews/' + c.json.id;
  const st = await j.req('GET', RI + '/ai');
  assert.equal(st.json.config.provider, 'openai'); assert.equal(st.json.config.model, 'gpt-6.2-sol');
  assert.equal(st.json.keys.find(k => k.provider === 'openai').hint, '•••7890');
  assert.ok(!st.text.includes(SECRET), 'a chave não volta');
  assert.ok(!(await j.req('GET', RI + '/apikeys')).json.keys.some(k => k.provider === 'openai'), 'chaves de IA fora do painel de resumos');
  const log = (await j.req('GET', RI + '/log')).json;
  assert.ok(JSON.stringify(log).includes('ia_protocolo') && JSON.stringify(log).includes('ia_config'), 'uso e escolha no log');
  assert.equal((await d.req('GET', RI + '/ai')).status, 404, 'quem não é membro nem enxerga');
  assert.equal((await d.req('GET', R1 + '/ai')).status, 403, 'revisor não abre a IA');
  assert.equal((await j.req('PUT', RI + '/ai', { provider: 'google', model: 'gpt-6-luna' })).status, 400);
  const up = await j.req('PUT', RI + '/ai', { provider: 'anthropic', model: 'claude-opus-5-5', key: 'chave-anthropic-abcd' });
  assert.equal(up.status, 200); assert.equal(up.json.config.model, 'claude-opus-5-5');
  assert.equal(up.json.keys.find(k => k.provider === 'anthropic').set, true);
  assert.equal((await j.req('PUT', RI + '/ai', { provider: 'anthropic', model: 'claude-opus-5-5', removeKey: true })).json.keys.find(k => k.provider === 'anthropic').set, false);
  // protocolo: nada importado ainda; PDF inválido é recusado antes de chamar a IA
  assert.equal((await j.req('GET', RI + '/protocol')).json.protocol, null);
  assert.equal((await j.req('PUT', RI + '/protocol', { data: { sections: {} } })).status, 404);
  assert.equal((await j.req('PUT', RI + '/ai', { provider: 'openai', model: 'gpt-6-luna' })).status, 200);
  const notPdf = await j.req('POST', RI + '/protocol', { name: 'x.pdf', data: Buffer.from('não sou pdf').toString('base64') });
  assert.equal(notPdf.status, 400); assert.match(notPdf.json.error, /não é um PDF/);
  assert.equal((await d.req('POST', R1 + '/protocol', { name: 'x.pdf', data: 'aGVsbG8=' })).status, 403);
  assert.equal((await j.req('POST', '/api/ai/plan', { provider: 'openai', model: 'nada', data: 'aGVsbG8=' })).status, 400);
  assert.equal((await j.req('POST', '/api/ai/plan', { provider: 'openai', model: 'gpt-6-luna', key: 'sk-1234567890', data: 'aGVsbG8=' })).status, 400);
  assert.equal((await j.req('GET', '/api/ai/jobs/nao-existe')).status, 404);
  assert.equal((await j.req('DELETE', RI, { confirm: 'Com IA' })).status, 200);
});

test('etapas: incluídos passam sozinhos; talvez e outros entram um a um', async () => {
  const j = await as('joao'), d = await as('daniel'), a = await as('artur');
  const rid = (await j.req('POST', '/api/reviews', { name: 'Etapas', screens: false, criteria: [{ kind: 'I', short: 'Adultos', full: '' }, { kind: 'E', short: 'Animais', full: '' }] })).json.id, R = '/api/reviews/' + rid;
  assert.equal((await j.req('POST', R + '/import', { files: [{ name: 'e.bib', text: BIB_A }], skip: [] })).json.added, 3);
  for (const u of ['daniel', 'artur']) assert.equal((await j.req('POST', R + '/members', { username: u, role: 'reviewer' })).status, 200);
  const ids = (await j.req('GET', R + '/articles')).json.articles.map(x => x.id);
  const decide = (u, aid, dec, extra = {}) => u.req('PUT', '/api/articles/' + aid + '/decision', { dec, codes: [], ...extra });
  for (const u of [d, a]) { await decide(u, ids[0], 'I'); await decide(u, ids[1], 'M'); await decide(u, ids[2], 'E'); }
  let rv = (await j.req('GET', R)).json;
  assert.equal(rv.review.stage, 1); assert.deepEqual(rv.next, { num: 2, articles: 1, tiebreaks: 0 }, 'só o incluído passa sozinho');
  await decide(a, ids[2], 'M');
  assert.equal((await j.req('GET', R)).json.next.tiebreaks, 1, 'talvez × excluir aguarda desempate');
  await decide(a, ids[2], 'E');
  let arts = (await j.req('GET', R + '/articles')).json.articles;
  assert.deepEqual(arts.map(x => x.next.in), [true, false, false], 'talvez fica de fora até ser enviado');
  assert.equal((await d.req('GET', R + '/articles')).json.articles[0].next, undefined, 'revisor sem publicação não vê a seleção');
  // Um a um: o talvez entra (decidido em colegiado); o excluído entra e depois sai.
  assert.equal((await d.req('PUT', R + '/stages/2/picks/' + ids[1], { pick: true })).status, 403, 'só o admin escolhe');
  let pk = (await j.req('PUT', R + '/stages/2/picks/' + ids[1], { pick: true })).json;
  assert.equal(pk.in, true); assert.equal(pk.count, 2);
  pk = (await j.req('PUT', R + '/stages/2/picks/' + ids[2], { pick: true })).json;
  assert.equal(pk.in, true); assert.equal(pk.count, 3);
  pk = (await j.req('PUT', R + '/stages/2/picks/' + ids[2], { pick: false })).json;
  assert.equal(pk.in, false); assert.equal(pk.count, 2);
  arts = (await j.req('GET', R + '/articles')).json.articles;
  assert.deepEqual(arts.map(x => [x.next.in, x.next.pick]), [[true, null], [true, 1], [false, 0]]);
  // Iniciar exige publicar a etapa atual.
  assert.equal((await j.req('POST', R + '/stages', {})).status, 409);
  assert.equal((await j.req('PATCH', R, { published: true })).status, 200);
  assert.equal((await d.req('POST', R + '/stages', {})).status, 403);
  assert.deepEqual((await j.req('POST', R + '/stages', {})).json, { stage: 2, articles: 2 });
  // Desfazer enquanto a etapa 2 está vazia; depois, iniciar de novo.
  assert.equal((await j.req('DELETE', R + '/stages/2')).status, 200);
  rv = (await j.req('GET', R)).json; assert.equal(rv.review.stage, 1); assert.equal(rv.review.published, true);
  assert.equal((await j.req('POST', R + '/stages', {})).status, 200);
  rv = (await j.req('GET', R)).json;
  assert.equal(rv.review.stage, 2); assert.equal(rv.review.published, false, 'a etapa nova começa sem publicação');
  assert.deepEqual(rv.stages.map(x => [x.num, x.articles, x.published]), [[1, 3, true], [2, 2, false]]);
  assert.deepEqual(rv.next, { num: 3, articles: 0, tiebreaks: 0 }, 'a síntese vem depois, ainda vazia');
  // Etapa 2: só os escolhidos, sem decisões ainda.
  let s2 = (await d.req('GET', R + '/articles')).json;
  assert.equal(s2.stage, 2); assert.equal(s2.closed, false);
  assert.deepEqual(s2.articles.map(x => x.id), [ids[0], ids[1]]); assert.ok(s2.articles.every(x => !x.mine));
  assert.equal((await decide(d, ids[0], 'I', { stage: 2 })).status, 200);
  assert.equal((await decide(d, ids[2], 'I')).status, 409, 'artigo fora da etapa 2');
  assert.equal((await decide(d, ids[0], 'E', { stage: 1 })).status, 409, 'etapa 1 travada');
  assert.equal((await d.req('POST', '/api/articles/' + ids[0] + '/comments', { text: 'texto completo lido', stage: 2 })).status, 200);
  assert.equal((await d.req('POST', '/api/articles/' + ids[0] + '/comments', { text: 'atrasado', stage: 1 })).status, 409);
  // Etapa 1: encerrada, visível para todos, decisões intactas.
  const s1 = (await d.req('GET', R + '/articles?stage=1')).json;
  assert.equal(s1.closed, true); assert.equal(s1.published, true); assert.equal(s1.articles.length, 3);
  assert.equal(s1.articles[0].mine.dec, 'I'); assert.equal(s1.articles[0].status, 'incluido_consenso');
  assert.equal((await d.req('GET', R + '/articles?stage=3')).status, 404);
  const s2d = (await d.req('GET', R + '/articles')).json.articles;
  assert.equal(s2d[0].mine.dec, 'I'); assert.equal(s2d[0].others, undefined, 'etapa 2 sem publicação: só o que é seu');
  // Não desfaz com decisões; não importa artigos novos; CSV por etapa; resumo da lista.
  assert.equal((await j.req('DELETE', R + '/stages/2')).status, 409);
  assert.equal((await j.req('POST', R + '/import', { files: [{ name: 'n.bib', text: BIB_A }], skip: [] })).status, 409);
  const csv1 = (await j.req('GET', R + '/export/decisoes.csv?stage=1')).text;
  assert.match(csv1, /Vai para a etapa 2/);
  assert.equal((await j.req('GET', R + '/export/decisoes.csv?stage=2')).text.trim().split('\n').length, 3, 'cabeçalho + 2 artigos');
  const sum = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.id === rid);
  assert.equal(sum.stage, 2); assert.equal(sum.articles, 2); assert.equal(sum.done, 1);
  assert.equal((await d.req('GET', R + '/members')).status, 403);
  const mem = (await j.req('GET', R + '/members')).json;
  assert.equal(mem.total, 2); assert.equal(mem.members.find(m => m.username === 'daniel').decisions, 1);
  assert.ok((await j.req('GET', R + '/log')).text.includes('etapa_iniciada'));
  // Texto completo não obtido: só o admin, só na etapa atual (≥ 2); o artigo sai da contagem.
  const NA = R + '/stages/2/unavailable/' + ids[1];
  assert.equal((await d.req('PUT', NA, { reason: 'sem acesso' })).status, 403);
  assert.equal((await j.req('PUT', R + '/stages/1/unavailable/' + ids[1], { reason: 'sem acesso' })).status, 409);
  assert.equal((await j.req('PUT', R + '/stages/2/unavailable/' + ids[2], { reason: 'sem acesso' })).status, 404, 'artigo fora da etapa');
  assert.equal((await j.req('PUT', NA, { reason: 'x' })).status, 400, 'motivo curto demais');
  const na = (await j.req('PUT', NA, { reason: 'Não disponível nem pelo acesso institucional' })).json;
  assert.equal(na.unavailable.reason, 'Não disponível nem pelo acesso institucional');
  assert.equal((await decide(d, ids[1], 'I', { stage: 2 })).status, 409, 'artigo fora da triagem');
  const ja = (await j.req('GET', R + '/articles')).json.articles.find(x => x.id === ids[1]);
  assert.equal(ja.status, 'nao_obtido'); assert.ok(ja.unavailable);
  assert.ok((await d.req('GET', R + '/articles')).json.articles.find(x => x.id === ids[1]).unavailable, 'revisores também veem');
  assert.equal((await j.req('GET', R + '/members')).json.total, 1);
  const sumNa = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.id === rid);
  assert.equal(sumNa.articles, 1); assert.equal(sumNa.done, 1);
  const pd = (await j.req('GET', R + '/pdfs')).json;
  assert.equal(pd.total, 1); assert.equal(pd.unavailable, 1);
  assert.match((await j.req('GET', R + '/export/decisoes.csv?stage=2')).text, /Não disponível nem pelo acesso institucional/);
  assert.equal((await j.req('DELETE', R + '/stages/2')).status, 409);
  assert.equal((await j.req('DELETE', NA)).status, 200);
  assert.equal((await j.req('GET', R + '/articles')).json.articles.find(x => x.id === ids[1]).unavailable, null);
  assert.equal((await j.req('GET', R + '/members')).json.total, 2);
  assert.match((await j.req('GET', R + '/log')).text, /texto_nao_obtido_desfeito/);
  // Síntese (etapa 3): sem decisões; todos veem tudo; kit LaTeX (modelo + .bib + rascunho) para o Overleaf.
  assert.equal((await decide(a, ids[0], 'I', { stage: 2 })).status, 200);
  // Texto completo: publicar exige a leitura completa de todos, e excluir exige o motivo.
  assert.equal((await j.req('PATCH', R, { published: true })).status, 409, 'falta ler um artigo');
  assert.equal((await decide(d, ids[1], 'E', { stage: 2 })).status, 200);
  assert.equal((await decide(a, ids[1], 'E', { stage: 2, codes: ['E1'] })).status, 200);
  assert.equal((await j.req('GET', R + '/articles')).json.articles.find(x => x.id === ids[1]).status, 'aguardando_revisor', 'exclusão sem motivo não conta');
  assert.equal((await j.req('PATCH', R, { published: true })).status, 409, 'exclusão sem motivo');
  assert.equal((await decide(d, ids[1], 'E', { stage: 2, codes: ['E1'] })).status, 200);
  assert.equal((await d.req('POST', '/api/articles/' + ids[0] + '/annotations', { page: 2, quote: 'Acurácia ≥ 90% & custo_baixo', note: 'Útil {na} discussão' })).status, 200);
  assert.equal((await j.req('GET', R + '/export/latex.zip?modelo=generico')).status, 409, 'só na síntese');
  assert.equal((await j.req('PATCH', R, { published: true })).status, 200);
  assert.deepEqual((await j.req('GET', R)).json.next, { num: 3, articles: 1, tiebreaks: 0 });
  assert.deepEqual((await j.req('POST', R + '/stages', {})).json, { stage: 3, articles: 1 });
  assert.equal((await j.req('GET', R)).json.next, null, 'a síntese é a última etapa');
  assert.equal((await decide(d, ids[0], 'I', { stage: 3 })).status, 409, 'síntese sem decisões');
  assert.equal((await j.req('PUT', R + '/stages/3/unavailable/' + ids[0], { reason: 'sem acesso' })).status, 409);
  const s3 = (await d.req('GET', R + '/articles')).json;
  assert.equal(s3.stage, 3); assert.deepEqual(s3.articles.map(x => x.id), [ids[0]]);
  assert.deepEqual(s3.articles[0].history.map(x => [x.stage, x.text]), [[2, 'texto completo lido']]);
  assert.equal(s3.articles[0].notes, 1, 'anotações de todas as etapas');
  assert.equal((await a.req('POST', '/api/articles/' + ids[0] + '/comments', { text: 'Entra na discussão: "efeito" de 50%', stage: 3 })).status, 200);
  assert.equal((await d.req('GET', R + '/articles')).json.articles[0].comments.length, 1, 'na síntese todos veem os comentários de todos');
  const an = (await a.req('GET', '/api/articles/' + ids[0] + '/annotations')).json;
  assert.deepEqual(an.annotations.map(x => [x.stage, x.user]), [[2, 'Daniel']]);
  assert.equal((await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.id === rid).done, null);
  const sy = (await d.req('GET', R + '/synthesis')).json;
  assert.deepEqual([sy.articles, sy.comments, sy.notes, sy.prisma.included, sy.prisma.sought, sy.prisma.screened], [1, 2, 1, 1, 2, 3]);
  assert.deepEqual([sy.prisma.excludedFullText, sy.prisma.fullTextReasons], [1, [{ code: 'E1', short: 'Animais', n: 1 }]], 'motivo da exclusão no PRISMA');
  assert.ok(sy.templates.some(x => x.id === 'elsevier'));
  assert.equal((await d.req('GET', R + '/export/latex.zip?modelo=nada')).status, 400);
  const zr = await fetch(BASE + R + '/export/latex.zip?modelo=elsevier&para=overleaf', { headers: { Cookie: d.cookie, 'Accept-Encoding': 'gzip' } });
  assert.equal(zr.status, 200); assert.equal(zr.headers.get('content-type'), 'application/zip'); assert.equal(zr.headers.get('content-encoding'), null);
  const kit = unzip(Buffer.from(await zr.arrayBuffer()));
  assert.deepEqual(Object.keys(kit).sort(), ['gerado/preambulo.tex', 'gerado/prisma.tex', 'gerado/rascunho.tex', 'main.tex', 'referencias.bib']);
  assert.match(kit['main.tex'], /\\documentclass\[preprint,12pt\]\{elsarticle\}/);
  assert.match(kit['main.tex'], /\\title\{Etapas\}/); assert.match(kit['main.tex'], /\\author\{Daniel\}/);
  assert.match(kit['main.tex'], /\\input\{gerado\/rascunho\}/);
  const key = kit['referencias.bib'].match(/@article\{([^,]+),/)[1];
  assert.equal((kit['referencias.bib'].match(/^@/gm) || []).length, 1, 'só os escolhidos');
  const rd = kit['gerado/rascunho.tex'];
  assert.ok(rd.includes('Acurácia $\\geq$ 90\\% \\& custo\\_baixo'), 'trecho escapado');
  assert.ok(rd.includes('\\cite[p.~2]{' + key + '}')); assert.ok(rd.includes('Útil \\{na\\} discussão'));
  assert.ok(rd.includes("``efeito'' de 50\\%")); assert.ok(rd.includes('texto completo lido'));
  assert.match(kit['gerado/preambulo.tex'], /\\newcommand\{\\prismaIncluidos\}\{1\}/);
  // Fluxograma PRISMA 2020: figura TikZ no kit e no main.tex; números de antes da importação informados pelo admin.
  assert.match(kit['gerado/preambulo.tex'], /\\usepackage\{tikz\}/);
  assert.match(kit['main.tex'], /\\input\{gerado\/prisma\}/);
  assert.ok(kit['gerado/prisma.tex'].includes('Studies included in review (n = 1)') && kit['gerado/prisma.tex'].includes('E1 Animais (n = 1)'), 'figura com os números');
  assert.equal((await d.req('GET', R + '/prisma')).status, 403, 'só o admin');
  let pr = (await j.req('GET', R + '/prisma')).json;
  assert.deepEqual([pr.prisma.identified, pr.prisma.duplicates, pr.prisma.screened, pr.prisma.check.ok, pr.prisma.studies, pr.prisma.reports], [3, 0, 3, true, 1, 1]);
  assert.match(pr.svg, /^<svg [^>]*viewBox/); assert.ok(pr.svg.includes('Records screened'));
  assert.equal((await j.req('PUT', R + '/prisma', { duplicates: -1 })).status, 400);
  pr = (await j.req('PUT', R + '/prisma', { total: 5, databases: [{ name: 'PubMed', n: 4 }, { name: 'Embase', n: 1 }], duplicates: 2 })).json;
  assert.deepEqual([pr.prisma.identified, pr.prisma.duplicates, pr.prisma.check.expected, pr.prisma.check.ok], [5, 2, 3, true], '5 identificados − 2 duplicados = 3 triados');
  assert.ok(pr.svg.includes('PubMed (n = 4)'));
  pr = (await j.req('PUT', R + '/prisma', { total: 9, duplicates: 2 })).json;
  assert.deepEqual([pr.prisma.check.expected, pr.prisma.check.ok], [7, false], 'a conta não fecha');
  assert.match((await j.req('GET', R + '/export/prisma.tex')).text, /Duplicate records removed \(n = 2\)/);
  const ps = await j.req('GET', R + '/export/prisma.svg');
  assert.equal(ps.status, 200); assert.match(ps.text, /<svg /);
  assert.match((await j.req('GET', R + '/log')).text, /prisma_numeros/);
  assert.match((await j.req('GET', R + '/log')).text, /latex_exportado/);
  // Exportações na síntese: sem CSV de decisões; anotações de todas as etapas dos artigos escolhidos.
  assert.equal((await j.req('GET', R + '/export/decisoes.csv?stage=3')).status, 409);
  assert.equal((await j.req('GET', R + '/export/decisoes.csv?stage=2')).status, 200);
  const nc = (await j.req('GET', R + '/export/anotacoes.csv')).text.trim().split('\n');
  assert.equal(nc.length, 2, 'cabeçalho + a anotação da etapa 2'); assert.match(nc[0], /;Etapa;|,Etapa,/); assert.match(nc[1], /custo_baixo/);
  const nmd = await j.req('GET', R + '/export/anotacoes.md');
  assert.match(nmd.text, /^Síntese: anotações de todas as etapas/m); assert.match(nmd.text, /\[@[^\]]+, p\. 2\]/);
  assert.match((await d.req('GET', R + '/export/referencias.bib')).text, /, síntese\n\n@/);
  assert.equal((await j.req('DELETE', R + '/stages/3')).status, 409, 'síntese com comentários não se desfaz');
  // Planilha de extração na síntese: uma linha por artigo incluído, com ART e chave BibTeX do sistema.
  assert.equal((await j.req('PUT', R + '/form', { data: { fields: [{ section: 'desfechos', label: 'Critical errors', type: 'proportion', scope: 'config' }], quadas2: false } })).status, 200);
  const xl = (await j.req('GET', R + '/export/extracao.csv')).text.trim().split('\r\n');
  assert.equal(xl.length, 2, 'cabeçalho + o artigo da síntese');
  assert.match(xl[0], /Configuração \(modelo\/versão\)/); assert.match(xl[0], /\[critical_errors_n\],.*\[critical_errors_N\]/);
  assert.ok(xl[1].startsWith(s3.articles[0].art + ',' + key + ','), 'mesmo ART e mesma chave do kit LaTeX');
  assert.equal((await j.req('DELETE', R, { confirm: 'Etapas' })).status, 200);
});

test('formulário de extração: só o admin; à mão ou pela IA a partir do protocolo; QUADAS-2 fixo; dicionário e planilha', async () => {
  const j = await as('joao'), d = await as('daniel');
  const c = await j.req('POST', '/api/reviews', { name: 'Formulário' });
  const RF = '/api/reviews/' + c.json.id;
  const g = await j.req('GET', RF + '/form');
  assert.equal(g.status, 200); assert.equal(g.json.form, null); assert.equal(g.json.hasProtocol, false);
  assert.deepEqual(g.json.quadas2.map(x => x.name), ['Patient selection', 'Index test', 'Reference standard', 'Flow and timing']);
  assert.equal(g.json.quadasItems.length, 23, '4 descrições, 11 perguntas, 4 riscos de viés, 3 aplicabilidades e o geral');
  assert.equal(g.json.quadasOverall.id, 'q2_overall');
  assert.equal((await d.req('GET', R1 + '/form')).status, 403, 'revisor não abre o formulário');
  assert.equal((await j.req('POST', RF + '/form', {})).status, 400, 'sem IA escolhida');
  await j.req('PUT', RF + '/ai', { provider: 'anthropic', model: 'claude-haiku-5-5', key: 'chave-anthropic-abcd' });
  const noProt = await j.req('POST', RF + '/form', {});
  assert.equal(noProt.status, 400); assert.match(noProt.json.error, /protocolo PROSPERO/);
  assert.equal((await j.req('GET', RF + '/export/formulario.csv')).status, 404);
  // à mão: ids gerados do rótulo, únicos e estáveis; opções só nos tipos de escolha; seções em ordem
  const put = await j.req('PUT', RF + '/form', { data: { quadas2: true, notes: ['Definir a escala'], fields: [
    { section: 'desfechos', label: 'Reports with ≥1 critical error', type: 'proportion', required: true, scope: 'config', options: ['x'] },
    { section: 'estudo', label: 'Country', type: 'text' },
    { section: 'estudo', label: 'Country', type: 'choice', options: ['Brazil', 'Brazil', 'Other'] },
    { section: 'teste', label: 'Temperature', type: 'number', unit: '°' },
    { section: 'nada', label: '13 itens', type: 'zzz' },
    { section: 'estudo', label: '   ' }] } });
  assert.equal(put.status, 200);
  const f = put.json.form.data;
  assert.deepEqual(f.fields.map(x => [x.id, x.section, x.type]), [['country', 'estudo', 'text'], ['country_2', 'estudo', 'choice'], ['temperature', 'teste', 'number'],
    ['reports_with_1_critical_error', 'desfechos', 'proportion'], ['c_13_itens', 'outros', 'text']]);
  assert.deepEqual(f.fields[1].options, ['Brazil', 'Other']); assert.deepEqual(f.fields[3].options, []);
  assert.equal(f.fields[2].unit, '°'); assert.equal(f.fields[3].scope, 'config'); assert.equal(put.json.form.origin, 'manual');
  // editar mantém os ids
  f.fields[0].label = 'Country of the study'; f.fields.splice(4, 1);
  const p2 = await j.req('PUT', RF + '/form', { data: f });
  assert.equal(p2.json.form.data.fields[0].id, 'country');
  assert.match((await j.req('GET', RF + '/log')).text, /formulario_extracao/);
  const dic = (await j.req('GET', RF + '/export/formulario.csv')).text.trim().split('\r\n');
  assert.equal(dic.length, 1 + 4 + 23, 'cabeçalho, campos e QUADAS-2');
  assert.match(dic[1], /^\uFEFF?Estudo,country,Country of the study,Texto curto/);
  assert.match(dic.at(-2), /QUADAS-2: Flow and timing,q2_d4_rob,/);
  assert.match(dic.at(-1), /^QUADAS-2: Overall,q2_overall,Overall risk of bias,Escolha única,low \| high \| unclear,.*QUADAS-2 does not define/);
  assert.match(dic[dic.findIndex(l => l.includes('q2_d2_q2'))], /yes \| no \| unclear \| not applicable/);
  const tpl = (await j.req('GET', RF + '/export/extracao.csv')).text.trim().split('\r\n');
  assert.equal(tpl.length, 1, 'etapa 1: só o cabeçalho');
  assert.match(tpl[0], /^\uFEFF?ART,Chave BibTeX,Título,Extraído por,Conferido por,Configuração/);
  assert.match(tpl[0], /Temperature \(°\) \[temperature\]/); assert.match(tpl[0], /\[q2_d1_q1\]/);
  assert.equal((await j.req('DELETE', RF + '/form')).status, 200);
  assert.equal((await j.req('GET', RF + '/form')).json.form, null);
  assert.equal((await j.req('DELETE', RF, { confirm: 'Formulário' })).status, 200);
});

const PDF_MIN = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n' + '%'.repeat(120) + '\n%%EOF\n');
test('PDFs e anotações: só o admin anexa; todos leem; revisores (inclusive o desempate) anotam', async () => {
  const j = await as('joao'), d = await as('daniel'), a = await as('artur'), v = await as('orientador');
  const rid = (await j.req('POST', '/api/reviews', { name: 'PDFs', screens: false, criteria: [{ kind: 'I', short: 'Adultos', full: '' }, { kind: 'E', short: 'Animais', full: '' }] })).json.id, R = '/api/reviews/' + rid;
  await j.req('POST', R + '/import', { files: [{ name: 'p.bib', text: BIB_A }], skip: [] });
  const ids = (await j.req('GET', R + '/articles')).json.articles.map(x => x.id);
  const P = '/api/articles/' + ids[0], N = P + '/annotations', b64 = PDF_MIN.toString('base64');
  assert.equal((await v.req('GET', P + '/pdf')).status, 404, 'quem não é membro não vê');
  for (const u of ['daniel', 'artur']) assert.equal((await j.req('POST', R + '/members', { username: u, role: 'reviewer' })).status, 200);
  assert.equal((await j.req('POST', R + '/members', { username: 'orientador', role: 'viewer' })).status, 200);
  assert.equal((await d.req('GET', P + '/pdf')).status, 404, 'ainda sem PDF');
  assert.equal((await v.req('PUT', P + '/pdf', { name: 'x.pdf', data: b64 })).status, 403, 'visualizador não anexa');
  assert.equal((await d.req('PUT', P + '/pdf', { name: 'x.pdf', data: b64 })).status, 403, 'revisor não anexa');
  assert.equal((await d.req('POST', P + '/pdf/fetch', {})).status, 403, 'revisor não busca');
  assert.equal((await j.req('PUT', P + '/pdf', { name: 'x.pdf', data: Buffer.from('<html>'.repeat(30)).toString('base64') })).status, 400, 'só PDF');
  const up = await j.req('PUT', P + '/pdf', { name: 'Silva 2024.pdf', data: b64 });
  assert.equal(up.status, 200); assert.equal(up.json.pdf.size, PDF_MIN.length); assert.equal(up.json.pdf.source, 'envio');
  const r = await fetch(BASE + P + '/pdf', { headers: { Cookie: v.cookie, 'Accept-Encoding': 'gzip' } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf'); assert.equal(r.headers.get('content-encoding'), null);
  assert.match(r.headers.get('content-disposition'), /^inline/);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(PDF_MIN));
  assert.equal((await j.req('GET', R + '/articles')).json.articles[0].pdf.name, 'Silva 2024.pdf');
  assert.equal((await j.req('POST', P + '/pdf/fetch', {})).json.found, true, 'já tem PDF: não busca de novo');
  const st = (await j.req('GET', R + '/pdfs')).json;
  assert.equal(st.total, 3); assert.equal(st.withPdf, 1); assert.equal(st.searched, false, 'nenhuma busca em lote ainda');
  assert.equal((await d.req('GET', R + '/pdfs')).status, 403, 'lote só para o admin');
  // Anotações: validação
  const n1 = await d.req('POST', N, { page: 1, quote: ' Deep  learning\n para TC ', note: 'ver métodos', code: 'E1', rects: [[0.1, 0.2, 0.5, 0.02]], stage: 1 });
  assert.equal(n1.status, 200); assert.equal(n1.json.annotation.quote, 'Deep learning para TC'); assert.deepEqual(n1.json.annotation.rects, [[0.1, 0.2, 0.5, 0.02]]);
  assert.equal((await d.req('POST', N, { page: 1, note: 'x', code: 'X9' })).status, 400, 'critério da revisão');
  assert.equal((await d.req('POST', N, { page: 1 })).status, 400, 'trecho ou nota');
  assert.equal((await d.req('POST', N, { page: 1, note: 'x', rects: [[2, 0, 0, 0]] })).status, 400, 'marcação dentro da página');
  assert.equal((await d.req('POST', N, { page: 0, note: 'x' })).status, 400);
  assert.equal((await v.req('POST', N, { page: 1, note: 'x' })).status, 403, 'visualizador não anota');
  const art = (await j.req('GET', R + '/members')).json.members.find(m => m.username === 'artur').id;
  assert.equal((await j.req('PATCH', R + '/members/' + art, { tiebreaker: true })).status, 200);
  assert.equal((await fetch(BASE + P + '/pdf', { headers: { Cookie: a.cookie } })).status, 200, 'desempate lê o PDF');
  assert.equal((await a.req('POST', N, { page: 2, note: 'nota do Artur' })).status, 200, 'desempate anota');
  // Sem publicação: cada revisor vê só as suas; admin e visualizador veem todas.
  assert.deepEqual((await d.req('GET', N)).json.annotations.map(x => x.user), ['Daniel']);
  assert.equal((await j.req('GET', N)).json.annotations.length, 2);
  assert.equal((await v.req('GET', N)).json.annotations.length, 2);
  assert.equal((await d.req('GET', R + '/articles')).json.articles[0].notes, 1);
  assert.equal((await j.req('GET', R + '/articles')).json.articles[0].notes, 2);
  const dan = (await j.req('GET', R + '/members')).json.members.find(m => m.username === 'daniel').id;
  assert.equal((await j.req('GET', N, null, { 'X-View-As': String(dan) })).json.annotations.length, 1, 'ver como: o que o Daniel vê');
  assert.equal((await j.req('GET', P + '/pdf', null, { 'X-View-As': String(dan) })).status, 200);
  // Para o texto final: chave de citação, Markdown com citações Pandoc e BibTeX (cada um vê o que pode ver).
  assert.equal((await d.req('GET', N)).json.citekey, 'silva2024');
  const md = (await j.req('GET', R + '/export/anotacoes.md')).text;
  assert.match(md, /> "Deep learning para TC" \[@silva2024, p\. 1\]/); assert.match(md, /nota do Artur/);
  assert.doesNotMatch((await d.req('GET', R + '/export/anotacoes.md')).text, /nota do Artur/, 'sem publicação: só as próprias');
  const bib = (await d.req('GET', R + '/export/referencias.bib')).text;
  assert.match(bib, /@article\{silva2024,/); assert.match(bib, /title = \{\{Deep Learning for CT Stroke Detection\}\}/);
  assert.equal((bib.match(/@article/g) || []).length, 1, 'só os artigos anotados');
  assert.match((await j.req('GET', R + '/export/anotacoes.csv')).text, /\[@silva2024, p\. 1\]/);
  // Editar e remover: só o autor ou o admin.
  const id1 = n1.json.annotation.id;
  assert.equal((await a.req('PUT', '/api/annotations/' + id1, { note: 'x' })).status, 403);
  const ed = (await d.req('PUT', '/api/annotations/' + id1, { note: 'métodos ok', code: '' })).json.annotation;
  assert.equal(ed.note, 'métodos ok'); assert.equal(ed.code, ''); assert.ok(ed.edited_at);
  assert.equal((await d.req('PUT', '/api/annotations/' + id1, { note: '' })).status, 200, 'com trecho, a nota pode ficar vazia');
  const csv = (await j.req('GET', R + '/export/anotacoes.csv')).text;
  assert.match(csv, /Deep learning para TC/); assert.match(csv, /nota do Artur/);
  assert.equal((await d.req('GET', R + '/export/anotacoes.csv')).status, 403);
  const acts = (await j.req('GET', R + '/log?limit=50')).json.rows.map(x => x.action);
  for (const k of ['pdf_anexado', 'anotacao_criada', 'anotacao_editada']) assert.ok(acts.includes(k), k);
  // Remover o PDF: só quem anexou ou o admin; as anotações ficam.
  assert.equal((await d.req('DELETE', P + '/pdf')).status, 403, 'revisor não remove');
  assert.equal((await j.req('DELETE', P + '/pdf')).status, 200);
  assert.equal((await d.req('GET', P + '/pdf')).status, 404);
  assert.equal((await d.req('DELETE', '/api/annotations/' + id1)).status, 200);
  assert.equal((await j.req('GET', N)).json.annotations.length, 1);
  // Excluir a revisão apaga PDFs e anotações.
  assert.equal((await j.req('PUT', P + '/pdf', { name: 'de novo.pdf', data: b64 })).status, 200);
  const del = (await j.req('DELETE', R, { confirm: 'PDFs' })).json;
  assert.equal(del.pdfs, 1); assert.equal(del.anotacoes, 1);
  assert.ok(!fs.existsSync(path.join(dir, 'pdfs', String(rid))), 'pasta de PDFs da revisão apagada');
});

test('pendências: cada um vê só as suas; o revisor comum nunca vê desempates; "ver como" mostra as da outra pessoa', async () => {
  const j = await as('joao'), d = await as('daniel'), a = await as('artur');
  const rid = (await j.req('POST', '/api/reviews', { name: 'Pendências', criteria: [{ kind: 'I', short: 'Adultos', full: '' }, { kind: 'E', short: 'Animais', full: '' }] })).json.id, R = '/api/reviews/' + rid;
  assert.equal((await j.req('POST', R + '/import', { files: [{ name: 'p.bib', text: BIB_A }], skip: [] })).json.added, 3);
  for (const u of ['daniel', 'artur']) assert.equal((await j.req('POST', R + '/members', { username: u, role: 'reviewer' })).status, 200);
  const mem = (await j.req('GET', R)).json.members, art = mem.find(m => m.username === 'artur').id, dan = mem.find(m => m.username === 'daniel').id;
  assert.equal((await j.req('PATCH', R + '/members/' + art, { tiebreaker: true })).status, 200);
  const ids = (await j.req('GET', R + '/articles')).json.articles.map(x => x.id);
  const P = async (c, h) => (await c.req('GET', R + '/pending', null, h)).json;
  const kinds = (p) => p.items.map(i => [i.kind, i.n]);
  const decide = (u, aid, dec, extra = {}) => u.req('PUT', '/api/articles/' + aid + '/decision', { dec, codes: [], ...extra });
  // Início: cada revisor com tudo por decidir; o admin (que também tria) acompanha o Daniel.
  let pj = await P(j);
  assert.deepEqual(kinds(pj), [['mine', 3]]); assert.deepEqual(pj.people.map(u => [u.name, u.n]), [['Daniel', 3]]);
  assert.deepEqual(kinds(await P(d)), [['mine', 3]]); assert.deepEqual((await P(d)).people, []);
  assert.deepEqual(kinds(await P(a)), [], 'desempate sem conflitos: nada a fazer');
  // João: I, I, Talvez · Daniel: I, E, Talvez → um conflito.
  for (const [i, dj, dd] of [[0, 'I', 'I'], [1, 'I', 'E'], [2, 'M', 'M']]) { await decide(j, ids[i], dj); await decide(d, ids[i], dd); }
  const pd = await P(d);
  assert.deepEqual([kinds(pd), pd.people, pd.total], [[], [], 0], 'o revisor comum não fica sabendo do desempate');
  assert.deepEqual(kinds(await P(a)), [['tiebreak', 1]]);
  pj = await P(j);
  assert.deepEqual(kinds(pj), [], 'admin já decidiu tudo e a etapa ainda não pode ser publicada');
  assert.deepEqual(pj.people.map(u => [u.name, u.tiebreaker, u.n]), [['Artur', true, 1]]);
  // Aba Etapas (só admin): os números de cada passo do fluxo.
  assert.equal((await d.req('GET', R + '/flow')).status, 403);
  let fl = (await j.req('GET', R + '/flow')).json;
  assert.deepEqual([fl.stage, fl.published, fl.cur.total, fl.cur.open, fl.cur.waitTb, fl.cur.doneTb, fl.cur.maybeAll, fl.cur.pdf], [1, false, 3, 0, 1, 0, 1, null]);
  assert.deepEqual(fl.cur.people.map(p => [p.name, p.done, p.total]), [['João', 3, 3], ['Daniel', 3, 3], ['Artur', 0, 1]]);
  // Ver como: exatamente as pendências da outra pessoa.
  assert.deepEqual(kinds(await P(j, { 'X-View-As': String(art) })), [['tiebreak', 1]]);
  const vd = await P(j, { 'X-View-As': String(dan) });
  assert.deepEqual([kinds(vd), vd.people], [[], []]);
  assert.equal((await d.req('GET', R + '/pending', null, { 'X-View-As': String(art) })).status, 403, 'só o admin usa "ver como"');
  assert.equal((await a.req('GET', '/api/bootstrap')).json.reviews.find(x => x.id === rid).pending, 1, 'número no cartão da revisão');
  assert.equal((await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.id === rid).pending, 0);
  // Desempate feito: tudo decidido, pronta para publicar.
  await decide(a, ids[1], 'E');
  assert.deepEqual(kinds(await P(a)), []);
  assert.deepEqual(kinds(await P(j)), [['publish', 1]]);
  // Publicada: decisões travadas; o talvez em consenso aguarda a decisão do admin; depois, pronta para a etapa 2.
  assert.equal((await j.req('PATCH', R, { published: true })).status, 200);
  assert.deepEqual(kinds(await P(j)), [['maybe', 1]]);
  assert.deepEqual(kinds(await P(d)), []);
  assert.equal((await j.req('PUT', R + '/stages/2/picks/' + ids[2], { pick: true })).status, 200);
  pj = await P(j); assert.deepEqual(pj.items, [{ kind: 'next', n: 1, num: 2 }]);
  // Etapa 2: o admin também cuida dos PDFs; o revisor só vê as suas decisões.
  assert.deepEqual((await j.req('POST', R + '/stages', {})).json, { stage: 2, articles: 2 });
  pj = await P(j);
  assert.equal(pj.stage, 2); assert.deepEqual(kinds(pj), [['mine', 2], ['nopdf', 2]]);
  assert.deepEqual(pj.people.map(u => [u.name, u.tiebreaker, u.n]), [['Daniel', false, 2], ['Artur', true, 2]], 'no texto completo, quem desempata também lê tudo');
  assert.deepEqual(kinds(await P(d)), [['mine', 2]], 'PDF é tarefa do admin');
  assert.deepEqual(kinds(await P(a)), [['mine', 2]]);
  assert.equal((await a.req('GET', R)).json.me.tiebreaker, false);
  // O papel continua "revisor de desempate" na etapa 2 (sem fila): no "ver como" do admin e na lista de revisões.
  assert.equal((await a.req('GET', R)).json.me.tbRole, true);
  assert.equal((await j.req('GET', R, null, { 'X-View-As': String(art) })).json.me.tbRole, true);
  assert.equal((await j.req('GET', R, null, { 'X-View-As': String(dan) })).json.me.tbRole, false);
  assert.equal((await a.req('GET', '/api/reviews')).json.reviews.find(r => R.endsWith('/' + r.id)).tbRole, true);
  assert.equal((await j.req('PUT', '/api/articles/' + ids[0] + '/pdf', { name: 'a.pdf', data: PDF_MIN.toString('base64') })).status, 200);
  assert.deepEqual(kinds(await P(j)), [['mine', 2], ['nopdf', 1]]);
  fl = (await j.req('GET', R + '/flow')).json;
  assert.deepEqual([fl.stage, fl.cur.total, fl.cur.open, fl.cur.pdf, fl.cur.next], [2, 2, 2, { have: 1, missing: 1, na: 0 }, { num: 3, articles: 0 }]);
  // O papel da etapa 1 ficou guardado: tirar o desempate do Artur agora não muda o resultado já fechado.
  const st1 = async () => (await j.req('GET', R + '/articles?stage=1')).json.articles.map(x => x.status);
  const fechada = await st1();
  assert.deepEqual(fechada, ['incluido_consenso', 'excluido_desempate', 'duvida_consenso']);
  assert.equal((await j.req('PATCH', R + '/members/' + art, { tiebreaker: false })).status, 200);
  assert.deepEqual(await st1(), fechada);
  assert.equal((await j.req('PATCH', R + '/members/' + art, { tiebreaker: true })).status, 200);
  // Texto completo: o Artur lê tudo às cegas; a decisão dele vale na divergência e no talvez dos dois.
  const S2 = async (c) => Object.fromEntries((await c.req('GET', R + '/articles')).json.articles.map(x => [x.id, [x.status, !!x.queue]]));
  for (const [aid, dj, dd] of [[ids[0], 'I', 'E'], [ids[2], 'M', 'M']]) { await decide(j, aid, dj); await decide(d, aid, dd, dd === 'E' ? { codes: ['E1'] } : {}); }
  await decide(a, ids[0], 'E');
  assert.deepEqual(await S2(j), { [ids[0]]: ['aguardando_desempate', true], [ids[2]]: ['aguardando_desempate', true] }, 'exclusão do Artur sem motivo ainda não conta');
  assert.ok(Object.values(await S2(a)).every(([, q]) => !q), 'o desempate não sabe onde houve divergência');
  assert.deepEqual(kinds(await P(a)), [['mine', 2]]);
  assert.equal((await j.req('PATCH', R, { published: true })).status, 409, 'falta a leitura do desempate');
  await decide(a, ids[0], 'E', { codes: ['E1'] }); await decide(a, ids[2], 'I');
  assert.deepEqual(await S2(j), { [ids[0]]: ['excluido_desempate', true], [ids[2]]: ['incluido_desempate', true] });
  fl = (await j.req('GET', R + '/flow')).json;
  assert.deepEqual([fl.cur.full, fl.cur.unread, fl.cur.waitTb, fl.cur.doneTb, fl.cur.maybeAll, fl.cur.included], [true, 0, 0, 2, 0, 1]);
  assert.deepEqual(fl.cur.people.map(p => [p.name, p.done, p.total]), [['João', 2, 2], ['Daniel', 2, 2], ['Artur', 2, 2]]);
  assert.deepEqual(kinds(await P(j)), [['nopdf', 1], ['publish', 1]]);
  assert.equal((await j.req('PUT', R + '/stages/2/exclusions/' + ids[0], { code: 'E1' })).status, 409, 'motivos só depois de publicar');
  assert.equal((await j.req('PATCH', R, { published: true })).status, 200);
  // Motivos para o PRISMA: automático (o do desempate, que decidiu), trocável pelo admin.
  const EX = R + '/stages/2/exclusions';
  let ex = (await j.req('GET', EX)).json.exclusions;
  assert.deepEqual(ex.map(e => [e.id, e.auto, e.chosen, e.code]), [[ids[0], 'E1', null, 'E1']]);
  assert.equal((await d.req('GET', EX)).status, 403);
  assert.equal((await j.req('PUT', EX + '/' + ids[0], { code: 'I1' })).status, 400, 'só critério de exclusão');
  assert.equal((await j.req('PUT', EX + '/' + ids[2], { code: 'E1' })).status, 404, 'o artigo não foi excluído');
  assert.equal((await j.req('PUT', EX + '/' + ids[0], { code: 'E1' })).json.exclusion.chosen, 'E1');
  assert.match((await j.req('GET', R + '/log')).text, /motivo_exclusao/);
  // Um talvez/incluído deixado de fora fica sem motivo: bloqueia o início da síntese até o admin escolher.
  assert.equal((await j.req('PUT', R + '/stages/3/picks/' + ids[2], { pick: false })).status, 200);
  fl = (await j.req('GET', R + '/flow')).json;
  assert.deepEqual(fl.cur.reasons, { excluded: 2, missing: 1, chosen: 1 });
  assert.deepEqual(kinds(await P(j)), [['nopdf', 1], ['reason', 1]]);
  assert.equal((await j.req('POST', R + '/stages', {})).status, 400, 'nenhum artigo para a síntese');
  assert.equal((await j.req('PUT', R + '/stages/3/picks/' + ids[2], { pick: null })).status, 200);
  assert.equal((await j.req('PUT', R + '/stages/3/picks/' + ids[0], { pick: true })).status, 200);
  assert.equal((await j.req('PUT', R + '/stages/3/picks/' + ids[2], { pick: false })).status, 200);
  assert.equal((await j.req('POST', R + '/stages', {})).status, 409, 'excluído sem motivo');
  assert.equal((await j.req('PUT', EX + '/' + ids[2], { code: 'E1' })).status, 200);
  assert.match((await j.req('GET', R + '/export/decisoes.csv?stage=2')).text, /Motivo da exclusão \(PRISMA\)/);
  assert.deepEqual((await j.req('POST', R + '/stages', {})).json, { stage: 3, articles: 1 });
  assert.equal((await j.req('DELETE', R, { confirm: 'Pendências' })).status, 200);
});

test('ficha de leitura: campos por pessoa, trechos ligados a um campo e a mesma visibilidade das anotações', async () => {
  const j = await as('joao'), d = await as('daniel'), a = await as('artur');
  const rid = (await j.req('POST', '/api/reviews', { name: 'Ficha', criteria: [{ kind: 'I', short: 'Adultos', full: '' }] })).json.id, R = '/api/reviews/' + rid;
  assert.equal((await j.req('POST', R + '/import', { files: [{ name: 'f.bib', text: BIB_A }], skip: [] })).json.added, 3);
  assert.equal((await j.req('POST', R + '/members', { username: 'daniel', role: 'reviewer' })).status, 200);
  assert.equal((await j.req('POST', R + '/members', { username: 'artur', role: 'viewer' })).status, 200);
  const aid = (await j.req('GET', R + '/articles')).json.articles[0].id, A = '/api/articles/' + aid;
  const F = (c, body) => c.req('PUT', A + '/fields', body);
  let r = await F(d, { field: 'objetivo', text: '  Avaliar erros clínicos.\r\nEm TC.  ' });
  assert.equal(r.status, 200); assert.equal(r.json.changed, true);
  assert.deepEqual([r.json.field.field, r.json.field.text, r.json.field.user], ['objetivo', 'Avaliar erros clínicos.\nEm TC.', 'Daniel']);
  assert.equal((await F(d, { field: 'objetivo', text: 'Avaliar erros clínicos.\nEm TC.' })).json.changed, false, 'mesmo texto não grava de novo');
  assert.equal((await F(d, { field: 'outro', text: 'x' })).status, 400);
  assert.equal((await F(d, { field: 'dataset', text: 'x'.repeat(20001) })).status, 400);
  assert.equal((await F(a, { field: 'dataset', text: 'x' })).status, 403, 'visualizador não preenche');
  assert.equal((await F(j, { field: 'dataset', text: 'Do João' })).status, 200);
  // Trecho marcado no PDF ligado a um campo: o campo substitui o critério.
  r = await d.req('POST', A + '/annotations', { page: 2, quote: 'coorte retrospectiva', rects: [[0.1, 0.2, 0.3, 0.02]], field: 'metodologia', code: 'I1' });
  assert.equal(r.status, 200); assert.deepEqual([r.json.annotation.field, r.json.annotation.code], ['metodologia', '']);
  assert.equal((await d.req('POST', A + '/annotations', { page: 1, quote: 'x', field: 'nada' })).status, 400);
  const nid = r.json.annotation.id;
  assert.equal((await d.req('PUT', '/api/annotations/' + nid, { note: 'n', field: 'resultados' })).json.annotation.field, 'resultados');
  // Antes de publicar, cada revisor vê só a própria ficha; o admin vê todas.
  const G = async (c) => (await c.req('GET', A + '/annotations')).json;
  let g = await G(d);
  assert.deepEqual(g.fields.map(f => [f.user, f.field]), [['Daniel', 'objetivo']]);
  assert.deepEqual(g.annotations.map(n => n.field), ['resultados']);
  assert.ok(g.citekey);
  g = await G(j);
  assert.deepEqual(g.fields.map(f => [f.user, f.field]).sort(), [['Daniel', 'objetivo'], ['João', 'dataset']]);
  // Texto vazio apaga o campo; o log guarda o que havia.
  r = await F(d, { field: 'objetivo', text: '' });
  assert.deepEqual([r.json.changed, r.json.field], [true, null]);
  assert.deepEqual((await G(d)).fields, []);
  const fc = (await j.req('GET', R + '/log?action=ficha_campo')).json.rows;
  assert.deepEqual(fc.map(e => [e.actor, e.detail.campo, e.detail.para]), [['Daniel', 'objetivo', ''], ['João', 'dataset', 'Do João'], ['Daniel', 'objetivo', 'Avaliar erros clínicos.\nEm TC.']]);
  // Exportação das anotações indica o campo.
  assert.match((await j.req('GET', R + '/export/anotacoes.csv')).text, /Resultados/);
  assert.equal((await j.req('DELETE', R, { confirm: 'Ficha' })).status, 200, 'excluir revisão apaga também as fichas');
});

test('acessos: admin da revisão vê só as pessoas dela; admin master vê todas as contas', async () => {
  const d = await as('daniel'); const j = await as('joao'); const a = await as('artur');
  const rid = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.name === 'Revisão do Daniel').id;
  assert.equal((await new Client().req('POST', '/api/login', { username: 'artur', password: 'errada-123' })).status, 401);
  assert.equal((await new Client().req('POST', '/api/login', { username: 'fantasma', password: 'errada-123' })).status, 401);
  const tmp = await as('orientador'); assert.equal((await tmp.req('POST', '/api/logout')).status, 200);
  const r = await d.req('GET', '/api/access?review=' + rid);
  assert.equal(r.status, 200);
  const mem = (await d.req('GET', '/api/reviews/' + rid + '/members')).json.members.map(m => m.username).sort();
  assert.deepEqual(r.json.people.map(p => p.username).sort(), mem, 'só as pessoas da revisão');
  assert.ok(r.json.rows.every(x => mem.includes(x.username)), 'nada de quem está fora da revisão');
  assert.ok(!r.json.rows.some(x => x.username === 'fantasma'));
  assert.ok(r.json.rows.some(x => x.action === 'login_falhou' && x.username === 'artur'), 'senha errada de um membro aparece');
  assert.ok(r.json.rows.some(x => x.action === 'logout' && x.username === 'orientador'), 'saída aparece');
  assert.ok(r.json.rows.some(x => x.action === 'login' && x.ip && x.disp));
  assert.ok(r.json.people.find(p => p.username === 'artur').fails >= 1);
  const only = await d.req('GET', '/api/access?review=' + rid + '&user=artur&type=login_falhou');
  assert.ok(only.json.total >= 1 && only.json.rows.every(x => x.username === 'artur' && x.action === 'login_falhou'));
  assert.equal((await d.req('GET', '/api/access?review=' + rid + '&from=2999-01-01')).json.total, 0, 'filtro de data');
  assert.equal((await d.req('GET', '/api/access')).status, 403, 'todas as contas: só o admin master');
  assert.equal((await a.req('GET', '/api/access?review=' + R1.split('/').pop())).status, 403, 'revisor não vê acessos');
  const all = await j.req('GET', '/api/access?type=login_falhou');
  assert.equal(all.status, 200);
  assert.ok(all.json.rows.some(x => x.username === 'fantasma'), 'master vê até usuário inexistente');
  assert.ok(all.json.people.length >= 4);
  const csvr = await d.req('GET', '/api/access.csv?review=' + rid);
  assert.equal(csvr.status, 200); assert.match(csvr.text, /data_hora_utc,usuário,nome,evento/);
});

test('excluir revisão: só admin, exige o nome, apaga tudo e mantém o log', async () => {
  const d = await as('daniel'); const j = await as('joao'); const v = await as('orientador');
  const rev = (await d.req('GET', '/api/bootstrap')).json.reviews.find(x => x.name === 'Revisão do Daniel'), R = '/api/reviews/' + rev.id;
  assert.equal((await v.req('DELETE', R, { confirm: rev.name })).status, 403, 'visualizador não exclui');
  assert.equal((await d.req('DELETE', R, { confirm: 'outro nome' })).status, 400);
  const r = await d.req('DELETE', R, { confirm: rev.name });
  assert.equal(r.status, 200); assert.equal(r.json.artigos, 5);
  assert.equal((await d.req('GET', R)).status, 404);
  assert.ok(!(await j.req('GET', '/api/bootstrap')).json.reviews.some(x => x.id === rev.id));
  assert.deepEqual((await v.req('GET', '/api/bootstrap')).json.reviews, []);
  const log = (await j.req('GET', '/api/admin/export/log.csv')).text;
  assert.match(log, /revisao_excluida/);
  assert.equal((await j.req('GET', R1)).status, 200, 'as outras revisões seguem intactas');
});

test('senha: mínimo de 8 caracteres e troca obrigatória da senha gerada', async () => {
  const j = await as('joao');
  assert.equal((await j.req('POST', '/api/admin/users', { username: 'curta7', name: 'Sete', password: '1234567' })).status, 400);
  assert.equal((await j.req('POST', '/api/admin/users', { username: 'curta8', name: 'Oito', password: '12345678' })).status, 200);
  // primeiro acesso: só consegue ver quem é, trocar a senha ou sair
  const c = new Client(); const l = await c.req('POST', '/api/login', { username: 'curta8', password: '12345678' });
  assert.equal(l.json.user.mustChange, true);
  assert.deepEqual((await c.req('GET', '/api/bootstrap')).json.reviews, []);
  assert.equal((await c.req('POST', '/api/reviews', { name: 'Tentativa' })).status, 403);
  assert.equal((await c.req('POST', '/api/me/password', { current: '12345678', new: '1234567' })).status, 400);
  assert.equal((await c.req('POST', '/api/me/password', { current: '12345678', new: '12345678' })).status, 400, 'tem de ser diferente');
  assert.equal((await c.req('POST', '/api/me/password', { current: 'errada123', new: 'nova-senha-8' })).status, 403);
  assert.equal((await c.req('POST', '/api/me/password', { current: '12345678', new: 'nova-senha-8' })).status, 200);
  assert.equal((await c.req('GET', '/api/bootstrap')).status, 401, 'a sessão antiga é encerrada: entra de novo');
  const l2 = await c.req('POST', '/api/login', { username: 'curta8', password: 'nova-senha-8' });
  assert.equal(l2.json.user.mustChange, false);
  assert.equal((await c.req('POST', '/api/reviews', { name: 'Revisão da Oito' })).status, 200);
  // o admin master redefine a senha: volta a ser obrigatório trocar
  const id = (await j.req('GET', '/api/admin/users')).json.users.find(u => u.username === 'curta8').id;
  assert.equal((await j.req('PATCH', '/api/admin/users/' + id, { password: 'redefinida-1' })).status, 200);
  assert.equal((await c.req('POST', '/api/login', { username: 'curta8', password: 'redefinida-1' })).json.user.mustChange, true);
});

test('limite de tentativas de login', async () => {
  const c = new Client(); let last;
  for (let i = 0; i < 10; i++) last = await c.req('POST', '/api/login', { username: 'ninguem', password: 'x' });
  assert.equal(last.status, 429);
});
