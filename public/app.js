'use strict';
/* Triagem colaborativa — interface (sem frameworks). Todo texto vindo do servidor entra via textContent.
   Rotas: #/ (revisões) · #/nova · #/usuarios (admin master) · #/r/<id>/<triagem|resumo|log|artigos|config> */
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, TR_ATTR.has(k) && typeof v === 'string' ? t(v) : v);
  }
  for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(typeof c === 'string' ? t(c) : String(c))); }
  return e;
};

// Textos e atributos traduzidos automaticamente por el() (ver i18n.js).
const TR_ATTR = new Set(['placeholder', 'aria-label', 'title', 'alt']);
const DEC = { I: 'Incluir', E: 'Excluir', M: 'Talvez' };
const KEY = { I: 'I', E: 'E', M: 'T' };
const DEC_PAST = { I: 'Incluiu', E: 'Excluiu', M: 'Talvez' };
const ROLE = { admin: 'Administrador', reviewer: 'Revisor', viewer: 'Visualizador' };
const STATUS = {
  incluido_consenso: 'Incluído (consenso)', excluido_consenso: 'Excluído (consenso)', duvida_consenso: 'Em dúvida (consenso)',
  incluido_desempate: 'Incluído (desempate)', excluido_desempate: 'Excluído (desempate)', talvez_desempate: 'Talvez (desempate)',
  aguardando_desempate: 'Aguardando desempate', aguardando_revisor: 'Aguardando outro revisor', pendente: 'Sem decisões',
};
const ACTION = {
  decisao: 'Decisão', comentario_criado: 'Comentário', comentario_editado: 'Comentário editado', comentario_removido: 'Comentário removido',
  importacao: 'Importação (Rayyan)', importacao_bib: 'Importação BibTeX', duplicado_marcado: 'Marcado como duplicado', duplicado_desfeito: 'Duplicado restaurado',
  nao_duplicado: 'Não são duplicados', publicacao: 'Publicação', despublicacao: 'Despublicação', revisao_criada: 'Revisão criada', revisao_alterada: 'Revisão alterada',
  criterios_alterados: 'Critérios alterados', membro_adicionado: 'Pessoa adicionada', membro_alterado: 'Papel alterado', membro_removido: 'Pessoa removida', usuario_criado: 'Conta criada', revisao_excluida: 'Revisão excluída', resumos_buscados: 'Resumos buscados pelo DOI', resumo_buscado: 'Resumo de um artigo buscado pelo DOI', chaves_api: 'Chaves de API alteradas',
  usuario_alterado: 'Conta alterada', senha_redefinida: 'Senha redefinida',
};
// Eventos de acesso (aba Acessos do log e página Contas).
const ACCESS = { login: 'Entrou com a senha', acesso: 'Voltou ao sistema', logout: 'Saiu', login_falhou: 'Senha incorreta', senha_alterada: 'Criou ou trocou a senha', senha_redefinida: 'Senha redefinida' };
const PUBLIC_ACTIONS = ['decisao', 'comentario_criado', 'comentario_editado', 'comentario_removido', 'importacao'];
const PAGE = 30;
const FILTERS = () => ({ q: '', mine: 'all', code: '', queue: false, status: '', reveal: false });

const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
const S = {
  mode: store.get('triagem.modo') === 'leitura' ? 'leitura' : 'lista', cur: null, curIdx: 0,
  user: null, reviews: [], rid: null, rb: null, articles: [], targetId: null, view: 'home', limit: PAGE,
  // "Ver como": id do membro cuja visão o admin está vendo (só leitura); va guarda o que é do próprio admin.
  viewAs: null, va: null,
  f: FILTERS(), log: { rows: [], total: 0, f: { user: '', action: '', q: '' } },
};

/* ---------- utilidades ---------- */
const fmt = (iso) => { try { return new Date(iso).toLocaleString(LANG, { dateStyle: 'short', timeStyle: 'short' }); } catch { return iso; } };
const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString(LANG); } catch { return iso; } };
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
const plural = (n, one, many) => n + ' ' + t(n === 1 ? one : many);
// Estimativa de tempo da busca de resumos (mesma conta do servidor: o Crossref aceita até 4 consultas/s).
const absEta = (n) => n ? Math.ceil(15 + n * 0.35) : 0;
const dur = (sec) => sec < 60 ? t('menos de 1 minuto') : t('até {x}', { x: plural(Math.ceil(sec / 60), 'minuto', 'minutos') });
const hhmm = (d) => d.toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' });
let toastT;
function toast(msg, err, ms) {
  const b = $('#toast'); b.textContent = t(msg); b.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => { b.className = ''; }, ms || (err ? 5000 : 1800));
}
async function api(path, { method = 'GET', body } = {}) {
  const va = S.viewAs && S.rid && (path === R() || path.startsWith(R() + '/') || path.startsWith(R() + '?')) ? { 'X-View-As': String(S.viewAs) } : {};
  const r = await fetch(path, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'review-funnel', ...va, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !path.endsWith('/login')) { S.user = null; renderLogin(); throw new Error(t(j.error || 'Sessão expirada.')); }
  if (!r.ok) { const e = new Error(j.error ? t(j.error) : t('Erro {s}', { s: r.status })); e.status = r.status; throw e; }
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
// replaceChildren sem nulos nem listas aninhadas.
const put = (node, ...kids) => node.replaceChildren(...kids.flat(Infinity).filter(x => x != null && x !== false));
// Campo de senha com botão para mostrar ou ocultar o que foi digitado.
function pwInput(attrs) {
  const input = el('input', { type: 'password', spellcheck: 'false', autocapitalize: 'none', ...attrs });
  const eye = el('button', { type: 'button', class: 'pweye' });
  const draw = () => {
    const shown = input.type === 'text', label = shown ? t('Ocultar senha') : t('Mostrar senha');
    eye.setAttribute('aria-label', label); eye.title = label; eye.setAttribute('aria-pressed', String(shown));
    eye.replaceChildren(svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
      svg('path', { d: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z' }), svg('circle', { cx: '12', cy: '12', r: '3' }),
      shown ? svg('path', { d: 'M4 4l16 16' }) : null));
  };
  eye.addEventListener('click', () => { input.type = input.type === 'password' ? 'text' : 'password'; draw(); input.focus(); });
  draw();
  return { input, node: el('span', { class: 'pwwrap' }, input, eye) };
}
const field = (label, input, hint) => el('div', { class: 'fld' }, el('label', null, label, input), hint ? el('small', null, hint) : null);

// Símbolo da Unicamp e logo da Faculdade de Tecnologia; versões negativas no tema escuro (o CSS mostra só a do tema atual).
function logoEl(cls = 'logo') {
  return el('span', { class: cls },
    el('img', { class: 'sym on-light', src: '/img/unicamp.svg', alt: 'Unicamp', width: '240', height: '269' }),
    el('img', { class: 'sym on-dark', src: '/img/unicamp-neg.svg', alt: 'Unicamp', width: '240', height: '269' }),
    el('img', { class: 'ft on-light', src: '/img/ft-horizontal.png', alt: 'Faculdade de Tecnologia', width: '560', height: '128' }),
    el('img', { class: 'ft on-dark', src: '/img/ft-horizontal-neg.png', alt: 'Faculdade de Tecnologia', width: '560', height: '128' }));
}

// Botão de tema: mostra o ícone do tema para o qual vai mudar (lua no claro, sol no escuro).
function themeSwitch() {
  const b = el('button', { type: 'button', class: 'themebtn' });
  const draw = () => {
    const dark = currentTheme() === 'dark';
    const label = dark ? t('Usar tema claro') : t('Usar tema escuro');
    b.setAttribute('aria-label', label); b.title = label;
    b.replaceChildren(dark
      ? svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, svg('circle', { cx: '12', cy: '12', r: '4' }),
          svg('path', { d: 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4' }))
      : svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, svg('path', { d: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z' })));
  };
  b.addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
  // Um ouvinte por botão; sai sozinho quando o botão deixa a tela (a cada nova renderização).
  const onChange = () => { if (!b.isConnected) document.removeEventListener('themechange', onChange); else draw(); };
  document.addEventListener('themechange', onChange);
  draw();
  return b;
}

// Seletor de idioma: globo + bandeiras (arquivos locais; emojis de bandeira não aparecem no Windows).
function langSwitch() {
  const globe = svg('svg', { class: 'globe', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
    svg('circle', { cx: '12', cy: '12', r: '9' }), svg('path', { d: 'M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z' }));
  return el('div', { class: 'lang', role: 'group', 'aria-label': 'Idioma' }, globe,
    LANGS.map(([code, short, name, flag]) => el('button', { type: 'button', class: 'lng', lang: code, 'aria-pressed': String(LANG === code), title: name, 'aria-label': name, onclick: () => {
      if (LANG === code) return;
      setLang(code);
      if (S.user) render(); else renderLogin();
    } }, el('img', { src: flag, alt: '', width: '20', height: '14' }), el('span', { 'aria-hidden': 'true' }, short))));
}

/* ---------- o decantador ----------
   Vaso em SVG. Os artigos sem decisão são o líquido turvo; cada decisão vira uma camada que assenta no fundo:
   excluídos (sedimento), talvez (em suspensão) e incluídos (líquido claro). Só lê contagens; não grava nada. */
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  kids.flat().forEach(k => k && e.append(k));
  return e;
};
const VESSEL = 'M10,6 H194 C190,66 146,88 144,140 V290 C144,318 126,334 100,334 C74,334 56,316 56,292 V146 C56,94 12,72 10,6 Z';
const V_TOP = 6, V_BOT = 334;
const WAVE = 'M-200,0 Q-175,-6 -150,0 T-100,0 T-50,0 T0,0 T50,0 T100,0 T150,0 T200,0 T250,0 T300,0 V420 H-200 Z';
let vesselSeq = 0;
function vesselEl() {
  const id = 'v' + (++vesselSeq);
  const dots = svg('pattern', { id: id + 'd', width: '9', height: '9', patternUnits: 'userSpaceOnUse', class: 'dots' },
    svg('circle', { cx: '2', cy: '2', r: '1.4' }), svg('circle', { cx: '6.5', cy: '6.5', r: '1.1' }));
  const grit = svg('pattern', { id: id + 'g', width: '14', height: '14', patternUnits: 'userSpaceOnUse', class: 'grit' },
    svg('circle', { cx: '3', cy: '4', r: '1' }), svg('circle', { cx: '10', cy: '11', r: '.8' }), svg('circle', { cx: '11', cy: '3', r: '.6' }));
  const layer = (k, extra) => svg('g', { class: 'lyr ' + k }, svg('g', { class: 'w' }, svg('path', { d: WAVE, class: 'base' }), extra));
  const v = svg('svg', { class: 'vessel', viewBox: '0 0 204 340', 'aria-hidden': 'true', focusable: 'false' },
    svg('defs', null, svg('clipPath', { id: id + 'c' }, svg('path', { d: VESSEL })), dots, grit),
    svg('g', { 'clip-path': 'url(#' + id + 'c)' },
      svg('rect', { class: 'turbid', x: '0', y: '0', width: '204', height: '340' }),
      svg('rect', { x: '0', y: '0', width: '204', height: '340', fill: 'url(#' + id + 'g)' }),
      layer('I'), layer('M', svg('path', { d: WAVE, fill: 'url(#' + id + 'd)' })), layer('E')),
    svg('path', { class: 'glass', d: VESSEL }));
  v._lyr = { I: v.querySelector('.lyr.I'), M: v.querySelector('.lyr.M'), E: v.querySelector('.lyr.E') };
  return v;
}
// Posiciona as camadas: do fundo para cima, excluídos, talvez, incluídos. A camada que mudou balança uma vez.
function fillVessel(v, c, n, wave) {
  const h = V_BOT - V_TOP, top = (k) => (V_BOT - h * k / (n || 1)).toFixed(1) + 'px';
  const tops = { E: top(c.E), M: top(c.E + c.M), I: top(c.E + c.M + c.I) };
  for (const k of ['I', 'M', 'E']) {
    const g = v._lyr[k], prev = g.style.getPropertyValue('--y');
    g.style.setProperty('--y', tops[k]);
    if (wave && prev && prev !== tops[k]) { g.classList.remove('slosh'); void g.getBBox(); g.classList.add('slosh'); }
  }
}
const LAYERS = [['I', 'Incluídos'], ['M', 'Talvez'], ['E', 'Excluídos'], ['U', 'Sem decisão']];
function decanterEl(title) {
  const v = vesselEl();
  const head = el('div', { class: 'dec-head' }), strata = el('div', { class: 'strata', 'aria-hidden': 'true' }, LAYERS.map(([k]) => el('i', { class: k })));
  const legendL = el('ul', { class: 'dec-legend' });
  const box = el('div', { class: 'decanter', role: 'group', 'aria-label': title || 'Andamento da triagem' }, head, v, strata, legendL);
  box.update = (who, c, n, wave) => {
    put(head, el('span', null, who), el('b', null, c.done, el('small', null, t(' de {n}', { n }))));
    fillVessel(v, c, n, wave);
    [...strata.children].forEach((i, j) => { i.style.flexGrow = String(c[LAYERS[j][0]]); });
    put(legendL, LAYERS.map(([k, nm]) => el('li', null, el('span', { class: 'sw ' + k, 'aria-hidden': 'true' }), el('span', null, k === 'U' && c.uLabel ? c.uLabel : nm), el('b', null, c[k]))));
  };
  return box;
}
const FINAL_LAYER = { incluido_consenso: 'I', incluido_desempate: 'I', excluido_consenso: 'E', excluido_desempate: 'E', duvida_consenso: 'M', talvez_desempate: 'M' };
function finalCounts(arts) {
  const c = { I: 0, M: 0, E: 0, U: 0 };
  arts.forEach(a => { c[FINAL_LAYER[a.status] || 'U']++; });
  c.done = c.I + c.M + c.E; c.uLabel = 'Em andamento'; return c;
}
// Traço com terminal em anel, o mesmo desenho das linhas do logo da FT.
function trace(pct, label) {
  const t = el('div', { class: 'trace', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-label': label },
    el('i', { class: 'fill' }), el('i', { class: 'node' }));
  t.style.setProperty('--p', pct.toFixed(2) + '%');
  return t;
}

/* ---------- estado da revisão aberta ---------- */
const me = () => S.rb.me;
const screenerList = () => S.rb.members.filter(m => S.rb.screeners.includes(m.id));
const userName = (id) => (S.rb.members.find(u => u.id === Number(id)) || {}).name || (Number(id) === S.user.id ? S.user.name : '?');
// Quem a tela representa: o próprio usuário, ou o membro escolhido em "Ver como".
const self = () => S.viewAs || S.user.id;
const viewing = () => !!S.viewAs;
const acting = () => S.targetId !== self();
const editable = () => S.rb.screeners.includes(S.targetId);
// Pode decidir, comentar e buscar resumo: nunca durante o "Ver como".
const canWrite = () => !viewing() && editable();
// Decidir: além de poder escrever, a revisão não pode estar publicada (publicada = decisões travadas).
const canDecide = () => canWrite() && !S.rb.review.published;
const showOthers = () => S.rb.seesAll && (S.rb.review.published || !me().canAdmin || S.f.reveal || !editable());
const R = (p = '') => '/api/reviews/' + S.rid + p;
const roleLabel = () => roleLabelOf(me());
const roleLabelOf = (m) => {
  if (!m.role) return 'Admin master';
  if (m.role === 'reviewer') return m.tiebreaker ? 'Revisor de desempate' : 'Revisor';
  if (m.role === 'admin') return m.canScreen ? 'Administrador e revisor' : 'Administrador';
  return ROLE[m.role];
};

/* ---------- login ---------- */
function renderLogin(msg) {
  const app = $('#app');
  const u = el('input', { type: 'text', id: 'lu', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
  const pw = pwInput({ id: 'lp', autocomplete: 'current-password', required: true }), p = pw.input;
  const err = el('div', { class: 'err', role: 'alert' }, msg || '');
  const form = el('form', { class: 'loginbox' },
    el('div', { class: 'loginlang' }, el('div', { class: 'prefs' }, langSwitch(), themeSwitch())),
    el('h2', null, 'Entrar'),
    el('label', { for: 'lu' }, 'Usuário'), u, el('label', { for: 'lp' }, 'Senha'), pw.node,
    el('button', { class: 'btn pri', type: 'submit' }, 'Entrar'), err);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    try { await api('/api/login', { method: 'POST', body: { username: u.value, password: p.value } }); await start(p.value); }
    catch (x) { err.textContent = x.message; p.value = ''; p.focus(); }
  });
  const v = vesselEl();
  const side = el('div', { class: 'login-brand' }, logoEl('logo big'),
    el('h1', null, 'Triagem de revisões sistemáticas'), v,
    el('p', null, 'Títulos e resumos avaliados por mais de um revisor, com critérios do protocolo, desempate e registro de cada alteração.'));
  fillVessel(v, { I: 9, M: 4, E: 30 }, 64, false);
  app.replaceChildren(el('div', { class: 'login' }, side, form)); u.focus();
}

/* ---------- navegação ---------- */
async function start(loginPw) {
  const b = await api('/api/bootstrap');
  S.user = b.user; S.reviews = b.reviews; S.rid = null; S.rb = null;
  // Senha gerada (primeiro acesso ou redefinida pelo admin): troca obrigatória antes de qualquer outra coisa.
  if (S.user.mustChange) { renderLogin(); changePassword({ forced: true, current: loginPw }); return; }
  await route();
}
function parseHash() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'r' && /^\d+$/.test(p[1] || '')) return { rid: Number(p[1]), view: ['triagem', 'resumo', 'log', 'artigos', 'config'].includes(p[2]) ? p[2] : 'triagem' };
  if (p[0] === 'nova') return { view: 'nova' };
  if (p[0] === 'usuarios') return { view: 'usuarios' };
  return { view: 'home' };
}
async function route() {
  const t = parseHash();
  if (t.rid) {
    if (S.rid !== t.rid || !S.rb) {
      try { await openReview(t.rid); } catch (e) { toast(e.message, true); location.hash = '#/'; return; }
    }
    S.view = t.view;
  } else {
    S.rid = null; S.rb = null; S.view = t.view;
    if (t.view === 'home') { try { S.reviews = (await api('/api/reviews')).reviews; } catch (e) { toast(e.message, true); } }
  }
  render();
}
function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
async function openReview(rid) {
  S.viewAs = null;
  S.rb = await api('/api/reviews/' + rid);
  S.va = { canAdmin: S.rb.me.canAdmin, role: roleLabelOf(S.rb.me) };
  S.rid = rid; S.targetId = S.user.id; S.limit = PAGE; S.cur = null; S.curIdx = 0;
  S.f = { ...FILTERS(), queue: S.rb.me.tiebreaker };
  S.log = { rows: [], total: 0, f: { user: '', action: '', q: '' } };
  await loadArticles();
}
async function reloadReview() {
  S.rb = await api(R());
  if (!viewing()) S.va = { canAdmin: S.rb.me.canAdmin, role: roleLabelOf(S.rb.me) };
  if (!S.rb.screeners.includes(S.targetId)) S.targetId = self();
  await loadArticles();
}
// Troca a visão: null volta para a do próprio admin. Tudo é recarregado do servidor com as permissões da pessoa.
async function setViewAs(id) {
  const prev = S.viewAs;
  S.viewAs = id || null;
  try {
    S.rb = await api(R());
    S.targetId = self(); S.limit = PAGE; S.cur = null; S.curIdx = 0;
    S.f = { ...FILTERS(), queue: S.rb.me.tiebreaker };
    S.log = { rows: [], total: 0, f: { user: '', action: '', q: '' } };
    await loadArticles();
  } catch (e) {
    toast(e.message, true); S.viewAs = prev;
    try { S.rb = await api(R()); S.targetId = self(); await loadArticles(); } catch { /* */ }
  }
  render();
}
async function loadArticles() {
  const r = await api(R('/articles') + (acting() ? '?as=' + S.targetId : ''));
  S.articles = r.articles; S.rb.review.published = r.published;
}

function tabs() {
  if (!S.rb) {
    const t = [['#/', 'Revisões', 'home']];
    if (S.user.master) t.push(['#/usuarios', 'Contas', 'usuarios']);
    return t;
  }
  const b = '#/r/' + S.rid + '/';
  const t = [[b + 'triagem', 'Triagem', 'triagem']];
  if (S.rb.seesAll) t.push([b + 'resumo', 'Resumo', 'resumo']);
  if (me().canAdmin && !viewing()) t.push([b + 'log', 'Log', 'log'], [b + 'artigos', 'Artigos', 'artigos'], [b + 'config', 'Configuração', 'config']);
  return t;
}
// Seletor "Ver como" na barra superior (só para quem administra a revisão).
function viewAsPicker() {
  if (!S.rb || !S.va || !S.va.canAdmin) return null;
  const others = S.rb.members.filter(u => u.id !== S.user.id);
  if (!others.length) return null;
  const sel = el('select', { id: 'vas', 'aria-label': 'Ver como' },
    el('option', { value: '' }, 'Minha visão'),
    others.map(u => el('option', { value: u.id }, u.name + ' (' + (u.role === 'reviewer' && u.tiebreaker ? t('revisor de desempate') : t(ROLE[u.role]).toLowerCase()) + (u.active ? '' : t(', inativo')) + ')')));
  sel.value = S.viewAs ? String(S.viewAs) : '';
  sel.addEventListener('change', () => setViewAs(Number(sel.value) || null));
  return el('div', { class: 'vas' + (viewing() ? ' on' : '') }, el('label', { for: 'vas' }, 'Ver como'), sel);
}

function render() {
  if (S.rb) {
    if (S.view === 'resumo' && !S.rb.seesAll) S.view = 'triagem';
    if (['log', 'artigos', 'config'].includes(S.view) && (!me().canAdmin || viewing())) S.view = 'triagem';
  }
  if (S.view === 'usuarios' && !S.user.master) S.view = 'home';
  const inRev = !!S.rb;
  const header = el('header', { class: 'top' }, el('div', { class: 'wrap' },
    el('div', { class: 'head' }, el('a', { href: '#/', class: 'logo-link', 'aria-label': 'Todas as revisões' }, logoEl()),
      el('div', { class: 'ttl' },
        inRev ? el('a', { class: 'crumb', href: '#/' }, 'Todas as revisões') : el('div', { class: 'crumb' }, 'Triagem de títulos e resumos'),
        el('h1', null, inRev ? S.rb.review.name : 'Revisões sistemáticas')),
      el('div', { class: 'me' }, el('span', { class: 'avatar', 'aria-hidden': 'true' }, S.user.name.slice(0, 1)),
        el('div', { class: 'who' }, S.user.name, el('small', null, inRev ? S.va.role : (S.user.master ? 'Admin master' : ''))),
        el('div', { class: 'prefs' }, langSwitch(), themeSwitch()),
        el('button', { class: 'btn quiet sm', type: 'button', onclick: changePassword }, 'Senha'),
        el('button', { class: 'btn quiet sm', type: 'button', onclick: logout }, 'Sair'))),
    el('div', { class: 'navrow' },
      el('nav', { class: 'tabs', 'aria-label': 'Seções' }, tabs().map(([h, n, v]) => el('a', { href: h, 'aria-current': S.view === v ? 'page' : null }, n))),
      viewAsPicker())));
  const parts = [header];
  if (inRev) parts.push(banner());
  const main = el('main', { class: 'wrap', id: 'main' });
  parts.push(main);
  $('#app').replaceChildren(...parts);
  const views = { home: viewHome, nova: viewNew, usuarios: viewUsers, triagem: viewTriage, resumo: viewResumo, log: viewLog, artigos: viewArticles, config: viewConfig };
  views[S.view](main);
}
function banner() {
  let msg, cls = 'banner';
  const pub = S.rb.review.published;
  if (viewing()) {
    return el('div', { class: 'banner va' }, el('div', { class: 'wrap' }, el('span', null,
      el('b', null, t('Vendo como {nome} ({papel}).', { nome: userName(S.viewAs), papel: t(roleLabel()).toLowerCase() })),
      me().canAdmin || S.rb.seesAll ? ' É exatamente o que essa pessoa vê. Só visualização, nada pode ser alterado.' : ' É exatamente o que essa pessoa vê: só as próprias decisões e comentários. Só visualização, nada pode ser alterado.'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => setViewAs(null) }, 'Voltar à minha visão')));
  }
  if (acting()) { msg = [el('b', null, t('Atuando em nome de {nome}.', { nome: userName(S.targetId) })), ' As alterações ficam no log com o seu nome e o dele.']; cls += ' act'; }
  else if (me().role === 'viewer') { msg = [el('b', null, 'Modo de visualização:'), ' você acompanha as decisões e os comentários de todos os revisores, sem alterar nada.']; cls += ' view'; }
  else if (me().canAdmin && !me().canScreen) msg = [el('b', null, 'Você administra esta revisão sem fazer triagem.'), ' Vê tudo; para decidir em nome de alguém, use "Atuar em nome de".'];
  else if (pub) msg = [el('b', null, 'Resultados publicados:'), ' todos veem as decisões e comentários dos demais, e as decisões estão travadas.'];
  else if (me().canAdmin) msg = [el('b', null, 'Resultados não publicados:'), ' os revisores veem apenas o que eles mesmos escolheram. Você enxerga tudo.'];
  else msg = [el('b', null, 'Resultados ainda não publicados:'), ' você vê apenas as suas próprias decisões e comentários.'];
  return el('div', { class: cls }, el('div', { class: 'wrap' }, msg));
}
async function logout() { try { await api('/api/logout', { method: 'POST', body: {} }); } catch { /* */ } S.user = null; S.rb = null; S.rid = null; renderLogin(); }
// Trocar a própria senha. Erro: o diálogo continua aberto, com a mensagem, para corrigir.
// Sucesso: avisa e, no OK, volta ao login (o servidor encerra as sessões; entra-se com a senha nova).
// forced: primeiro acesso com senha gerada — não dá para fechar; a única saída além de salvar é "Sair".
function changePassword({ forced = false, current = '' } = {}) {
  const d = $('#dlg');
  const cur = pwInput({ autocomplete: 'current-password' }), nw = pwInput({ autocomplete: 'new-password' }), nw2 = pwInput({ autocomplete: 'new-password' });
  cur.input.value = current || '';
  const err = el('p', { class: 'err', role: 'alert' });
  const save = el('button', { class: 'btn pri', type: 'submit' }, 'Salvar');
  const fail = (msg, input) => { err.textContent = msg; save.disabled = false; input.focus(); input.select(); };
  const form = el('form', { class: 'pwform', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    err.textContent = '';
    if (!cur.input.value) return fail(t('Informe a senha atual.'), cur.input);
    if (nw.input.value.length < 8) return fail(t('A nova senha deve ter ao menos 8 caracteres.'), nw.input);
    if (nw.input.value !== nw2.input.value) return fail(t('As duas senhas novas não são iguais.'), nw2.input);
    if (nw.input.value === cur.input.value) return fail(t('A nova senha precisa ser diferente da atual.'), nw.input);
    save.disabled = true;
    try { await api('/api/me/password', { method: 'POST', body: { current: cur.input.value, new: nw.input.value } }); }
    catch (x) { return fail(x.message, x.status === 403 ? cur.input : nw.input); }
    const ok = el('button', { class: 'btn pri', type: 'button', onclick: () => d.close() }, 'Ok');
    d.oncancel = null;
    d.onclose = () => { S.user = null; S.rb = null; S.rid = null; renderLogin(); toast('Entre com a nova senha.'); };
    d.replaceChildren(el('h3', null, 'Senha alterada'),
      el('div', { class: 'body' }, el('p', { class: 'okmsg', role: 'status' }, 'Sua senha foi alterada com sucesso. Entre novamente com a nova senha.')),
      el('div', { class: 'acts' }, ok));
    ok.focus();
  } },
    el('h3', null, forced ? 'Crie a sua senha' : 'Alterar senha'),
    forced ? el('p', { class: 'intro' }, 'Você entrou com uma senha gerada pelo administrador. Para continuar, crie uma senha só sua; depois, entre de novo com ela.') : null,
    // Para o gerenciador de senhas do navegador saber de qual conta é a senha nova.
    el('input', { type: 'text', name: 'username', autocomplete: 'username', value: S.user.username, hidden: true, readonly: true, tabindex: '-1', 'aria-hidden': 'true' }),
    el('div', { class: 'body' }, field('Senha atual', cur.node), field('Nova senha', nw.node, 'Mínimo de 8 caracteres.'), field('Repita a nova senha', nw2.node), err),
    el('div', { class: 'acts' }, forced
      ? el('button', { class: 'btn', type: 'button', onclick: () => { d.oncancel = null; d.close(); logout(); } }, 'Sair')
      : el('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancelar'), save));
  d.onclose = null;
  d.oncancel = forced ? (e) => e.preventDefault() : null;   // Esc não fecha a troca obrigatória
  d.replaceChildren(form);
  d.showModal();
  (current ? nw.input : cur.input).focus();
}

/* ---------- revisões (início) ---------- */
function viewHome(main) {
  const list = S.reviews;
  main.append(el('div', { class: 'pagehead' },
    el('div', null, el('h2', null, S.user.master ? 'Todas as revisões' : 'Suas revisões'),
      el('p', null, S.user.master ? 'Como admin master, você vê e administra todas.' : 'Só aparecem as revisões em que você tem um papel.')),
    el('a', { class: 'btn pri', href: '#/nova' }, 'Nova revisão')));
  if (!list.length) {
    main.append(el('div', { class: 'empty' }, el('h3', null, 'Você ainda não participa de nenhuma revisão'),
      el('p', null, 'Crie uma revisão nova, ou peça ao administrador de uma revisão para incluir você.'),
      el('a', { class: 'btn pri', href: '#/nova' }, 'Criar revisão')));
    return;
  }
  main.append(el('div', { class: 'rgrid' }, list.map(r => {
    const role = r.role ? (r.role === 'reviewer' && r.tiebreaker ? 'Revisor de desempate' : ROLE[r.role]) : 'Admin master';
    const pct = r.screens && r.articles ? r.done / r.articles * 100 : null;
    const canDelete = r.role === 'admin' || S.user.master;
    return el('div', { class: 'rcard' },
      el('div', { class: 'rtop' }, el('span', { class: 'badge ' + (r.role || 'master') }, role), r.published ? el('span', { class: 'badge pub' }, 'Publicada') : null,
        canDelete ? el('button', { class: 'btn quiet sm rdel', type: 'button', 'aria-label': t('Excluir a revisão {nome}', { nome: r.name }), onclick: () => deleteReview(r) }, 'Excluir|apagar') : null),
      el('h3', null, el('a', { class: 'rlink', href: '#/r/' + r.id + '/triagem' }, r.name)),
      r.description ? el('p', { class: 'desc' }, r.description) : null,
      el('div', { class: 'rmeta' }, el('span', null, plural(r.articles, 'artigo', 'artigos')), el('span', null, plural(r.people, 'pessoa', 'pessoas')), el('span', null, t('Criada em {d}', { d: fmtDay(r.created_at) }))),
      pct !== null ? el('div', { class: 'rprog' }, el('span', null, t('Você decidiu {a} de {b}', { a: r.done, b: r.articles })), trace(pct, 'Seu progresso')) : null);
  })));
}

async function deleteReview(r) {
  const inp = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Nome da revisão' });
  const pending = dialog('Excluir revisão', [
    el('p', null, 'Isto apaga de vez ', el('b', null, plural(r.articles, 'artigo', 'artigos')), ' e todas as decisões, comentários, critérios e pessoas desta revisão. Não dá para desfazer. O log de auditoria é mantido.'),
    el('p', null, 'Se quiser guardar os resultados, baixe antes o CSV de decisões em Configuração.'),
    field(t('Digite o nome da revisão para confirmar: {nome}', { nome: r.name }), inp)],
    [{ label: 'Cancelar', value: false }, { label: 'Excluir revisão', value: true, cls: 'danger' }]);
  const ok = $('#dlg .acts .danger'); ok.disabled = true;
  inp.addEventListener('input', () => { ok.disabled = inp.value.trim() !== r.name; });
  inp.focus();
  if (!(await pending)) return;
  try {
    await api('/api/reviews/' + r.id, { method: 'DELETE', body: { confirm: inp.value.trim() } });
    toast('Revisão excluída.');
    S.reviews = (await api('/api/reviews')).reviews; render();
  } catch (e) { toast(e.message, true); }
}

/* ---------- editor de critérios (usado na criação e na configuração) ---------- */
function criteriaEditor(initial) {
  let items = initial.map(c => ({ code: c.id || c.code || null, kind: c.kind, short: c.short, full: c.full || '' }));
  const box = el('div', { class: 'crit' });
  const draw = () => {
    box.replaceChildren(...[['I', 'Critérios de inclusão'], ['E', 'Critérios de exclusão']].map(([kind, title]) => {
      const rows = items.filter(c => c.kind === kind);
      return el('section', { class: 'critsec ' + kind },
        el('h3', null, title, el('span', { class: 'n' }, rows.length)),
        rows.length ? null : el('p', { class: 'meta' }, 'Nenhum critério ainda.'),
        rows.map(c => {
          const s = el('input', { type: 'text', maxlength: '60', value: c.short, placeholder: 'Ex.: Estudos em adultos', 'aria-label': 'Texto curto' });
          s.addEventListener('input', () => { c.short = s.value; });
          const f = el('textarea', { maxlength: '4000', placeholder: 'Texto completo, como está no protocolo', 'aria-label': 'Texto do protocolo', rows: '2' });
          f.value = c.full; f.addEventListener('input', () => { c.full = f.value; });
          return el('div', { class: 'critrow' },
            el('span', { class: 'code ' + kind }, c.code || 'novo'),
            el('div', { class: 'critf' }, s, f),
            el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { items = items.filter(x => x !== c); draw(); } }, 'Remover'));
        }),
        el('button', { class: 'btn sm', type: 'button', onclick: () => { items.push({ code: null, kind, short: '', full: '' }); draw(); box.querySelector(`.critsec.${kind} .critrow:last-of-type input`).focus(); } },
          kind === 'I' ? 'Adicionar critério de inclusão' : 'Adicionar critério de exclusão'));
    }));
  };
  draw();
  return {
    node: box,
    get: () => items.filter(c => c.short.trim() || c.full.trim()).map(c => ({ code: c.code || undefined, kind: c.kind, short: c.short.trim(), full: c.full.trim() })),
    set: (list) => { items = list.map(c => ({ code: null, kind: c.kind, short: c.short, full: c.full || '' })); draw(); },
  };
}

/* ---------- nova revisão ---------- */
function viewNew(main) {
  const name = el('input', { type: 'text', maxlength: '200', placeholder: 'Ex.: Erros de VLMs em laudos de TC de AVC' });
  const desc = el('textarea', { maxlength: '4000', rows: '3', placeholder: 'Pergunta de pesquisa, PICO, link para o protocolo…' });
  const scr = el('input', { type: 'checkbox', id: 'nscr' }); scr.checked = true;
  const ce = criteriaEditor([]);
  const copy = S.reviews.length ? el('select', { 'aria-label': 'Copiar critérios de' }, el('option', { value: '' }, 'Começar do zero'), S.reviews.map(r => el('option', { value: r.id }, r.name))) : null;
  if (copy) copy.addEventListener('change', async () => {
    if (!copy.value) return;
    try { ce.set((await api('/api/reviews/' + copy.value)).criteria); toast('Critérios copiados. Ajuste o que precisar.'); } catch (e) { toast(e.message, true); }
  });
  const kp = newKeysPanel();
  const btn = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
    const k = kp.value();
    if (!k.covered.length && !(await dialog('Criar sem chaves de API?', [
      el('p', null, 'Nenhuma chave foi informada e o servidor também não tem chaves configuradas.'),
      el('p', null, 'Os resumos que faltarem nos arquivos .bib ainda serão buscados pelo DOI, mas com os limites públicos de cada base, que são bem menores. Em revisões grandes, parte dos resumos pode não chegar e terá de ser buscada de novo depois.'),
      el('p', { class: 'meta' }, 'Você pode cadastrar as chaves a qualquer momento em Configuração.')],
      [{ label: 'Voltar e preencher', value: false }, { label: 'Criar sem chaves', value: true, cls: 'pri' }]))) { kp.focus(); return; }
    btn.disabled = true;
    try {
      const r = await api('/api/reviews', { method: 'POST', body: { name: name.value, description: desc.value, screens: scr.checked, criteria: ce.get(), keys: k.keys, keysFrom: k.from || undefined } });
      S.reviews = (await api('/api/reviews')).reviews;
      toast('Revisão criada.'); go('#/r/' + r.id + '/artigos');
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  } }, 'Criar revisão');
  main.append(
    el('div', { class: 'pagehead' }, el('div', null, el('h2', null, 'Nova revisão'), el('p', null, 'Você fica como administrador desta revisão e pode incluir outras pessoas depois.'))),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Sobre a revisão'),
      el('div', { class: 'stack-form' }, field('Nome', name), field('Descrição', desc, 'Opcional. Aparece na lista de revisões.'),
        el('label', { class: 'chk', for: 'nscr' }, scr, 'Também vou fazer a triagem (minhas decisões contam no consenso)'))),
    el('div', { class: 'panel' }, el('div', { class: 'sechead' }, el('h2', { class: 'sec' }, 'Critérios de elegibilidade'), copy ? el('div', { class: 'f' }, el('label', null, 'Copiar de outra revisão'), copy) : null),
      el('p', { class: 'meta' }, 'O texto curto aparece nos botões da triagem. O texto do protocolo aparece ao passar o mouse e na legenda. Dá para editar depois, em Configuração.'),
      ce.node),
    kp.node,
    el('div', { class: 'row end' }, el('a', { class: 'btn', href: '#/' }, 'Cancelar'), btn));
  name.focus();
}
// Chaves de API na criação da revisão: digitar agora, copiar de outra revisão ou seguir sem.
function newKeysPanel() {
  const inputs = {}, node = el('div', { class: 'panel' });
  let src = { server: [], reviews: [] }, from = '';
  const draw = () => {
    const server = new Set(src.server.filter(x => x.server).map(x => x.provider));
    const copyRev = src.reviews.find(r => String(r.id) === from);
    const pick = src.reviews.length ? el('select', { 'aria-label': 'Usar as chaves de outra revisão' },
      el('option', { value: '' }, 'Não, vou informar agora'), src.reviews.map(r => el('option', { value: r.id }, r.name))) : null;
    if (pick) { pick.value = from; pick.addEventListener('change', () => { from = pick.value; draw(); }); }
    const rows = Object.entries(KEY_INFO).map(([p, info]) => {
      const isMail = info.type === 'email';
      const inp = inputs[p] || (inputs[p] = el('input', { type: info.type, id: 'nk-' + p, autocomplete: isMail ? 'off' : 'new-password', 'data-1p-ignore': '', 'data-lpignore': 'true', spellcheck: 'false', autocapitalize: 'none', maxlength: '254',
        placeholder: isMail ? 'E-mail de contato' : 'Cole a chave aqui' }));
      const copied = copyRev && copyRev.providers.includes(p);
      const stat = copied ? el('span', { class: 'stat on' }, t('Copiada de {r}', { r: copyRev.name }))
        : server.has(p) ? el('span', { class: 'stat on' }, 'O servidor já tem uma') : el('span', { class: 'stat off' }, 'Opcional');
      return el('li', { class: 'keyrow' },
        el('div', { class: 'keyhead' }, el('h3', null, info.name), stat),
        el('p', null, info.text),
        el('p', { class: 'keylink' }, el('a', { href: info.url, target: '_blank', rel: 'noopener noreferrer' }, info.link), el('span', { class: 'meta' }, ' ' + new URL(info.url).host)),
        el('label', { class: 'sr', for: 'nk-' + p }, isMail ? t('E-mail de contato do {nome}', { nome: info.name }) : t('Chave do {nome}', { nome: info.name })),
        copied ? el('p', { class: 'meta' }, 'Para usar outra, cole aqui; a digitada vale no lugar da copiada.') : null,
        el('form', { class: 'keyform', autocomplete: 'off', onsubmit: (e) => e.preventDefault() }, inp));
    });
    put(node, el('h2', { class: 'sec' }, 'Chaves de API para buscar resumos'),
      el('p', null, 'Quando um artigo chega sem resumo no .bib, o sistema procura pelo DOI em quatro bases públicas: OpenAlex, PubMed, Semantic Scholar e Crossref. Todas funcionam sem chave, mas com limites menores; com chave, as buscas falham bem menos. Nenhuma é obrigatória, e dá para mudar depois em Configuração.'),
      pick ? el('div', { class: 'f' }, el('label', null, 'Usar as chaves de outra revisão'), pick) : null,
      el('ul', { class: 'keylist' }, rows),
      el('p', { class: 'meta' }, 'As chaves ficam guardadas cifradas no servidor e nunca voltam para o navegador.'));
  };
  api('/api/apikeys/sources').then(r => { src = r; draw(); }).catch(() => draw());
  draw();
  return {
    node,
    focus: () => { node.scrollIntoView({ behavior: 'smooth', block: 'start' }); const f = Object.values(inputs)[0]; if (f) f.focus({ preventScroll: true }); },
    value: () => {
      const keys = {};
      for (const [p, i] of Object.entries(inputs)) if (i.value.trim()) keys[p] = i.value.trim();
      const copyRev = src.reviews.find(r => String(r.id) === from);
      const covered = new Set([...Object.keys(keys), ...(copyRev ? copyRev.providers : []), ...src.server.filter(x => x.server).map(x => x.provider)]);
      return { keys, from, covered: [...covered] };
    },
  };
}

/* ---------- triagem ---------- */
function matches(a) {
  const f = S.f, m = a.mine, ed = editable();
  if (ed && f.mine === 'none' && m) return false;
  if (ed && ['I', 'E', 'M'].includes(f.mine) && (!m || m.dec !== f.mine)) return false;
  if (f.code && !(ed ? m && m.codes.includes(f.code) : Object.values(a.others || {}).some(o => o.codes.includes(f.code)))) return false;
  if (f.queue && !a.queue) return false;
  if (showOthers() && f.status && a.status !== f.status) return false;
  if (f.q) {
    const hay = (a.title + ' ' + a.art + ' ' + a.journal + ' ' + a.doi + ' ' + a.authors + ' ' + a.abstract + ' ' + a.comments.map(c => c.text).join(' ')).toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every(t => hay.includes(t))) return false;
  }
  return true;
}

function seg(options, get, set) {
  const box = el('div', { class: 'seg', role: 'group' });
  const draw = () => box.replaceChildren(...options.map(([v, n]) => el('button', { type: 'button', 'aria-pressed': String(get() === v), onclick: () => { set(v); draw(); } }, n)));
  draw(); return box;
}

function legend() {
  return el('details', { class: 'leg' }, el('summary', null, 'Critérios de inclusão e exclusão (legenda dos códigos)'),
    el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Código', 'Texto curto', 'Protocolo'].map(h => el('th', null, h)))),
      el('tbody', null, S.rb.criteria.map(c => el('tr', null, el('td', { class: 'nw' }, el('b', null, c.id)), el('td', null, c.short), el('td', null, c.full)))))));
}

function viewTriage(main) {
  if (!S.articles.length) {
    main.append(el('div', { class: 'empty' }, el('h3', null, 'Esta revisão ainda não tem artigos'),
      me().canAdmin ? [el('p', null, 'Importe um ou mais arquivos BibTeX exportados das bases de busca.'), el('a', { class: 'btn pri', href: '#/r/' + S.rid + '/artigos' }, 'Importar artigos')]
        : el('p', null, 'Quando o administrador importar as referências, elas aparecem aqui.')));
    return;
  }
  const f = S.f, ed = editable();
  const hasQueue = S.articles.some(a => a.queue);
  const list = el('div', { id: 'list' });
  const count = el('div', { class: 'count' });
  const prog = decanterEl();
  const redraw = () => { S.limit = PAGE; S.curIdx = 0; S.cur = null; renderList(list, count); };
  const q = el('input', { type: 'search', placeholder: 'título, autor, resumo, comentário, código ART…', value: f.q, 'aria-label': 'Buscar' });
  let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { f.q = q.value.trim(); redraw(); }, 200); });
  const codeSel = el('select', { 'aria-label': 'Código de motivo' }, el('option', { value: '' }, 'Todos'), S.rb.criteria.map(c => el('option', { value: c.id, title: c.full }, c.id + ' · ' + c.short)));
  codeSel.value = f.code; codeSel.addEventListener('change', () => { f.code = codeSel.value; redraw(); });
  const filters = el('div', { class: 'filters' },
    el('div', { class: 'f' }, el('label', null, 'Exibição'), seg([['lista', 'Lista'], ['leitura', 'Um por vez']], () => S.mode, v => { S.mode = v; store.set('triagem.modo', v); render(); })),
    el('div', { class: 'f grow' }, el('label', null, 'Busca'), q),
    ed ? el('div', { class: 'f' }, el('label', null, acting() || viewing() ? t('Decisão de {nome}', { nome: userName(S.targetId) }) : 'Minha decisão'),
      seg([['all', 'Todas'], ['none', 'Sem decisão'], ['I', 'Incluir'], ['E', 'Excluir'], ['M', 'Talvez']], () => f.mine, v => { f.mine = v; redraw(); })) : null,
    el('div', { class: 'f' }, el('label', null, 'Código de motivo'), codeSel));
  if (hasQueue) {
    const cb = el('input', { type: 'checkbox', id: 'cq' }); cb.checked = f.queue;
    cb.addEventListener('change', () => { f.queue = cb.checked; redraw(); });
    filters.append(el('label', { class: 'chk', for: 'cq' }, cb, 'Só fila de desempate'));
  }
  if (me().canAdmin && S.rb.screeners.length) {
    if (!viewing()) {
      const opts = [];
      if (!S.rb.screeners.includes(S.user.id)) opts.push([S.user.id, t('{nome} (só acompanhar)', { nome: S.user.name })]);
      screenerList().forEach(u => opts.push([u.id, u.id === S.user.id ? t('{nome} (eu)', { nome: u.name }) : u.name]));
      const as = el('select', { 'aria-label': 'Atuar em nome de' }, opts.map(([v, n]) => el('option', { value: v }, n)));
      as.value = String(S.targetId);
      as.addEventListener('change', async () => { S.targetId = Number(as.value); try { await loadArticles(); render(); } catch (e) { toast(e.message, true); } });
      filters.append(el('div', { class: 'f' }, el('label', null, 'Atuar em nome de'), as));
    }
    if (!S.rb.review.published && ed) {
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
  filters.append(el('button', { class: 'link', type: 'button', onclick: () => { S.f = { ...FILTERS(), queue: me().tiebreaker }; render(); } }, 'Limpar filtros'));
  S._absNote = el('div');
  // No computador os filtros ficam abertos no trilho; no celular começam recolhidos para o artigo aparecer logo.
  const active = f.q || f.mine !== 'all' || f.code || f.status;
  const fbox = el('details', { class: 'fbox', open: matchMedia('(min-width: 981px)').matches || null },
    el('summary', null, 'Busca e filtros', active ? el('span', { class: 'on' }, 'ativos') : null), el('div', { class: 'toolbar' }, filters));
  main.append(el('div', { class: 'triage' },
    el('aside', { class: 'rail', 'aria-label': 'Andamento e filtros' }, prog, fbox),
    el('div', { class: 'flow' }, S._absNote, legend(), count, list)));
  updAbsNote();
  S._prog = prog;
  updateProgress(prog);
  renderList(list, count);
}

// Contador de artigos sem resumo (só admin). Diminui na hora quando um resumo é buscado pelo botão do artigo.
// Pode ser dispensado; a escolha fica guardada neste navegador, por revisão.
const absNoteKey = () => 'absnote-off-' + S.rid;
function updAbsNote() {
  const box = S._absNote; if (!box || !box.isConnected) return;
  const missing = S.articles.filter(a => !a.abstract).length;
  let off = false; try { off = localStorage.getItem(absNoteKey()) === '1'; } catch { /* */ }
  const dismiss = el('button', { class: 'x', type: 'button', 'aria-label': 'Dispensar aviso', title: 'Dispensar aviso', onclick: () => {
    try { localStorage.setItem(absNoteKey(), '1'); } catch { /* */ }
    put(box, null);
  } }, '×');
  put(box, missing && !off && me().canAdmin && !viewing() ? el('p', { class: 'note dismissable' }, el('span', null, el('b', null, plural(missing, 'artigo está', 'artigos estão')), ' sem resumo. Busque pelo DOI no próprio artigo, quando precisar.'), dismiss) : null);
}

function updateProgress(p = S._prog) {
  if (!p || !p.isConnected) return;
  const n = S.articles.length, ed = editable();
  const done = ed ? S.articles.filter(a => a.mine).length
    : S.articles.filter(a => a.status && !['pendente', 'aguardando_revisor', 'aguardando_desempate'].includes(a.status)).length;
  const who = !ed ? 'Com situação final' : acting() || viewing() ? t('{nome} decidiu', { nome: userName(S.targetId) }) : 'Você decidiu';
  let c;
  if (ed) { c = { I: 0, M: 0, E: 0, U: 0 }; S.articles.forEach(a => { c[a.mine ? a.mine.dec : 'U']++; }); c.done = done; }
  else c = finalCounts(S.articles);
  p.update(who, c, n, !!p._drawn); p._drawn = true;
}

function renderList(list, count) {
  if (S.mode === 'leitura') return renderReader(list, count);
  const rows = S.articles.filter(matches);
  count.textContent = t('{a} de {b} artigos', { a: rows.length, b: S.articles.length });
  list.replaceChildren();
  if (!rows.length) { list.append(el('p', { class: 'count' }, 'Nenhum artigo com esses filtros.')); return; }
  rows.slice(0, S.limit).forEach(a => list.append(buildCard(a)));
  if (rows.length > S.limit) list.append(el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', onclick: () => { S.limit += PAGE; renderList(list, count); } }, t('Mostrar mais {n}', { n: Math.min(PAGE, rows.length - S.limit) }))));
}

/* ---------- leitura: um artigo por vez ---------- */
function readerRows() { return S.articles.filter(matches); }
function readerGo(delta) {
  const rows = readerRows(); if (!rows.length) return;
  const i = rows.findIndex(a => a.id === S.cur);
  // Se o atual saiu do filtro (ex.: "Sem decisão" depois de decidir), o próximo já ocupa a posição dele.
  let n = i >= 0 ? i + delta : (delta > 0 ? S.curIdx : S.curIdx - 1);
  if (n >= rows.length) { toast('Fim da lista.'); n = rows.length - 1; }
  if (n < 0) n = 0;
  S.cur = rows[n].id; S.curIdx = n;
  renderList(S._list, S._count);
  const top = document.querySelector('.readnav'); if (top) top.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function renderReader(list, count) {
  S._list = list; S._count = count;
  const rows = readerRows();
  list.replaceChildren();
  if (!rows.length) { count.textContent = t('{a} de {b} artigos', { a: 0, b: S.articles.length }); list.append(el('p', { class: 'count' }, 'Nenhum artigo com esses filtros.')); return; }
  let i = rows.findIndex(a => a.id === S.cur);
  if (i < 0) i = Math.min(S.curIdx, rows.length - 1);
  S.cur = rows[i].id; S.curIdx = i;
  count.textContent = t('{a} de {b} artigos com esses filtros', { a: rows.length, b: S.articles.length });
  const nav = (cls) => el('div', { class: 'readnav ' + cls },
    el('button', { class: 'btn', type: 'button', disabled: i === 0, onclick: () => readerGo(-1) }, 'Anterior'),
    el('span', { class: 'pos' }, el('b', null, i + 1), t(' de {n}', { n: rows.length })),
    el('button', { class: 'btn pri', type: 'button', onclick: () => readerGo(1) }, 'Próximo'));
  const card = buildCard(rows[i]); card.classList.add('reading');
  list.append(nav('top'), card, nav('bottom'),
    el('p', { class: 'keys' }, canDecide() ? 'Atalhos: I incluir, E excluir, T talvez, setas para os lados navegam.' : 'Atalhos: setas para os lados navegam.'));
}
document.addEventListener('keydown', (e) => {
  if (S.mode !== 'leitura' || S.view !== 'triagem' || !S.rb || !S.cur) return;
  if (e.ctrlKey || e.metaKey || e.altKey || $('#dlg').open) return;
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
  const a = S.articles.find(x => x.id === S.cur);
  const k = e.key.toLowerCase();
  if (k === 'arrowright' || k === 'j') { e.preventDefault(); readerGo(1); }
  else if (k === 'arrowleft' || k === 'k') { e.preventDefault(); readerGo(-1); }
  else if (a && canDecide() && document.getElementById('a' + a.id) && ({ i: 'I', e: 'E', t: 'M' })[k]) { e.preventDefault(); chooseDec(a, ({ i: 'I', e: 'E', t: 'M' })[k]); }
});

// Destaca os termos da busca no texto, sem HTML: devolve nós de texto e <mark>.
function hl(text) {
  const terms = S.f.q ? S.f.q.toLowerCase().split(/\s+/).filter(t => t.length > 1) : [];
  if (!terms.length || !text) return text;
  const re = new RegExp('(' + terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return text.split(re).map((part, j) => (j % 2 ? el('mark', null, part) : part));
}

function buildCard(a) { const c = el('article', { class: 'card', id: 'a' + a.id }); fillCard(c, a); return c; }
function refreshCard(a) { const c = document.getElementById('a' + a.id); if (c) fillCard(c, a); }

const STATUS_DEC = { incluido_consenso: 'I', incluido_desempate: 'I', excluido_consenso: 'E', excluido_desempate: 'E', duvida_consenso: 'M', talvez_desempate: 'M' };
function othersBox(a, exclude) {
  return el('div', { class: 'others' }, screenerList().filter(u => u.id !== exclude).map(u => {
    const o = (a.others || {})[u.id];
    return el('div', { class: 'oth' + (o ? ' ' + o.dec : '') }, el('div', { class: 'who' }, u.name),
      o ? [el('span', { class: 'dec ' + o.dec }, DEC_PAST[o.dec]), o.codes.length ? el('div', { class: 'meta' }, o.codes.join(', ')) : null] : el('span', { class: 'meta' }, 'Sem decisão'));
  }));
}
// Busca o resumo de um artigo só, sob demanda (admin). Respeita os mesmos limites das bases.
async function fetchOneAbstract(a, btn) {
  btn.disabled = true; btn.textContent = t('Buscando… (fila de 1 consulta por segundo)');
  try {
    const r = await api('/api/articles/' + a.id + '/abstract/fetch', { method: 'POST', body: {} });
    if (r.authors) a.authors = r.authors;
    if (r.found) { a.abstract = r.abstract; toast(r.source ? t('Resumo encontrado no {fonte}.', { fonte: r.source }) : 'Resumo encontrado.'); }
    else { a._absTried = true; toast(r.errors && r.errors.length ? 'Nenhuma base tem o resumo deste artigo (algumas não responderam; tente mais tarde). Ele pode vir de um .bib.' : 'Nenhuma base tem o resumo deste artigo. Ele pode vir de um .bib.', false, 5000); }
    refreshCard(a); updAbsNote();
  } catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = t('Buscar resumo pelo DOI'); }
}
function missingAbs(a) {
  const admin = me().canAdmin && !viewing();
  if (!admin) return S.mode === 'leitura' ? el('div', { class: 'abs none' }, 'Resumo não disponível para este artigo.') : null;
  let act;
  if (!a.doi) act = el('span', null, 'Sem DOI: o resumo só pode vir de um .bib.');
  else if (a._absTried) act = el('span', null, 'Não encontrado nas bases. Pode vir de um .bib.');
  else { const b = el('button', { class: 'btn sm', type: 'button' }, 'Buscar resumo pelo DOI'); b.addEventListener('click', () => fetchOneAbstract(a, b)); act = b; }
  return el('div', { class: 'abs none' }, el('span', null, 'Sem resumo.'), act);
}
function abstractEl(a) {
  if (!a.abstract) return missingAbs(a);
  if (S.mode === 'leitura') return el('div', { class: 'abs full' }, hl(a.abstract));
  const box = el('div', { class: 'abs clamp' }, hl(a.abstract));
  const btn = el('button', { class: 'link sm', type: 'button', onclick: () => { const c = box.classList.toggle('clamp'); btn.textContent = t(c ? 'Ler resumo completo' : 'Recolher resumo'); } }, 'Ler resumo completo');
  return [box, a.abstract.length > 320 ? btn : null];
}
function fillCard(card, a) {
  const url = safeUrl(a.url), sch = safeUrl(a.scholar);
  const auth = a.authors ? a.authors.split('; ') : [];
  const head = el('h3', null, hl(a.title), a.queue ? el('span', { class: 'tag q' }, 'desempate') : null);
  const meta = el('div', { class: 'meta' }, el('span', { class: 'art' }, a.art),
    auth.length ? el('span', null, auth.slice(0, 3).join('; ') + (auth.length > 3 ? ' et al.' : '')) : null,
    [a.journal, a.year].filter(Boolean).map(x => el('span', null, x)),
    url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir artigo') : null,
    sch ? el('a', { class: 'g', href: sch, target: '_blank', rel: 'noopener noreferrer' }, 'Buscar título') : null);
  const tail = [...a.comments.map(c => commentEl(a, c))];
  if (me().canComment && !viewing() && (editable() || !acting())) tail.push(commentBox(a));
  if (!editable()) {
    card.className = 'card ' + (STATUS_DEC[a.status] || '') + (S.mode === 'leitura' ? ' reading' : '');
    const ob = othersBox(a, null);
    put(card, head, meta, abstractEl(a), ob.childElementCount ? ob : null,
      a.status ? el('div', { class: 'final' }, 'Situação: ', el('b', null, STATUS[a.status] || a.status)) : null, tail);
    return;
  }
  card.className = 'card ' + (a.mine ? a.mine.dec : '') + (S.mode === 'leitura' ? ' reading' : '');
  const m = a.mine, locked = S.rb.review.published && !viewing(), ro = viewing() || locked;
  const decbar = el('div', { class: 'decbar' + (ro ? ' ro' : ''), role: 'group', 'aria-label': 'Decisão' },
    ['I', 'E', 'M'].map(d => el('button', { type: 'button', class: d, disabled: ro, 'aria-pressed': String(!!m && m.dec === d), 'aria-keyshortcuts': S.mode === 'leitura' && !ro ? KEY[d] : null, onclick: () => chooseDec(a, d) }, DEC[d],
      S.mode === 'leitura' && !ro ? el('kbd', { 'aria-hidden': 'true' }, KEY[d]) : null)),
    ro ? null : el('button', { type: 'button', class: 'U', title: 'Remove a decisão (volta a indefinido)', onclick: () => chooseDec(a, null) }, 'Limpar'));
  const chips = (kind, label) => el('div', { class: 'codes' + (ro ? ' ro' : '') }, el('span', { class: 'grp' }, label),
    S.rb.criteria.filter(c => c.kind === kind && (!ro || (m && m.codes.includes(c.id)))).map(c => el('button', { type: 'button', class: 'chip ' + kind, disabled: ro, title: c.id + ' · ' + (c.full || c.short), 'aria-pressed': String(!!m && m.codes.includes(c.id)), onclick: () => toggleCode(a, c.id) }, c.id + ' ' + c.short)));
  const parts = [head, meta, abstractEl(a), decbar];
  if (locked) parts.push(el('div', { class: 'meta lock' }, me().canAdmin ? 'Decisões travadas: os resultados foram publicados. Para alterar, desfaça a publicação em Configuração.' : 'Decisões travadas: os resultados foram publicados.'));
  if (ro) { if (m) ['I', 'E'].filter(k => m.codes.some(c => c[0] === k)).forEach(k => parts.push(chips(k, k === 'I' ? 'Inclusão' : 'Exclusão'))); }
  else if (!m) parts.push(el('div', { class: 'meta' }, 'Escolha uma decisão para marcar os motivos.'));
  else if (m.dec === 'M') parts.push(chips('I', 'Inclusão'), chips('E', 'Exclusão'));
  else {
    const main = m.dec, other = main === 'I' ? 'E' : 'I';
    parts.push(chips(main, main === 'I' ? 'Inclusão' : 'Exclusão'));
    const hasOther = m.codes.some(c => c[0] === other);
    parts.push(el('details', { class: 'leg', open: hasOther }, el('summary', null, other === 'I' ? 'Códigos de inclusão' : 'Códigos de exclusão'), chips(other, other === 'I' ? 'Inclusão' : 'Exclusão')));
  }
  if (showOthers() && a.others !== undefined) parts.push(othersBox(a, S.targetId), el('div', { class: 'final' }, 'Situação: ', el('b', null, STATUS[a.status] || a.status)));
  put(card, parts, tail);
}
function commentBox(a) {
  const ta = el('textarea', { class: 'nc', placeholder: acting() ? t('Comentário em nome de {nome}…', { nome: userName(S.targetId) }) : 'Escreva um comentário…', maxlength: '4000', 'aria-label': 'Novo comentário' });
  ta.value = a._draft || ''; ta.addEventListener('input', () => { a._draft = ta.value; });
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
  return el('div', { class: 'addc' }, ta, btn);
}

function commentEl(a, c) {
  const mine = !viewing() && me().role !== 'viewer' && (c.user_id === S.user.id || me().canAdmin);
  const txt = el('div', { class: 'txt' }, c.text);
  const box = el('div', { class: 'cm' }, el('div', { class: 'who' }, el('b', null, c.user), el('time', null, fmt(c.created_at)), c.edited_at ? el('span', null, 'editado') : null,
    mine ? el('span', { class: 'act' },
      el('button', { type: 'button', onclick: () => editComment(a, c, txt) }, 'Editar'),
      el('button', { type: 'button', onclick: () => delComment(a, c) }, 'Remover')) : null), txt);
  return box;
}
function editComment(a, c, txt) {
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
  if (viewing()) return;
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
  const users = screenerList();
  const dec = (a) => { const m = { ...(a.others || {}) }; Object.keys(m).forEach(k => { m[k] = m[k].dec; }); if (a.mine && editable()) m[S.targetId] = a.mine.dec; return m; };
  const n = S.articles.length;
  const cnt = {}; S.articles.forEach(a => { cnt[a.status] = (cnt[a.status] || 0) + 1; });
  const sum = (...k) => k.reduce((s, x) => s + (cnt[x] || 0), 0);
  const kp = [[n, 'artigos'], [sum('incluido_consenso', 'incluido_desempate'), 'incluídos'], [sum('excluido_consenso', 'excluido_desempate'), 'excluídos'],
    [sum('talvez_desempate', 'duvida_consenso'), 'em dúvida'], [sum('aguardando_desempate', 'aguardando_revisor', 'pendente'), 'pendentes']];
  const ov = decanterEl('Situação final dos artigos');
  ov.update('Com situação final', finalCounts(S.articles), n, false);
  const bars = el('div');
  users.forEach(u => {
    const c = { I: 0, E: 0, M: 0 }; S.articles.forEach(a => { const d = dec(a)[u.id]; if (d) c[d]++; });
    const U = n - c.I - c.E - c.M;
    const stack = el('div', { class: 'stack' });
    [['I', c.I, 'Incluiu'], ['E', c.E, 'Excluiu'], ['M', c.M, 'Talvez'], ['U', U, 'Sem decisão']].forEach(([k, v, nm]) => {
      if (!v) return; const i = el('i', { class: k, title: u.name + ': ' + t(nm) + ' ' + v }, v / n >= 0.05 ? el('span', null, v) : null); i.style.flex = v; stack.append(i);
    });
    bars.append(el('div', { class: 'brow' }, el('span', null, u.name), stack));
  });
  const rows = Object.entries(STATUS).filter(([k]) => cnt[k]).map(([k, nm]) => el('tr', null, el('td', null, nm), el('td', { class: 'nw' }, cnt[k])));
  main.append(
    el('div', { class: 'overview' }, ov, el('div', { class: 'ovside' },
      el('div', { class: 'kpis' }, kp.map(([v, t], i) => el('div', { class: 'kpi k' + i }, el('b', null, v), el('span', null, t)))),
      el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Decisões por revisor'), users.length ? bars : el('p', { class: 'meta' }, 'Ninguém faz triagem nesta revisão ainda.'),
        el('div', { class: 'legend' }, [['I', 'Incluiu'], ['E', 'Excluiu'], ['M', 'Talvez'], ['U', 'Sem decisão']].map(([k, t]) => el('span', null, el('s', { class: k }), t)))))),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Situação final'),
      rows.length ? el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, el('th', null, 'Situação'), el('th', null, 'Artigos'))), el('tbody', null, rows))) : el('p', { class: 'meta' }, 'Ainda não há artigos.')));
}

/* ---------- log ---------- */
function describe(r) {
  const d = r.detail || {}; const lab = (x) => t(x ? DEC[x] : 'indefinido'); const cs = (x) => (x && x.length ? x.join(', ') : '—');
  switch (r.action) {
    case 'decisao': {
      const parts = [lab(d.de) + ' → ' + lab(d.para)];
      if (JSON.stringify(d.codigos_de) !== JSON.stringify(d.codigos_para)) parts.push(t('códigos: {a} → {b}', { a: cs(d.codigos_de), b: cs(d.codigos_para) }));
      return parts.join('; ');
    }
    case 'importacao':
      if (d.campo === 'carga') return t('Carga inicial: {n} artigos ({origem})', { n: d.artigos, origem: t(d.origem) });
      if (d.campo === 'resumos') return t('Resumos importados: {n} artigos ({origem})', { n: d.artigos, origem: t(d.origem) });
      if (d.campo === 'comentario') return t('Comentário importado: {texto}', { texto: d.texto });
      return t('Importado: {dec}', { dec: lab(d.para) }) + (d.codigos && d.codigos.length ? t('; códigos: {c}', { c: d.codigos.join(', ') }) : '');
    case 'importacao_bib': return (d.arquivos || []).join(', ') + ': ' + t('{a} importados, {b} ignorados como duplicados', { a: d.importados, b: d.ignorados }) + (d.com_resumo_no_bib != null ? t(', {n} com resumo no .bib', { n: d.com_resumo_no_bib }) : '') + (d.resumos_completados ? t(', {n} resumos completados', { n: d.resumos_completados }) : '');
    case 'resumo_buscado': return d.fonte ? t('Encontrado no {fonte}', { fonte: d.fonte }) : t('Encontrado');
    case 'resumos_buscados': return t('{a} de {b} encontrados', { a: d.encontrados, b: d.procurados }) + (d.fontes && Object.keys(d.fontes).length ? ' (' + Object.entries(d.fontes).map(([k, v]) => k + ' ' + v).join(', ') + ')' : '') + (d.erros && d.erros.length ? t('; falhas: {e}', { e: d.erros.join('; ') }) : '');
    case 'duplicado_marcado': return t('{a} é duplicado de {b}', { a: d.duplicado, b: d.mantido });
    case 'duplicado_desfeito': return t('{a} voltou para a triagem', { a: d.artigo });
    case 'nao_duplicado': return cs(d.artigos);
    case 'comentario_criado': case 'comentario_removido': return d.texto;
    case 'comentario_editado': return d.de + ' → ' + d.para;
    case 'revisao_criada': return d.nome + (d.criterios && d.criterios.length ? t(' (critérios {c})', { c: d.criterios.join(', ') }) : '');
    case 'revisao_alterada': return d.nome_de !== d.nome_para ? d.nome_de + ' → ' + d.nome_para : t('Descrição alterada');
    case 'criterios_alterados': return ['incluidos', 'editados', 'removidos'].filter(k => d[k] && d[k].length).map(k => t(k) + ': ' + d[k].join(', ')).join('; ');
    case 'membro_adicionado': return t('{u} como {papel}', { u: d.usuario, papel: t(ROLE[d.papel] || d.papel).toLowerCase() + (d.desempate ? t(' de desempate') : '') });
    case 'membro_alterado': return d.usuario + ': ' + Object.entries(d.mudancas || {}).map(([k, v]) => k + ' ' + v.de + ' → ' + v.para).join('; ');
    case 'membro_removido': return d.usuario;
    case 'usuario_criado': return d.usuario + ' (' + d.nome + ')';
    case 'chaves_api': return [['gravadas', 'Gravadas'], ['removidas', 'Removidas']].filter(([k]) => d[k] && d[k].length).map(([k, l]) => t(l) + ': ' + d[k].map(p => KEY_INFO[p] ? KEY_INFO[p].name : p).join(', ')).join('; ');
    case 'revisao_excluida': return d.nome + ': ' + t('{a} artigos, {b} decisões', { a: d.artigos, b: d.decisoes });
    case 'publicacao': return 'Decisões e comentários liberados para todos os revisores';
    case 'despublicacao': return 'Cada revisor volta a ver apenas o que escolheu';
    default: return '';
  }
}
async function loadLog(reset) {
  const L = S.log, p = new URLSearchParams({ limit: '100', offset: reset ? '0' : String(L.rows.length) });
  for (const [k, v] of Object.entries(L.f)) if (v) p.set(k, v);
  const r = await api(R('/log?') + p);
  L.rows = reset ? r.rows : L.rows.concat(r.rows); L.total = r.total;
}
function viewLog(main) {
  const tab = S.logTab || 'alteracoes';
  main.append(el('div', { class: 'row logtabs' }, seg([['alteracoes', 'Alterações'], ['acessos', 'Acessos']], () => tab, v => { S.logTab = v; render(); })));
  if (tab === 'acessos') {
    const box = el('div');
    main.append(el('p', { class: 'meta' }, 'Entradas, visitas, saídas e trocas de senha das pessoas desta revisão. Uma nova visita é registrada quando a pessoa volta depois de 30 minutos sem usar o sistema.'), box);
    accessPanel(box, { review: String(S.rid) });
    return;
  }
  const L = S.log;
  const tbody = el('tbody'); const count = el('div', { class: 'count' }); const more = el('div', { class: 'row' });
  const draw = () => {
    count.textContent = t('{a} de {b} registros', { a: L.rows.length, b: L.total });
    tbody.replaceChildren(...L.rows.map(r => el('tr', null,
      el('td', { class: 'nw' }, fmt(r.ts)),
      el('td', null, r.actor || 'Sistema', r.behalf ? el('div', { class: 'meta' }, t('em nome de {nome}', { nome: r.behalf })) : null),
      el('td', null, ACTION[r.action] || r.action),
      el('td', null, r.art ? el('a', { href: '#/r/' + S.rid + '/triagem', onclick: (e) => { e.preventDefault(); S.f = { ...FILTERS(), q: r.art }; go('#/r/' + S.rid + '/triagem'); } }, r.art) : '—',
        r.title ? el('div', { class: 'meta' }, r.title.length > 90 ? r.title.slice(0, 90) + '…' : r.title) : null),
      el('td', null, describe(r)))));
    put(more, L.rows.length < L.total ? el('button', { class: 'btn', type: 'button', onclick: async () => { try { await loadLog(false); draw(); } catch (e) { toast(e.message, true); } } }, 'Carregar mais') : null);
  };
  const reload = async () => { try { await loadLog(true); draw(); } catch (e) { toast(e.message, true); } };
  const us = el('select', { 'aria-label': 'Pessoa' }, el('option', { value: '' }, 'Todas'), S.rb.members.map(u => el('option', { value: u.id }, u.name)));
  us.value = L.f.user; us.addEventListener('change', () => { L.f.user = us.value; reload(); });
  const acts = me().canAdmin ? Object.keys(ACTION) : PUBLIC_ACTIONS;
  const as = el('select', { 'aria-label': 'Ação' }, el('option', { value: '' }, 'Todas'), acts.map(k => el('option', { value: k }, ACTION[k])));
  as.value = L.f.action; as.addEventListener('change', () => { L.f.action = as.value; reload(); });
  const q = el('input', { type: 'search', placeholder: 'artigo, código ART, texto…', value: L.f.q, 'aria-label': 'Buscar no log' });
  let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { L.f.q = q.value.trim(); reload(); }, 250); });
  const note = 'Você vê todos os registros desta revisão. Só administradores têm acesso ao log.';
  main.append(
    el('div', { class: 'toolbar' }, el('div', { class: 'filters' }, el('div', { class: 'f grow' }, el('label', null, 'Busca'), q), el('div', { class: 'f' }, el('label', null, 'Pessoa'), us), el('div', { class: 'f' }, el('label', null, 'Ação'), as))),
    el('p', { class: 'meta' }, note),
    count, el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Data e hora', 'Quem', 'Ação', 'Artigo', 'Detalhe'].map(h => el('th', null, h)))), tbody)), more);
  reload();
}

// Acessos: resumo por pessoa e lista filtrável. scope = { review: id } (admin da revisão) ou {} (admin master: todas as contas).
function accessPanel(box, scope) {
  const f = { user: '', type: '', from: '', to: '' };
  let rows = [], total = 0, people = [];
  const nameOf = (u) => { const p = people.find(x => x.username.toLowerCase() === String(u || '').toLowerCase()); return p ? p.name : null; };
  const params = (extra) => { const p = new URLSearchParams({ ...scope, ...extra }); for (const [k, v] of Object.entries(f)) if (v) p.set(k, v); return p; };
  const load = async (reset) => {
    const r = await api('/api/access?' + params({ limit: '100', offset: reset ? '0' : String(rows.length) }));
    rows = reset ? r.rows : rows.concat(r.rows); total = r.total; people = r.people;
  };
  const sumBody = el('tbody'), evBody = el('tbody'), count = el('div', { class: 'count' }), more = el('div', { class: 'row' });
  const us = el('select', { 'aria-label': 'Pessoa' });
  const ty = el('select', { 'aria-label': 'Evento' }, el('option', { value: '' }, 'Todos'), Object.entries(ACCESS).map(([k, n]) => el('option', { value: k }, n)));
  const from = el('input', { type: 'date', 'aria-label': 'De' }), to = el('input', { type: 'date', 'aria-label': 'Até' });
  const csvLink = el('a', { class: 'btn', download: '' }, 'Baixar acessos (CSV)');
  const status = (p) => !p.active ? 'Conta desativada' : p.mustChange ? 'Ainda não criou a própria senha' : p.lastSeen ? '' : 'Nunca entrou';
  const draw = () => {
    const keep = us.value;
    put(us, el('option', { value: '' }, 'Todas'), people.map(p => el('option', { value: p.username }, p.name + ' (' + p.username + ')')));
    us.value = keep || f.user;
    put(sumBody, people.map(p => el('tr', null,
      el('td', null, el('button', { type: 'button', class: 'linkbtn', title: t('Ver só os acessos de {nome}', { nome: p.name }), onclick: () => { f.user = p.username; us.value = p.username; reload(); } }, p.name), el('div', { class: 'meta' }, p.username)),
      el('td', { class: 'nw' }, p.lastSeen ? fmt(p.lastSeen) : '—'),
      el('td', { class: 'nw' }, String(p.visits)),
      el('td', { class: 'nw' + (p.fails ? ' warnnum' : '') }, String(p.fails)),
      el('td', null, el('span', { class: 'meta' }, status(p))))));
    count.textContent = t('{a} de {b} registros', { a: rows.length, b: total });
    put(evBody, rows.map(r => el('tr', null,
      el('td', { class: 'nw' }, fmt(r.ts)),
      el('td', null, nameOf(r.username) || r.username || '—', el('div', { class: 'meta' }, r.username ? (nameOf(r.username) ? r.username : t('usuário inexistente')) : '')),
      el('td', { class: r.action === 'login_falhou' ? 'warnnum' : null }, ACCESS[r.action] || r.action, r.by ? el('div', { class: 'meta' }, t('por {nome}', { nome: r.by })) : null),
      el('td', null, r.disp || '—'),
      el('td', { class: 'nw' }, r.ip || '—'))));
    put(more, rows.length < total ? el('button', { class: 'btn', type: 'button', onclick: async () => { try { await load(false); draw(); } catch (e) { toast(e.message, true); } } }, 'Carregar mais') : null);
    csvLink.href = '/api/access.csv?' + params({});
  };
  const reload = async () => { try { await load(true); draw(); } catch (e) { put(box, el('p', { class: 'err' }, e.message)); } };
  us.addEventListener('change', () => { f.user = us.value; reload(); });
  ty.addEventListener('change', () => { f.type = ty.value; reload(); });
  from.addEventListener('change', () => { f.from = from.value; reload(); });
  to.addEventListener('change', () => { f.to = to.value; reload(); });
  put(box,
    el('h3', { class: 'sub' }, 'Por pessoa'),
    el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Pessoa', 'Último uso', 'Visitas (30 dias)', 'Senha incorreta (30 dias)', 'Situação'].map(h => el('th', null, h)))), sumBody)),
    el('h3', { class: 'sub' }, 'Registro de acessos'),
    el('div', { class: 'toolbar' }, el('div', { class: 'filters' },
      el('div', { class: 'f' }, el('label', null, 'Pessoa'), us), el('div', { class: 'f' }, el('label', null, 'Evento'), ty),
      el('div', { class: 'f' }, el('label', null, 'De'), from), el('div', { class: 'f' }, el('label', null, 'Até'), to), csvLink)),
    count, el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Data e hora', 'Pessoa', 'Evento', 'Navegador', 'IP'].map(h => el('th', null, h)))), evBody)), more);
  reload();
}

/* ---------- artigos: importação e duplicados ---------- */
function viewArticles(main) {
  const impBox = el('div');
  const dupBox = el('div');
  const histBox = el('div');
  const absBox = el('div', { class: 'panel' });
  const input = el('input', { type: 'file', id: 'bibf', multiple: true, accept: '.bib,.bibtex,text/x-bibtex,text/plain', class: 'file' });
  const pick = el('label', { class: 'drop', for: 'bibf' }, input,
    el('b', null, 'Escolher arquivos .bib'), el('span', null, 'Um ou vários de uma vez (Scopus, Web of Science, PubMed via Zotero, IEEE…)'));
  const chosen = el('div', { class: 'meta' });
  input.addEventListener('change', () => { chosen.textContent = input.files.length ? [...input.files].map(f => f.name).join(', ') : ''; analyze.disabled = !input.files.length; impBox.replaceChildren(); });
  const analyze = el('button', { class: 'btn pri', type: 'button', disabled: true, onclick: async () => {
    analyze.disabled = true; analyze.textContent = t('Analisando…');
    try {
      const files = await Promise.all([...input.files].map(async f => ({ name: f.name, text: await f.text() })));
      const p = await api(R('/import/preview'), { method: 'POST', body: { files } });
      renderPreview(impBox, files, p);
    } catch (e) { toast(e.message, true); }
    analyze.disabled = false; analyze.textContent = t('Analisar arquivos');
  } }, 'Analisar arquivos');
  main.append(
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Importar referências'),
      el('p', { class: 'meta' }, 'Antes de importar, o sistema compara cada referência com as que já estão na revisão e com as dos outros arquivos enviados, pelo título, pelo início do resumo e pelo DOI. Você decide o que entra.'),
      pick, chosen, el('div', { class: 'row' }, analyze), impBox),
    absBox,
    el('div', { class: 'panel' }, el('div', { class: 'sechead' }, el('h2', { class: 'sec' }, 'Duplicados na revisão'),
      el('button', { class: 'btn', type: 'button', onclick: () => loadDups(dupBox) }, 'Procurar duplicados')),
      el('p', { class: 'meta' }, 'Procura artigos repetidos entre os que já estão na triagem. O duplicado sai da triagem, mas continua guardado e pode ser restaurado.'),
      dupBox),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Importações anteriores'), histBox));
  loadDups(dupBox, true);
  loadHistory(histBox);
  drawAbstracts(absBox);
}

function renderPreview(box, files, p) {
  const skip = new Set(p.entries.filter(e => e.dup).map(e => e.i));
  const dups = p.entries.filter(e => e.dup), fresh = p.entries.filter(e => !e.dup);
  const ex = dups.filter(e => e.dup.kind === 'existing').length, bt = dups.length - ex;
  const fills = dups.filter(e => e.dup.fills).length;
  const go = el('button', { class: 'btn pri', type: 'button' });
  // O resumo vem do próprio .bib; só as referências sem resumo (e com DOI) vão para a busca pelo DOI.
  const fetchCb = el('input', { type: 'checkbox', id: 'fetchmiss' }); fetchCb.checked = false;
  const absInfo = el('div', { class: 'absopt' });
  const upd = () => {
    const n = p.total - skip.size;
    // Mesmo sem nada novo, as que já estão na revisão (e ficam de fora) completam resumo e autores que faltam.
    const k = dups.filter(e => skip.has(e.i) && e.dup.kind === 'existing' && (e.dup.fills || e.dup.fillsAuthors)).length;
    go.textContent = n ? t('Importar {x}', { x: plural(n, 'referência', 'referências') })
      : k ? (k === 1 ? t('Completar 1 artigo que já está na revisão') : t('Completar {n} artigos que já estão na revisão', { n: k }))
      : t('Nada para importar');
    go.disabled = !n && !k;
    const chosen = p.entries.filter(e => !skip.has(e.i));
    const noAbs = chosen.filter(e => !e.abstract), withDoi = noAbs.filter(e => e.doi).length;
    if (!chosen.length) { put(absInfo); return; }
    put(absInfo, el('p', null, el('b', null, plural(chosen.length - noAbs.length, 'referência traz', 'referências trazem')), t(' o resumo no próprio .bib') +
        (noAbs.length ? t('; {x} sem', { x: plural(noAbs.length, 'vem', 'vêm') }) + (withDoi < noAbs.length ? t(' ({n} sem DOI, que só um outro .bib completa)', { n: noAbs.length - withDoi }) : '') + '.' : '.')),
      withDoi ? el('label', { class: 'chk', for: 'fetchmiss' }, fetchCb, t('Depois de importar, buscar pelo DOI só {o} ({tempo}, em segundo plano)', { o: withDoi === 1 ? t('o resumo que falta') : t('os {n} resumos que faltam', { n: withDoi }), tempo: dur(absEta(withDoi)) })) : null);
  };
  const row = (e) => {
    const cb = el('input', { type: 'checkbox', 'aria-label': 'Importar' }); cb.checked = !skip.has(e.i);
    cb.addEventListener('change', () => { cb.checked ? skip.delete(e.i) : skip.add(e.i); upd(); });
    return el('label', { class: 'irow' + (e.dup ? ' dup' : '') }, cb,
      el('div', null, el('div', { class: 'it' }, e.title),
        el('div', { class: 'meta' }, [e.authors, e.journal, e.year, e.file].filter(Boolean).join('; ')),
        e.dup ? el('div', { class: 'why' }, e.dup.kind === 'existing' ? t('Já está na revisão como {ref}: ', { ref: e.dup.ref }) : t('Repete outra referência enviada ({f}): ', { f: e.dup.file }), el('i', null, e.dup.title), el('span', { class: 'reason' }, e.dup.reason)) : null,
        e.dup && e.dup.fills ? el('div', { class: 'fills' }, t('Se não for importada, o resumo dela completa o de {ref}, que está sem resumo.', { ref: e.dup.ref })) : null));
  };
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      const r = await api(R('/import'), { method: 'POST', body: { files, skip: [...skip], fetchMissing: fetchCb.checked } });
      if (!r.added) toast(r.completed ? plural(r.completed, 'resumo completado', 'resumos completados') + '.' : t('Autores completados.'));
      else toast(t('{a}, {b} com resumo do .bib', { a: plural(r.added, 'artigo importado', 'artigos importados'), b: r.withAbstract }) + (r.completed ? ', ' + plural(r.completed, 'resumo completado', 'resumos completados') : '') +
        (r.queued ? t('. Buscando {x} pelo DOI ({tempo}).', { x: plural(r.queued, 'resumo', 'resumos'), tempo: dur(r.eta) }) : '.'), false, r.queued ? 6000 : 2500);
      await reloadReview(); render();
    } catch (e) { toast(e.message, true); upd(); }
  });
  upd();
  box.replaceChildren(el('div', { class: 'preview' },
    el('div', { class: 'sumrow' },
      el('div', null, el('b', null, p.total), el('span', null, 'referências lidas')),
      el('div', { class: 'ok' }, el('b', null, fresh.length), el('span', null, 'novas')),
      el('div', { class: 'warn' }, el('b', null, ex), el('span', null, 'já na revisão')),
      el('div', { class: 'warn' }, el('b', null, bt), el('span', null, 'repetidas entre arquivos')),
      fills ? el('div', { class: 'ok' }, el('b', null, fills), el('span', null, 'completam resumos')) : null,
      p.skipped ? el('div', null, el('b', null, p.skipped), el('span', null, 'sem título, ignoradas')) : null),
    dups.length ? el('div', null, el('h3', null, 'Possíveis duplicados'), el('p', { class: 'meta' }, 'Desmarcados: não serão importados. Marque os que forem artigos diferentes.'), el('div', { class: 'ilist' }, dups.map(row))) : null,
    fresh.length ? el('details', { open: fresh.length <= 30 }, el('summary', null, t('Referências novas ({n})', { n: fresh.length })), el('div', { class: 'ilist' }, fresh.map(row))) : null,
    absInfo, el('div', { class: 'row' }, go)));
}

let absPoll;
async function drawAbstracts(box) {
  clearTimeout(absPoll);
  let d;
  try { d = await api(R('/abstracts')); } catch (e) { put(box, el('p', { class: 'err' }, e.message)); return; }
  const j = d.job;
  const have = d.total - d.missing;
  let runLine = null;
  if (j && j.running) {
    const end = new Date(new Date(j.started_at).getTime() + j.eta * 1000);
    runLine = el('p', { class: 'running' }, t(j.origin === 'importacao' ? 'Buscando os resumos que faltaram na importação' : 'Buscando') + (j.phase ? t(', agora no {f}', { f: j.phase }) : '') + '. ',
      el('b', null, plural(j.found, 'resumo encontrado', 'resumos encontrados')), t(' de {n} procurados. Começou às {h}', { n: j.total, h: hhmm(new Date(j.started_at)) }) +
      (end > new Date() ? t('; termina até {h}.', { h: hhmm(end) }) : t('; está quase no fim.')));
  }
  put(box, el('h2', { class: 'sec' }, 'Resumos'),
    el('p', { class: 'meta' }, 'Para buscar o resumo de um artigo pelo DOI (no OpenAlex, no PubMed, no Semantic Scholar e no Crossref), use o botão no próprio artigo, na triagem. Outra forma é reimportar um .bib com resumos: as referências que já estão na revisão completam o que falta.'),
    el('div', { class: 'prog' }, el('div', { class: 'prog-txt' }, el('span', null, 'Com resumo'), el('b', null, have, el('small', null, t(' de {n}', { n: d.total })))), trace(d.total ? have / d.total * 100 : 0, 'Artigos com resumo')),
    el('p', null, d.missing ? [el('b', null, plural(d.missing, 'artigo sem resumo', 'artigos sem resumo')), ', ' + (d.withDoi === d.missing ? t('todos com DOI.') : t('{n} com DOI. Os sem DOI só podem ser completados por .bib.', { n: d.withDoi }))] : 'Todos os artigos têm resumo.'),
    runLine,
    j && !j.running ? el('p', { class: 'meta' }, t('Última busca ({d}): {a} de {b} encontrados', { d: fmt(j.finished_at), a: j.found, b: j.total }) +
      (Object.keys(j.stats).length ? ' (' + Object.entries(j.stats).map(([k, v]) => k + ' ' + v).join(', ') + ')' : '') + '.' + (j.errors.length ? t(' Falhas: {e}.', { e: j.errors.join('; ') }) : '')) : null);
  if (j && j.running) absPoll = setTimeout(async () => {
    if (!box.isConnected) return;
    drawAbstracts(box);
  }, 2000);
  else if (j && j.finished_at && box._wasRunning) { toast(plural(j.found, 'resumo encontrado', 'resumos encontrados') + '.'); try { await reloadReview(); } catch { /* */ } }
  box._wasRunning = !!(j && j.running);
}

async function loadDups(box, quiet) {
  if (!quiet) box.replaceChildren(el('p', { class: 'meta' }, 'Procurando…'));
  let d;
  try { d = await api(R('/duplicates')); } catch (e) { box.replaceChildren(el('p', { class: 'err' }, e.message)); return; }
  const act = async (body, msg) => { try { await api(R('/duplicates'), { method: 'POST', body }); toast(msg); await reloadReview(); loadDups(box); } catch (e) { toast(e.message, true); } };
  const groups = d.groups.map(g => el('div', { class: 'dupgrp' },
    el('div', { class: 'dupwhy' }, g.reasons.map(r => el('span', { class: 'reason' }, r))),
    el('div', { class: 'dupcols' }, g.articles.map(a => el('div', { class: 'dupa' },
      el('div', { class: 'meta' }, el('span', { class: 'art' }, a.art), [a.year, a.journal, a.source].filter(Boolean).join('; ')),
      el('div', { class: 'it' }, a.title),
      a.authors ? el('div', { class: 'meta' }, a.authors.split('; ').slice(0, 3).join('; ')) : null,
      a.doi ? el('div', { class: 'meta' }, 'DOI ' + a.doi) : null,
      a.abstract ? el('div', { class: 'abs clamp' }, a.abstract) : el('div', { class: 'meta' }, 'Sem resumo'),
      el('div', { class: 'meta' }, plural(a.decisions, 'decisão', 'decisões') + ', ' + plural(a.comments, 'comentário', 'comentários')),
      el('button', { class: 'btn sm', type: 'button', onclick: async () => {
        const others = g.articles.filter(x => x.id !== a.id);
        if (!(await confirmDlg(t('Manter {art}', { art: a.art }), t('Os outros ({lista}) saem da triagem como duplicados. As decisões deles ficam guardadas e dá para restaurar depois.', { lista: others.map(x => x.art).join(', ') }), 'Manter este'))) return;
        act({ keep: a.id, remove: others.map(x => x.id) }, 'Duplicados removidos da triagem.');
      } }, 'Manter este')))),
    el('div', { class: 'row' }, el('button', { class: 'btn quiet sm', type: 'button', onclick: () => act({ ignore: g.articles.map(x => x.id) }, 'Marcados como artigos diferentes.') }, 'Não são duplicados'))));
  put(box,
    d.groups.length ? el('p', null, el('b', null, plural(d.groups.length, 'grupo', 'grupos') + t(' de possíveis duplicados.'))) : el('p', { class: 'meta ok' }, quiet ? 'Nenhum duplicado encontrado na última verificação.' : 'Nenhum duplicado encontrado.'),
    groups,
    d.hidden.length ? el('details', null, el('summary', null, t('Marcados como duplicados ({n})', { n: d.hidden.length })),
      el('div', { class: 'tw' }, el('table', null, el('tbody', null, d.hidden.map(h => el('tr', null, el('td', { class: 'nw' }, h.art), el('td', null, h.title), el('td', { class: 'nw' }, t('duplicado de {x}', { x: h.keep_art || '?' })),
        el('td', null, el('button', { class: 'btn sm', type: 'button', onclick: async () => {
          try { await api(R('/duplicates/restore'), { method: 'POST', body: { id: h.id } }); toast(t('{art} voltou para a triagem.', { art: h.art })); await reloadReview(); loadDups(box); } catch (e) { toast(e.message, true); }
        } }, 'Restaurar')))))))) : null);
}

async function loadHistory(box) {
  try {
    const r = await api(R('/imports'));
    box.replaceChildren(r.imports.length ? el('div', { class: 'tw' }, el('table', null,
      el('thead', null, el('tr', null, ['Data', 'Quem', 'Arquivos', 'Lidas', 'Importadas', 'Ignoradas'].map(h => el('th', null, h)))),
      el('tbody', null, r.imports.map(i => el('tr', null, el('td', { class: 'nw' }, fmt(i.ts)), el('td', null, i.user || '—'), el('td', null, i.files.join(', ')),
        el('td', { class: 'nw' }, i.entries), el('td', { class: 'nw' }, i.added), el('td', { class: 'nw' }, i.skipped)))))) : el('p', { class: 'meta' }, 'Nenhuma importação de BibTeX ainda.'));
  } catch (e) { box.replaceChildren(el('p', { class: 'err' }, e.message)); }
}

/* ---------- configuração da revisão ---------- */
async function viewConfig(main) {
  const rev = S.rb.review;
  const name = el('input', { type: 'text', maxlength: '200', value: rev.name });
  const desc = el('textarea', { maxlength: '4000', rows: '3' }); desc.value = rev.description;
  const about = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Sobre a revisão'),
    el('div', { class: 'stack-form' }, field('Nome', name), field('Descrição', desc)),
    el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', onclick: async () => {
      try { await api(R(), { method: 'PATCH', body: { name: name.value, description: desc.value } }); S.rb.review.name = name.value.trim(); S.rb.review.description = desc.value.trim(); toast('Revisão atualizada.'); render(); }
      catch (e) { toast(e.message, true); }
    } }, 'Salvar')));

  const pub = el('div', { class: 'panel' });
  const drawPub = () => {
    const on = S.rb.review.published;
    pub.replaceChildren(el('h2', { class: 'sec' }, 'Publicação dos resultados'),
      el('p', null, 'Situação: ', el('span', { class: 'stat ' + (on ? 'on' : 'off') }, on ? 'Publicado' : 'Não publicado')),
      el('p', { class: 'meta' }, on ? 'Todos os revisores veem decisões, códigos, comentários e a situação final de cada artigo. As decisões estão travadas: ninguém altera, nem o administrador, até desfazer a publicação.' : 'Cada revisor vê somente as próprias decisões e comentários. Administradores e visualizadores veem tudo.'),
      el('button', { class: 'btn ' + (on ? '' : 'pri'), type: 'button', onclick: async () => {
        if (!(await confirmDlg(on ? 'Desfazer publicação' : 'Publicar resultados',
          on ? 'Os revisores voltarão a ver apenas o que escolheram. Confirmar?' : 'A partir de agora todos os revisores poderão ver as decisões e comentários uns dos outros, e ninguém poderá alterar as decisões, nem você, até desfazer a publicação. Confirmar?', on ? 'Despublicar' : 'Publicar'))) return;
        try { await api(R(), { method: 'PATCH', body: { published: !on } }); await reloadReview(); toast(on ? 'Publicação desfeita.' : 'Resultados publicados.'); render(); }
        catch (e) { toast(e.message, true); }
      } }, on ? 'Desfazer publicação' : 'Publicar para todos'));
  };
  drawPub();

  const people = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Pessoas'), el('p', { class: 'meta' }, 'Carregando…'));
  const ce = criteriaEditor(S.rb.criteria);
  const crit = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Critérios de elegibilidade'),
    el('p', { class: 'meta' }, 'Os códigos (I1, E3…) não mudam ao editar o texto. Critérios já usados em alguma decisão não podem ser removidos.'),
    ce.node,
    el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', onclick: async () => {
      try { const r = await api(R('/criteria'), { method: 'PUT', body: { criteria: ce.get() } }); S.rb.criteria = r.criteria; toast('Critérios salvos.'); render(); }
      catch (e) { toast(e.message, true); }
    } }, 'Salvar critérios')));
  const exp = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Exportação'),
    el('div', { class: 'row' }, el('a', { class: 'btn', href: R('/export/decisoes.csv'), download: '' }, 'Baixar decisões (CSV)'), el('a', { class: 'btn', href: R('/export/log.csv'), download: '' }, 'Baixar log da revisão (CSV)')),
    el('p', { class: 'meta' }, 'Uma linha por artigo, com a decisão e os códigos de cada revisor e a situação final.'));
  const keys = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Chaves de API para buscar resumos'), el('p', { class: 'meta' }, 'Carregando…'));
  main.append(about, people, crit, keys, pub, exp);
  drawPeople(people);
  drawKeys(keys);
}

/* ----- chaves de API das bases de resumos ----- */
const KEY_INFO = {
  openalex: { name: 'OpenAlex', url: 'https://help.openalex.org/api/authentication/', link: 'Como obter a chave do OpenAlex', type: 'password',
    text: 'Catálogo aberto de trabalhos acadêmicos e primeira base consultada. A chave é gratuita: crie uma conta no OpenAlex e copie a chave em Settings → API key. Com ela, o limite diário de uso fica 10 vezes maior.' },
  ncbi: { name: 'PubMed (NCBI)', url: 'https://support.nlm.nih.gov/kbArticle/?pn=KA-05317', link: 'Como obter a chave do NCBI', type: 'password',
    text: 'Base biomédica da Biblioteca Nacional de Medicina dos EUA. A chave é gratuita: entre na sua conta NCBI, abra Account Settings e, em API Key Management, clique em Create an API Key. Sem chave, o limite é de 3 consultas por segundo; com ela, 10.' },
  s2: { name: 'Semantic Scholar', url: 'https://www.semanticscholar.org/product/api', link: 'Pedir a chave do Semantic Scholar', type: 'password',
    text: 'Base do Allen Institute for AI. A chave é pedida por um formulário na página da API e a aprovação pode levar alguns dias. Sem chave, as consultas dividem o limite com todos os usuários anônimos e às vezes são recusadas.' },
  crossrefMailto: { name: 'Crossref', url: 'https://www.crossref.org/documentation/retrieve-metadata/rest-api/tips-for-using-the-crossref-rest-api/', link: 'Recomendações do Crossref', type: 'email',
    text: 'Registro oficial dos DOIs e última base consultada. Não usa chave: basta um e-mail de contato, enviado junto com as consultas, que as coloca no grupo "polite", mais estável.' },
};
async function drawKeys(box) {
  let data;
  try { data = await api(R('/apikeys')); } catch (e) { box.replaceChildren(el('h2', { class: 'sec' }, 'Chaves de API para buscar resumos'), el('p', { class: 'err' }, e.message)); return; }
  const put = async (keys, msg) => {
    try { await api(R('/apikeys'), { method: 'PUT', body: { keys } }); toast(msg); drawKeys(box); }
    catch (e) { toast(e.message, true); }
  };
  const row = (k) => {
    const info = KEY_INFO[k.provider];
    if (!info) return null;
    const id = 'key-' + k.provider;
    const isMail = info.type === 'email';
    const inp = el('input', { type: info.type, id, autocomplete: info.type === 'password' ? 'new-password' : 'off', 'data-1p-ignore': '', 'data-lpignore': 'true', spellcheck: 'false', autocapitalize: 'none', maxlength: '254',
      placeholder: k.set ? (isMail ? 'Novo e-mail, para trocar' : 'Nova chave, para trocar') : (isMail ? 'E-mail de contato' : 'Cole a chave aqui') });
    const status = k.set
      ? el('span', { class: 'stat on' }, t('Configurada: {h}', { h: k.hint }))
      : el('span', { class: 'stat off' }, k.server ? 'Usando a do servidor' : 'Não configurada');
    const save = el('button', { class: 'btn pri sm', type: 'submit' }, 'Salvar');
    const submit = (e) => {
      e.preventDefault();
      const v = inp.value.trim();
      if (!v) { inp.focus(); return; }
      put({ [k.provider]: v }, isMail ? 'E-mail salvo.' : 'Chave salva.');
    };
    const del = k.set ? el('button', { class: 'btn quiet sm', type: 'button', onclick: async () => {
      if (!(await confirmDlg(t('Remover {nome}', { nome: info.name }), isMail ? 'O e-mail deixa de ser enviado ao Crossref nas buscas desta revisão.' : 'A chave é apagada do servidor e as buscas desta revisão voltam a usar o limite sem chave.', 'Remover'))) return;
      put({ [k.provider]: null }, isMail ? 'E-mail removido.' : 'Chave removida.');
    } }, 'Remover') : null;
    return el('li', { class: 'keyrow' },
      el('div', { class: 'keyhead' }, el('h3', null, info.name), status),
      el('p', null, info.text),
      el('p', { class: 'keylink' }, el('a', { href: info.url, target: '_blank', rel: 'noopener noreferrer' }, info.link), el('span', { class: 'meta' }, ' ' + new URL(info.url).host)),
      k.set && k.updated_at ? el('p', { class: 'meta' }, t('Alterada por {nome} em {d}.', { nome: k.updated_by || '—', d: fmt(k.updated_at) })) : null,
      el('label', { class: 'sr', for: id }, isMail ? t('E-mail de contato do {nome}', { nome: info.name }) : t('Chave do {nome}', { nome: info.name })),
      el('form', { class: 'keyform', autocomplete: 'off', onsubmit: submit }, inp, save, del));
  };
  box.replaceChildren(el('h2', { class: 'sec' }, 'Chaves de API para buscar resumos'),
    el('p', null, 'O botão "Buscar resumo pelo DOI" consulta quatro bases públicas, nesta ordem: OpenAlex, PubMed, Semantic Scholar e Crossref. Todas funcionam sem chave, mas com limites menores; com chave, as consultas são recusadas com menos frequência.'),
    el('p', { class: 'meta' }, t('Fila: as consultas saem uma de cada vez, no máximo uma chamada a cada {s} s, somando todas as bases e todas as revisões. Por isso a busca de um artigo pode levar alguns segundos.', { s: (Math.max(data.gapMs, 1) / 1000).toLocaleString(LANG) })),
    el('p', { class: 'meta' }, 'Segurança: cada chave fica guardada cifrada no servidor e nunca volta para o navegador; aqui aparece só o final dela. Para trocar, cole a nova e salve.'),
    el('ul', { class: 'keylist' }, data.keys.map(row)));
}

async function drawPeople(box) {
  let data;
  try { data = await api(R('/members')); } catch (e) { box.replaceChildren(el('p', { class: 'err' }, e.message)); return; }
  const refresh = async (msg) => { if (msg) toast(msg); try { await reloadReview(); } catch (e) { toast(e.message, true); } drawPeople(box); };
  const patch = async (id, body, ok = 'Papel atualizado.') => { try { await api(R('/members/' + id), { method: 'PATCH', body }); if (body.name) renamedSelf(id, body.name); refresh(ok); } catch (e) { toast(e.message, true); drawPeople(box); } };
  const rows = data.members.map(u => {
    const role = el('select', { 'aria-label': t('Papel de {nome}', { nome: u.name }) }, Object.entries(ROLE).map(([k, n]) => el('option', { value: k }, n))); role.value = u.role;
    role.addEventListener('change', () => patch(u.id, { role: role.value }));
    const tb = el('input', { type: 'checkbox', 'aria-label': 'Desempate', disabled: u.role === 'viewer' }); tb.checked = u.tiebreaker;
    tb.addEventListener('change', () => patch(u.id, { tiebreaker: tb.checked }));
    const sc = el('input', { type: 'checkbox', 'aria-label': 'Faz triagem' }); sc.checked = u.screens;
    sc.addEventListener('change', () => patch(u.id, { screens: sc.checked }));
    const rm = el('button', { class: 'btn quiet sm', type: 'button', onclick: async () => {
      if (!(await confirmDlg(t('Remover {nome}', { nome: u.name }), t('{nome} deixa de ver esta revisão. As decisões e comentários já feitos ficam guardados no log, mas deixam de contar no consenso.', { nome: u.name }), 'Remover'))) return;
      try { await api(R('/members/' + u.id), { method: 'DELETE' }); refresh(t('{nome} saiu da revisão.', { nome: u.name })); if (u.id === S.user.id && !S.user.master) go('#/'); } catch (e) { toast(e.message, true); }
    } }, 'Remover');
    const rn = u.master && !S.user.master ? null : el('button', { class: 'btn quiet sm', type: 'button', onclick: async () => {
      const v = await askName(u); if (v) patch(u.id, { name: v }, 'Nome atualizado.');
    } }, 'Editar nome');
    const rs = u.id === S.user.id || (!S.user.master && (u.master || u.role === 'admin')) ? null : el('button', { class: 'btn quiet sm', type: 'button', onclick: async () => {
      const pw = await askNewPassword(u); if (!pw) return;
      try { await api(R('/members/' + u.id + '/password'), { method: 'POST', body: { password: pw } }); toast('Senha redefinida. As sessões dessa pessoa foram encerradas.'); }
      catch (e) { toast(e.message, true); }
    } }, 'Redefinir senha');
    return el('tr', null, el('td', null, u.name, el('div', { class: 'meta' }, u.username + (u.active ? '' : t(' (conta desativada)')))), el('td', null, role),
      el('td', null, tb), el('td', null, u.role === 'admin' ? sc : el('span', { class: 'meta' }, u.role === 'reviewer' ? 'sim' : 'não')),
      el('td', { class: 'nw' }, u.decisions + ' / ' + data.total), el('td', { class: 'nw' }, u.comments), el('td', null, el('div', { class: 'row' }, rn, rs, rm)));
  });
  const nu = { username: el('input', { type: 'text', autocapitalize: 'none', maxlength: '32', placeholder: 'ex.: maria.silva' }), role: el('select', null, Object.entries(ROLE).map(([k, n]) => el('option', { value: k }, n))),
    tb: el('input', { type: 'checkbox', id: 'ntb' }), name: el('input', { type: 'text', maxlength: '80' }), password: el('input', { type: 'text', value: randomPw(), autocomplete: 'off' }) };
  nu.role.value = 'reviewer';
  nu.role.addEventListener('change', () => { nu.tb.disabled = nu.role.value === 'viewer'; if (nu.tb.disabled) nu.tb.checked = false; });
  const add = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
    const isNew = !!nu.name.value.trim();
    try {
      const r = await api(R('/members'), { method: 'POST', body: { username: nu.username.value, role: nu.role.value, tiebreaker: nu.tb.checked, name: isNew ? nu.name.value : undefined, password: isNew ? nu.password.value : undefined } });
      if (r.created) await dialog('Conta criada', [t('Usuário: {u}', { u: nu.username.value.trim() }), el('br'), t('Senha inicial: {p}', { p: nu.password.value }), el('br'), 'Anote agora e envie à pessoa. No primeiro acesso, ela terá de criar uma senha própria.'], [{ label: 'Ok', value: true, cls: 'pri' }]);
      refresh('Pessoa adicionada.');
    } catch (e) { toast(e.message, true); }
  } }, 'Adicionar');
  box.replaceChildren(el('h2', { class: 'sec' }, 'Pessoas'),
    el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Nome', 'Papel', 'Desempate', 'Faz triagem', 'Decisões', 'Comentários', ''].map(h => el('th', null, h)))), el('tbody', null, rows))),
    el('p', { class: 'meta' }, 'Administradores gerenciam a revisão e, se marcado, também fazem triagem. Revisores de desempate decidem só os conflitos. Visualizadores acompanham tudo sem alterar nada.'),
    el('h3', { class: 'sub' }, 'Adicionar pessoa'),
    el('div', { class: 'formgrid' }, field('Usuário', nu.username), field('Papel', nu.role), el('label', { class: 'chk', for: 'ntb' }, nu.tb, 'Desempate')),
    el('details', { class: 'leg' }, el('summary', null, 'A pessoa ainda não tem conta? Crie aqui'),
      el('div', { class: 'formgrid' }, field('Nome completo', nu.name), field('Senha inicial', nu.password, 'Mínimo de 8 caracteres.'))),
    el('div', { class: 'row' }, add));
}

// Janela para mudar o nome de uma conta; o usuário de acesso aparece só para leitura. Devolve o novo nome ou null.
async function askName(u) {
  const nm = el('input', { type: 'text', value: u.name, maxlength: '80', autocomplete: 'off' });
  const login = el('input', { type: 'text', value: u.username, readonly: '', tabindex: '-1' });
  const ok = await dialog(t('Editar nome de {nome}', { nome: u.name }), [field('Usuário', login, 'O usuário de acesso não muda.'), field('Nome', nm)], [{ label: 'Cancelar', value: false }, { label: 'Salvar', value: true, cls: 'pri' }]);
  const v = nm.value.trim();
  if (!ok || v === u.name) return null;
  if (!v) { toast(t('Informe um nome.'), true); return null; }
  return v;
}
const renamedSelf = (id, v) => { if (id === S.user.id) S.user.name = v; };
// Janela para redefinir a senha; já vem com uma senha aleatória. Devolve a senha escolhida ou null.
async function askNewPassword(u) {
  const pw = el('input', { type: 'text', value: randomPw(), autocomplete: 'off', maxlength: '200' });
  const ok = await dialog(t('Redefinir senha de {nome}', { nome: u.name }), [field('Nova senha', pw, 'Anote e envie à pessoa; no próximo acesso, ela terá de criar uma senha própria.')], [{ label: 'Cancelar', value: false }, { label: 'Redefinir', value: true, cls: 'pri' }]);
  if (!ok) return null;
  if (pw.value.length < 8) { toast(t('A senha deve ter ao menos 8 caracteres.'), true); return null; }
  return pw.value;
}

/* ---------- contas (admin master) ---------- */
async function viewUsers(main) {
  let data;
  try { data = await api('/api/admin/users'); } catch (e) { main.append(el('p', { class: 'err' }, e.message)); return; }
  const patch = async (id, body, ok) => {
    try { await api('/api/admin/users/' + id, { method: 'PATCH', body }); toast(ok || 'Conta atualizada.'); } catch (e) { toast(e.message, true); }
    main.replaceChildren(); viewUsers(main);
  };
  const rows = data.users.map(u => {
    const rn = el('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const v = await askName(u); if (!v) return;
      await patch(u.id, { name: v }, 'Nome atualizado.');
      if (u.id === S.user.id) { renamedSelf(u.id, v); render(); }
    } }, 'Editar nome');
    const ms = el('input', { type: 'checkbox', 'aria-label': 'Admin master' }); ms.checked = u.master; ms.addEventListener('change', () => patch(u.id, { master: ms.checked }));
    const ac = el('input', { type: 'checkbox', 'aria-label': 'Ativa' }); ac.checked = u.active; ac.addEventListener('change', () => patch(u.id, { active: ac.checked }));
    const rs = el('button', { class: 'btn sm', type: 'button', onclick: async () => {
      const pw = await askNewPassword(u);
      if (pw) patch(u.id, { password: pw }, 'Senha redefinida. As sessões dessa pessoa foram encerradas.');
    } }, 'Redefinir senha');
    return el('tr', null, el('td', null, el('div', null, u.name), el('div', { class: 'meta' }, u.username)), el('td', null, ms), el('td', null, ac),
      el('td', null, u.reviews.length ? u.reviews.map(r => el('div', { class: 'meta' }, el('a', { href: '#/r/' + r.id + '/triagem' }, r.name), ' (' + t(ROLE[r.role]).toLowerCase() + ')')) : el('span', { class: 'meta' }, 'Nenhuma')),
      el('td', null, el('div', { class: 'row' }, rn, rs)));
  });
  const nu = { username: el('input', { type: 'text', autocapitalize: 'none', maxlength: '32' }), name: el('input', { type: 'text', maxlength: '80' }), password: el('input', { type: 'text', value: randomPw(), autocomplete: 'off' }), master: el('input', { type: 'checkbox', id: 'nms' }) };
  const create = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
    try {
      await api('/api/admin/users', { method: 'POST', body: { username: nu.username.value, name: nu.name.value, password: nu.password.value, master: nu.master.checked } });
      await dialog('Conta criada', [t('Usuário: {u}', { u: nu.username.value.trim() }), el('br'), t('Senha inicial: {p}', { p: nu.password.value }), el('br'), 'Anote agora e envie à pessoa. No próximo acesso, ela terá de criar uma senha própria.'], [{ label: 'Ok', value: true, cls: 'pri' }]);
      main.replaceChildren(); viewUsers(main);
    } catch (e) { toast(e.message, true); }
  } }, 'Criar conta');
  const acc = el('div'); accessPanel(acc, {});
  main.append(
    el('div', { class: 'pagehead' }, el('div', null, el('h2', null, 'Contas'), el('p', null, 'Todas as contas do sistema. O papel de cada pessoa é definido dentro de cada revisão.'))),
    el('div', { class: 'panel' }, el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Nome', 'Admin master', 'Ativa', 'Revisões', ''].map(h => el('th', null, h)))), el('tbody', null, rows))),
      el('p', { class: 'meta' }, 'Desativar uma conta encerra as sessões dela; o histórico permanece. Admins master veem e administram todas as revisões.')),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Nova conta'),
      el('div', { class: 'formgrid' }, field('Usuário', nu.username), field('Nome', nu.name), field('Senha inicial', nu.password), el('label', { class: 'chk', for: 'nms' }, nu.master, 'Admin master'), create)),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Acessos de todas as contas'),
      el('p', { class: 'meta' }, 'Entradas, visitas, saídas e trocas de senha de todas as contas do sistema, inclusive tentativas com usuários que não existem.'), acc),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Log completo'),
      el('div', { class: 'row' }, el('a', { class: 'btn', href: '/api/admin/export/log.csv', download: '' }, 'Baixar log de todas as revisões (CSV)')),
      el('p', { class: 'meta' }, 'Inclui acessos e alterações de contas.')));
}

/* ---------- início ---------- */
window.addEventListener('hashchange', () => { if (S.user) route().catch(e => toast(e.message, true)); });
(async () => {
  try { await start(); } catch { renderLogin(); }
})();
