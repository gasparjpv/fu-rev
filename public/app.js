'use strict';
/* Triagem colaborativa — interface (sem frameworks). Todo texto vindo do servidor entra via textContent. */
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
};

const DEC = { I: 'Incluir', E: 'Excluir', M: 'Talvez' };
const DEC_PAST = { I: 'Incluiu', E: 'Excluiu', M: 'Talvez' };
const STATUS = {
  incluido_consenso: 'Incluído (consenso)', excluido_consenso: 'Excluído (consenso)', duvida_consenso: 'Em dúvida (consenso)',
  incluido_desempate: 'Incluído (desempate)', excluido_desempate: 'Excluído (desempate)', talvez_desempate: 'Talvez (desempate)',
  aguardando_desempate: 'Aguardando desempate', aguardando_revisor: 'Aguardando outro revisor', pendente: 'Sem decisões',
};
const ACTION = {
  decisao: 'Decisão', comentario_criado: 'Comentário', comentario_editado: 'Comentário editado', comentario_removido: 'Comentário removido',
  importacao: 'Importação (Rayyan)', publicacao: 'Publicação', despublicacao: 'Despublicação', usuario_criado: 'Usuário criado',
  usuario_alterado: 'Usuário alterado', senha_redefinida: 'Senha redefinida', senha_alterada: 'Senha alterada', login: 'Login', login_falhou: 'Login falhou',
};
const PAGE = 30;

const S = {
  boot: null, user: null, articles: [], targetId: null, view: 'triagem', limit: PAGE,
  f: { q: '', mine: 'all', code: '', queue: false, status: '', reveal: false },
  log: { rows: [], total: 0, f: { user: '', action: '', q: '' } },
};

/* ---------- utilidades ---------- */
const fmt = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); } catch { return iso; } };
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
let toastT;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, err ? 5000 : 1800);
}
async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'review-funnel', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !path.endsWith('/login')) { S.user = null; renderLogin(); throw new Error(j.error || 'Sessão expirada.'); }
  if (!r.ok) throw new Error(j.error || 'Erro ' + r.status);
  return j;
}
function dialog(title, bodyNodes, buttons) {
  return new Promise((resolve) => {
    const d = $('#dlg');
    d.replaceChildren(el('h3', null, title), el('div', { class: 'body' }, bodyNodes),
      el('div', { class: 'acts' }, buttons.map(b => el('button', { class: 'btn ' + (b.cls || ''), type: 'button', onclick: () => { d.close(); resolve(b.value); } }, b.label))));
    d.onclose = () => resolve(undefined);
    d.showModal();
  });
}
const confirmDlg = (title, msg, okLabel = 'Confirmar') => dialog(title, msg, [{ label: 'Cancelar', value: false }, { label: okLabel, value: true, cls: 'pri' }]);
function randomPw() {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = new Uint32Array(14); crypto.getRandomValues(b);
  return [...b].map(x => a[x % a.length]).join('');
}
const activeUsers = () => S.boot.users.filter(u => u.active);
const userName = (id) => (S.boot.users.find(u => u.id === Number(id)) || {}).name || '?';
const showOthers = () => S.boot.seesAll && (S.boot.published || S.user.role !== 'admin' || S.f.reveal);
const acting = () => S.targetId && S.targetId !== S.user.id;
const codeInfo = (id) => S.boot.codes.find(c => c.id === id);

function logoEl() {
  const box = el('div', { class: 'logo' });
  const img = el('img', { src: 'https://www.unicamp.br/wp-content/themes/bx-unicamp-multisite/assets/img/logo-unicamp.svg', alt: 'Unicamp', referrerpolicy: 'no-referrer' });
  const fallback = () => box.replaceChildren(el('span', { class: 'wm' }, 'UNICAMP'));
  img.addEventListener('error', fallback);
  setTimeout(() => { if (img.isConnected && !(img.complete && img.naturalWidth > 0)) fallback(); }, 4000);
  box.append(img);
  return box;
}

/* ---------- login ---------- */
function renderLogin(msg) {
  const app = $('#app');
  const u = el('input', { type: 'text', id: 'lu', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
  const p = el('input', { type: 'password', id: 'lp', autocomplete: 'current-password', required: true });
  const err = el('div', { class: 'err', role: 'alert' }, msg || '');
  const form = el('form', { class: 'loginbox' },
    logoEl(), el('h1', null, 'Triagem de títulos e resumos'), el('p', { class: 's' }, 'Revisão sistemática · acesso restrito aos revisores'),
    el('label', { for: 'lu' }, 'Usuário'), u, el('label', { for: 'lp' }, 'Senha'), p,
    el('button', { class: 'btn pri', type: 'submit' }, 'Entrar'), err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    try { await api('/api/login', { method: 'POST', body: { username: u.value, password: p.value } }); await start(); }
    catch (x) { err.textContent = x.message; p.value = ''; p.focus(); }
  });
  app.replaceChildren(form); u.focus();
}

/* ---------- estrutura ---------- */
async function start() {
  S.boot = await api('/api/bootstrap');
  S.user = S.boot.user; S.targetId = S.user.id;
  S.f.queue = S.user.tiebreaker;
  S.f.reveal = false;
  await loadArticles();
  const h = location.hash.slice(1);
  S.view = ['triagem', 'resumo', 'log', 'admin'].includes(h) ? h : 'triagem';
  render();
}
async function loadArticles() {
  const r = await api('/api/articles' + (acting() ? '?as=' + S.targetId : ''));
  S.articles = r.articles; S.boot.published = r.published;
}
function tabs() {
  const t = [['triagem', 'Triagem']];
  if (S.boot.seesAll) t.push(['resumo', 'Resumo']);
  t.push(['log', 'Log']);
  if (S.user.role === 'admin') t.push(['admin', 'Administração']);
  return t;
}
function render() {
  if (S.view === 'resumo' && !S.boot.seesAll) S.view = 'triagem';
  if (S.view === 'admin' && S.user.role !== 'admin') S.view = 'triagem';
  const roleTxt = S.user.role === 'admin' ? 'Administrador' : (S.user.tiebreaker ? 'Revisor · desempate' : 'Revisor');
  const header = el('header', { class: 'top' }, el('div', { class: 'wrap' },
    el('div', { class: 'head' }, logoEl(),
      el('div', { class: 'ttl' }, el('h1', null, 'Triagem de títulos e resumos'), el('div', { class: 'sub' }, 'Revisão sistemática · erros clínicos em laudos de TC de AVC agudo gerados por VLMs')),
      el('div', { class: 'me' }, el('div', { class: 'who' }, S.user.name, el('small', null, roleTxt)),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: changePassword }, 'Senha'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: logout }, 'Sair'))),
    el('nav', { class: 'tabs', 'aria-label': 'Seções' }, tabs().map(([k, n]) => el('button', { type: 'button', 'aria-current': S.view === k ? 'page' : null, onclick: () => go(k) }, n)))));
  let msg, cls = 'banner';
  if (acting()) { msg = [el('b', null, 'Atuando em nome de ' + userName(S.targetId) + '.'), ' As alterações ficam no log com o seu nome e o dele.']; cls += ' act'; }
  else if (S.boot.published) msg = [el('b', null, 'Resultados publicados:'), ' todos veem as decisões e comentários dos demais.'];
  else if (S.user.role === 'admin') msg = [el('b', null, 'Resultados não publicados:'), ' os revisores veem apenas o que eles mesmos escolheram. Você enxerga tudo.'];
  else msg = [el('b', null, 'Resultados ainda não publicados:'), ' você vê apenas as suas próprias decisões e comentários.'];
  const banner = el('div', { class: cls }, el('div', { class: 'wrap' }, msg));
  const main = el('main', { class: 'wrap', id: 'main' });
  $('#app').replaceChildren(header, banner, main);
  ({ triagem: viewTriage, resumo: viewResumo, log: viewLog, admin: viewAdmin })[S.view](main);
}
function go(v) { S.view = v; history.replaceState(null, '', '#' + v); render(); window.scrollTo(0, 0); }
async function logout() { try { await api('/api/logout', { method: 'POST', body: {} }); } catch { /* */ } S.user = null; renderLogin(); }
async function changePassword() {
  const cur = el('input', { type: 'password', autocomplete: 'current-password' });
  const nw = el('input', { type: 'password', autocomplete: 'new-password' });
  const r = await dialog('Alterar senha', [el('div', null, 'Senha atual', cur), el('div', null, 'Nova senha (mínimo 10 caracteres)', nw)],
    [{ label: 'Cancelar', value: false }, { label: 'Salvar', value: true, cls: 'pri' }]);
  if (!r) return;
  try { await api('/api/me/password', { method: 'POST', body: { current: cur.value, new: nw.value } }); toast('Senha alterada.'); } catch (e) { toast(e.message, true); }
}

/* ---------- triagem ---------- */
function matches(a) {
  const f = S.f, m = a.mine;
  if (f.mine === 'none' && m) return false;
  if (['I', 'E', 'M'].includes(f.mine) && (!m || m.dec !== f.mine)) return false;
  if (f.code && !(m && m.codes.includes(f.code))) return false;
  if (f.queue && !a.queue) return false;
  if (showOthers() && f.status && a.status !== f.status) return false;
  if (f.q) {
    const hay = (a.title + ' ' + a.art + ' ' + a.journal + ' ' + a.doi + ' ' + a.comments.map(c => c.text).join(' ')).toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every(t => hay.includes(t))) return false;
  }
  return true;
}

function seg(options, get, set) {
  const box = el('div', { class: 'seg', role: 'group' });
  const draw = () => box.replaceChildren(...options.map(([v, n]) => el('button', { type: 'button', 'aria-pressed': String(get() === v), onclick: () => { set(v); draw(); } }, n)));
  draw(); return box;
}

function viewTriage(main) {
  const f = S.f;
  const hasQueue = S.articles.some(a => a.queue);
  const leg = el('details', { class: 'leg' }, el('summary', null, 'Critérios de inclusão e exclusão (legenda dos códigos)'),
    el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Código', 'Rótulo', 'Critério completo'].map(h => el('th', null, h)))),
      el('tbody', null, S.boot.codes.map(c => el('tr', null, el('td', { class: 'nw' }, el('b', null, c.id)), el('td', null, c.short), el('td', null, c.full)))))));
  const list = el('div', { id: 'list' });
  const count = el('div', { class: 'count' });
  const prog = el('div', { class: 'prog' });
  const redraw = () => { S.limit = PAGE; renderList(list, count); };
  const q = el('input', { type: 'search', placeholder: 'título, comentário, código ART…', value: f.q, 'aria-label': 'Buscar' });
  let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { f.q = q.value.trim(); redraw(); }, 200); });
  const codeSel = el('select', { 'aria-label': 'Código de motivo' }, el('option', { value: '' }, 'Todos'), S.boot.codes.map(c => el('option', { value: c.id, title: c.full }, c.id + ' · ' + c.short)));
  codeSel.value = f.code; codeSel.addEventListener('change', () => { f.code = codeSel.value; redraw(); });
  const filters = el('div', { class: 'filters' },
    el('div', { class: 'f' }, el('label', null, 'Busca'), q),
    el('div', { class: 'f' }, el('label', null, acting() ? 'Decisão de ' + userName(S.targetId) : 'Minha decisão'),
      seg([['all', 'Todas'], ['none', 'Sem decisão'], ['I', 'Incluir'], ['E', 'Excluir'], ['M', 'Talvez']], () => f.mine, v => { f.mine = v; redraw(); })),
    el('div', { class: 'f' }, el('label', null, 'Código de motivo'), codeSel));
  if (hasQueue) {
    const cb = el('input', { type: 'checkbox', id: 'cq' }); cb.checked = f.queue;
    cb.addEventListener('change', () => { f.queue = cb.checked; redraw(); });
    filters.append(el('label', { class: 'chk', for: 'cq' }, cb, 'Só fila de desempate'));
  }
  if (S.user.role === 'admin') {
    const as = el('select', { 'aria-label': 'Atuar em nome de' }, activeUsers().map(u => el('option', { value: u.id }, u.id === S.user.id ? u.name + ' (eu)' : u.name)));
    as.value = String(S.targetId);
    as.addEventListener('change', async () => { S.targetId = Number(as.value); try { await loadArticles(); render(); } catch (e) { toast(e.message, true); } });
    filters.append(el('div', { class: 'f' }, el('label', null, 'Atuar em nome de'), as));
    if (!S.boot.published) {
      const rv = el('input', { type: 'checkbox', id: 'rv' }); rv.checked = f.reveal;
      rv.addEventListener('change', () => { f.reveal = rv.checked; render(); });
      filters.append(el('label', { class: 'chk', for: 'rv' }, rv, 'Mostrar decisões dos outros'));
    }
  }
  if (showOthers()) {
    const st = el('select', { 'aria-label': 'Situação final' }, el('option', { value: '' }, 'Todas'), Object.entries(STATUS).map(([k, n]) => el('option', { value: k }, n)));
    st.value = f.status; st.addEventListener('change', () => { f.status = st.value; redraw(); });
    filters.append(el('div', { class: 'f' }, el('label', null, 'Situação final'), st));
  }
  filters.append(el('button', { class: 'link', type: 'button', onclick: () => { Object.assign(f, { q: '', mine: 'all', code: '', queue: S.user.tiebreaker, status: '' }); render(); } }, 'Limpar filtros'));
  main.append(filters, leg, prog, count, list);
  updateProgress(prog);
  main._prog = prog; S._prog = prog; S._count = count; S._list = list;
  renderList(list, count);
}

function updateProgress(p = S._prog) {
  if (!p) return;
  const n = S.articles.length, d = S.articles.filter(a => a.mine).length;
  const bar = el('div', { class: 'track' }, el('i'));
  bar.firstChild.style.width = (n ? d / n * 100 : 0) + '%';
  p.replaceChildren(el('span', null, (acting() ? userName(S.targetId) + ' decidiu ' : 'Você decidiu ') + d + ' de ' + n + ' artigos'), bar);
}

function renderList(list, count) {
  const rows = S.articles.filter(matches);
  count.textContent = rows.length + ' de ' + S.articles.length + ' artigos';
  list.replaceChildren();
  if (!rows.length) { list.append(el('p', { class: 'count' }, 'Nenhum artigo com esses filtros.')); return; }
  rows.slice(0, S.limit).forEach(a => list.append(buildCard(a)));
  if (rows.length > S.limit) list.append(el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', onclick: () => { S.limit += PAGE; renderList(list, count); } }, 'Mostrar mais ' + Math.min(PAGE, rows.length - S.limit))));
}

function buildCard(a) { const c = el('article', { class: 'card', id: 'a' + a.id }); fillCard(c, a); return c; }
function refreshCard(a) { const c = document.getElementById('a' + a.id); if (c) fillCard(c, a); }

function fillCard(card, a) {
  const draft = a._draft || '';
  card.className = 'card ' + (a.mine ? a.mine.dec : '');
  const url = safeUrl(a.url), sch = safeUrl(a.scholar);
  const head = el('h3', null, a.title, a.queue ? el('span', { class: 'tag q' }, 'desempate') : null);
  const meta = el('div', { class: 'meta' }, [a.journal, a.year, a.source].filter(Boolean).join(' · ') + ' · ' + a.art, ' · ',
    url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir artigo ↗') : null, url ? ' · ' : null,
    sch ? el('a', { class: 'g', href: sch, target: '_blank', rel: 'noopener noreferrer' }, 'buscar título') : null);
  const m = a.mine;
  const decbar = el('div', { class: 'decbar', role: 'group', 'aria-label': 'Decisão' },
    ['I', 'E', 'M'].map(d => el('button', { type: 'button', class: d, 'aria-pressed': String(!!m && m.dec === d), onclick: () => chooseDec(a, d) }, DEC[d])),
    el('button', { type: 'button', class: 'U', title: 'Remove a decisão (volta a indefinido)', onclick: () => chooseDec(a, null) }, 'Limpar'));
  const chips = (kind, label) => el('div', { class: 'codes' }, el('span', { class: 'grp' }, label),
    S.boot.codes.filter(c => c.kind === kind).map(c => el('button', { type: 'button', class: 'chip ' + kind, title: c.id + ' · ' + c.full, 'aria-pressed': String(!!m && m.codes.includes(c.id)), onclick: () => toggleCode(a, c.id) }, c.id + ' ' + c.short)));
  const parts = [head, meta, decbar];
  if (!m) parts.push(el('div', { class: 'meta' }, 'Escolha uma decisão para marcar os motivos.'));
  else if (m.dec === 'M') parts.push(chips('I', 'Inclusão'), chips('E', 'Exclusão'));
  else {
    const main = m.dec, other = main === 'I' ? 'E' : 'I';
    parts.push(chips(main, main === 'I' ? 'Inclusão' : 'Exclusão'));
    const hasOther = m.codes.some(c => c[0] === other);
    parts.push(el('details', { class: 'leg', open: hasOther }, el('summary', null, 'Códigos de ' + (other === 'I' ? 'inclusão' : 'exclusão')), chips(other, other === 'I' ? 'Inclusão' : 'Exclusão')));
  }
  if (showOthers() && a.others !== undefined) {
    const oth = el('div', { class: 'others' }, activeUsers().filter(u => u.id !== S.targetId).map(u => {
      const o = a.others[u.id];
      return el('div', { class: 'oth' }, el('div', { class: 'who' }, u.name), o ? [el('span', { class: 'dec ' + o.dec }, DEC_PAST[o.dec]), o.codes.length ? el('div', { class: 'meta' }, o.codes.join(', ')) : null] : el('span', { class: 'meta' }, '—'));
    }));
    parts.push(oth, el('div', { class: 'final' }, 'Situação: ', el('b', null, STATUS[a.status] || a.status)));
  }
  parts.push(...a.comments.map(c => commentEl(a, c)));
  const ta = el('textarea', { class: 'nc', placeholder: acting() ? 'Comentário em nome de ' + userName(S.targetId) + '…' : 'Escreva um comentário…', maxlength: '4000', 'aria-label': 'Novo comentário' });
  ta.value = draft; ta.addEventListener('input', () => { a._draft = ta.value; });
  const send = async () => {
    const text = ta.value.trim(); if (!text) return;
    btn.disabled = true;
    try {
      const r = await api(`/api/articles/${a.id}/comments`, { method: 'POST', body: { text, as: acting() ? S.targetId : undefined } });
      a.comments.push(r.comment); a._draft = ''; refreshCard(a); toast('Comentário salvo.');
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') send(); });
  const btn = el('button', { class: 'btn sm', type: 'button', onclick: send }, 'Comentar');
  parts.push(el('div', { class: 'addc' }, ta, btn));
  card.replaceChildren(...parts);
}

function commentEl(a, c) {
  const mine = c.user_id === S.user.id || S.user.role === 'admin';
  const txt = el('div', { class: 'txt' }, c.text);
  const box = el('div', { class: 'cm' }, el('div', { class: 'who' }, c.user + ' · ' + fmt(c.created_at) + (c.edited_at ? ' · editado' : ''),
    mine ? el('span', { class: 'act' },
      el('button', { type: 'button', onclick: () => editComment(a, c, box, txt) }, 'editar'),
      el('button', { type: 'button', onclick: () => delComment(a, c) }, 'remover')) : null), txt);
  return box;
}
function editComment(a, c, box, txt) {
  const ta = el('textarea', { maxlength: '4000' }); ta.value = c.text;
  const save = el('button', { class: 'btn pri sm', type: 'button', onclick: async () => {
    try { const r = await api('/api/comments/' + c.id, { method: 'PUT', body: { text: ta.value } }); c.text = ta.value.trim(); if (r.changed) c.edited_at = r.edited_at; refreshCard(a); toast('Comentário atualizado.'); }
    catch (e) { toast(e.message, true); } } }, 'Salvar');
  const cancel = el('button', { class: 'btn sm', type: 'button', onclick: () => refreshCard(a) }, 'Cancelar');
  txt.replaceWith(el('div', { class: 'addc' }, ta, el('div', { class: 'row' }, save, cancel))); ta.focus();
}
async function delComment(a, c) {
  if (!(await confirmDlg('Remover comentário', 'O comentário será apagado, mas o texto fica guardado no log.', 'Remover'))) return;
  try { await api('/api/comments/' + c.id, { method: 'DELETE' }); a.comments = a.comments.filter(x => x.id !== c.id); refreshCard(a); toast('Comentário removido.'); }
  catch (e) { toast(e.message, true); }
}

function chooseDec(a, dec) {
  const prev = a.mine; if ((prev ? prev.dec : null) === dec) return;
  let codes = prev ? [...prev.codes] : [];
  if (dec === 'I') codes = codes.filter(c => c[0] === 'I');
  if (dec === 'E') codes = codes.filter(c => c[0] === 'E');
  if (dec === null) codes = [];
  saveDecision(a, dec, codes);
}
function toggleCode(a, id) {
  if (!a.mine) return;
  const s = new Set(a.mine.codes); s.has(id) ? s.delete(id) : s.add(id);
  saveDecision(a, a.mine.dec, [...s]);
}
function saveDecision(a, dec, codes) {
  const prev = a.mine;
  a.mine = dec ? { dec, codes } : null;
  refreshCard(a); updateProgress();
  a._q = (a._q || Promise.resolve()).then(async () => {
    try {
      const body = { dec: a.mine ? a.mine.dec : null, codes: a.mine ? a.mine.codes : [], as: acting() ? S.targetId : undefined };
      const r = await api(`/api/articles/${a.id}/decision`, { method: 'PUT', body });
      if (r.changed) toast('Salvo e registrado no log.');
    } catch (e) { a.mine = prev; refreshCard(a); updateProgress(); toast(e.message, true); }
  });
}

/* ---------- resumo ---------- */
function viewResumo(main) {
  const users = activeUsers();
  const dec = (a) => { const m = { ...(a.others || {}) }; Object.keys(m).forEach(k => { m[k] = m[k].dec; }); if (a.mine) m[S.targetId] = a.mine.dec; return m; };
  const n = S.articles.length;
  const cnt = {}; S.articles.forEach(a => { cnt[a.status] = (cnt[a.status] || 0) + 1; });
  const sum = (...k) => k.reduce((s, x) => s + (cnt[x] || 0), 0);
  const kp = [[n, 'artigos'], [sum('incluido_consenso', 'incluido_desempate'), 'incluídos'], [sum('excluido_consenso', 'excluido_desempate'), 'excluídos'],
    [sum('talvez_desempate', 'duvida_consenso'), 'em dúvida'], [sum('aguardando_desempate', 'aguardando_revisor', 'pendente'), 'pendentes']];
  const bars = el('div');
  users.forEach(u => {
    const c = { I: 0, E: 0, M: 0 }; S.articles.forEach(a => { const d = dec(a)[u.id]; if (d) c[d]++; });
    const U = n - c.I - c.E - c.M;
    const stack = el('div', { class: 'stack' });
    [['I', c.I, 'Incluiu'], ['E', c.E, 'Excluiu'], ['M', c.M, 'Talvez'], ['U', U, 'Sem decisão']].forEach(([k, v, nm]) => {
      if (!v) return; const i = el('i', { class: k, title: u.name + ' · ' + nm + ': ' + v }, el('span', null, v)); i.style.flex = v; stack.append(i);
    });
    bars.append(el('div', { class: 'brow' }, el('span', null, u.name), stack));
  });
  const rows = Object.entries(STATUS).filter(([k]) => cnt[k]).map(([k, nm]) => el('tr', null, el('td', null, nm), el('td', { class: 'nw' }, cnt[k])));
  main.append(
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Situação final'),
      el('div', { class: 'kpis' }, kp.map(([v, t]) => el('div', { class: 'kpi' }, el('b', null, v), el('span', null, t)))),
      el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, el('th', null, 'Situação'), el('th', null, 'Artigos'))), el('tbody', null, rows)))),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Decisões por revisor'), bars,
      el('div', { class: 'legend' }, [['I', 'Incluiu'], ['E', 'Excluiu'], ['M', 'Talvez'], ['U', 'Sem decisão']].map(([k, t]) => el('span', null, el('s', { class: k }), t)))));
}

/* ---------- log ---------- */
function describe(r) {
  const d = r.detail || {}; const lab = (x) => (x ? DEC[x] : 'indefinido'); const cs = (x) => (x && x.length ? x.join(', ') : '—');
  switch (r.action) {
    case 'decisao': {
      const t = [lab(d.de) + ' → ' + lab(d.para)];
      if (JSON.stringify(d.codigos_de) !== JSON.stringify(d.codigos_para)) t.push('códigos: ' + cs(d.codigos_de) + ' → ' + cs(d.codigos_para));
      return t.join(' · ');
    }
    case 'importacao':
      if (d.campo === 'carga') return 'Carga inicial: ' + d.artigos + ' artigos (' + d.origem + ')';
      if (d.campo === 'comentario') return 'Comentário importado: ' + d.texto;
      return 'Importado: ' + lab(d.para) + (d.codigos && d.codigos.length ? ' · códigos: ' + d.codigos.join(', ') : '');
    case 'comentario_criado': case 'comentario_removido': return d.texto;
    case 'comentario_editado': return d.de + ' → ' + d.para;
    case 'login': return 'IP ' + d.ip;
    case 'login_falhou': return 'Usuário "' + d.usuario + '" · IP ' + d.ip;
    case 'usuario_criado': return d.usuario + ' (' + d.nome + ') · ' + d.papel + (d.desempate ? ' · desempate' : '');
    case 'usuario_alterado': return d.usuario + ': ' + Object.entries(d.mudancas || {}).map(([k, v]) => k + ' ' + v.de + ' → ' + v.para).join('; ');
    case 'senha_redefinida': return 'Usuário ' + d.usuario;
    case 'publicacao': return 'Decisões e comentários liberados para todos os revisores';
    case 'despublicacao': return 'Cada revisor volta a ver apenas o que escolheu';
    default: return '';
  }
}
async function loadLog(reset) {
  const L = S.log, p = new URLSearchParams({ limit: '100', offset: reset ? '0' : String(L.rows.length) });
  for (const [k, v] of Object.entries(L.f)) if (v) p.set(k, v);
  const r = await api('/api/log?' + p);
  L.rows = reset ? r.rows : L.rows.concat(r.rows); L.total = r.total;
}
function viewLog(main) {
  const L = S.log;
  const tbody = el('tbody'); const count = el('div', { class: 'count' }); const more = el('div', { class: 'row' });
  const draw = () => {
    count.textContent = L.rows.length + ' de ' + L.total + ' registros';
    tbody.replaceChildren(...L.rows.map(r => el('tr', null,
      el('td', { class: 'nw' }, fmt(r.ts)),
      el('td', null, r.actor || 'Sistema', r.behalf ? el('div', { class: 'meta' }, 'em nome de ' + r.behalf) : null),
      el('td', null, ACTION[r.action] || r.action),
      el('td', null, r.art ? el('a', { href: '#triagem', onclick: (e) => { e.preventDefault(); S.f.q = r.art; S.f.mine = 'all'; S.f.code = ''; S.f.queue = false; S.f.status = ''; go('triagem'); } }, r.art) : '—',
        r.title ? el('div', { class: 'meta' }, r.title.length > 90 ? r.title.slice(0, 90) + '…' : r.title) : null),
      el('td', null, describe(r)))));
    more.replaceChildren(L.rows.length < L.total ? el('button', { class: 'btn', type: 'button', onclick: async () => { try { await loadLog(false); draw(); } catch (e) { toast(e.message, true); } } }, 'Carregar mais') : null);
  };
  const reload = async () => { try { await loadLog(true); draw(); } catch (e) { toast(e.message, true); } };
  const us = el('select', { 'aria-label': 'Usuário' }, el('option', { value: '' }, 'Todos'), S.boot.users.map(u => el('option', { value: u.id }, u.name)));
  us.value = L.f.user; us.addEventListener('change', () => { L.f.user = us.value; reload(); });
  const acts = S.user.role === 'admin' ? Object.keys(ACTION) : ['decisao', 'comentario_criado', 'comentario_editado', 'comentario_removido', 'importacao'];
  const as = el('select', { 'aria-label': 'Ação' }, el('option', { value: '' }, 'Todas'), acts.map(k => el('option', { value: k }, ACTION[k])));
  as.value = L.f.action; as.addEventListener('change', () => { L.f.action = as.value; reload(); });
  const q = el('input', { type: 'search', placeholder: 'artigo, código ART, texto…', value: L.f.q, 'aria-label': 'Buscar no log' });
  let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { L.f.q = q.value.trim(); reload(); }, 250); });
  main.append(
    el('div', { class: 'filters' }, el('div', { class: 'f' }, el('label', null, 'Busca'), q), el('div', { class: 'f' }, el('label', null, 'Usuário'), us), el('div', { class: 'f' }, el('label', null, 'Ação'), as)),
    el('p', { class: 'meta' }, S.user.role === 'admin' ? 'Você vê todos os registros, inclusive acessos.' : (S.boot.published ? 'Registros de decisões e comentários de todos os revisores.' : 'Aqui aparecem só as suas alterações e as importações em seu nome.')),
    count, el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Data/hora', 'Quem', 'Ação', 'Artigo', 'Detalhe'].map(h => el('th', null, h)))), tbody)), more);
  reload();
}

/* ---------- administração ---------- */
async function viewAdmin(main) {
  let data;
  try { data = await api('/api/admin/users'); } catch (e) { main.append(el('p', null, e.message)); return; }
  const pub = el('div', { class: 'panel' });
  const drawPub = () => {
    pub.replaceChildren(el('h2', { class: 'sec' }, 'Publicação dos resultados'),
      el('p', null, 'Situação: ', el('span', { class: 'stat ' + (S.boot.published ? 'on' : 'off') }, S.boot.published ? 'Publicado' : 'Não publicado')),
      el('p', { class: 'meta' }, S.boot.published ? 'Todos os revisores veem decisões, códigos, comentários e a situação final de cada artigo.' : 'Cada revisor vê somente as próprias decisões, comentários e log. Você enxerga tudo.'),
      el('button', { class: 'btn ' + (S.boot.published ? '' : 'pri'), type: 'button', onclick: async () => {
        const next = !S.boot.published;
        if (!(await confirmDlg(next ? 'Publicar resultados' : 'Desfazer publicação',
          next ? 'A partir de agora todos os revisores poderão ver as decisões e comentários uns dos outros. Confirmar?' : 'Os revisores voltarão a ver apenas o que escolheram. Confirmar?', next ? 'Publicar' : 'Despublicar'))) return;
        try { const r = await api('/api/admin/publish', { method: 'POST', body: { published: next } }); S.boot.published = r.published; S.boot.seesAll = true; await loadArticles(); render(); toast(next ? 'Resultados publicados.' : 'Publicação desfeita.'); }
        catch (e) { toast(e.message, true); }
      } }, S.boot.published ? 'Desfazer publicação' : 'Publicar para todos'));
  };
  drawPub();

  const patch = async (id, body, ok) => {
    try { await api('/api/admin/users/' + id, { method: 'PATCH', body }); toast(ok || 'Usuário atualizado.'); S.boot = { ...S.boot, ...(await api('/api/bootstrap')) }; S.user = S.boot.user; }
    catch (e) { toast(e.message, true); render(); }
  };
  const rows = data.users.map(u => {
    const nm = el('input', { type: 'text', value: u.name, 'aria-label': 'Nome', maxlength: '80' });
    nm.addEventListener('change', () => patch(u.id, { name: nm.value }));
    const role = el('select', { 'aria-label': 'Papel' }, el('option', { value: 'reviewer' }, 'Revisor'), el('option', { value: 'admin' }, 'Administrador')); role.value = u.role;
    role.addEventListener('change', () => patch(u.id, { role: role.value }));
    const tb = el('input', { type: 'checkbox', 'aria-label': 'Desempate' }); tb.checked = u.tiebreaker; tb.addEventListener('change', () => patch(u.id, { tiebreaker: tb.checked }));
    const ac = el('input', { type: 'checkbox', 'aria-label': 'Ativo' }); ac.checked = u.active; ac.addEventListener('change', () => patch(u.id, { active: ac.checked }));
    const rs = el('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const pw = el('input', { type: 'text', value: randomPw(), autocomplete: 'off' });
      const ok = await dialog('Redefinir senha de ' + u.name, ['Nova senha (anote e envie ao usuário; ele pode trocá-la depois):', pw], [{ label: 'Cancelar', value: false }, { label: 'Redefinir', value: true, cls: 'pri' }]);
      if (ok) patch(u.id, { password: pw.value }, 'Senha redefinida. As sessões desse usuário foram encerradas.');
    } }, 'Redefinir senha');
    return el('tr', null, el('td', null, nm, el('div', { class: 'meta' }, u.username)), el('td', null, role), el('td', null, tb), el('td', null, ac),
      el('td', { class: 'nw' }, u.decisions + ' / ' + data.total), el('td', null, u.comments), el('td', null, rs));
  });
  const nu = { username: el('input', { type: 'text', autocapitalize: 'none', maxlength: '32' }), name: el('input', { type: 'text', maxlength: '80' }), password: el('input', { type: 'text', value: randomPw(), autocomplete: 'off' }),
    role: el('select', null, el('option', { value: 'reviewer' }, 'Revisor'), el('option', { value: 'admin' }, 'Administrador')), tb: el('input', { type: 'checkbox' }) };
  const create = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
    try {
      await api('/api/admin/users', { method: 'POST', body: { username: nu.username.value, name: nu.name.value, password: nu.password.value, role: nu.role.value, tiebreaker: nu.tb.checked } });
      await dialog('Usuário criado', ['Usuário: ' + nu.username.value, el('br'), 'Senha inicial: ' + nu.password.value, el('br'), 'Anote agora e envie ao usuário.'], [{ label: 'Ok', value: true, cls: 'pri' }]);
      S.boot = { ...S.boot, ...(await api('/api/bootstrap')) }; S.user = S.boot.user; render();
    } catch (e) { toast(e.message, true); }
  } }, 'Criar usuário');
  main.append(pub,
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Usuários'),
      el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Nome / usuário', 'Papel', 'Desempate', 'Ativo', 'Decisões', 'Comentários', ''].map(h => el('th', null, h)))), el('tbody', null, rows))),
      el('p', { class: 'meta' }, 'Revisores marcados como "Desempate" decidem só os conflitos entre os demais e veem a fila de desempate. Desativar um usuário encerra as sessões dele; o histórico permanece.')),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Novo usuário'),
      el('div', { class: 'formgrid' },
        el('div', null, el('label', null, 'Usuário (login)'), nu.username), el('div', null, el('label', null, 'Nome'), nu.name), el('div', null, el('label', null, 'Senha inicial'), nu.password),
        el('div', null, el('label', null, 'Papel'), nu.role), el('label', { class: 'chk' }, nu.tb, 'Revisor de desempate'), create)),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Exportação'),
      el('div', { class: 'row' }, el('a', { class: 'btn', href: '/api/admin/export/decisoes.csv', download: '' }, 'Baixar decisões (CSV)'), el('a', { class: 'btn', href: '/api/admin/export/log.csv', download: '' }, 'Baixar log completo (CSV)')),
      el('p', { class: 'meta' }, 'O CSV de decisões traz uma linha por artigo, com decisão e códigos de cada revisor e a situação final, pronto para voltar ao Rayyan ou ao Excel.')));
}

/* ---------- início ---------- */
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (S.user && ['triagem', 'resumo', 'log', 'admin'].includes(h) && h !== S.view) { S.view = h; render(); } });
(async () => {
  try { await start(); } catch { renderLogin(); }
})();
