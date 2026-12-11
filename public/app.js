'use strict';
/* Triagem colaborativa — interface (sem frameworks). Todo texto vindo do servidor entra via textContent.
   Rotas: #/ (revisões) · #/nova · #/usuarios (admin master) · #/r/<id>/<triagem|resumo|log|artigos|config> · #/r/<id>/pdf/<artigo> */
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
  nao_obtido: 'Texto completo não obtido',
};
// Ficha de leitura do texto completo (mesmas chaves do servidor).
const NOTE_FIELDS = [['objetivo', 'Objetivo'], ['contribuicoes', 'Contribuições'], ['dataset', 'Dataset'], ['metodologia', 'Metodologia'],
  ['resultados', 'Resultados'], ['achados', 'Achados principais'], ['discussao', 'Discussão'], ['limitacoes', 'Limitações']];
const FIELD_LABEL = Object.fromEntries(NOTE_FIELDS);
const ACTION = {
  decisao: 'Decisão', comentario_criado: 'Comentário', comentario_editado: 'Comentário editado', comentario_removido: 'Comentário removido',
  importacao: 'Importação (Rayyan)', importacao_bib: 'Importação BibTeX', duplicado_marcado: 'Marcado como duplicado', duplicado_desfeito: 'Duplicado restaurado',
  nao_duplicado: 'Não são duplicados', publicacao: 'Publicação', despublicacao: 'Despublicação', revisao_criada: 'Revisão criada', revisao_alterada: 'Revisão alterada',
  criterios_alterados: 'Critérios alterados', membro_adicionado: 'Pessoa adicionada', membro_alterado: 'Papel alterado', membro_removido: 'Pessoa removida', usuario_criado: 'Conta criada', revisao_excluida: 'Revisão excluída', resumos_buscados: 'Resumos buscados pelo DOI', resumo_buscado: 'Resumo de um artigo buscado pelo DOI', chaves_api: 'Chaves de API alteradas', ia_config: 'Modelo de IA escolhido', ia_protocolo: 'Protocolo lido com IA', protocolo_editado: 'Protocolo editado', protocolo_removido: 'Protocolo removido', ia_formulario: 'Formulário de extração montado com IA', formulario_extracao: 'Formulário de extração editado', formulario_removido: 'Formulário de extração removido', prisma_numeros: 'Números do PRISMA alterados',
  usuario_alterado: 'Conta alterada', senha_redefinida: 'Senha redefinida',
  etapa_iniciada: 'Etapa iniciada', etapa_desfeita: 'Início de etapa desfeito', etapa_escolha: 'Escolha para a próxima etapa',
  pdf_anexado: 'PDF anexado', pdf_removido: 'PDF removido', pdfs_buscados: 'PDFs buscados em acesso aberto',
  latex_exportado: 'Kit LaTeX exportado', texto_nao_obtido: 'Texto completo não obtido', texto_nao_obtido_desfeito: 'Texto não obtido desfeito (voltou à triagem)',
  anotacao_criada: 'Anotação no PDF', anotacao_editada: 'Anotação editada', anotacao_removida: 'Anotação removida', ficha_campo: 'Ficha de leitura', motivo_exclusao: 'Motivo da exclusão (PRISMA)',
};
// Eventos de acesso (aba Acessos do log e página Contas).
const ACCESS = { login: 'Entrou com a senha', acesso: 'Voltou ao sistema', logout: 'Saiu', login_falhou: 'Senha incorreta', senha_alterada: 'Criou ou trocou a senha', senha_redefinida: 'Senha redefinida' };
const PUBLIC_ACTIONS = ['decisao', 'comentario_criado', 'comentario_editado', 'comentario_removido', 'importacao', 'anotacao_criada', 'anotacao_editada', 'anotacao_removida', 'ficha_campo'];
const PAGE = 30;
const MAYBE = new Set(['duvida_consenso', 'talvez_desempate']);
// Texto completo: excluir exige motivo; sem código de exclusão, a decisão fica incompleta (não conta no progresso).
const fullStage = () => S.stage >= 2 && S.stage < SYNTH;
const reasonless = (m) => !!m && m.dec === 'E' && fullStage() && !m.codes.some(c => c[0] === 'E');
const FILTERS = () => ({ q: '', mine: [], code: '', queue: false, status: '', reveal: false, next: '', pdf: '' });
// Artigos que contam na triagem: os de texto completo não obtido saíram dela.
const screened = () => S.articles.filter(a => !a.unavailable);
// Etapas da revisão: a 1 é a triagem de título e resumo; a 2, a leitura do texto completo.
const STAGE_NAME = { 1: 'Título e resumo', 2: 'Texto completo', 3: 'Síntese' };
// Etapa 3: síntese (sem triagem). Reúne o material dos artigos escolhidos e gera o kit LaTeX para o Overleaf.
const SYNTH = 3;
const synth = () => S.stage === SYNTH;
const stageLabel = (n) => t('Etapa {n}', { n }) + ' · ' + t(STAGE_NAME[n] || '');

const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
const S = {
  mode: store.get('triagem.modo') === 'leitura' ? 'leitura' : 'lista', cur: null, curIdx: 0,
  user: null, reviews: [], rid: null, rb: null, articles: [], targetId: null, view: 'home', limit: PAGE,
  // "Ver como": id do membro cuja visão o admin está vendo (só leitura); va guarda o que é do próprio admin.
  viewAs: null, va: null, pend: null,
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
// "Ver como": vale para as leituras da revisão e para o PDF e as anotações de um artigo.
const vaHeader = (path) => S.viewAs && S.rid && (path === R() || path.startsWith(R() + '/') || path.startsWith(R() + '?') || /^\/api\/articles\/\d+\/(pdf|annotations)\b/.test(path)) ? { 'X-View-As': String(S.viewAs) } : {};
async function api(path, { method = 'GET', body } = {}) {
  const va = vaHeader(path);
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
// Escolher uma revisão numa lista (títulos longos quebram linha, o que um <select> não faz). Devolve a revisão ou null.
async function chooseReview(title, intro, reviews, metaOf) {
  let chosen = null;
  await dialog(title, [intro ? el('p', { class: 'meta' }, intro) : null,
    el('ul', { class: 'revpick' }, reviews.map(r => el('li', null, el('button', { type: 'button', onclick: () => { chosen = r; $('#dlg').close(); } },
      el('b', null, r.name), metaOf ? el('small', null, metaOf(r)) : null))))], [{ label: 'Cancelar', value: null }]);
  return chosen;
}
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
const canDecide = () => canWrite() && !S.pub;
// Etapa encerrada (anterior à atual): tudo travado e visível para todos.
const closed = () => !!S.closed;
const seesAll = () => S.rb.seesAll || closed();
const showOthers = () => seesAll() && (S.pub || !me().canAdmin || S.f.reveal || !editable());
const curStage = () => S.rb.review.stage || 1;
const R = (p = '') => '/api/reviews/' + S.rid + p;
const roleLabel = () => roleLabelOf(me());
const roleLabelOf = (m) => {
  if (!m.role) return 'Admin master';
  if (m.role === 'reviewer') return m.tbRole || m.tiebreaker ? 'Revisor de desempate' : 'Revisor';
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
    el('button', { class: 'btn pri', type: 'submit' }, 'Entrar'), err, verEl());
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    try { await api('/api/login', { method: 'POST', body: { username: u.value, password: p.value } }); clearSessNotes(); await start(p.value); }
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
  if (p[0] === 'r' && /^\d+$/.test(p[1] || '') && p[2] === 'pdf' && /^\d+$/.test(p[3] || '')) return { rid: Number(p[1]), view: 'leitor', aid: Number(p[3]) };
  if (p[0] === 'r' && /^\d+$/.test(p[1] || '')) return { rid: Number(p[1]), view: ['triagem', 'resumo', 'etapas', 'log', 'artigos', 'config', 'manual'].includes(p[2]) ? p[2] : 'triagem' };
  if (p[0] === 'nova') return { view: 'nova' };
  if (p[0] === 'manual') return { view: 'manual' };
  if (p[0] === 'usuarios') return { view: 'usuarios' };
  return { view: 'home' };
}
async function route() {
  const t = parseHash();
  if (t.rid) {
    if (S.rid !== t.rid || !S.rb) {
      try { await openReview(t.rid); } catch (e) { toast(e.message, true); location.hash = '#/'; return; }
    }
    S.view = t.view; S.pdfAid = t.aid || null;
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
  S.stage = curStage();
  S.f = { ...FILTERS(), queue: S.rb.me.tiebreaker };
  S.log = { rows: [], total: 0, f: { user: '', action: '', q: '' } };
  await loadArticles();
  await loadPending(false);
}
async function reloadReview() {
  S.rb = await api(R());
  if (!S.stage || S.stage > curStage()) S.stage = curStage();
  if (!viewing()) S.va = { canAdmin: S.rb.me.canAdmin, role: roleLabelOf(S.rb.me) };
  if (!S.rb.screeners.includes(S.targetId)) S.targetId = self();
  await loadArticles();
  await loadPending(false);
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
    await loadPending(false);
  } catch (e) {
    toast(e.message, true); S.viewAs = prev;
    try { S.rb = await api(R()); S.targetId = self(); await loadArticles(); } catch { /* */ }
  }
  render();
}
async function loadArticles() {
  const q = new URLSearchParams({ stage: String(S.stage || curStage()) });
  if (acting()) q.set('as', String(S.targetId));
  const r = await api(R('/articles?') + q);
  S.articles = r.articles; S.stage = r.stage; S.pub = r.published; S.closed = r.closed;
  if (!r.closed) S.rb.review.published = r.published;
}

/* ---------- pendências: o que falta do lado de quem abre a revisão, na etapa atual ---------- */
// O servidor decide o que cada um pode saber (o revisor comum não recebe contagem de desempates);
// no "Ver como" vem a lista da outra pessoa.
async function loadPending(paint = true) {
  const rid = S.rid;
  try { const p = await api(R('/pending')); if (rid === S.rid) S.pend = p; } catch { if (rid === S.rid) S.pend = null; }
  if (paint) paintPendBtn();
}
let pendTm;
const refreshPending = () => { clearTimeout(pendTm); pendTm = setTimeout(() => loadPending(), 600); };
function pendBtn() {
  if (!S.rb || !S.pend || !(me().canScreen || me().canAdmin)) return null;
  const b = el('button', { class: 'btn quiet sm pendbtn', type: 'button', onclick: showPending });
  S._pendBtn = b; paintPendBtn(true);
  return b;
}
function paintPendBtn(fresh = false) {
  const b = S._pendBtn; if (!b || !(fresh || b.isConnected) || !S.pend) return;
  const n = S.pend.total;
  b.classList.toggle('has', n > 0);
  b.setAttribute('aria-label', n ? t('Pendências: {n}', { n }) : t('Pendências: nenhuma'));
  put(b, t('Pendências'), n ? el('span', { class: 'pcount', 'aria-hidden': 'true' }, n > 999 ? '999+' : String(n)) : null);
}
// Leva à triagem da etapa atual com o filtro que mostra só os artigos daquela pendência.
async function goPending(f, view = 'triagem') {
  $('#dlg').close();
  if (S.stage !== curStage()) { S.stage = curStage(); S.limit = PAGE; S.cur = null; S.curIdx = 0; try { await loadArticles(); } catch (e) { toast(e.message, true); return; } }
  S.f = { ...FILTERS(), ...f }; S.limit = PAGE; S.curIdx = 0; S.cur = null;
  go('#/r/' + S.rid + '/' + view);
}
function showPending() {
  const p = S.pend; if (!p) return;
  const st = stageLabel(p.stage), nm = viewing() ? userName(S.viewAs) : null;
  const row = (text, act, label) => el('li', null, el('span', null, text), el('button', { class: 'btn sm', type: 'button', onclick: act }, label));
  const items = p.items.map(i => {
    if (i.kind === 'mine') return row(plural(i.n, 'artigo sem a sua decisão', 'artigos sem a sua decisão'), () => goPending({ mine: ['none'] }), 'Ver artigos');
    if (i.kind === 'tiebreak') return row(plural(i.n, 'artigo aguarda o seu desempate', 'artigos aguardam o seu desempate'), () => goPending({ queue: true, mine: ['none'] }), 'Ver artigos');
    if (i.kind === 'nopdf') return row(plural(i.n, 'artigo sem PDF', 'artigos sem PDF'), () => goPending({ pdf: 'without' }), 'Ver artigos');
    if (i.kind === 'maybe') return row(t('{n} em dúvida aguardam decisão para a {etapa}', { n: i.n, etapa: stageLabel(p.stage + 1) }), () => goPending({ next: 'maybe' }), 'Ver artigos');
    if (i.kind === 'reason') return row(plural(i.n, 'artigo excluído sem motivo para o PRISMA', 'artigos excluídos sem motivo para o PRISMA'), () => goPending({}, 'etapas'), 'Abrir Etapas');
    if (i.kind === 'publish') return row('Tudo decidido: a etapa está pronta para publicar.', () => goPending({}, 'etapas'), 'Abrir Etapas');
    if (i.kind === 'next') return row(t('Etapa publicada: pronta para iniciar a {etapa}.', { etapa: stageLabel(i.num) }), () => goPending({}, 'etapas'), 'Abrir Etapas');
    return null;
  });
  const people = p.people.map(u => el('li', null, el('span', null, u.name + ': ' + (u.tiebreaker ? plural(u.n, 'desempate', 'desempates') : t('{n} sem decisão', { n: u.n })))));
  const body = [
    el('p', { class: 'meta' }, nm ? t('O que está pendente para {nome} na {etapa}.', { nome: nm, etapa: st }) : t('O que está pendente do seu lado na {etapa}.', { etapa: st })),
    items.length ? el('ul', { class: 'pendlist' }, items) : el('p', null, nm ? 'Nada pendente para essa pessoa nesta etapa.' : 'Nada pendente do seu lado nesta etapa.'),
    people.length ? [el('h4', null, 'Andamento dos revisores'), el('ul', { class: 'pendlist people' }, people),
      seesAll() && !synth() ? el('button', { class: 'link', type: 'button', onclick: () => goPending({}, 'resumo') }, 'Ver o resumo por revisor') : null] : null];
  dialog('Pendências', body, [{ label: 'Fechar', value: false }]);
}

function tabs() {
  if (!S.rb) {
    const t = [['#/', 'Revisões', 'home']];
    if (S.user.master) t.push(['#/usuarios', 'Contas', 'usuarios']);
    t.push(['#/manual', 'Manual', 'manual']);
    return t;
  }
  const b = '#/r/' + S.rid + '/';
  const t = [[b + 'triagem', synth() ? 'Síntese' : 'Triagem', 'triagem']];
  if (seesAll() && !synth()) t.push([b + 'resumo', 'Resumo', 'resumo']);
  if (me().canAdmin && !viewing()) t.push([b + 'etapas', 'Etapas', 'etapas'], [b + 'log', 'Log', 'log'], [b + 'artigos', 'Artigos', 'artigos'], [b + 'config', 'Configuração', 'config']);
  t.push([b + 'manual', 'Manual', 'manual']);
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
    if (S.view === 'resumo' && (!seesAll() || synth())) S.view = 'triagem';
    if (['etapas', 'log', 'artigos', 'config'].includes(S.view) && (!me().canAdmin || viewing())) S.view = 'triagem';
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
      el('div', { class: 'navside' }, pendBtn(), viewAsPicker()))));
  const parts = [header];
  if (inRev) parts.push(banner());
  if (inRev && curStage() > 1 && ['triagem', 'resumo'].includes(S.view)) parts.push(stageBar());
  const main = el('main', { class: 'wrap', id: 'main' });
  parts.push(main);
  if (S.view !== 'leitor') parts.push(el('footer', { class: 'wrap appfoot' }, verEl()));
  $('#app').replaceChildren(...parts);
  const views = { home: viewHome, nova: viewNew, usuarios: viewUsers, triagem: viewTriage, resumo: viewResumo, etapas: viewFlow, log: viewLog, artigos: viewArticles, config: viewConfig, leitor: viewPdf, manual: viewManual };
  if (S.view !== 'leitor') closePdf();
  views[S.view](main);
  if (FOLD_VIEWS.has(S.view)) foldable(main);
}
/* ---------- blocos recolhíveis (Etapas, Configuração e Síntese) ---------- */
// Cada painel com título (h2.sec) e a etapa em andamento (fstage.now) recolhem ao clicar no título; o estado fica no
// navegador, por tela e título. Os painéis são redesenhados com put(), então um observador decora os títulos novos.
const FOLD_VIEWS = new Set(['etapas', 'config', 'resumo']);
const FOLD_KEY = 'triagem.recolhidos';
const foldSet = () => { try { return new Set(JSON.parse(localStorage.getItem(FOLD_KEY) || '[]')); } catch { return new Set(); } };
const foldSave = (set) => { try { localStorage.setItem(FOLD_KEY, JSON.stringify([...set].slice(-300))); } catch { /* sem armazenamento */ } };
function foldTargets(root) {
  const out = [];
  for (const p of root.querySelectorAll('.panel')) {
    const first = p.firstElementChild, h = first && (first.matches('h2.sec') ? first : first.matches('.sechead') ? first.querySelector(':scope > h2.sec') : null);
    if (h) out.push([p, h]);
  }
  for (const li of root.querySelectorAll('.fstage.now')) { const h = li.querySelector('.fhead h3'); if (h && li.querySelector('.fsteps')) out.push([li, h]); }
  return out;
}
function foldable(main) {
  const view = S.view, set = foldSet();
  const keyOf = (h) => view + '|' + (h.dataset.fold || h.textContent.trim());
  const apply = (box, h, shut) => {
    box.classList.toggle('shut', shut);
    const b = h.querySelector(':scope > .fold');
    if (b) b.setAttribute('aria-expanded', String(!shut));
  };
  const decorate = () => {
    let n = 0;
    for (const [box, h] of foldTargets(main)) {
      n++;
      if (h.querySelector(':scope > .fold')) continue;
      h.dataset.fold = h.textContent.trim();
      const b = el('button', { type: 'button', class: 'fold', 'aria-expanded': 'true' }, ...h.childNodes, el('span', { class: 'chev', 'aria-hidden': 'true' }));
      h.replaceChildren(b);
      b.addEventListener('click', () => {
        const k = keyOf(h), s = foldSet(), shut = !box.classList.contains('shut');
        if (shut) s.add(k); else s.delete(k);
        foldSave(s); apply(box, h, shut); bar();
      });
      apply(box, h, set.has(keyOf(h)));
    }
    if (n >= 2 && !main.querySelector('.foldbar')) {
      const head = main.querySelector(':scope > .pagehead');
      const fb = el('div', { class: 'foldbar' });
      if (head) head.after(fb); else main.prepend(fb);
    }
    bar();
  };
  const all = (shut) => {
    const s = foldSet();
    for (const [box, h] of foldTargets(main)) { const k = keyOf(h); if (shut) s.add(k); else s.delete(k); apply(box, h, shut); }
    foldSave(s); bar();
  };
  const bar = () => {
    const fb = main.querySelector('.foldbar');
    if (!fb) return;
    const list = foldTargets(main), shut = list.filter(([b]) => b.classList.contains('shut')).length, sig = shut + '/' + list.length + '/' + LANG;
    if (fb.dataset.sig === sig) return; // sem isto, redesenhar a barra dispararia o observador de novo, sem fim
    fb.dataset.sig = sig;
    put(fb, el('button', { class: 'btn quiet sm', type: 'button', disabled: shut === list.length, onclick: () => all(true) }, 'Recolher todos'),
      el('button', { class: 'btn quiet sm', type: 'button', disabled: shut === 0, onclick: () => all(false) }, 'Abrir todos'));
  };
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (main.isConnected) decorate(); }); } })
    .observe(main, { childList: true, subtree: true });
  decorate();
}

function banner() {
  let msg, cls = 'banner';
  const pub = S.pub;
  if (viewing()) {
    return el('div', { class: 'banner va' }, el('div', { class: 'wrap' }, el('span', null,
      el('b', null, t('Vendo como {nome} ({papel}).', { nome: userName(S.viewAs), papel: t(roleLabel()).toLowerCase() })),
      me().canAdmin || S.rb.seesAll ? ' É exatamente o que essa pessoa vê. Só visualização, nada pode ser alterado.' : ' É exatamente o que essa pessoa vê: só as próprias decisões e comentários. Só visualização, nada pode ser alterado.'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => setViewAs(null) }, 'Voltar à minha visão')));
  }
  if (closed()) msg = [el('b', null, t('{etapa} encerrada:', { etapa: stageLabel(S.stage) })), ' as decisões e os comentários desta etapa estão travados e visíveis para todos.'];
  else if (synth()) msg = [el('b', null, 'Síntese:'), ' os artigos escolhidos, com os comentários e as anotações de todos. Daqui sai o material para escrever o artigo no Overleaf.'];
  else if (acting()) { msg = [el('b', null, t('Atuando em nome de {nome}.', { nome: userName(S.targetId) })), ' As alterações ficam no log com o seu nome e o dele.']; cls += ' act'; }
  else if (me().role === 'viewer') { msg = [el('b', null, 'Modo de visualização:'), ' você acompanha as decisões e os comentários de todos os revisores, sem alterar nada.']; cls += ' view'; }
  else if (me().canAdmin && !me().canScreen) msg = [el('b', null, 'Você administra esta revisão sem fazer triagem.'), ' Vê tudo; para decidir em nome de alguém, use "Atuar em nome de".'];
  else if (pub) msg = [el('b', null, 'Resultados publicados:'), ' todos veem as decisões e comentários dos demais, e as decisões estão travadas.'];
  else if (me().canAdmin) msg = [el('b', null, 'Resultados não publicados:'), ' os revisores veem apenas o que eles mesmos escolheram. Você enxerga tudo.'];
  else msg = [el('b', null, 'Resultados ainda não publicados:'), ' você vê apenas as suas próprias decisões e comentários.'];
  return el('div', { class: cls }, el('div', { class: 'wrap' }, msg));
}
// Escolha da etapa vista (aparece quando a revisão já passou da etapa 1).
function stageBar() {
  const opts = (S.rb.stages || []).map(st => [st.num, el('span', null, stageLabel(st.num), el('small', null, ' ' + st.articles))]);
  return el('div', { class: 'stagebar' }, el('div', { class: 'wrap' }, el('span', { class: 'lbl' }, 'Etapa'),
    seg(opts, () => S.stage, async (v) => { if (v === S.stage) return; S.stage = v; S.limit = PAGE; S.cur = null; S.curIdx = 0; S.f = { ...FILTERS(), queue: me().tiebreaker };
      try { await loadArticles(); } catch (e) { toast(e.message, true); } render(); })));
}
// Põe ou tira um artigo da etapa seguinte (só admin). Igual à regra automática → volta a "automático".
async function togglePick(a) {
  const nx = S.stage + 1, want = !a.next.in;
  if (!want && curStage() >= nx && !(await confirmDlg(t('Tirar da {etapa}', { etapa: stageLabel(nx) }), 'As decisões e os comentários que o artigo já tiver na etapa seguinte ficam guardados e voltam se ele for incluído de novo.', 'Tirar'))) return;
  const pick = want === a.next.auto ? null : want;
  try {
    const r = await api(R('/stages/' + nx + '/picks/' + a.id), { method: 'PUT', body: { pick } });
    a.next = { ...a.next, pick: r.pick, in: r.in };
    if (S.rb.next && S.rb.next.num === nx) S.rb.next.articles = r.count;
    const st = (S.rb.stages || []).find(x => x.num === nx); if (st) st.articles = r.count;
    refreshCard(a); updNextNote(); refreshPending();
    toast(r.in ? t('Vai para a {etapa}.', { etapa: stageLabel(nx) }) : t('Fica fora da {etapa}.', { etapa: stageLabel(nx) }));
  } catch (e) { toast(e.message, true); }
}
function nextRow(a) {
  if (!a.next || !(showOthers() || closed())) return null;
  const nx = S.stage + 1, admin = me().canAdmin && !viewing(), pending = !a.next.in && a.next.pick === null && MAYBE.has(a.status);
  return el('div', { class: 'nextrow' + (a.next.in ? ' in' : pending ? ' pend' : '') },
    el('span', null, a.next.in ? t('Vai para a {etapa}', { etapa: stageLabel(nx) }) : pending ? t('Em dúvida: decida em colegiado se vai para a {etapa}', { etapa: stageLabel(nx) }) : t('Não vai para a {etapa}', { etapa: stageLabel(nx) }),
      a.next.pick !== null ? el('small', null, ' ' + t('(escolha manual)')) : null),
    admin ? el('button', { class: 'btn sm', type: 'button', onclick: () => togglePick(a) }, a.next.in ? 'Tirar da próxima etapa' : 'Enviar para a próxima etapa') : null);
}
// Aviso na triagem (admin, etapa atual): quantos passam e como iniciar a etapa seguinte.
function updNextNote() {
  const box = S._nextNote; if (!box || !box.isConnected) return;
  const nx = S.rb.next;
  if (!nx || closed() || viewing() || !me().canAdmin) { put(box, null); return; }
  const lead = el('b', null, t('{etapa}:', { etapa: stageLabel(nx.num) }));
  const n = plural(nx.articles, 'artigo vai passar', 'artigos vão passar');
  const maybe = S.articles.filter(a => a.next && MAYBE.has(a.status) && a.next.pick === null).length;
  put(box, el('p', { class: 'note next' }, el('span', null, lead, ' ', n, ' ', t('(os incluídos, mais os que você enviar um a um no próprio artigo).'),
    maybe ? [' ', el('button', { class: 'link', type: 'button', onclick: () => { S.f.next = 'maybe'; render(); } }, t('{n} em dúvida aguardam decisão', { n: maybe }))] : null),
    S.pub ? el('button', { class: 'btn pri sm', type: 'button', disabled: !nx.articles, onclick: () => startStage(nx) }, t('Iniciar {etapa}', { etapa: stageLabel(nx.num) }))
      : el('span', { class: 'meta' }, ' ' + t('Para iniciar, publique os resultados desta etapa.'), ' ', el('a', { href: '#/r/' + S.rid + '/etapas' }, 'Abrir Etapas'))));
}
async function startStage(nx) {
  // Desempates pendentes: ao encerrar a etapa, esses artigos não passam e a decisão deles trava.
  const pend = nx.tiebreaks ? t('Atenção: {n} ainda aguardam desempate. Se iniciar agora, eles não passam para a {etapa} e o desempate deles fica travado.', { n: plural(nx.tiebreaks, 'artigo', 'artigos'), etapa: stageLabel(nx.num) }) : '';
  if (!(await confirmDlg(t('Iniciar {etapa}', { etapa: stageLabel(nx.num) }), [pend ? el('p', { class: 'warnbox' }, pend) : null, el('p', null, nx.num === SYNTH
    ? t('{n} artigos passam para a {etapa}. A etapa atual fica encerrada, com as decisões travadas. Na síntese não há decisões: todos veem os comentários e as anotações de todos, e o material segue para o Overleaf com o modelo de revista escolhido. Confirmar?', { n: nx.articles, etapa: stageLabel(nx.num) }) :
    t('{n} artigos passam para a {etapa}. A etapa atual fica encerrada: as decisões dela ficam travadas e visíveis para todos, e artigos novos não podem mais ser importados. A nova etapa começa sem publicação: cada revisor vê só as próprias decisões. Confirmar?', { n: nx.articles, etapa: stageLabel(nx.num) }))], 'Iniciar'))) return;
  try { await api(R('/stages'), { method: 'POST', body: {} }); S.stage = nx.num; await reloadReview(); toast(t('{etapa} iniciada.', { etapa: stageLabel(nx.num) })); go('#/r/' + S.rid + '/triagem'); }
  catch (e) { toast(e.message, true); }
}
async function logout() { try { await api('/api/logout', { method: 'POST', body: {} }); } catch { /* */ } clearSessNotes(); S.user = null; S.rb = null; S.rid = null; renderLogin(); }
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
    const role = r.role ? (r.role === 'reviewer' && (r.tbRole || r.tiebreaker) ? 'Revisor de desempate' : ROLE[r.role]) : 'Admin master';
    const pct = r.screens && r.articles && r.done != null ? r.done / r.articles * 100 : null;
    const canDelete = r.role === 'admin' || S.user.master;
    return el('div', { class: 'rcard' },
      el('div', { class: 'rtop' }, el('span', { class: 'badge ' + (r.role || 'master') }, role), r.stage > 1 ? el('span', { class: 'badge stage' }, stageLabel(r.stage)) : null, r.published ? el('span', { class: 'badge pub' }, 'Publicada') : null,
        r.pending ? el('span', { class: 'badge pend' }, plural(r.pending, 'pendência', 'pendências')) : null,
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
  const copied = el('p', { class: 'meta copied' });
  const copy = S.reviews.length ? el('button', { class: 'btn sm', type: 'button', onclick: async () => {
    const r = await chooseReview('Copiar critérios de outra revisão', 'Os critérios da revisão escolhida entram no lugar dos que estão abaixo. Dá para ajustar depois de copiar.', S.reviews,
      (x) => [plural(x.articles, 'artigo', 'artigos'), x.stage > 1 ? stageLabel(x.stage) : null, t('Criada em {d}', { d: fmtDay(x.created_at) })].filter(Boolean).join(' · '));
    if (!r) return;
    try { ce.set((await api('/api/reviews/' + r.id)).criteria); copied.textContent = t('Copiados de: {r}', { r: r.name }); toast('Critérios copiados. Ajuste o que precisar.'); } catch (e) { toast(e.message, true); }
  } }, 'Copiar de outra revisão…') : null;
  const kp = newKeysPanel();
  const fromAi = (inp) => { inp.classList.add('ai'); inp.addEventListener('input', () => inp.classList.remove('ai'), { once: true }); };
  const aip = newAiPanel({ keysFrom: () => kp.value().from, onPlan: (d) => {
    if (d.title) { name.value = d.title; fromAi(name); }
    if (d.description) { desc.value = d.description; fromAi(desc); }
    if (d.criteria.length) { ce.set(d.criteria); ce.node.classList.add('ai'); }
  } });
  const btn = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
    const k = kp.value(), a = aip.value();
    if (!k.covered.length && !(await dialog('Criar sem chaves de API?', [
      el('p', null, 'Nenhuma chave foi informada e o servidor também não tem chaves configuradas.'),
      el('p', null, 'Os resumos que faltarem nos arquivos .bib ainda serão buscados pelo DOI, mas com os limites públicos de cada base, que são bem menores. Em revisões grandes, parte dos resumos pode não chegar e terá de ser buscada de novo depois.'),
      el('p', { class: 'meta' }, 'Você pode cadastrar as chaves a qualquer momento em Configuração.')],
      [{ label: 'Voltar e preencher', value: false }, { label: 'Criar sem chaves', value: true, cls: 'pri' }]))) { kp.focus(); return; }
    btn.disabled = true;
    try {
      const r = await api('/api/reviews', { method: 'POST', body: { name: name.value, description: desc.value, screens: scr.checked, criteria: ce.get(),
        keys: { ...k.keys, ...(a ? a.keys : {}) }, keysFrom: k.from || undefined, ai: a ? a.ai : undefined, protocolUsage: a && a.usage ? a.usage : undefined } });
      S.reviews = (await api('/api/reviews')).reviews;
      toast('Revisão criada.'); go('#/r/' + r.id + '/artigos');
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  } }, 'Criar revisão');
  main.append(
    el('div', { class: 'pagehead' }, el('div', null, el('h2', null, 'Nova revisão'), el('p', null, 'Você fica como administrador desta revisão e pode incluir outras pessoas depois.'))),
    aip.node,
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Sobre a revisão'),
      el('div', { class: 'stack-form' }, field('Nome', name), field('Descrição', desc, 'Opcional. Aparece na lista de revisões.'),
        el('label', { class: 'chk', for: 'nscr' }, scr, 'Também vou fazer a triagem (minhas decisões contam no consenso)'))),
    el('div', { class: 'panel' }, el('div', { class: 'sechead' }, el('h2', { class: 'sec' }, 'Critérios de elegibilidade'), copy),
      el('p', { class: 'meta' }, 'O texto curto aparece nos botões da triagem. O texto do protocolo aparece ao passar o mouse e na legenda. Dá para editar depois, em Configuração.'),
      copied,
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
    const choose = async () => {
      const r = await chooseReview('Usar as chaves de outra revisão', 'Só aparecem as revisões que você administra e que têm chaves guardadas.', src.reviews,
        (x) => t('Chaves: {p}', { p: x.providers.map(p => (KEY_INFO[p] || { name: p }).name).join(', ') }));
      if (r) { from = String(r.id); draw(); }
    };
    const pick = !src.reviews.length ? null : copyRev
      ? el('div', { class: 'keysrc' }, el('span', null, t('Usando as chaves de: {r}', { r: copyRev.name })),
        el('span', { class: 'row' }, el('button', { class: 'btn sm', type: 'button', onclick: choose }, 'Trocar…'),
          el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { from = ''; draw(); } }, 'Não usar')))
      : el('div', { class: 'row' }, el('button', { class: 'btn sm', type: 'button', onclick: choose }, 'Usar as chaves de outra revisão…'));
    const rows = Object.entries(KEY_INFO).map(([p, info]) => {
      const isMail = info.type === 'email';
      const inp = inputs[p] || (inputs[p] = el('input', { type: info.type, id: 'nk-' + p, autocomplete: isMail ? 'off' : 'new-password', 'data-1p-ignore': '', 'data-lpignore': 'true', spellcheck: 'false', autocapitalize: 'none', maxlength: '254',
        placeholder: isMail ? 'E-mail de contato' : 'Cole a chave aqui' }));
      const copied = copyRev && copyRev.providers.includes(p);
      const stat = copied ? el('span', { class: 'stat on' }, 'Copiada da outra revisão')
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
      pick,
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

/* ---------- IA: escolha do modelo e importação de protocolos ---------- */
const TIER = { economico: 'Econômico', intermediario: 'Intermediário', topo: 'Topo de linha' };
const AI_NAMES = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI (GPT)', google: 'Google (Gemini)' };
const PROT_SECTIONS = [['rationale', 'Justificativa'], ['objectives', 'Objetivos'], ['eligibility', 'Critérios de elegibilidade'], ['information_sources', 'Fontes de informação'],
  ['search_strategy', 'Estratégia de busca'], ['selection_process', 'Processo de seleção'], ['data_collection', 'Coleta de dados'], ['data_items', 'Itens de dados'],
  ['outcomes', 'Desfechos'], ['risk_of_bias', 'Risco de viés dos estudos'], ['effect_measures', 'Medidas de efeito'], ['synthesis', 'Métodos de síntese'],
  ['reporting_bias', 'Viés de relato'], ['certainty', 'Certeza da evidência'], ['registration', 'Registro e protocolo'], ['support', 'Financiamento'],
  ['competing_interests', 'Conflitos de interesse'], ['other', 'Outras informações']];
const usdFmt = (v) => 'US$ ' + Number(v).toLocaleString(LANG, { minimumFractionDigits: v < 0.1 ? 3 : 2, maximumFractionDigits: v < 0.1 ? 3 : 2 });
const priceFmt = (v) => Number(v).toLocaleString(LANG, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const secsFmt = (s) => s < 90 ? t('{s} s', { s: Math.round(s) }) : t('{m} min', { m: (s / 60).toLocaleString(LANG, { maximumFractionDigits: 1 }) });
const modelName = (providers, p, m) => { const P = providers.find(x => x.id === p); const M = P && P.models.find(x => x.id === m); return M ? M.name : m; };
function aiTaskLine(label, x) {
  return el('li', null, el('span', { class: 'tl' }, label),
    x.tested ? el('span', null, usdFmt(x.usd), ' · ', secsFmt(x.s), x.notes ? t(' · {n} notas para os autores', { n: x.notes }) : '', ' ', el('span', { class: 'chip ok' }, 'medido'))
      : el('span', null, t('≈ {v}', { v: usdFmt(x.usd) }), ' ', el('span', { class: 'chip' }, 'estimado, não testado')));
}
// Fornecedor, modelo (com custo e desempenho de cada um) e chave. opts: {providers, provider, model, keys: {p: {set, hint, server}}, onChange}
let aiSeq = 0;
function aiPicker(opts) {
  const uid = ++aiSeq;
  let provider = opts.provider && opts.providers.some(p => p.id === opts.provider) ? opts.provider : opts.providers[0].id;
  const chosen = {}; if (opts.model) chosen[provider] = opts.model;
  const keyIn = el('input', { type: 'password', id: 'aikey-' + uid, autocomplete: 'new-password', 'data-1p-ignore': '', 'data-lpignore': 'true', spellcheck: 'false', autocapitalize: 'none', maxlength: '200' });
  keyIn.addEventListener('input', () => opts.onChange && opts.onChange());
  const node = el('div', { class: 'aipick' });
  const draw = () => {
    const P = opts.providers.find(p => p.id === provider);
    if (!P.models.some(m => m.id === chosen[provider])) chosen[provider] = P.models[0].id;
    const ks = (opts.keys || {})[provider] || { server: P.server };
    keyIn.placeholder = t(ks.set || ks.server ? 'Nova chave, para trocar' : 'Cole a chave aqui');
    const prov = el('div', { class: 'seg', role: 'group', 'aria-label': 'Fornecedor de IA' }, opts.providers.map(p => el('button', { type: 'button', 'aria-pressed': String(p.id === provider),
      onclick: () => { if (p.id === provider) return; provider = p.id; keyIn.value = ''; draw(); opts.onChange && opts.onChange(); } }, p.name)));
    const cards = el('div', { class: 'aimodels', role: 'radiogroup', 'aria-label': 'Modelo' }, P.models.map(m => {
      const id = 'aim-' + uid + '-' + m.id.replace(/[^a-z0-9]/gi, '');
      const r = el('input', { type: 'radio', name: 'aim-' + uid, id, value: m.id }); r.checked = m.id === chosen[provider];
      r.addEventListener('change', () => { chosen[provider] = m.id; draw(); opts.onChange && opts.onChange(); node.querySelector('#' + id).focus(); });
      return el('label', { class: 'aimodel' + (r.checked ? ' on' : ''), for: id }, r,
        el('span', { class: 'aimhead' }, el('b', null, m.name), el('span', { class: 'tier ' + m.tier }, TIER[m.tier])),
        el('span', { class: 'meta' }, t('{a} / {b} US$ por milhão de tokens (entrada / saída)', { a: priceFmt(m.price[0]), b: priceFmt(m.price[1]) })),
        el('ul', { class: 'aitasks' }, aiTaskLine('Planejamento', m.tasks.planejamento), aiTaskLine('PROSPERO', m.tasks.prospero), aiTaskLine('Formulário de extração', m.tasks.formulario)),
        m.verdict ? el('span', { class: 'verdict' }, m.verdict) : null);
    }));
    const stat = ks.set ? t('Configurada: {h}.', { h: ks.hint }) : ks.server ? t('O servidor já tem uma; só preencha para usar outra.') : '';
    put(node, prov,
      el('p', { class: 'meta' }, 'Custo de uma leitura com os PDFs de exemplo do projeto (planejamento de 8 páginas; PROSPERO completo de 14). "Estimado" usa o preço oficial e o tamanho típico da resposta; o desempenho real só se conhece testando.'),
      cards,
      el('div', { class: 'fld' }, el('label', { for: keyIn.id }, t('Chave de API de {p}', { p: P.name })),
        el('form', { class: 'keyform', autocomplete: 'off', onsubmit: (e) => e.preventDefault() }, keyIn),
        el('small', null, stat ? stat + ' ' : '', el('a', { href: P.keyUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Onde obter a chave'), ' · ',
          el('a', { href: P.pricing, target: '_blank', rel: 'noopener noreferrer' }, 'Preços oficiais'))));
  };
  draw();
  return {
    node,
    value: () => ({ provider, model: chosen[provider], key: keyIn.value.trim() }),
    hasKey: () => { const ks = (opts.keys || {})[provider] || {}; const P = opts.providers.find(p => p.id === provider); return !!keyIn.value.trim() || !!ks.set || !!ks.server || !!P.server; },
    clearKey: () => { keyIn.value = ''; },
  };
}
// Envia o PDF e acompanha a leitura (o servidor responde na hora com o número da tarefa; a IA leva de segundos a minutos).
async function runAiJob(path, body, onTick) {
  const { job } = await api(path, { method: 'POST', body });
  for (;;) {
    await new Promise(r => setTimeout(r, 2000));
    const j = await api('/api/ai/jobs/' + job);
    if (j.state === 'error') throw new Error(t(j.error));
    if (j.state === 'done') return j.result;
    if (onTick) onTick(j.seconds);
  }
}
const MAX_PROTOCOL_MB = 32;
function pickPdf(onFile) {
  const inp = el('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'sr' });
  inp.addEventListener('change', () => { const f = inp.files[0]; inp.value = ''; if (!f) return; if (f.size > MAX_PROTOCOL_MB * 1048576) { toast(t('PDF maior que {n} MB.', { n: MAX_PROTOCOL_MB }), true); return; } onFile(f); });
  return inp;
}

// Tela de nova revisão: protocolo de planejamento preenche nome, descrição e critérios; a IA escolhida fica guardada na revisão.
function newAiPanel({ onPlan, keysFrom }) {
  const node = el('div', { class: 'panel' });
  let picker = null, touched = false, usage = null;
  const status = el('div', { class: 'aistatus', role: 'status' });
  const btn = el('button', { class: 'btn', type: 'button' }, 'Ler protocolo de planejamento (PDF)');
  const file = pickPdf(async (f) => {
    const v = picker.value();
    if (!picker.hasKey()) { toast(t('Informe a chave de API de {p}.', { p: AI_NAMES[v.provider] }), true); return; }
    btn.disabled = true; touched = true;
    put(status, el('p', { class: 'meta' }, t('Lendo {f}…', { f: f.name })));
    try {
      const r = await runAiJob('/api/ai/plan', { name: f.name, data: await fileB64(f), provider: v.provider, model: v.model, key: v.key || undefined, keysFrom: keysFrom() || undefined },
        (s) => put(status, el('p', { class: 'meta' }, t('Lendo {f}… {s} s', { f: f.name, s }))));
      usage = r.usage; onPlan(r.data);
      const nI = r.data.criteria.filter(c => c.kind === 'I').length, nE = r.data.criteria.length - nI;
      put(status, el('p', { class: 'okmsg' }, t('Lido em {s} por {m}, custo {u}. {i} critérios de inclusão e {e} de exclusão. Confira tudo antes de criar: a faixa azul marca o que veio da IA.',
        { s: secsFmt(r.usage.seconds), m: modelName(providers, r.usage.provider, r.usage.model), u: usdFmt(r.usage.usd), i: nI, e: nE })));
    } catch (e) { put(status, el('p', { class: 'err' }, e.message)); }
    btn.disabled = false;
  });
  btn.addEventListener('click', () => file.click());
  let providers = [];
  api('/api/ai/catalog').then(r => {
    providers = r.providers;
    picker = aiPicker({ providers, onChange: () => { touched = true; } });
    put(node, el('h2', { class: 'sec' }, 'Protocolo com IA'),
      el('p', null, 'Opcional. Envie o PDF do protocolo de planejamento (por exemplo, a exportação do Parsifal) e a IA preenche o nome, a descrição e os critérios abaixo, copiando o texto do documento. O modelo e a chave escolhidos aqui ficam guardados na revisão e servem depois para ler o protocolo PROSPERO, em Configuração.'),
      picker.node, el('div', { class: 'row' }, btn, file), status);
  }).catch(e => put(node, el('h2', { class: 'sec' }, 'Protocolo com IA'), el('p', { class: 'err' }, e.message)));
  put(node, el('h2', { class: 'sec' }, 'Protocolo com IA'), el('p', { class: 'meta' }, 'Carregando…'));
  return {
    node,
    // Só grava a IA na revisão se a pessoa mexeu no painel (escolheu, colou a chave ou leu um protocolo).
    value: () => {
      if (!picker || !(touched || picker.value().key)) return null;
      const v = picker.value();
      return { ai: { provider: v.provider, model: v.model }, keys: v.key ? { [v.provider]: v.key } : {}, usage };
    },
  };
}

// Configuração → Protocolo e IA.
async function drawAi(box) {
  let st, pr, fm;
  try { [st, pr, fm] = await Promise.all([api(R('/ai')), api(R('/protocol')), api(R('/form'))]); }
  catch (e) { put(box, el('h2', { class: 'sec' }, 'Protocolo e IA'), el('p', { class: 'err' }, e.message)); return; }
  const keys = Object.fromEntries(st.keys.map(k => [k.provider, k]));
  const picker = aiPicker({ providers: st.providers, provider: st.config && st.config.provider, model: st.config && st.config.model, keys });
  const saveAi = async (body, msg) => {
    try { await api(R('/ai'), { method: 'PUT', body }); toast(msg); drawAi(box); } catch (e) { toast(e.message, true); }
  };
  const curKey = () => keys[picker.value().provider] || {};
  const aiPart = el('div', null, el('h3', { class: 'sub' }, 'Modelo de IA'),
    el('p', { class: 'meta' }, st.config ? t('Em uso: {m}, de {p}. Escolhido por {n} em {d}.', { m: modelName(st.providers, st.config.provider, st.config.model), p: AI_NAMES[st.config.provider], n: st.config.updated_by || '—', d: fmt(st.config.updated_at) })
      : 'Nenhum modelo escolhido ainda.'),
    picker.node,
    el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', onclick: () => { const v = picker.value(); saveAi({ provider: v.provider, model: v.model, key: v.key || undefined }, v.key ? 'Chave e modelo salvos.' : 'Modelo salvo.'); } }, 'Salvar escolha'),
      el('button', { class: 'btn quiet', type: 'button', onclick: async () => {
        const v = picker.value();
        if (!curKey().set) { toast('Esta revisão não tem chave guardada deste fornecedor.', true); return; }
        if (await confirmDlg(t('Remover a chave de {p}', { p: AI_NAMES[v.provider] }), 'A chave é apagada do servidor. A leitura de protocolos passa a usar a chave do servidor, se houver.', 'Remover')) saveAi({ provider: v.provider, model: v.model, removeKey: true }, 'Chave removida.');
      } }, 'Remover chave')));
  put(box, el('h2', { class: 'sec' }, 'Protocolo e IA'),
    el('p', null, 'O protocolo completo submetido ao PROSPERO vira a parte metodológica do artigo: a IA distribui o texto pelos itens de Métodos do PRISMA 2020, passa para o passado e aponta as frases que só fazem sentido no protocolo. Você revisa aqui, e o resultado vai para o kit LaTeX como gerado/metodos.tex, com os autores, ORCID e afiliações no bloco de autoria.'),
    aiPart, el('h3', { class: 'sub' }, 'Protocolo PROSPERO'), protocolPart(box, pr.protocol, st, !!fm.form));
}

function protocolPart(box, prot, st, hasForm) {
  const wrap = el('div', { class: 'protwrap' });
  const status = el('div', { class: 'aistatus', role: 'status' });
  const upBtn = el('button', { class: prot ? 'btn' : 'btn pri', type: 'button' }, prot ? 'Ler outro PDF' : 'Ler protocolo PROSPERO (PDF)');
  const file = pickPdf(async (f) => {
    if (!st.config) { toast('Escolha e salve o modelo de IA antes.', true); return; }
    if (prot && !(await confirmDlg('Ler outro protocolo', 'O texto atual, com as suas edições, é substituído pelo novo.', 'Ler e substituir'))) return;
    upBtn.disabled = true;
    const m = modelName(st.providers, st.config.provider, st.config.model);
    // Na primeira leitura o servidor também monta o formulário de extração, o que leva mais um pouco.
    const msg = hasForm ? 'Lendo {f} com {m}… {s} s (costuma levar de 1 a 2 minutos).' : 'Lendo {f} com {m} e montando o formulário de extração… {s} s (costuma levar de 2 a 3 minutos).';
    put(status, el('p', { class: 'meta' }, t(msg, { f: f.name, m, s: 0 })));
    try {
      const r = await runAiJob(R('/protocol'), { name: f.name, data: await fileB64(f) }, (s) => put(status, el('p', { class: 'meta' }, t(msg, { f: f.name, m, s }))));
      if (r.formError) toast(t('Protocolo lido. O formulário de extração não foi montado: {e}', { e: t(r.formError) }), true);
      else toast(!hasForm && r.form ? 'Protocolo lido e formulário de extração montado. Confira em Formulário de extração.' : 'Protocolo lido.');
      drawAi(box); if (FORM_BOX) drawForm(FORM_BOX);
    } catch (e) { put(status, el('p', { class: 'err' }, e.message)); upBtn.disabled = false; }
  });
  upBtn.addEventListener('click', () => file.click());
  if (!prot) {
    put(wrap, el('p', { class: 'meta' }, st.config ? 'Ainda não há protocolo. Envie o PDF completo do protocolo (o mesmo submetido ao PROSPERO).' : 'Escolha e salve o modelo de IA acima; depois envie o PDF completo do protocolo.'),
      el('div', { class: 'row' }, upBtn, file), status);
    return wrap;
  }
  const data = JSON.parse(JSON.stringify(prot.data));
  let dirty = false;
  const saveBtn = el('button', { class: 'btn pri', type: 'button', disabled: true }, 'Salvar protocolo');
  const mark = () => { dirty = true; saveBtn.disabled = false; };
  saveBtn.addEventListener('click', async () => {
    try { await api(R('/protocol'), { method: 'PUT', body: { data } }); toast('Protocolo salvo.'); drawAi(box); } catch (e) { toast(e.message, true); }
  });
  const u = prot.usage || {};
  const facts = el('p', { class: 'meta' }, t('{f}, lido por {m} em {s}, custo {c}. Última alteração: {n}, {d}.', {
    f: prot.file_name, m: modelName(st.providers, prot.provider, prot.model), s: secsFmt(u.seconds || 0), c: usdFmt(u.usd || 0), n: prot.updated_by || '—', d: fmt(prot.updated_at) }));
  const secBox = el('div', { class: 'protsecs' });
  const drawSecs = () => put(secBox, PROT_SECTIONS.map(([k, title]) => sectionEditor(k, title, data.sections[k] || [], mark)));
  // Notas: frases do protocolo que pedem decisão dos autores, com a sugestão da IA (editável).
  const notesBox = el('div', { class: 'protnotes' });
  const drawNotes = () => {
    if (!data.notes.length) { put(notesBox, el('p', { class: 'meta' }, 'Nenhum ponto pendente.')); return; }
    put(notesBox, el('p', { class: 'meta' }, 'Frases que só fazem sentido no protocolo. "Aplicar sugestão" troca a frase do texto pela sugestão, que você pode editar antes: complete o que estiver entre colchetes. "Dispensar" mantém a frase como está. Não há pressa: o que depende dos resultados pode ficar pendente até a escrita do artigo, e os pontos pendentes vão como lembrete no topo do metodos.tex.'),
      data.notes.map((n, i) => {
        const sug = el('textarea', { rows: '2', 'aria-label': 'Como fica se aplicar' }); sug.value = n.suggestion;
        sug.addEventListener('input', () => { n.suggestion = sug.value; mark(); });
        const sec = PROT_SECTIONS.find(s => s[0] === n.section);
        return el('div', { class: 'protnote' },
          el('div', { class: 'pnhead' }, el('b', null, sec ? sec[1] : n.section), el('span', { class: 'meta' }, n.reason)),
          el('div', { class: 'pnnow' }, el('span', { class: 'pnlab' }, 'Como está no texto'), el('blockquote', null, n.excerpt)), field('Como fica se aplicar', sug),
          el('div', { class: 'row' },
            el('button', { class: 'btn sm', type: 'button', onclick: () => {
              if (!applyNote(data, n)) { toast('O trecho não foi encontrado no texto (talvez já editado). Edite a seção à mão.', true); return; }
              data.notes.splice(i, 1); mark(); drawNotes(); drawSecs(); toast('Sugestão aplicada. Salve para gravar.');
            } }, 'Aplicar sugestão'),
            el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { data.notes.splice(i, 1); mark(); drawNotes(); } }, 'Dispensar')));
      }));
  };
  drawSecs(); drawNotes();
  const delBtn = el('button', { class: 'btn quiet', type: 'button', onclick: async () => {
    if (!(await confirmDlg('Remover protocolo', 'O texto importado e as suas edições são apagados. O kit LaTeX deixa de levar o metodos.tex.', 'Remover'))) return;
    try { await api(R('/protocol'), { method: 'DELETE' }); toast('Protocolo removido.'); drawAi(box); } catch (e) { toast(e.message, true); }
  } }, 'Remover protocolo');
  const filled = PROT_SECTIONS.filter(([k]) => (data.sections[k] || []).length).length;
  put(wrap, facts,
    el('div', { class: 'protfacts' }, el('div', null, el('b', null, filled + '/' + PROT_SECTIONS.length), el('span', null, 'seções com texto')),
      el('div', null, el('b', null, data.authors.length), el('span', null, 'autores')), el('div', null, el('b', null, data.references.length), el('span', null, 'referências')),
      el('div', null, el('b', null, data.notes.length), el('span', null, 'pontos para os autores'))),
    el('h4', { class: 'sub2' }, 'Pontos para os autores'), notesBox,
    el('h4', { class: 'sub2' }, 'Autores (bloco de autoria do LaTeX)'),
    data.authors.length ? el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Nome', 'Papel', 'ORCID', 'Afiliação'].map(h => el('th', null, h)))),
      el('tbody', null, data.authors.map(a => el('tr', null, el('td', null, a.name), el('td', null, a.role), el('td', { class: 'nw' }, a.orcid), el('td', null, a.affiliation)))))) : el('p', { class: 'meta' }, 'O protocolo não traz tabela de autores; o LaTeX usa as pessoas da revisão.'),
    el('h4', { class: 'sub2' }, 'Métodos, por item do PRISMA 2020'), secBox,
    el('div', { class: 'row end protsave' }, delBtn, upBtn, file, saveBtn), status);
  return wrap;
}
// Troca o trecho da nota pela sugestão, no primeiro parágrafo ou item de lista da seção que o contém.
function applyNote(data, n) {
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const ex = norm(n.excerpt);
  for (const b of data.sections[n.section] || []) {
    if (b.type === 'paragraph' && norm(b.text).includes(ex)) { b.text = norm(b.text).replace(ex, () => n.suggestion.trim()); return true; }
    if (b.type === 'paragraph' && norm(b.label) === ex) { b.label = n.suggestion.trim(); return true; }
    if (b.type === 'code' && norm(b.label) === ex) { b.label = n.suggestion.trim(); return true; }
    if (b.type === 'list') { const i = b.entries.findIndex(e => norm(e).includes(ex)); if (i >= 0) { b.entries[i] = norm(b.entries[i]).replace(ex, () => n.suggestion.trim()); return true; } }
  }
  return false;
}
function sectionEditor(key, title, blocks, mark) {
  const body = blocks.length ? blocks.map((b, i) => {
    if (b.type === 'paragraph') {
      const lab = el('input', { type: 'text', maxlength: '120', value: b.label, placeholder: 'Rótulo em negrito (opcional)', 'aria-label': 'Rótulo' });
      lab.addEventListener('input', () => { b.label = lab.value; mark(); });
      const tx = el('textarea', { rows: String(Math.min(10, Math.max(2, Math.ceil(b.text.length / 110)))), 'aria-label': t('Parágrafo {n}', { n: i + 1 }) }); tx.value = b.text;
      tx.addEventListener('input', () => { b.text = tx.value; mark(); });
      return el('div', { class: 'pblock' }, lab, tx);
    }
    if (b.type === 'list') {
      const tx = el('textarea', { rows: String(Math.min(12, b.entries.length + 1)), 'aria-label': 'Lista, um item por linha' }); tx.value = b.entries.join('\n');
      tx.addEventListener('input', () => { b.entries = tx.value.split('\n').map(s => s.trim()).filter(Boolean); mark(); });
      return el('div', { class: 'pblock' }, el('span', { class: 'meta' }, b.ordered ? 'Lista numerada, um item por linha' : 'Lista, um item por linha'), tx);
    }
    if (b.type === 'code') {
      const tx = el('textarea', { class: 'mono', rows: String(Math.min(14, b.text.split('\n').length + 1)), 'aria-label': t('String de busca: {b}', { b: b.label }), spellcheck: 'false' }); tx.value = b.text;
      tx.addEventListener('input', () => { b.text = tx.value; mark(); });
      return el('div', { class: 'pblock' }, el('span', { class: 'meta' }, t('String de busca: {b}', { b: b.label })), tx);
    }
    return el('div', { class: 'pblock' }, b.caption ? el('span', { class: 'meta' }, t('Tabela: {c}', { c: b.caption })) : el('span', { class: 'meta' }, 'Tabela'),
      el('div', { class: 'tw' }, el('table', null, b.header.length ? el('thead', null, el('tr', null, b.header.map(h => el('th', null, h)))) : null,
        el('tbody', null, b.rows.map(r => el('tr', null, r.map(c => el('td', null, c))))))),
      el('small', { class: 'meta' }, 'Tabelas vão como estão; ajuste no LaTeX se precisar.'));
  }) : [el('p', { class: 'meta' }, 'Sem trecho no protocolo. A IA não escreve nada que não esteja no documento.')];
  return el('details', { class: 'protsec' + (blocks.length ? '' : ' empty') }, el('summary', null, title, el('span', { class: 'n' }, blocks.length)), el('div', { class: 'pbody' }, body));
}

/* ---------- manual de instruções ---------- */
// Texto em manual.js (por idioma). Dentro de uma revisão, destaca o papel de quem lê e a etapa atual.
function manualRole() {
  if (!S.rb) return null;
  const m = me();
  if (m.canAdmin) return 'admin';
  if (m.role === 'viewer') return 'viewer';
  return m.tbRole || m.tiebreaker ? 'tiebreaker' : 'reviewer';
}
function viewManual(main) {
  const M = MANUAL[LANG] || MANUAL['pt-BR'], U = M.ui;
  const role = manualRole(), stage = S.rb ? curStage() : null;
  const here = role ? M.sections.find(s => s.stage === stage) : null;
  const goTo = (id) => { const n = document.getElementById('man-' + id); if (n) { n.scrollIntoView({ behavior: 'smooth', block: 'start' }); n.focus({ preventScroll: true }); } };
  const join = (x) => Array.isArray(x) ? [el('b', null, x[0]), /[.?]$/.test(x[0]) ? ' ' : ': ', x[1]] : x;
  const block = (b) => {
    if (b.p) return el('p', null, b.p);
    if (b.tip) return el('p', { class: 'mantip' }, el('b', null, U.tip + ': '), b.tip);
    if (b.h) return el('h4', { class: 'manh' }, b.h);
    if (b.table) return el('div', { class: 'mantable' }, el('table', null,
      el('thead', null, el('tr', null, b.table.head.map(h => el('th', { scope: 'col' }, h)))),
      el('tbody', null, b.table.rows.map(r => el('tr', null, r.map((c, i) => i ? el('td', { 'data-l': b.table.head[i] }, c) : el('th', { scope: 'row' }, c)))))));
    if (b.ul) return el('ul', { class: 'manlist' }, b.ul.map(x => el('li', null, join(x))));
    if (b.ol) return el('ol', { class: 'manlist' }, b.ol.map(x => el('li', null, join(x))));
    if (b.flow) return el('ol', { class: 'manflow' }, b.flow.map(x => el('li', null, x)));
    if (b.keys) return el('ul', { class: 'mankeys' }, b.keys.map(([k, a]) => el('li', null, el('kbd', null, k), a)));
    if (b.roles) return el('div', { class: 'manroles' }, el('h4', null, U.who), el('table', null, el('tbody', null,
      ['admin', 'reviewer', 'tiebreaker', 'viewer'].map(r => el('tr', { class: r === role ? 'mine' : null },
        el('th', { scope: 'row' }, U.roles[r], r === role ? el('span', { class: 'chip ok' }, U.you) : null), el('td', null, b.roles[r]))))));
    return null;
  };
  const toc = el('nav', { class: 'mantoc', 'aria-label': U.toc }, el('b', null, U.toc),
    el('ol', null, M.sections.map(s => el('li', null, el('button', { type: 'button', class: 'link' + (here && s.id === here.id ? ' here' : ''), onclick: () => goTo(s.id) }, s.title)))));
  const body = el('div', { class: 'manbody' },
    el('h2', null, U.title), el('p', { class: 'manintro' }, M.intro),
    here ? el('div', { class: 'manhere' }, el('span', null, U.here.replace('{papel}', U.roles[role].toLowerCase()).replace('{etapa}', stageLabel(stage))),
      el('button', { class: 'btn sm', type: 'button', onclick: () => goTo(here.id) }, U.goHere)) : null,
    M.sections.map(s => el('section', { class: 'mansec' + (here && s.id === here.id ? ' here' : ''), id: 'man-' + s.id, tabindex: '-1' },
      el('h3', null, s.title), s.blocks.map(block))));
  main.append(el('div', { class: 'manual' }, toc, body));
}

/* ---------- formulário de extração (Configuração) ---------- */
// Campos tirados do protocolo pela IA (ou escritos à mão), revistos aqui; o QUADAS-2 é fixo e só se liga ou desliga.
let FORM_BOX = null;
const FORM_SECTIONS = [['estudo', 'Estudo'], ['populacao', 'População'], ['teste', 'Teste índice (modelo)'], ['referencia', 'Padrão de referência'],
  ['desfechos', 'Desfechos'], ['qualidade', 'Qualidade (outros instrumentos)'], ['outros', 'Outros']];
const FORM_TYPES = [['text', 'Texto curto'], ['longtext', 'Texto longo'], ['number', 'Número'], ['proportion', 'Proporção (n/N)'], ['choice', 'Escolha única'], ['multi', 'Múltipla escolha']];
const FORM_SCOPES = [['study', 'Por estudo'], ['config', 'Por modelo/configuração']];
const selectOf = (pairs, value, label) => { const s = el('select', { 'aria-label': label }, pairs.map(([v, l]) => el('option', { value: v }, l))); s.value = value; return s; };

async function drawForm(box) {
  let r;
  try { r = await api(R('/form')); }
  catch (e) { put(box, el('h2', { class: 'sec' }, 'Formulário de extração'), el('p', { class: 'err' }, e.message)); return; }
  const status = el('div', { class: 'aistatus', role: 'status' });
  const canAi = r.hasProtocol && r.ai;
  const genBtn = el('button', { class: r.form || !canAi ? 'btn' : 'btn pri', type: 'button', disabled: !canAi }, r.form ? 'Gerar de novo a partir do protocolo' : 'Gerar a partir do protocolo');
  genBtn.addEventListener('click', async () => {
    if (r.form && !(await confirmDlg('Gerar de novo', 'O formulário atual, com as suas edições, é substituído por um novo, montado a partir do protocolo guardado.', 'Gerar e substituir'))) return;
    genBtn.disabled = true;
    const msg = 'Montando o formulário a partir do protocolo… {s} s (costuma levar cerca de 1 minuto).';
    put(status, el('p', { class: 'meta' }, t(msg, { s: 0 })));
    try { await runAiJob(R('/form'), {}, (s) => put(status, el('p', { class: 'meta' }, t(msg, { s })))); toast('Formulário montado.'); drawForm(box); }
    catch (e) { put(status, el('p', { class: 'err' }, e.message)); genBtn.disabled = false; }
  });
  const intro = el('p', null, 'Os campos que os revisores vão preencher para cada estudo incluído. A IA monta o formulário a partir do protocolo guardado em Protocolo e IA (itens de dados, desfechos, checklist de qualidade), e você confere, ajusta e salva. O QUADAS-2 vem pronto, com o texto original das perguntas.');
  if (!r.form) {
    put(box, el('h2', { class: 'sec' }, 'Formulário de extração'), intro,
      el('p', { class: 'meta' }, canAi ? 'Ainda não há formulário.' : r.hasProtocol ? 'Escolha e salve o modelo de IA em Protocolo e IA para gerar o formulário, ou comece em branco.' : 'Leia antes o protocolo PROSPERO em Protocolo e IA (o formulário é montado junto), ou comece em branco.'),
      el('div', { class: 'row' }, genBtn, el('button', { class: canAi ? 'btn' : 'btn pri', type: 'button', onclick: async () => {
        try { await api(R('/form'), { method: 'PUT', body: { data: { fields: [], quadas2: true, notes: [] } } }); toast('Formulário criado.'); drawForm(box); } catch (e) { toast(e.message, true); }
      } }, 'Começar em branco')), status);
    return;
  }
  const data = JSON.parse(JSON.stringify(r.form.data));
  const saveBtn = el('button', { class: 'btn pri', type: 'button', disabled: true }, 'Salvar formulário');
  const mark = () => { saveBtn.disabled = false; };
  saveBtn.addEventListener('click', async () => {
    const empty = data.fields.filter(f => !f.label.trim()).length;
    if (empty && !(await confirmDlg('Campos sem nome', t('{n} campo(s) sem nome serão descartados ao salvar.', { n: empty }), 'Salvar assim'))) return;
    try { await api(R('/form'), { method: 'PUT', body: { data } }); toast('Formulário salvo.'); drawForm(box); } catch (e) { toast(e.message, true); }
  });
  const u = r.form.usage || {};
  const origin = r.form.origin === 'ia'
    ? t('Montado por {m} a partir do protocolo, custo {c}. Última alteração: {n}, {d}.', { m: r.form.model_name, c: usdFmt(u.usd || 0), n: r.form.updated_by || '—', d: fmt(r.form.updated_at) })
    : t('Montado à mão. Última alteração: {n}, {d}.', { n: r.form.updated_by || '—', d: fmt(r.form.updated_at) });

  // Pontos que a IA deixou para os autores decidirem.
  const notesBox = el('div', { class: 'protnotes' });
  const drawNotes = () => put(notesBox, data.notes.length ? data.notes.map((n, i) => el('div', { class: 'protnote fnote' }, el('span', null, n),
    el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { data.notes.splice(i, 1); mark(); drawNotes(); } }, 'Resolvido'))) : el('p', { class: 'meta' }, 'Nenhum ponto pendente.'));
  drawNotes();

  const fieldsBox = el('div', { class: 'formsecs' });
  // Seções começam fechadas (um protocolo rende dezenas de campos) e ficam como a pessoa deixou entre um redesenho e outro.
  const openSecs = new Set();
  const counts = el('div', { class: 'protfacts' });
  const drawCounts = () => put(counts,
    el('div', null, el('b', null, data.fields.length), el('span', null, 'campos')),
    el('div', null, el('b', null, data.fields.filter(f => f.required).length), el('span', null, 'obrigatórios')),
    el('div', null, el('b', null, data.fields.filter(f => f.scope === 'config').length), el('span', null, 'por modelo/configuração')),
    el('div', null, el('b', null, data.quadas2 ? r.quadasItems.length : 0), el('span', null, 'itens do QUADAS-2')));
  const drawFields = (focus) => {
    put(fieldsBox, FORM_SECTIONS.map(([sec, title]) => {
      const list = data.fields.filter(f => f.section === sec);
      if (focus === sec) openSecs.add(sec);
      const det = el('details', { class: 'protsec formsec' + (list.length ? '' : ' empty'), open: openSecs.has(sec) },
        el('summary', null, title, el('span', { class: 'n' }, list.length)),
        el('div', { class: 'pbody' }, list.map(f => fieldEditor(f, sec)),
          el('button', { class: 'btn sm addf', type: 'button', onclick: () => {
            const nf = { id: '', section: sec, label: '', type: 'text', options: [], unit: '', help: '', required: false, scope: 'study', source: '' };
            const last = data.fields.map(x => x.section).lastIndexOf(sec);
            data.fields.splice(last >= 0 ? last + 1 : data.fields.length, 0, nf); mark(); drawFields(sec); drawCounts();
            const ins = fieldsBox.querySelectorAll('.formsec')[FORM_SECTIONS.findIndex(s => s[0] === sec)].querySelectorAll('.ffield input.flabel');
            if (ins.length) ins[ins.length - 1].focus();
          } }, 'Adicionar campo')));
      det.addEventListener('toggle', () => { if (det.open) openSecs.add(sec); else openSecs.delete(sec); });
      return det;
    }));
  };
  const move = (f, dir) => {
    const same = data.fields.filter(x => x.section === f.section), i = same.indexOf(f), other = same[i + dir];
    if (!other) return;
    const a = data.fields.indexOf(f), b = data.fields.indexOf(other);
    [data.fields[a], data.fields[b]] = [data.fields[b], data.fields[a]]; mark(); drawFields();
  };
  function fieldEditor(f, sec) {
    const lab = el('input', { type: 'text', class: 'flabel', maxlength: '300', value: f.label, placeholder: 'Nome do campo', 'aria-label': 'Nome do campo' });
    lab.addEventListener('input', () => { f.label = lab.value; mark(); });
    const type = selectOf(FORM_TYPES, f.type, 'Tipo');
    type.addEventListener('change', () => { f.type = type.value; if (!['choice', 'multi'].includes(f.type)) f.options = []; if (f.type !== 'number') f.unit = ''; mark(); drawFields(); });
    const scope = selectOf(FORM_SCOPES, f.scope, 'Nível');
    scope.addEventListener('change', () => { f.scope = scope.value; mark(); drawCounts(); });
    const section = selectOf(FORM_SECTIONS, f.section, 'Seção');
    section.addEventListener('change', () => {
      // Vai para o fim da nova seção.
      data.fields.splice(data.fields.indexOf(f), 1); f.section = section.value;
      const last = data.fields.map(x => x.section).lastIndexOf(f.section);
      const order = FORM_SECTIONS.map(s => s[0]);
      const at = last >= 0 ? last + 1 : data.fields.findIndex(x => order.indexOf(x.section) > order.indexOf(f.section));
      data.fields.splice(at < 0 ? data.fields.length : at, 0, f); mark(); drawFields();
    });
    const req = el('input', { type: 'checkbox' }); req.checked = f.required;
    req.addEventListener('change', () => { f.required = req.checked; mark(); drawCounts(); });
    const help = el('input', { type: 'text', maxlength: '1000', value: f.help, placeholder: 'Orientação para quem extrai (opcional)', 'aria-label': 'Orientação' });
    help.addEventListener('input', () => { f.help = help.value; mark(); });
    let extra = null;
    if (f.type === 'choice' || f.type === 'multi') {
      const opts = el('textarea', { rows: String(Math.min(8, Math.max(2, f.options.length + 1))), 'aria-label': 'Opções, uma por linha', placeholder: 'Uma opção por linha' });
      opts.value = f.options.join('\n');
      opts.addEventListener('input', () => { f.options = opts.value.split('\n').map(x => x.trim()).filter(Boolean); mark(); });
      extra = field('Opções, uma por linha', opts);
    } else if (f.type === 'number') {
      const unit = el('input', { type: 'text', maxlength: '60', value: f.unit, placeholder: 'Ex.: anos', 'aria-label': 'Unidade' });
      unit.addEventListener('input', () => { f.unit = unit.value; mark(); });
      extra = field('Unidade (opcional)', unit);
    } else if (f.type === 'proportion') extra = el('small', { class: 'meta' }, 'Dois números: n (casos) e N (total). A planilha tem uma coluna para cada.');
    const same = data.fields.filter(x => x.section === sec), i = same.indexOf(f);
    return el('div', { class: 'ffield' + (f.required ? ' req' : '') },
      el('div', { class: 'ffhead' }, lab,
        el('div', { class: 'ffacts' },
          el('button', { class: 'btn quiet sm', type: 'button', title: 'Subir', 'aria-label': 'Subir', disabled: i === 0, onclick: () => move(f, -1) }, '↑'),
          el('button', { class: 'btn quiet sm', type: 'button', title: 'Descer', 'aria-label': 'Descer', disabled: i === same.length - 1, onclick: () => move(f, 1) }, '↓'),
          el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { data.fields.splice(data.fields.indexOf(f), 1); mark(); drawFields(); drawCounts(); } }, 'Remover'))),
      el('div', { class: 'ffopts' }, field('Tipo', type), field('Nível', scope), field('Seção', section), el('label', { class: 'chk' }, req, 'Obrigatório')),
      extra, help,
      f.source || f.id ? el('div', { class: 'fffoot' }, f.id ? el('small', { class: 'ffid' }, t('Id: {id}', { id: f.id })) : null,
        f.source ? el('details', { class: 'ffsrc' }, el('summary', null, 'Trecho do protocolo'), el('blockquote', null, f.source)) : null) : null);
  }
  drawFields(); drawCounts();

  // QUADAS-2: fixo, liga e desliga; a prévia mostra as perguntas como vão para o formulário e a planilha.
  const q2 = el('input', { type: 'checkbox' }); q2.checked = data.quadas2;
  q2.addEventListener('change', () => { data.quadas2 = q2.checked; mark(); drawCounts(); });
  const quadas = el('div', { class: 'q2' },
    el('label', { class: 'chk' }, q2, 'Incluir o QUADAS-2 (risco de viés e aplicabilidade, 4 domínios)'),
    el('details', { class: 'protsec' }, el('summary', null, 'Ver as perguntas do QUADAS-2'),
      el('div', { class: 'pbody' }, r.quadas2.map(d => el('div', { class: 'q2dom' }, el('b', null, d.name),
        el('ol', null, d.questions.map(q => el('li', null, q))),
        el('p', { class: 'meta' }, t('Risco de viés: {q} (baixo, alto, incerto)', { q: d.bias })),
        d.applicability ? el('p', { class: 'meta' }, t('Aplicabilidade: {q} (baixa, alta, incerta)', { q: d.applicability })) : null)),
        el('div', { class: 'q2dom' }, el('b', null, t('{q} (baixo, alto, incerto)', { q: r.quadasOverall.label })),
          el('p', { class: 'meta' }, 'O QUADAS-2 não define um julgamento geral. A coluna existe para o gráfico de risco de viés e para o GRADE, com a regra que vocês adotarem (o comum: baixo só se os quatro domínios forem baixos; alto se algum for alto; incerto nos demais).')),
        el('p', { class: 'meta' }, 'Perguntas de sinalização: sim, não, incerto ou não se aplica (para perguntas que não cabem na revisão, como o limiar pré-especificado num laudo gerado por IA). Whiting et al., Ann Intern Med 2011;155:529-536.'))));

  const delBtn = el('button', { class: 'btn quiet', type: 'button', onclick: async () => {
    if (!(await confirmDlg('Remover formulário', 'Os campos e as suas edições são apagados. O protocolo não muda.', 'Remover'))) return;
    try { await api(R('/form'), { method: 'DELETE' }); toast('Formulário removido.'); drawForm(box); } catch (e) { toast(e.message, true); }
  } }, 'Remover formulário');
  const dl = el('div', { class: 'row' },
    el('a', { class: 'btn', href: R('/export/formulario.csv'), download: '' }, 'Dicionário de dados (CSV)'),
    el('a', { class: 'btn', href: R('/export/extracao.csv'), download: '' }, 'Planilha de extração (CSV)'));
  put(box, el('h2', { class: 'sec' }, 'Formulário de extração'), intro, el('p', { class: 'meta' }, origin), counts,
    el('h4', { class: 'sub2' }, 'Pontos para os autores'), notesBox,
    el('h4', { class: 'sub2' }, 'Campos, por seção'),
    el('p', { class: 'meta' }, '"Por modelo/configuração" marca os dados que se repetem quando um estudo testa vários modelos ou configurações; na planilha, cada configuração ocupa uma linha.'),
    fieldsBox,
    el('h4', { class: 'sub2' }, 'QUADAS-2'), quadas,
    el('h4', { class: 'sub2' }, 'Arquivos'),
    el('p', { class: 'meta' }, 'O dicionário lista cada campo com tipo, opções e o trecho do protocolo. A planilha tem uma linha por artigo (os do texto completo na etapa 2; os incluídos, na síntese), com o mesmo ART e a mesma chave BibTeX do sistema, para extrair fora daqui se preferirem. Salve antes de baixar.'),
    dl,
    el('div', { class: 'row end protsave' }, delBtn, genBtn, saveBtn), status);
}

/* ---------- triagem ---------- */
function matches(a) {
  const f = S.f, m = a.mine, ed = editable();
  // Minha decisão: várias opções valem juntas (ou); nenhuma marcada = todas.
  if (ed && f.mine.length && !(reasonless(m) ? ['none', 'E'] : [m ? m.dec : 'none']).some(k => f.mine.includes(k))) return false;
  if (f.code && !(ed ? m && m.codes.includes(f.code) : Object.values(a.others || {}).some(o => o.codes.includes(f.code)))) return false;
  if (f.queue && !a.queue) return false;
  // Texto não obtido: só aparece quando pedido (filtro de PDF ou de situação).
  if (a.unavailable && f.pdf !== 'na' && f.status !== 'nao_obtido') return false;
  if (f.pdf === 'na' && !a.unavailable) return false;
  if (f.pdf === 'with' && !a.pdf) return false;
  if (f.pdf === 'without' && a.pdf) return false;
  if (showOthers() && f.status && a.status !== f.status) return false;
  if (f.next === 'maybe' && !(a.next && MAYBE.has(a.status) && a.next.pick === null)) return false;
  if ((f.next === 'in' || f.next === 'out') && a.next && (f.next === 'in') !== a.next.in) return false;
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
// Como seg(), mas cada opção liga e desliga sozinha; "Todas" (lista vazia) limpa a escolha. Marcar todas = Todas.
function segMulti(allLabel, options, get, set) {
  const box = el('div', { class: 'seg', role: 'group' });
  const toggle = (v) => { const cur = get(); const nx = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v]; set(nx.length === options.length ? [] : nx); draw(); };
  const draw = () => box.replaceChildren(
    el('button', { type: 'button', 'aria-pressed': String(!get().length), onclick: () => { set([]); draw(); } }, allLabel),
    ...options.map(([v, n]) => el('button', { type: 'button', 'aria-pressed': String(get().includes(v)), onclick: () => toggle(v) }, n)));
  draw(); return box;
}

function legend() {
  return el('details', { class: 'leg' }, el('summary', null, 'Critérios de inclusão e exclusão (legenda dos códigos)'),
    el('div', { class: 'tw' }, el('table', null, el('thead', null, el('tr', null, ['Código', 'Texto curto', 'Protocolo'].map(h => el('th', null, h)))),
      el('tbody', null, S.rb.criteria.map(c => el('tr', null, el('td', { class: 'nw' }, el('b', null, c.id)), el('td', null, c.short), el('td', null, c.full)))))));
}

/* ---------- síntese (etapa 3): material dos escolhidos e envio ao Overleaf ---------- */
function viewSynth(main) {
  const head = el('section', { class: 'panel synthhead', 'aria-label': 'Texto final no Overleaf' }, el('p', { class: 'meta' }, 'Carregando…'));
  const list = el('div', { id: 'list' });
  main.append(el('div', { class: 'synthwrap' }, head,
    el('div', { class: 'count' }, plural(S.articles.length, 'artigo escolhido', 'artigos escolhidos')), list));
  S.articles.forEach(a => list.append(buildCard(a)));
  api(R('/synthesis')).then(d => drawSynthHead(head, d)).catch(e => put(head, el('p', { class: 'meta' }, e.message)));
}
function drawSynthHead(head, d) {
  const tpls = d.templates;
  let cur = tpls.some(x => x.id === store.get('triagem.modelo')) ? store.get('triagem.modelo') : tpls[0].id;
  const zipUrl = () => R('/export/latex.zip?') + new URLSearchParams({ modelo: cur });
  const dl = el('a', { class: 'btn', href: zipUrl(), download: '' }, 'Baixar .zip');
  const opts = el('div', { class: 'tpls', role: 'radiogroup', 'aria-label': 'Modelo' }, tpls.map(tp => {
    const r = el('input', { type: 'radio', name: 'tpl', value: tp.id }); r.checked = tp.id === cur;
    r.addEventListener('change', () => { cur = tp.id; store.set('triagem.modelo', cur); dl.href = zipUrl(); });
    return el('label', { class: 'tpl' }, r, el('span', null, el('b', null, tp.name), el('small', null, tp.desc), el('code', null, tp.cls)));
  }));
  const send = el('button', { class: 'btn pri', type: 'button', onclick: () => sendOverleaf(tpls.find(x => x.id === cur), send) }, 'Abrir no Overleaf');
  put(head, el('h2', { class: 'sec' }, 'Texto final no Overleaf'),
    el('p', null, t('{n} artigos escolhidos, com {c} comentários e {a} trechos anotados nos PDFs.', { n: d.articles, c: d.comments, a: d.notes })),
    el('p', { class: 'meta' }, 'O pacote leva o modelo da revista, o referencias.bib com todos os artigos escolhidos e uma seção de rascunho em azul-claro com os comentários e os trechos anotados, já com as citações. Leve cada parte para a seção certa do artigo e apague o rascunho no fim.'),
    d.withBib < d.articles ? el('p', { class: 'meta' }, t('{a} de {b} artigos já têm a referência completa do Crossref; os demais saem com os dados da revisão enquanto a busca continua em segundo plano.', { a: d.withBib, b: d.articles })) : null,
    el('div', { class: 'f' }, el('div', { class: 'lbl' }, 'Modelo'), opts),
    el('div', { class: 'row' }, viewing() ? null : send, viewing() ? null : dl),
    el('p', { class: 'meta' }, 'Cada envio cria um projeto novo no Overleaf, na conta de quem clicar (é preciso estar com a sessão aberta lá). No plano gratuito do Overleaf, o projeto aceita um colaborador além do dono.'));
}
// Gera o .zip e o entrega ao Overleaf pela API "Open in Overleaf" (formulário com o .zip em data: URI).
// A janela abre já no clique, para o navegador não barrar como pop-up; o formulário é enviado para ela depois.
async function sendOverleaf(tp, btn) {
  const win = window.open('about:blank', 'overleaf');
  btn.disabled = true;
  try {
    const r = await fetch(R('/export/latex.zip?') + new URLSearchParams({ modelo: tp.id, para: 'overleaf' }), { credentials: 'same-origin', headers: { 'X-Requested-With': 'review-funnel' } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || t('Não foi possível gerar o pacote.'));
    const blob = new Blob([await r.arrayBuffer()], { type: 'application/zip' });
    const uri = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(blob); });
    const f = el('form', { method: 'POST', action: 'https://www.overleaf.com/docs', target: win && !win.closed ? 'overleaf' : '_blank', class: 'hidden' },
      el('input', { type: 'hidden', name: 'snip_uri', value: uri }), el('input', { type: 'hidden', name: 'engine', value: tp.engine }),
      el('input', { type: 'hidden', name: 'main_document', value: 'main.tex' }));
    document.body.append(f); f.submit(); f.remove();
    toast('Pacote enviado ao Overleaf: confira a nova aba.');
  } catch (e) { if (win && !win.closed) win.close(); toast(e.message, true); }
  finally { btn.disabled = false; }
}

function viewTriage(main) {
  if (synth()) return viewSynth(main);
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
      segMulti('Todas', [['none', 'Sem decisão'], ['I', 'Incluir'], ['E', 'Excluir'], ['M', 'Talvez']], () => f.mine, v => { f.mine = v; redraw(); })) : null,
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
    if (!S.pub && ed) {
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
  if (S.articles.some(a => a.next) && (showOthers() || closed())) {
    const nx = el('select', { 'aria-label': 'Próxima etapa' }, el('option', { value: '' }, 'Todos'), el('option', { value: 'in' }, 'Vão para a próxima etapa'), el('option', { value: 'maybe' }, t('Em dúvida, a decidir ({n})', { n: S.articles.filter(a => a.next && MAYBE.has(a.status) && a.next.pick === null).length })), el('option', { value: 'out' }, 'Não vão'));
    nx.value = f.next; nx.addEventListener('change', () => { f.next = nx.value; redraw(); });
    filters.append(el('div', { class: 'f' }, el('label', null, t('Próxima etapa ({n})', { n: S.articles.filter(a => a.next && a.next.in).length })), nx));
  }
  if (S.stage >= 2 || S.articles.some(a => a.pdf)) {
    const nNa = S.articles.filter(a => a.unavailable).length;
    const ps = el('select', { 'aria-label': 'PDF' }, el('option', { value: '' }, 'Todos'), el('option', { value: 'with' }, 'Com PDF'), el('option', { value: 'without' }, 'Sem PDF'),
      nNa ? el('option', { value: 'na' }, t('Texto não obtido ({n})', { n: nNa })) : null);
    ps.value = f.pdf; ps.addEventListener('change', () => { f.pdf = ps.value; redraw(); });
    filters.append(el('div', { class: 'f' }, el('label', null, 'PDF'), ps));
  }
  filters.append(el('button', { class: 'link', type: 'button', onclick: () => { S.f = { ...FILTERS(), queue: me().tiebreaker }; render(); } }, 'Limpar filtros'));
  S._absNote = el('div'); S._nextNote = el('div'); S._pdfNote = el('div');
  // No computador os filtros ficam abertos no trilho; no celular começam recolhidos para o artigo aparecer logo.
  const active = f.q || f.mine.length || f.code || f.status || f.next || f.pdf;
  const fbox = el('details', { class: 'fbox', open: matchMedia('(min-width: 981px)').matches || null },
    el('summary', null, 'Busca e filtros', active ? el('span', { class: 'on' }, 'ativos') : null), el('div', { class: 'toolbar' }, filters));
  main.append(el('div', { class: 'triage' },
    el('aside', { class: 'rail', 'aria-label': 'Andamento e filtros' }, prog, S._pdfCount = el('div', { class: 'pdfcount' }), fbox),
    el('div', { class: 'flow' }, S._nextNote, S._pdfNote, S._absNote, legend(), count, list)));
  updAbsNote(); updNextNote(); updPdfNote();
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
  const arts = screened(), n = arts.length, ed = editable();
  const done = ed ? arts.filter(a => a.mine).length
    : arts.filter(a => a.status && !['pendente', 'aguardando_revisor', 'aguardando_desempate'].includes(a.status)).length;
  const who = !ed ? 'Com situação final' : acting() || viewing() ? t('{nome} decidiu', { nome: userName(S.targetId) }) : 'Você decidiu';
  let c;
  if (ed) { c = { I: 0, M: 0, E: 0, U: 0 }; arts.forEach(a => { c[a.mine ? a.mine.dec : 'U']++; }); c.done = done; }
  else c = finalCounts(arts);
  p.update(who, c, n, !!p._drawn); p._drawn = true;
  updPdfCount();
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
  const tail = [nextRow(a), ...a.comments.map(c => commentEl(a, c))];
  const inPdf = S.view === 'leitor', absEl = inPdf ? (a.unavailable ? unavEl(a) : null) : [abstractEl(a), a.unavailable ? unavEl(a) : pdfRow(a)];
  if (me().canComment && !viewing() && !closed() && (editable() || !acting())) tail.push(commentBox(a));
  if (synth()) {
    card.className = 'card synth';
    const hist = a.history || [];
    put(card, head, meta, absEl, hist.length ? el('div', { class: 'hist' }, el('div', { class: 'grp' }, 'Comentários das etapas anteriores'),
      hist.map(c => el('div', { class: 'cm old' }, el('div', { class: 'who' }, el('b', null, c.user), el('span', { class: 'stg' }, stageLabel(c.stage)), el('time', null, fmt(c.created_at))), el('div', { class: 'txt' }, c.text)))) : null,
      a.comments.length || tail.length > 1 ? el('div', { class: 'grp' }, 'Comentários da síntese') : null, tail);
    return;
  }
  if (!editable()) {
    card.className = 'card ' + (STATUS_DEC[a.status] || '') + (S.mode === 'leitura' ? ' reading' : '');
    const ob = othersBox(a, null);
    put(card, head, meta, absEl, ob.childElementCount ? ob : null,
      a.status ? el('div', { class: 'final' }, 'Situação: ', el('b', null, STATUS[a.status] || a.status)) : null, tail);
    return;
  }
  card.className = 'card ' + (a.mine ? a.mine.dec : '') + (S.mode === 'leitura' ? ' reading' : '');
  const m = a.mine, locked = (S.pub || closed() || !!a.unavailable) && !viewing(), ro = viewing() || locked;
  const decbar = el('div', { class: 'decbar' + (ro ? ' ro' : ''), role: 'group', 'aria-label': 'Decisão' },
    ['I', 'E', 'M'].map(d => el('button', { type: 'button', class: d, disabled: ro, 'aria-pressed': String(!!m && m.dec === d), 'aria-keyshortcuts': S.mode === 'leitura' && !ro ? KEY[d] : null, onclick: () => chooseDec(a, d) }, DEC[d],
      S.mode === 'leitura' && !ro ? el('kbd', { 'aria-hidden': 'true' }, KEY[d]) : null)),
    ro ? null : el('button', { type: 'button', class: 'U', title: 'Remove a decisão (volta a indefinido)', onclick: () => chooseDec(a, null) }, 'Limpar'));
  const chips = (kind, label) => el('div', { class: 'codes' + (ro ? ' ro' : '') }, el('span', { class: 'grp' }, label),
    S.rb.criteria.filter(c => c.kind === kind && (!ro || (m && m.codes.includes(c.id)))).map(c => el('button', { type: 'button', class: 'chip ' + kind, disabled: ro, title: c.id + ' · ' + (c.full || c.short), 'aria-pressed': String(!!m && m.codes.includes(c.id)), onclick: () => toggleCode(a, c.id) }, c.id + ' ' + c.short)));
  const parts = [head, meta, absEl, decbar];
  if (locked && !a.unavailable) parts.push(el('div', { class: 'meta lock' }, closed() ? 'Decisões travadas: esta etapa foi encerrada.' : me().canAdmin ? 'Decisões travadas: os resultados foram publicados. Para alterar, desfaça a publicação em Configuração.' : 'Decisões travadas: os resultados foram publicados.'));
  // Texto completo: excluir exige o motivo (protocolo); incluir e talvez, não.
  const needR = reasonless(m) && !ro;
  if (needR) parts.push(el('div', { class: 'meta warnr', role: 'status' }, 'Escolha o motivo da exclusão: no texto completo ele é obrigatório, e sem ele a decisão não conta.'));
  // Na leitura do PDF bastam a decisão e, ao excluir, o motivo; os demais códigos ficam na lista da triagem.
  if (inPdf) {
    if (!ro && !m) parts.push(el('div', { class: 'meta' }, 'Leia o texto completo e escolha incluir, excluir ou talvez. Ao excluir, escolha o motivo.'));
    else if (m && m.dec === 'E') parts.push(chips('E', 'Motivo da exclusão'));
  }
  else if (ro) { if (m) ['I', 'E'].filter(k => m.codes.some(c => c[0] === k)).forEach(k => parts.push(chips(k, k === 'I' ? 'Inclusão' : 'Exclusão'))); }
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
      const r = await api(`/api/articles/${a.id}/comments`, { method: 'POST', body: { text, stage: S.stage, as: acting() ? S.targetId : undefined } });
      a.comments.push(r.comment); a._draft = ''; refreshCard(a); toast('Comentário salvo.');
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') send(); });
  const btn = el('button', { class: 'btn sm', type: 'button', onclick: send }, 'Comentar');
  return el('div', { class: 'addc' }, ta, btn);
}

function commentEl(a, c) {
  const mine = !viewing() && !closed() && me().role !== 'viewer' && (c.user_id === S.user.id || me().canAdmin);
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
      const body = { dec: a.mine ? a.mine.dec : null, codes: a.mine ? a.mine.codes : [], stage: S.stage, as: acting() ? S.targetId : undefined };
      const r = await api(`/api/articles/${a.id}/decision`, { method: 'PUT', body });
      if (r.changed) { toast('Salvo e registrado no log.'); refreshPending(); }
    } catch (e) { a.mine = prev; refreshCard(a); updateProgress(); toast(e.message, true); }
  });
}

/* ---------- resumo ---------- */
function viewResumo(main) {
  const users = screenerList();
  const dec = (a) => { const m = { ...(a.others || {}) }; Object.keys(m).forEach(k => { m[k] = m[k].dec; }); if (a.mine && editable()) m[S.targetId] = a.mine.dec; return m; };
  const arts = screened(), n = arts.length;
  const cnt = {}; S.articles.forEach(a => { cnt[a.status] = (cnt[a.status] || 0) + 1; });
  const sum = (...k) => k.reduce((s, x) => s + (cnt[x] || 0), 0);
  const kp = [[n, 'artigos'], [sum('incluido_consenso', 'incluido_desempate'), 'incluídos'], [sum('excluido_consenso', 'excluido_desempate'), 'excluídos'],
    [sum('talvez_desempate', 'duvida_consenso'), 'em dúvida'], [sum('aguardando_desempate', 'aguardando_revisor', 'pendente'), 'pendentes']];
  if (cnt.nao_obtido) kp.push([cnt.nao_obtido, 'textos não obtidos']);
  const ov = decanterEl('Situação final dos artigos');
  ov.update('Com situação final', finalCounts(arts), n, false);
  const bars = el('div');
  users.forEach(u => {
    const c = { I: 0, E: 0, M: 0 }; arts.forEach(a => { const d = dec(a)[u.id]; if (d) c[d]++; });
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
      return (d.etapa > 1 ? t('Etapa {n}', { n: d.etapa }) + ': ' : '') + parts.join('; ');
    }
    case 'etapa_iniciada': return t('{etapa}, com {n} artigos', { etapa: stageLabel(d.etapa), n: d.artigos });
    case 'etapa_desfeita': return stageLabel(d.etapa);
    case 'pdf_anexado': return d.arquivo + ' (' + fmtSize(d.tamanho) + ', ' + t(PDF_SOURCE[d.origem] || d.origem) + ')' + (d.substituiu ? t('; substituiu {f}', { f: d.substituiu }) : '');
    case 'pdf_removido': return d.arquivo;
    case 'latex_exportado': return t('modelo {m}', { m: d.modelo }) + (d.destino === 'overleaf' ? ' → Overleaf' : ' (.zip)') + ' · ' + plural(d.artigos, 'artigo', 'artigos');
    case 'texto_nao_obtido': case 'texto_nao_obtido_desfeito': return stageLabel(d.etapa) + ': ' + d.motivo;
    case 'pdfs_buscados': return t('{a} de {b} encontrados', { a: d.encontrados, b: d.procurados }) + (d.fontes && Object.keys(d.fontes).length ? ' (' + Object.entries(d.fontes).map(([k, v]) => k + ' ' + v).join(', ') + ')' : '') + (d.interrompida ? t('; interrompida') : '');
    case 'motivo_exclusao': return stageLabel(d.etapa) + ' · ' + (d.de || '—') + ' → ' + (d.para || '—') + (d.automatico ? ' ' + t('(automático)') : '');
    case 'ficha_campo': return stageLabel(d.etapa) + ' · ' + t(FIELD_LABEL[d.campo] || d.campo) + ': ' + (d.para ? d.para.slice(0, 200) + (d.para.length > 200 ? '…' : '') : t('(apagado)'));
    case 'anotacao_criada': case 'anotacao_removida': return t('p. {n}', { n: d.pagina }) + (d.campo ? ' · ' + t(FIELD_LABEL[d.campo] || d.campo) : '') + (d.criterio ? ' · ' + d.criterio : '') + (d.trecho ? ' · “' + d.trecho.slice(0, 160) + (d.trecho.length > 160 ? '…' : '') + '”' : '') + (d.nota ? ' · ' + d.nota : '');
    case 'anotacao_editada': return (d.nota_de !== d.nota_para ? (d.nota_de || '∅') + ' → ' + (d.nota_para || '∅') : '') + (d.criterio_de !== d.criterio_para ? (d.nota_de !== d.nota_para ? '; ' : '') + (d.criterio_de || '∅') + ' → ' + (d.criterio_para || '∅') : '');
    case 'etapa_escolha': return (d.entra ? t('Vai para a {etapa}', { etapa: stageLabel(d.etapa) }) : t('Não vai para a {etapa}', { etapa: stageLabel(d.etapa) })) + (d.para === null ? ' ' + t('(volta ao automático)') : ' ' + t('(escolha manual)'));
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
    case 'chaves_api': return [['gravadas', 'Gravadas'], ['removidas', 'Removidas']].filter(([k]) => d[k] && d[k].length).map(([k, l]) => t(l) + ': ' + d[k].map(p => KEY_INFO[p] ? KEY_INFO[p].name : AI_NAMES[p] || p).join(', ')).join('; ');
    case 'ia_config': return (AI_NAMES[d.fornecedor] || d.fornecedor) + ': ' + d.modelo;
    case 'ia_protocolo': return t('{tipo}, {m}: {c}, {s} s', { tipo: d.tipo === 'prospero' ? 'PROSPERO' : t('planejamento'), m: d.modelo, c: usdFmt(d.custo_usd || 0), s: d.segundos }) + (d.notas ? t(', {n} pontos para os autores', { n: d.notas }) : '');
    case 'ia_formulario': return t('{m}: {n} campos, {c}, {s} s', { m: d.modelo, n: d.campos, c: usdFmt(d.custo_usd || 0), s: d.segundos }) + (d.notas ? t(', {n} pontos para os autores', { n: d.notas }) : '');
    case 'formulario_extracao': return t('{n} campos', { n: d.campos }) + (d.novos && d.novos.length ? t(', {n} novos', { n: d.novos.length }) : '') + (d.removidos && d.removidos.length ? t(', {n} removidos', { n: d.removidos.length }) : '') + (d.quadas2 ? ', QUADAS-2' : '');
    case 'protocolo_editado': return d.notas_pendentes ? t('{n} pontos pendentes', { n: d.notas_pendentes }) : '';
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
  const pdfBox = el('div', { class: 'panel' });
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
    absBox, pdfBox,
    el('div', { class: 'panel' }, el('div', { class: 'sechead' }, el('h2', { class: 'sec' }, 'Duplicados na revisão'),
      el('button', { class: 'btn', type: 'button', onclick: () => loadDups(dupBox) }, 'Procurar duplicados')),
      el('p', { class: 'meta' }, 'Procura artigos repetidos entre os que já estão na triagem. O duplicado sai da triagem, mas continua guardado e pode ser restaurado.'),
      dupBox),
    el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Importações anteriores'), histBox));
  loadDups(dupBox, true);
  loadHistory(histBox);
  drawAbstracts(absBox);
  drawPdfs(pdfBox);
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
/* ---------- etapas: o caminho da revisão, passo a passo (admin) ---------- */
// Cada passo acende quando é feito; o da vez fica em destaque com o comando certo; os seguintes dizem o que os libera.
async function setPublished(on) {
  const f = S._flow && S._flow.cur, left = f && !on ? f.open + f.waitTb : 0;
  const msg = on ? 'Os revisores voltarão a ver apenas o que escolheram, e as decisões destravam. Confirmar?'
    : [left ? el('p', { class: 'warnbox' }, t('Atenção: {n} ainda sem situação final (sem a decisão de todos ou aguardando desempate). Publicando agora, as decisões travam e eles não passam para a etapa seguinte.', { n: plural(left, 'artigo', 'artigos') })) : null,
      el('p', null, 'A partir de agora todos os revisores poderão ver as decisões e comentários uns dos outros, e ninguém poderá alterar as decisões, nem você, até desfazer a publicação. Confirmar?')];
  if (!(await confirmDlg(on ? 'Desfazer publicação' : 'Publicar resultados', msg, on ? 'Despublicar' : 'Publicar'))) return;
  try { await api(R(), { method: 'PATCH', body: { published: !on } }); await reloadReview(); toast(on ? 'Publicação desfeita.' : 'Resultados publicados.'); render(); }
  catch (e) { toast(e.message, true); }
}
async function undoStage() {
  if (!(await confirmDlg(t('Desfazer o início da {etapa}', { etapa: stageLabel(curStage()) }), 'A revisão volta para a etapa anterior, que continua publicada. Só funciona enquanto a etapa atual não tiver decisões nem comentários.', 'Desfazer'))) return;
  try { await api(R('/stages/' + curStage()), { method: 'DELETE' }); S.stage = curStage() - 1; await reloadReview(); toast('Início da etapa desfeito.'); render(); } catch (e) { toast(e.message, true); }
}
async function viewFlow(main) {
  const box = el('div', null, el('p', { class: 'meta' }, 'Carregando…'));
  main.append(el('div', { class: 'pagehead' }, el('div', null, el('h2', null, 'Etapas e publicação'),
    el('p', null, 'O caminho da revisão, passo a passo. Os passos feitos ficam marcados; o destacado é o que falta fazer agora.'))), box);
  let f; try { f = await api(R('/flow')); } catch (e) { put(box, el('p', { class: 'err' }, e.message)); return; }
  if (!box.isConnected) return;
  S._flow = f;
  const pr = el('div', { class: 'panel', id: 'prisma' }, el('h2', { class: 'sec' }, 'Fluxograma PRISMA 2020'), el('p', { class: 'meta' }, 'Carregando…'));
  put(box, el('ol', { class: 'flow' }, [1, 2, SYNTH].map(n => flowStage(n, f))), pr);
  drawPrisma(pr);
}

/* ----- fluxograma PRISMA 2020 (Etapas, admin) ----- */
// O desenho vem pronto do servidor (SVG); aqui ficam os downloads e os números de antes da importação.
async function drawPrisma(box) {
  let r;
  try { r = await api(R('/prisma')); } catch (e) { put(box, el('h2', { class: 'sec' }, 'Fluxograma PRISMA 2020'), el('p', { class: 'err' }, e.message)); return; }
  const p = r.prisma, x = p.extra || {};
  const fig = el('div', { class: 'prismafig' });
  const svgNode = new DOMParser().parseFromString(r.svg, 'image/svg+xml').documentElement;
  fig.append(document.importNode(svgNode, true));
  const num = (v) => Number(v).toLocaleString(LANG);
  const removed = p.duplicates + p.automation + p.otherRemoved;
  const check = p.check.ok
    ? el('p', { class: 'okmsg' }, t('Confere: {a} identificados − {b} removidos antes da triagem = {c}, o mesmo número de registros triados.', { a: num(p.identified), b: num(removed), c: num(p.check.screened) }))
    : el('p', { class: 'err' }, t('A conta não fecha: {a} identificados − {b} removidos antes da triagem = {c}, mas a triagem tem {d} registros. Confira os números abaixo.', { a: num(p.identified), b: num(removed), c: num(p.check.expected), d: num(p.check.screened) }));
  const png = async () => {
    try {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg);
      await img.decode();
      const c = document.createElement('canvas'), k = 2;
      c.width = img.naturalWidth * k; c.height = img.naturalHeight * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      el('a', { href: c.toDataURL('image/png'), download: 'prisma-2020.png' }).click();
    } catch (e) { toast('Não foi possível gerar o PNG.', true); }
  };
  const copyTex = async () => {
    try {
      const res = await fetch(R('/export/prisma.tex'), { credentials: 'same-origin', headers: { 'X-Requested-With': 'review-funnel' } });
      if (!res.ok) throw new Error();
      await navigator.clipboard.writeText(await res.text());
      toast('Código TikZ copiado. No LaTeX, carregue \\usepackage{tikz} e \\usetikzlibrary{calc,fit,arrows.meta}.');
    } catch { toast('Não foi possível copiar.', true); }
  };
  // Números de antes da importação: total da busca, por base, registros, duplicados e outros removidos.
  const numIn = (v, label, ph) => { const i = el('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', 'aria-label': label, placeholder: ph || '' }); if (v !== null && v !== undefined) i.value = String(v); return i; };
  const total = numIn(x.total, 'Total de registros das bases', String(p.bySource.reduce((a, d) => a + d.n, 0)));
  const registers = numIn(x.registers || 0, 'Registros de registros de estudos');
  const dups = numIn(x.duplicates || 0, 'Duplicados removidos antes da importação');
  const auto = numIn(x.automation || 0, 'Marcados como inelegíveis por automação');
  const other = numIn(x.otherRemoved || 0, 'Removidos por outros motivos');
  let rows = (x.databases || p.bySource).map(d => ({ name: d.name, n: d.n }));
  const dbBox = el('div', { class: 'prdbs' });
  const drawDbs = () => put(dbBox, rows.map((d, i) => {
    const nm = el('input', { type: 'text', maxlength: '100', value: d.name, 'aria-label': 'Base' }), nv = numIn(d.n, t('Registros de {b}', { b: d.name || '…' }));
    nm.addEventListener('input', () => { d.name = nm.value; }); nv.addEventListener('input', () => { d.n = nv.value; });
    return el('div', { class: 'prdb' }, nm, nv, el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { rows.splice(i, 1); drawDbs(); } }, 'Remover'));
  }), el('div', { class: 'row' },
    el('button', { class: 'btn sm', type: 'button', onclick: () => { rows.push({ name: '', n: 0 }); drawDbs(); dbBox.querySelector('.prdb:last-of-type input').focus(); } }, 'Acrescentar base'),
    el('button', { class: 'btn quiet sm', type: 'button', onclick: () => { rows = p.bySource.map(d => ({ ...d })); drawDbs(); } }, 'Usar as bases do sistema')));
  drawDbs();
  const save = el('button', { class: 'btn pri', type: 'button', onclick: async () => {
    save.disabled = true;
    try {
      await api(R('/prisma'), { method: 'PUT', body: { total: total.value === '' ? null : total.value, databases: rows.map(d => ({ name: d.name, n: d.n === '' ? 0 : d.n })),
        registers: registers.value, duplicates: dups.value, automation: auto.value, otherRemoved: other.value } });
      toast('Números do PRISMA salvos.'); drawPrisma(box);
    } catch (e) { toast(e.message, true); save.disabled = false; }
  } }, 'Salvar números');
  const form = el('details', { class: 'prform' }, el('summary', null, 'Números de antes da importação'),
    el('p', { class: 'meta' }, 'O sistema só conhece os registros importados. O que aconteceu antes (o total que cada busca trouxe e os duplicados tirados no Rayyan, no Parsifal ou no gerenciador de referências) você informa aqui. Tudo fica no log.'),
    el('div', { class: 'stack-form' },
      field('Registros identificados nas bases (total)', total, t('Vazio: usa os {n} registros importados.', { n: num(p.bySource.reduce((a, d) => a + d.n, 0)) })),
      el('div', { class: 'fld' }, el('span', { class: 'flab' }, 'Por base'),
        el('small', null, 'Os números que vêm do sistema contam cada registro uma vez, já sem os duplicados. Se tiver o número de cada busca, troque aqui.'), dbBox),
      field('Registros de registros de estudos (ClinicalTrials.gov, ICTRP…)', registers),
      field('Duplicados removidos antes da importação', dups, p.duplicatesHere ? t('Mais {n} marcados como duplicados aqui no sistema, somados no fluxograma.', { n: num(p.duplicatesHere) }) : null),
      field('Marcados como inelegíveis por ferramentas de automação', auto),
      field('Removidos por outros motivos antes da triagem', other)),
    el('div', { class: 'row' }, save),
    x.updated_at ? el('p', { class: 'meta' }, t('Última alteração: {n}, {d}.', { n: x.updated_by || '—', d: fmt(x.updated_at) })) : null);
  if (!x.updated_at && !p.check.ok) form.open = true;
  const pend = !p.ready.fulltext ? el('p', { class: 'meta' }, 'As caixas tracejadas se completam quando as etapas forem publicadas.') : null;
  put(box, el('h2', { class: 'sec' }, 'Fluxograma PRISMA 2020'),
    el('p', null, 'O diagrama oficial do PRISMA 2020, com os números da triagem. Baixe a figura para colar no texto, copie o código TikZ ou use o kit LaTeX da síntese, que já traz a figura em gerado/prisma.tex.'),
    check, pend, fig,
    el('div', { class: 'row' }, el('a', { class: 'btn', href: R('/export/prisma.svg'), download: '' }, 'Baixar SVG'),
      el('button', { class: 'btn', type: 'button', onclick: png }, 'Baixar PNG'),
      el('button', { class: 'btn', type: 'button', onclick: copyTex }, 'Copiar código TikZ')),
    form);
}
const STEP_STATE = { done: 'Feito', warn: 'Incompleto', now: 'Agora', next: 'Depois' };
function flowStep(s) {
  return el('li', { class: 'fstep ' + s.state },
    el('span', { class: 'fdot', 'aria-hidden': 'true' }, s.state === 'done' ? '✓' : s.state === 'warn' ? '!' : ''),
    el('div', { class: 'fbody' },
      el('div', { class: 'ftitle' }, el('h4', null, s.title), el('span', { class: 'fstate' }, STEP_STATE[s.state])),
      el('p', null, s.text), s.body || null,
      s.acts && s.acts.filter(Boolean).length ? el('div', { class: 'row' }, s.acts) : null));
}
const fbtn = (label, onclick, cls = '', extra = {}) => el('button', { class: 'btn sm ' + cls, type: 'button', onclick, ...extra }, label);
function flowStage(n, f) {
  const cs = f.stage, st = (S.rb.stages || []).find(x => x.num === n), after = (S.rb.stages || []).find(x => x.num === n + 1);
  const state = n < cs ? 'done' : n === cs ? 'now' : 'next';
  const sub = state === 'done' ? (n < SYNTH && after ? t('Encerrada: {a}, {b} para a {etapa}.', { a: plural(st.articles, 'artigo', 'artigos'), b: plural(after.articles, 'passou', 'passaram'), etapa: stageLabel(n + 1) }) : 'Encerrada.')
    : state === 'now' ? (st ? t('Em andamento, com {n}.', { n: plural(st.articles, 'artigo', 'artigos') }) : 'Em andamento.')
    : t('Começa quando a {etapa} for encerrada.', { etapa: stageLabel(n - 1) });
  const acts = [];
  if (state === 'done' && n < SYNTH) acts.push(el('button', { class: 'link', type: 'button', onclick: async () => { S.stage = n; S.limit = PAGE; S.cur = null; S.curIdx = 0; S.f = { ...FILTERS() }; try { await loadArticles(); } catch (e) { toast(e.message, true); return; } go('#/r/' + S.rid + '/triagem'); } }, 'Ver as decisões'));
  if (state === 'now' && n > 1) acts.push(el('button', { class: 'link', type: 'button', onclick: undoStage }, t('Desfazer o início da {etapa}', { etapa: stageLabel(n) })));
  return el('li', { class: 'fstage ' + state },
    el('div', { class: 'fhead' }, el('span', { class: 'fnum', 'aria-hidden': 'true' }, state === 'done' ? '✓' : String(n)),
      el('div', null, el('h3', null, stageLabel(n)), el('p', { class: 'meta' }, sub, acts.length ? [' ', acts] : null))),
    state === 'now' ? el('ol', { class: 'fsteps' }, (n === SYNTH ? synthSteps() : flowSteps(f)).map(flowStep)) : null);
}
function synthSteps() {
  const open = () => goPending({});
  return [
    { state: 'now', title: 'Ler, comentar e anotar', text: 'Todos veem os comentários e as anotações de todas as etapas, nos artigos escolhidos.', acts: [fbtn('Abrir a síntese', open, 'pri')] },
    { state: 'now', title: 'Escrever o artigo no Overleaf', text: 'Na síntese, gere o pacote LaTeX com o modelo de revista, as referências e o rascunho da triagem, e abra no Overleaf ou baixe em .zip.', acts: [fbtn('Abrir a síntese', open)] },
  ];
}
function flowSteps(f) {
  const c = f.cur, pub = f.published, nx = stageLabel(f.stage + 1);
  // Texto completo (c.full): todos leem e decidem tudo, inclusive o revisor de desempate, às cegas; a decisão dele vale
  // onde os revisores divergem ou ficam ambos no talvez. Publicar e seguir exigem a leitura completa de todos.
  const full = !!c.full;
  const readers = full ? c.people : c.people.filter(p => !p.tiebreaker), tbs = c.people.filter(p => p.tiebreaker);
  const triDone = pub || (full ? c.unread === 0 : c.open === 0), tbDone = pub || (triDone && c.waitTb === 0), ready = triDone && tbDone;
  const reasonsMissing = full && c.reasons ? c.reasons.missing : 0;
  const steps = [];
  if (c.pdf) steps.push({ state: c.pdf.missing ? 'now' : 'done', title: 'Reunir os PDFs',
    text: c.pdf.missing ? t('{a} de {b} artigos têm PDF. Busque em acesso aberto, anexe os que faltam ou marque "texto completo não obtido".', { a: c.pdf.have, b: c.total })
      : t('Todos os {n} artigos da triagem têm PDF.', { n: c.total }),
    body: c.pdf.na ? el('p', { class: 'meta' }, t('{n} fora da triagem.', { n: plural(c.pdf.na, 'texto não obtido', 'textos não obtidos') })) : null,
    acts: [c.pdf.missing ? fbtn('Ver artigos sem PDF', () => goPending({ pdf: 'without' }), 'pri') : null] });
  const left = full ? c.unread : c.open;
  steps.push({ state: pub && left ? 'warn' : triDone ? 'done' : 'now', title: full ? 'Leitura do texto completo por todos os revisores' : 'Triagem pelos revisores',
    text: left && pub ? t('{n} sem a decisão de todos quando os resultados foram publicados.', { n: plural(left, 'artigo ficou', 'artigos ficaram') })
      : full && left ? t('Faltam {n}: cada revisor, inclusive o de desempate, decide todos os artigos, com o motivo ao excluir.', { n: plural(left, 'leitura', 'leituras') })
      : left ? t('{n} ainda sem a decisão de todos os revisores.', { n: plural(left, 'artigo', 'artigos') })
      : full ? 'Todos os revisores leram e decidiram todos os artigos.' : 'Todos os revisores decidiram todos os artigos.',
    body: readers.length ? el('ul', { class: 'fpeople' }, readers.map(p => el('li', null, el('span', null, p.name + (full && p.tiebreaker ? ' ' + t('(desempate)') : '')), el('span', { class: 'meta' }, t('{a} de {b}', { a: p.done, b: p.total })), trace(p.total ? p.done / p.total * 100 : 0, t('Progresso de {nome}', { nome: p.name }))))) : null,
    acts: [!triDone ? fbtn(full ? 'Abrir a leitura' : 'Abrir a triagem', () => goPending({}), 'pri') : null] });
  if (tbs.length || c.waitTb) {
    const who = tbs.map(p => p.name).join(', ');
    steps.push({ state: pub && c.waitTb ? 'warn' : tbDone ? 'done' : c.waitTb ? 'now' : 'next', title: full ? 'Desempate pelo terceiro revisor' : 'Desempate',
      text: !tbs.length ? t('{n} com revisores divergentes, mas ninguém faz desempate. Marque um revisor de desempate em Configuração, em Pessoas.', { n: plural(c.waitTb, 'artigo', 'artigos') })
        : c.waitTb && pub ? t('{n} sem desempate quando os resultados foram publicados, fora da etapa seguinte. Para resolver, desfaça a publicação.', { n: plural(c.waitTb, 'artigo ficou', 'artigos ficaram') })
        : full && c.waitTb ? t('{n} a leitura de {nome}, cuja decisão vale onde os revisores divergiram ou ficaram ambos no talvez.', { n: plural(c.waitTb, 'artigo aguarda', 'artigos aguardam'), nome: who })
        : c.waitTb ? t('{n} o desempate de {nome}.', { n: plural(c.waitTb, 'artigo aguarda', 'artigos aguardam'), nome: who })
        : c.doneTb ? (full ? t('{n} pela decisão de {nome}, tomada sem ver as dos outros.', { n: plural(c.doneTb, 'artigo resolvido', 'artigos resolvidos'), nome: who }) : t('{n} resolvidos por {nome}.', { n: plural(c.doneTb, 'desempate', 'desempates'), nome: who }))
        : triDone ? 'Os revisores não divergiram em nenhum artigo.'
        : full ? t('Onde os revisores divergirem ou ficarem ambos no talvez, vale a decisão de {nome}, que lê todos os artigos sem ver as decisões dos outros.', { nome: who })
        : 'Os artigos em que os revisores divergirem aparecem aqui, à medida que decidem.',
      acts: [!tbs.length ? fbtn('Abrir Configuração', () => goPending({}, 'config'), 'pri') : !full && c.waitTb && !pub ? fbtn('Ver a fila de desempate', () => goPending({ queue: true }), 'pri') : null] });
  }
  steps.push({ state: pub ? 'done' : ready ? 'now' : 'next', title: 'Publicar os resultados',
    text: pub ? 'Publicados: todos veem as decisões e os comentários de todos, e as decisões estão travadas.'
      : ready ? 'Tudo decidido. Ao publicar, cada revisor passa a ver as decisões e os comentários dos outros, e as decisões travam.'
      : full ? 'Libera quando todos, inclusive o revisor de desempate, tiverem lido e decidido todos os artigos. Antes disso, cada revisor vê só as próprias decisões.'
      : 'Libera quando a triagem e os desempates terminarem. Antes disso, cada revisor vê só as próprias decisões.',
    acts: [pub ? fbtn('Desfazer publicação', () => setPublished(true), 'quiet')
      : full ? fbtn('Publicar resultados', () => setPublished(false), ready ? 'pri' : '', { disabled: !ready })
      : fbtn(ready ? 'Publicar resultados' : 'Publicar mesmo assim', () => setPublished(false), ready ? 'pri' : 'quiet')] });
  steps.push({ state: !pub ? 'next' : c.maybe ? 'now' : 'done', title: full ? 'Decidir os talvez restantes' : 'Decidir os talvez em colegiado',
    text: !c.maybeAll ? (pub ? (full ? 'Nenhum artigo ficou em dúvida depois do desempate.' : 'Nenhum artigo ficou em dúvida.') : 'Nenhum artigo em dúvida até agora.')
      : !pub ? t('{n} até agora. Depois de publicar, decida em colegiado se cada um vai para a {etapa}.', { n: plural(c.maybeAll, 'artigo em dúvida', 'artigos em dúvida'), etapa: nx })
      : c.maybe ? t('{n} decisão: no próprio artigo, envie ou não cada um para a {etapa}.', { n: plural(c.maybe, 'artigo em dúvida aguarda', 'artigos em dúvida aguardam'), etapa: nx })
      : t('Os {n} em dúvida já foram decididos.', { n: c.maybeAll }),
    acts: [pub && c.maybe ? fbtn('Ver os em dúvida', () => goPending({ next: 'maybe' }), 'pri') : null] });
  if (full) steps.push({ state: !pub ? 'next' : reasonsMissing ? 'now' : 'done', title: 'Motivos das exclusões (PRISMA)',
    text: !pub ? 'Depois de publicar, confira o motivo de cada artigo excluído. O automático é o primeiro código de exclusão de quem decidiu o artigo; você pode trocar.'
      : !c.reasons.excluded ? 'Nenhum artigo foi excluído no texto completo.'
      : reasonsMissing ? t('{n} sem motivo (ex.: talvez deixado de fora): escolha o motivo antes de iniciar a {etapa}.', { n: plural(reasonsMissing, 'artigo excluído', 'artigos excluídos'), etapa: nx })
      : t('{n} com motivo, {m} escolhido por você. Eles vão para o fluxograma PRISMA.', { n: plural(c.reasons.excluded, 'artigo excluído', 'artigos excluídos'), m: c.reasons.chosen }),
    acts: [pub && c.reasons.excluded ? fbtn('Conferir os motivos', () => reasonsDlg(f.stage), reasonsMissing ? 'pri' : '') : null] });
  const canStart = pub && !c.maybe && !reasonsMissing;
  steps.push({ state: canStart ? 'now' : 'next', title: t('Iniciar a {etapa}', { etapa: nx }),
    text: t('{n} para a {etapa}: os incluídos, mais os enviados um a um.', { n: plural(c.next.articles, 'artigo vai', 'artigos vão'), etapa: nx }) + (pub ? '' : ' ' + t('Libera depois de publicar.')),
    acts: [pub && S.rb.next ? fbtn(t('Iniciar {etapa}', { etapa: nx }), () => startStage(S.rb.next), canStart ? 'pri' : '', { disabled: !c.next.articles || !!reasonsMissing }) : null] });
  return steps;
}
// Motivo de cada artigo excluído no texto completo: automático (de quem decidiu) ou escolhido pelo admin.
async function reasonsDlg(stage) {
  let r; try { r = await api(R('/stages/' + stage + '/exclusions')); } catch (e) { toast(e.message, true); return; }
  const crit = S.rb.criteria.filter(c => c.kind === 'E');
  const row = (e) => {
    const sel = el('select', { 'aria-label': t('Motivo de {art}', { art: e.art }) },
      el('option', { value: '' }, e.auto ? t('Automático: {c}', { c: e.auto }) : 'Escolha o motivo'),
      crit.map(c => el('option', { value: c.id }, c.id + ' ' + c.short)));
    sel.value = e.chosen || '';
    const li = el('li', { class: e.code ? '' : 'miss' }, el('div', null, el('b', null, e.art), ' ', e.title, el('div', { class: 'meta' }, STATUS[e.status] || e.status)), sel);
    sel.addEventListener('change', async () => {
      try { const x = await api(R('/stages/' + stage + '/exclusions/' + e.id), { method: 'PUT', body: { code: sel.value || null } }); li.className = x.exclusion.code ? '' : 'miss'; }
      catch (err) { toast(err.message, true); sel.value = e.chosen || ''; }
    });
    return li;
  };
  await dialog('Motivos das exclusões no texto completo', [
    el('p', { class: 'meta' }, 'Um motivo por artigo, para a caixa "Reports excluded" do fluxograma PRISMA. Sem escolha, vale o automático.'),
    r.exclusions.length ? el('ul', { class: 'exlist' }, r.exclusions.map(row)) : el('p', null, 'Nenhum artigo excluído.')], [{ label: 'Fechar', value: false }]);
  render();
}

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

  const people = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Pessoas'), el('p', { class: 'meta' }, 'Carregando…'));
  const ce = criteriaEditor(S.rb.criteria);
  const crit = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Critérios de elegibilidade'),
    el('p', { class: 'meta' }, 'Os códigos (I1, E3…) não mudam ao editar o texto. Critérios já usados em alguma decisão não podem ser removidos.'),
    ce.node,
    el('div', { class: 'row' }, el('button', { class: 'btn pri', type: 'button', onclick: async () => {
      try { const r = await api(R('/criteria'), { method: 'PUT', body: { criteria: ce.get() } }); S.rb.criteria = r.criteria; toast('Critérios salvos.'); render(); }
      catch (e) { toast(e.message, true); }
    } }, 'Salvar critérios')));
  const csvBtns = curStage() > 1
    ? (S.rb.stages || []).filter(st => st.num < SYNTH).map(st => el('a', { class: 'btn', href: R('/export/decisoes.csv?stage=' + st.num), download: '' }, t('Baixar decisões da {etapa} (CSV)', { etapa: stageLabel(st.num) })))
    : [el('a', { class: 'btn', href: R('/export/decisoes.csv'), download: '' }, 'Baixar decisões (CSV)')];
  csvBtns.push(el('a', { class: 'btn', href: R('/export/anotacoes.csv?stage=' + curStage()), download: '' }, synth() ? 'Baixar anotações dos PDFs dos artigos da síntese (CSV)' : t('Baixar anotações dos PDFs da {etapa} (CSV)', { etapa: stageLabel(curStage()) })),
    el('a', { class: 'btn', href: R('/export/anotacoes.md?stage=' + curStage()), download: '' }, 'Anotações para o texto (.md)'),
    el('a', { class: 'btn', href: R('/export/referencias.bib?stage=' + curStage()), download: '' }, 'Referências dos artigos anotados (.bib)'));
  const exp = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Exportação'),
    el('div', { class: 'row' }, csvBtns, el('a', { class: 'btn', href: R('/export/log.csv'), download: '' }, 'Baixar log da revisão (CSV)')),
    el('p', { class: 'meta' }, 'Uma linha por artigo, com a decisão e os códigos de cada revisor e a situação final.'));
  const keys = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Chaves de API para buscar resumos'), el('p', { class: 'meta' }, 'Carregando…'));
  const aiBox = el('div', { class: 'panel' }, el('h2', { class: 'sec' }, 'Protocolo e IA'), el('p', { class: 'meta' }, 'Carregando…'));
  const formBox = el('div', { class: 'panel', id: 'formulario' }, el('h2', { class: 'sec' }, 'Formulário de extração'), el('p', { class: 'meta' }, 'Carregando…'));
  FORM_BOX = formBox;
  main.append(about, people, crit, aiBox, formBox, keys, exp);
  drawPeople(people);
  drawAi(aiBox);
  drawForm(formBox);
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
    el('p', { class: 'meta' }, 'Administradores gerenciam a revisão e, se marcado, também fazem triagem. Revisores de desempate decidem os conflitos: no título e resumo, só os artigos em que os revisores divergem; no texto completo, leem e decidem todos os artigos sem ver as decisões dos outros, e a decisão deles vale onde os revisores divergem ou ficam ambos no talvez. Visualizadores acompanham tudo sem alterar nada.'),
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
/* ---------- PDFs do texto completo: anexar, ler e anotar ---------- */
const PDFJS = '/vendor/pdfjs-4.10.38/';
const PDF_MAX = 25 * 1024 * 1024;
const PDF_SOURCE = { envio: 'enviado manualmente', OpenAlex: 'OpenAlex', Unpaywall: 'Unpaywall', 'Europe PMC': 'Europe PMC' };
const fmtSize = (n) => n >= 1048576 ? (n / 1048576).toLocaleString(LANG, { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
// Anexar, buscar e remover PDF: só o administrador. Ler: todos. Anotar: quem pode comentar, na etapa atual.
const canPdf = () => !viewing() && !!me().canAdmin;
const canNote = () => !!me().canComment && !viewing() && !closed() && (editable() || !acting());
const canDropPdf = (a) => !!a.pdf && canPdf();
const pdfHash = (a) => '#/r/' + S.rid + '/pdf/' + a.id;
const fileB64 = (f) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = () => fail(r.error); r.readAsDataURL(f); });

async function uploadPdf(a, file) {
  if (!file) return false;
  if (file.size > PDF_MAX) { toast('PDF maior que 25 MB.', true); return false; }
  if (a.pdf && a.notes && !(await confirmDlg('Substituir PDF', t('Este artigo tem {n} anotações no PDF atual. Elas continuam, mas as marcações podem não coincidir com o novo arquivo. Substituir?', { n: a.notes }), 'Substituir'))) return false;
  try {
    const r = await api('/api/articles/' + a.id + '/pdf', { method: 'PUT', body: { name: file.name, data: await fileB64(file) } });
    a.pdf = r.pdf; toast('PDF anexado.'); return true;
  } catch (e) { toast(e.message, true); return false; }
}
function afterPdfChange(a) { refreshPending(); if (S.view === 'leitor') render(); else refreshCard(a); }
// Botão que abre o seletor de arquivo (o <input> fica escondido dentro do rótulo).
function pdfPicker(a, label = 'Enviar PDF', cls = 'btn sm') {
  const inp = el('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'file' });
  inp.addEventListener('change', async () => { const f = inp.files[0]; inp.value = ''; if (await uploadPdf(a, f)) afterPdfChange(a); });
  return el('label', { class: cls }, inp, label);
}
async function fetchOnePdf(a, btn) {
  btn.disabled = true; btn.textContent = t('Buscando… (fila de 1 consulta por segundo)');
  try {
    const r = await api('/api/articles/' + a.id + '/pdf/fetch', { method: 'POST', body: {} });
    if (r.found) { a.pdf = r.pdf; toast(t('PDF encontrado ({fonte}).', { fonte: t(PDF_SOURCE[r.pdf.source] || r.pdf.source) })); }
    else { a._pdfTried = true; toast('Nenhuma base de acesso aberto tem um PDF deste artigo que possa ser baixado. Envie o arquivo.', false, 5000); }
  } catch (e) { toast(e.message, true); }
  afterPdfChange(a);
}
async function removePdf(a) {
  const msg = a.notes ? t('O arquivo sai da revisão. As {n} anotações continuam guardadas e voltam a aparecer se o PDF for enviado de novo.', { n: a.notes }) : 'O arquivo sai da revisão. A remoção fica registrada no log.';
  if (!(await confirmDlg('Remover PDF', msg, 'Remover'))) return;
  try { await api('/api/articles/' + a.id + '/pdf', { method: 'DELETE' }); a.pdf = null; toast('PDF removido.'); afterPdfChange(a); }
  catch (e) { toast(e.message, true); }
}
// Linha do PDF no cartão do artigo (sempre a partir da etapa 2; antes, só se já houver PDF).
function pdfRow(a) {
  if (!a.pdf && S.stage < 2) return null;
  if (a.pdf) return el('div', { class: 'pdfrow has' },
    el('a', { class: 'btn sm', href: pdfHash(a) }, canNote() ? 'Abrir PDF e anotar' : 'Abrir PDF'),
    el('span', { class: 'meta' }, t('PDF de {t}', { t: fmtSize(a.pdf.size) }), a.notes ? ' · ' + plural(a.notes, 'anotação', 'anotações') : null));
  return el('div', { class: 'pdfrow' }, pdfMissing(a));
}
function pdfMissing(a) {
  if (!canPdf() || closed()) return el('span', { class: 'meta' }, 'Sem PDF ainda. O administrador anexa os PDFs.');
  let fetchEl = null;
  if (!a.doi) fetchEl = el('span', { class: 'meta' }, 'Sem DOI: envie o arquivo.');
  else if (a._pdfTried) fetchEl = el('span', { class: 'meta' }, 'Não encontrado em acesso aberto.');
  else { const b = el('button', { class: 'btn sm', type: 'button' }, 'Buscar em acesso aberto'); b.addEventListener('click', () => fetchOnePdf(a, b)); fetchEl = b; }
  return [el('span', { class: 'meta' }, 'Sem PDF.'), fetchEl, pdfPicker(a),
    S.stage >= 2 ? el('button', { class: 'btn sm quiet', type: 'button', title: 'Tira o artigo da triagem desta etapa, com o motivo', onclick: () => markUnavailable(a) }, 'Não obtido…') : null];
}

/* ----- texto completo não obtido (PRISMA: "reports not retrieved") ----- */
const NA_REASONS = ['Sem acesso aberto nem institucional', 'Só o resumo foi publicado', 'Autores contatados, sem resposta'];
function unavEl(a) {
  const admin = canPdf() && !closed() && S.stage === curStage();
  return el('div', { class: 'unav' }, el('span', null, el('b', null, 'Texto completo não obtido:'), ' ', a.unavailable.reason, el('small', null, 'Fora da triagem desta etapa.')),
    admin ? el('button', { class: 'btn sm', type: 'button', onclick: () => restoreUnavailable(a) }, 'Voltar à triagem') : null);
}
async function markUnavailable(a) {
  const pick = el('select', { 'aria-label': 'Motivo' }, NA_REASONS.map(r => el('option', { value: r }, r)), el('option', { value: '' }, 'Outro motivo'));
  const more = el('textarea', { maxlength: '400', placeholder: 'Detalhes (opcional; obrigatório em "Outro motivo")', 'aria-label': 'Detalhes' });
  const ok = await dialog(t('Texto completo não obtido: {art}', { art: a.art }), [
    el('p', null, 'O artigo sai da triagem desta etapa e não segue adiante. No PRISMA, entra como "relatório não obtido". As decisões já feitas ficam guardadas, e dá para desfazer se o PDF aparecer depois.'),
    field('Motivo', pick), more], [{ label: 'Cancelar', value: false }, { label: 'Tirar da triagem', value: true, cls: 'pri' }]);
  if (!ok) return;
  const reason = [t(pick.value), more.value.trim()].filter(Boolean).join(': ');
  if (!reason) { toast('Descreva o motivo.', true); return; }
  try {
    const r = await api(R('/stages/' + S.stage + '/unavailable/' + a.id), { method: 'PUT', body: { reason } });
    a.unavailable = r.unavailable; if (a.status !== undefined) a.status = 'nao_obtido';
    refreshCard(a); updateProgress(); updPdfNote(); refreshPending(); toast('Artigo fora da triagem: texto completo não obtido.');
  } catch (e) { toast(e.message, true); }
}
async function restoreUnavailable(a) {
  if (!(await confirmDlg('Voltar à triagem', 'O artigo volta para a triagem desta etapa, com as decisões que já tinha.', 'Voltar'))) return;
  try { await api(R('/stages/' + S.stage + '/unavailable/' + a.id), { method: 'DELETE' }); await loadArticles(); await loadPending(false); render(); toast('Artigo de volta à triagem.'); }
  catch (e) { toast(e.message, true); }
}
// Contador no trilho (todos, a partir da etapa 2): quantos artigos da etapa já têm PDF.
function updPdfCount() {
  const box = S._pdfCount; if (!box || !box.isConnected) return;
  if (S.stage < 2 && !S.articles.some(a => a.pdf)) { put(box, null); return; }
  const arts = screened(), have = arts.filter(a => a.pdf).length, na = S.articles.length - arts.length;
  put(box, el('div', { class: 'prog' }, el('div', { class: 'prog-txt' }, el('span', null, 'PDFs'), el('b', null, have, el('small', null, t(' de {n}', { n: arts.length })))),
    trace(arts.length ? have / arts.length * 100 : 0, 'Artigos com PDF')),
    na ? el('button', { class: 'link sm', type: 'button', onclick: () => { S.f.pdf = 'na'; render(); } }, plural(na, 'texto não obtido', 'textos não obtidos')) : null);
}

// Aviso na triagem (admin, etapa atual): artigos sem PDF e um botão que busca todos em acesso aberto.
// Enquanto a busca roda (em segundo plano, no servidor), mostra o andamento e atualiza os cartões que ganham PDF.
// Pode ser dispensado: depois da primeira busca em lote da etapa, de vez (neste navegador); antes dela, só até
// o próximo login. Uma busca em andamento sempre aparece.
let pdfNotePoll;
const pdfNoteKey = () => 'pdfnote-off-' + S.rid + '-' + S.stage;
const sess = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* */ } } };
function clearSessNotes() { try { Object.keys(sessionStorage).filter(k => k.startsWith('pdfnote-off-')).forEach(k => sessionStorage.removeItem(k)); } catch { /* */ } }
async function updPdfNote(d) {
  const box = S._pdfNote; if (!box || !box.isConnected) return;
  clearTimeout(pdfNotePoll);
  if (!canPdf() || closed() || (S.stage < 2 && !S.articles.some(a => a.pdf))) { put(box, null); return; }
  if (d === undefined) { try { d = await api(R('/pdfs')); } catch { d = {}; } if (!box.isConnected) return; }
  const job = d.job || null;
  const running = !!(job && job.running);
  if (box._running && !running && job) { await patchPdfs(); toast(plural(job.found, 'PDF encontrado', 'PDFs encontrados') + '.'); }
  box._running = running;
  const missing = screened().filter(a => !a.pdf), withDoi = missing.filter(a => a.doi).length;
  if (running) {
    put(box, el('p', { class: 'note next' }, el('span', { class: 'running' }, t('Buscando PDFs em acesso aberto: {a} de {b} verificados, {c}.', { a: job.done, b: job.total, c: plural(job.found, 'encontrado', 'encontrados') }), ' ',
      t('Termina até {h}.', { h: hhmm(new Date(Date.now() + job.eta * 1000)) })),
      el('button', { class: 'btn sm', type: 'button', onclick: async () => { try { await api(R('/pdfs/fetch'), { method: 'DELETE' }); updPdfNote(); } catch (e) { toast(e.message, true); } } }, 'Interromper')));
    pdfNotePoll = setTimeout(async () => {
      if (!box.isConnected) return;
      let n; try { n = await api(R('/pdfs')); } catch { return; }
      if (n.job && n.job.found !== box._found) { box._found = n.job.found; await patchPdfs(); }
      updPdfNote(n);
    }, 3000);
    return;
  }
  const searched = !!d.searched || !!(job && job.finished_at);
  if (!missing.length || store.get(pdfNoteKey()) === '1' || (!searched && sess.get(pdfNoteKey()) === '1')) { put(box, null); return; }
  const dismiss = el('button', { class: 'x', type: 'button', 'aria-label': searched ? 'Dispensar aviso' : 'Ocultar até o próximo acesso', title: searched ? 'Dispensar aviso' : 'Ocultar até o próximo acesso',
    onclick: () => { (searched ? store : sess).set(pdfNoteKey(), '1'); put(box, null); } }, '×');
  const eta = withDoi * 5;
  const go = el('button', { class: 'btn pri sm', type: 'button', disabled: !withDoi }, t('Buscar todos em acesso aberto'));
  go.addEventListener('click', async () => {
    if (!(await confirmDlg('Buscar PDFs em acesso aberto', t('Procura pelo DOI o PDF de {n} artigos sem arquivo, no OpenAlex, no Unpaywall e no Europe PMC ({tempo}, em segundo plano). Só entram PDFs de acesso aberto; os demais precisam ser enviados.', { n: withDoi, tempo: dur(eta) }), 'Buscar'))) return;
    try { box._found = 0; await api(R('/pdfs/fetch'), { method: 'POST', body: {} }); updPdfNote(); } catch (e) { toast(e.message, true); }
  });
  const tot = screened().length;
  put(box, el('p', { class: 'note next' }, el('span', null, el('b', null, t('{a} de {b} PDFs nesta etapa', { a: tot - missing.length, b: tot })), '. ', plural(missing.length, 'artigo sem PDF', 'artigos sem PDF'),
    withDoi === missing.length ? t(', todos com DOI.') : t(', {n} com DOI (os sem DOI precisam ser enviados).', { n: withDoi }),
    job && job.finished_at ? ' ' + t('Última busca: {a} de {b} encontrados.', { a: job.found, b: job.total }) : ''), el('span', { class: 'acts' }, go, dismiss)));
}
// Traz do servidor quais artigos ganharam (ou perderam) PDF e atualiza só esses cartões.
async function patchPdfs() {
  const q = new URLSearchParams({ stage: String(S.stage) });
  if (acting()) q.set('as', String(S.targetId));
  let r; try { r = await api(R('/articles?') + q); } catch { return; }
  const by = new Map(r.articles.map(a => [a.id, a]));
  for (const a of S.articles) { const f = by.get(a.id); if (f && !!f.pdf !== !!a.pdf) { a.pdf = f.pdf; refreshCard(a); } }
  refreshPending();
}

/* ----- leitor (PDF.js) ----- */
const RD = { gen: 0, doc: null, pdfjs: null, a: null, pages: [], io: null, zoom: 'fit', scale: 1, notes: [], fields: [], pending: null, sel: null, flash: null };
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    if (!document.querySelector('link[data-pdfjs]')) document.head.append(el('link', { rel: 'stylesheet', href: PDFJS + 'textlayer.css', 'data-pdfjs': '1' }));
    pdfjsP = import(PDFJS + 'pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs'; return m; }).catch(e => { pdfjsP = null; throw e; });
  }
  return pdfjsP;
}
function closePdf() {
  RD.gen++;
  if (RD.io) RD.io.disconnect();
  if (RD.doc) { try { RD.doc.destroy(); } catch { /* */ } }
  Object.assign(RD, { doc: null, a: null, pages: [], io: null, notes: [], fields: [], pending: null, sel: null, flash: null, pane: null, fichaBox: null });
}
function viewPdf(main) {
  closePdf();
  main.classList.add('wide');
  window.scrollTo(0, 0);
  const a = S.articles.find(x => x.id === S.pdfAid);
  const back = el('a', { class: 'btn sm quiet', href: '#/r/' + S.rid + '/triagem' }, synth() ? 'Voltar à síntese' : 'Voltar à triagem');
  if (!a) {
    main.append(el('div', { class: 'empty' }, el('h3', null, 'Artigo não encontrado nesta etapa'),
      el('p', null, 'Ele pode ter ficado fora desta etapa ou ter sido marcado como duplicado.'), back));
    return;
  }
  RD.a = a;
  const gen = RD.gen;
  // Navegação entre os artigos da triagem, na ordem e com os filtros de lá.
  const rows = readerRows(), i = rows.findIndex(x => x.id === a.id);
  const prev = i > 0 ? rows[i - 1] : null, next = i >= 0 && i < rows.length - 1 ? rows[i + 1] : null;
  const navBtn = (x, label) => el('a', { class: 'btn sm', href: x ? pdfHash(x) : null, 'aria-disabled': x ? null : 'true' }, label);
  const nav = el('div', { class: 'pdfnav' }, back, el('span', { class: 'sp' }),
    navBtn(prev, 'Anterior'), i >= 0 ? el('span', { class: 'meta' }, t('{a} de {b}', { a: i + 1, b: rows.length })) : null, navBtn(next, 'Próximo'));
  const card = buildCard(a);
  RD.notesBox = el('div', { class: 'ntlist' });
  RD.formBox = el('div');
  RD.fichaBox = el('div', { class: 'ficha' });
  const side = el('aside', { class: 'pdfside', 'aria-label': 'Artigo e anotações' }, card,
    el('section', { class: 'notesec' }, el('h2', { class: 'sec' }, 'Anotações'), RD.formBox,
      el('h3', { class: 'sub' }, 'Ficha de leitura'), RD.fichaBox,
      el('h3', { class: 'sub' }, 'Comentários'), RD.notesBox,
      viewing() ? null : el('div', { class: 'ntexp' }, el('span', { class: 'meta' }, 'Para o texto final (todos os artigos anotados):'),
        el('a', { class: 'btn sm quiet', href: R('/export/anotacoes.md?stage=' + S.stage), download: '' }, 'Anotações (.md)'),
        el('a', { class: 'btn sm quiet', href: R('/export/referencias.bib?stage=' + S.stage), download: '' }, 'Referências (.bib)'))));
  const pane = el('div', { class: 'pdfpane', tabindex: '0', 'aria-label': 'Texto completo em PDF' });
  RD.pane = pane;
  RD.pageLbl = el('span', { class: 'pgind', 'aria-live': 'polite' });
  RD.zoomLbl = el('span', { class: 'zoomind' });
  RD.notice = el('div');
  const tools = el('div', { class: 'pdftools' });
  if (a.pdf) {
    const zb = (label, title, fn) => el('button', { class: 'btn sm', type: 'button', title, 'aria-label': title, onclick: fn }, label);
    put(tools, RD.pageLbl,
      el('div', { class: 'grp', role: 'group', 'aria-label': 'Zoom' },
        zb('−', 'Diminuir', () => setZoom(RD.scale / 1.2)), RD.zoomLbl, zb('+', 'Aumentar', () => setZoom(RD.scale * 1.2)),
        el('button', { class: 'btn sm', type: 'button', onclick: () => setZoom('fit') }, 'Largura da página')),
      el('span', { class: 'sp' }),
      canNote() ? el('button', { class: 'btn sm', type: 'button', onclick: () => openNoteForm({ page: curPage(), quote: '', rects: [] }) }, 'Nota nesta página') : null,
      viewing() ? null : el('a', { class: 'btn sm quiet', href: '/api/articles/' + a.id + '/pdf?download=1' }, 'Baixar'),
      canPdf() ? pdfPicker(a, 'Substituir', 'btn sm quiet') : null,
      canDropPdf(a) ? el('button', { class: 'btn sm quiet', type: 'button', onclick: () => removePdf(a) }, 'Remover PDF') : null);
  }
  main.append(el('div', { class: 'pdfview' }, el('div', { class: 'pdfmain' }, nav, tools, RD.notice, pane), side));
  loadNotes(a, gen);
  if (!a.pdf) {
    put(pane, el('div', { class: 'empty' }, el('h3', null, 'Este artigo ainda não tem PDF'),
      el('p', null, canPdf() && !closed() ? 'Busque o texto completo em acesso aberto pelo DOI ou envie o arquivo.' : 'Quando o administrador anexar o PDF, ele aparece aqui.'),
      canPdf() && !closed() ? el('div', { class: 'row center' }, pdfMissing(a)) : null));
    return;
  }
  put(pane, el('p', { class: 'meta pdfload' }, 'Carregando o PDF…'));
  RD.float = el('button', { class: 'btn sm pri selbtn', type: 'button', hidden: true, onclick: () => { if (RD.sel) openNoteForm(RD.sel); } }, 'Anotar trecho');
  pane.addEventListener('pointerup', () => setTimeout(checkSel, 0));
  pane.addEventListener('keyup', (e) => { if (e.shiftKey) checkSel(); });
  pane.addEventListener('scroll', () => { if (!RD.ticking) { RD.ticking = true; requestAnimationFrame(() => { RD.ticking = false; updPage(); }); } }, { passive: true });
  openDoc(a, gen).catch(e => { if (gen === RD.gen) put(pane, el('p', { class: 'err pdfload' }, t('Não foi possível abrir o PDF: {e}', { e: e.message }))); });
}
async function openDoc(a, gen) {
  const pdfjs = await loadPdfjs();
  const path = '/api/articles/' + a.id + '/pdf';
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'X-Requested-With': 'review-funnel', ...vaHeader(path) } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error ? t(j.error) : t('Erro {s}', { s: r.status })); }
  const data = new Uint8Array(await r.arrayBuffer());
  if (gen !== RD.gen) return;
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false, cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS + 'standard_fonts/' }).promise;
  if (gen !== RD.gen) { doc.destroy(); return; }
  RD.doc = doc; RD.pdfjs = pdfjs;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    if (gen !== RD.gen) return;
    const vp = page.getViewport({ scale: 1 });
    pages.push({ num: n, page, w: vp.width, h: vp.height, el: el('div', { class: 'pg', 'data-page': n }), done: false, busy: false, want: false });
  }
  RD.pages = pages;
  put(RD.pane, el('div', { class: 'pages' }, pages.map(p => p.el)), RD.float);
  layoutPages();
}
function setZoom(z) {
  if (!RD.doc) return;
  RD.zoom = z === 'fit' ? 'fit' : Math.max(0.4, Math.min(4, z));
  const p = curPage(), pg = RD.pages[p - 1], rel = pg ? (RD.pane.scrollTop - pg.el.offsetTop) / pg.el.offsetHeight : 0;
  layoutPages();
  if (pg) RD.pane.scrollTop = pg.el.offsetTop + rel * pg.el.offsetHeight;
}
function layoutPages() {
  if (!RD.pages.length || !RD.pane) return;
  const maxW = Math.max(...RD.pages.map(p => p.w));
  RD.scale = RD.zoom === 'fit' ? Math.max(0.4, Math.min(3, (RD.pane.clientWidth - 28) / maxW)) : RD.zoom;
  RD.zoomLbl.textContent = Math.round(RD.scale * 100) + '%';
  if (RD.io) RD.io.disconnect();
  for (const p of RD.pages) {
    if (p.task) { try { p.task.cancel(); } catch { /* */ } p.task = null; }
    p.done = false; p.hl = null; p.el.replaceChildren();
    p.el.style.width = Math.floor(p.w * RD.scale) + 'px'; p.el.style.height = Math.floor(p.h * RD.scale) + 'px';
    p.el.style.setProperty('--scale-factor', String(RD.scale));
  }
  RD.io = new IntersectionObserver((ents) => {
    for (const e of ents) { const p = RD.pages[Number(e.target.dataset.page) - 1]; if (!p) continue; p.want = e.isIntersecting; if (e.isIntersecting) renderPage(p); }
  }, { root: RD.pane, rootMargin: '700px 0px' });
  RD.pages.forEach(p => RD.io.observe(p.el));
  updPage();
}
async function renderPage(p) {
  if (p.done || p.busy || !RD.doc) return;
  p.busy = true;
  const gen = RD.gen, scale = RD.scale;
  try {
    const vp = p.page.getViewport({ scale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cv = document.createElement('canvas');
    cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
    cv.style.width = Math.floor(vp.width) + 'px'; cv.style.height = Math.floor(vp.height) + 'px';
    p.task = p.page.render({ canvasContext: cv.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
    await p.task.promise; p.task = null;
    if (gen !== RD.gen || scale !== RD.scale) return;
    const tl = el('div', { class: 'textLayer' }), hl = el('div', { class: 'hl', 'aria-hidden': 'true' });
    p.el.replaceChildren(cv, tl, hl); p.hl = hl;
    await new RD.pdfjs.TextLayer({ textContentSource: p.page.streamTextContent(), container: tl, viewport: vp }).render();
    if (gen !== RD.gen || scale !== RD.scale) return;
    p.hasText = !!tl.textContent.trim(); p.done = true;
    drawHl(p);
    if (p.num <= 2) scanNotice();
  } catch (e) { if (!e || e.name !== 'RenderingCancelledException') console.warn(e); }
  finally { p.busy = false; if (p.want && !p.done && gen === RD.gen) renderPage(p); }
}
// PDF digitalizado (só imagem): não dá para selecionar texto; resta a nota por página.
function scanNotice() {
  const first = RD.pages.slice(0, 2);
  if (!first.every(p => p.done) || first.some(p => p.hasText)) return;
  put(RD.notice, el('p', { class: 'note' }, 'Este PDF parece ser uma imagem digitalizada: o texto não pode ser selecionado.', canNote() ? ' Para anotar, use "Nota nesta página".' : null));
}
function curPage() {
  if (!RD.pages.length || !RD.pane) return 1;
  const y = RD.pane.scrollTop + RD.pane.clientHeight * 0.3;
  const p = RD.pages.find(x => x.el.offsetTop + x.el.offsetHeight > y);
  return p ? p.num : RD.pages.length;
}
function updPage() { if (RD.pageLbl && RD.pages.length) RD.pageLbl.textContent = t('Página {a} de {b}', { a: curPage(), b: RD.pages.length }); }

// Marcações: retângulos normalizados (0..1) em relação à página; cor pelo tipo do critério.
function drawHl(p) {
  if (!p || !p.hl) return;
  const box = (r, cls) => { const d = el('div', { class: 'mk ' + cls }); Object.assign(d.style, { left: r[0] * 100 + '%', top: r[1] * 100 + '%', width: r[2] * 100 + '%', height: r[3] * 100 + '%' }); return d; };
  put(p.hl, RD.notes.filter(n => n.page === p.num).flatMap(n => n.rects.map(r => box(r, noteCls(n) + (RD.flash === n.id ? ' flash' : '')))),
    RD.pending && RD.pending.page === p.num ? RD.pending.rects.map(r => box(r, 'pend')) : null);
}
const redrawHl = () => RD.pages.forEach(drawHl);
function mergeRects(rs) {
  rs.sort((x, y) => x[1] - y[1] || x[0] - y[0]);
  const out = [];
  for (const r of rs) {
    const o = out.find(q => Math.abs(q[1] - r[1]) < Math.min(q[3], r[3]) * 0.5 && Math.abs(q[1] + q[3] - r[1] - r[3]) < Math.min(q[3], r[3]) * 0.6 && r[0] <= q[0] + q[2] + 0.015 && r[0] + r[2] >= q[0] - 0.015);
    if (!o) { out.push([...r]); continue; }
    const x0 = Math.min(o[0], r[0]), y0 = Math.min(o[1], r[1]), x1 = Math.max(o[0] + o[2], r[0] + r[2]), y1 = Math.max(o[1] + o[3], r[1] + r[3]);
    o[0] = x0; o[1] = y0; o[2] = x1 - x0; o[3] = y1 - y0;
  }
  return out.map(r => r.map(v => Math.round(v * 10000) / 10000));
}
// Seleção de texto no PDF → botão "Anotar trecho" perto do fim da seleção (fica na página onde ela começa).
function checkSel() {
  const sel = getSelection(), hide = () => { RD.sel = null; if (RD.float) RD.float.hidden = true; };
  if (!RD.float || !canNote() || !sel || sel.isCollapsed || !sel.rangeCount) return hide();
  const range = sel.getRangeAt(0);
  const start = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const pg = start && start.closest && start.closest('.pg');
  if (!pg || !RD.pane.contains(pg)) return hide();
  const box = pg.getBoundingClientRect();
  const raw = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1 && r.height < box.height * 0.08 && r.bottom > box.top && r.top < box.bottom && r.right > box.left && r.left < box.right);
  const rects = mergeRects(raw.map(r => {
    const x0 = Math.max(r.left, box.left), y0 = Math.max(r.top, box.top), x1 = Math.min(r.right, box.right), y1 = Math.min(r.bottom, box.bottom);
    return [(x0 - box.left) / box.width, (y0 - box.top) / box.height, (x1 - x0) / box.width, (y1 - y0) / box.height];
  }));
  const quote = sel.toString().replace(/\s+/g, ' ').trim();
  if (!quote || !rects.length) return hide();
  RD.sel = { page: Number(pg.dataset.page), quote: quote.slice(0, 3000), rects: rects.slice(0, 400) };
  const last = raw[raw.length - 1] || box, pr = RD.pane.getBoundingClientRect();
  RD.float.hidden = false;
  const left = Math.min(last.right - pr.left + RD.pane.scrollLeft, RD.pane.scrollWidth - RD.float.offsetWidth - 8);
  Object.assign(RD.float.style, { left: Math.max(8, left - RD.float.offsetWidth) + 'px', top: last.bottom - pr.top + RD.pane.scrollTop + 8 + 'px' });
}
document.addEventListener('selectionchange', () => { if (RD.float && !RD.float.hidden && getSelection().isCollapsed) { RD.float.hidden = true; RD.sel = null; } });
window.addEventListener('resize', () => { clearTimeout(RD.rz); RD.rz = setTimeout(() => { if (S.view === 'leitor' && RD.doc && RD.zoom === 'fit') setZoom('fit'); }, 200); });

/* ----- anotações ----- */
async function loadNotes(a, gen) {
  const q = new URLSearchParams({ stage: String(S.stage) });
  if (acting()) q.set('as', String(S.targetId));
  put(RD.notesBox, el('p', { class: 'meta' }, 'Carregando…'));
  try {
    const r = await api('/api/articles/' + a.id + '/annotations?' + q);
    if (gen !== RD.gen) return;
    RD.notes = r.annotations; RD.fields = r.fields || []; RD.key = r.citekey; a.notes = r.annotations.length;
    renderNotes(); redrawHl();
  } catch (e) { if (gen === RD.gen) put(RD.notesBox, el('p', { class: 'err' }, e.message)); }
}
const noteCls = (n) => n.field ? 'F' : n.code ? n.code[0] : 'N';
const notePos = (x, z) => x.page - z.page || (x.rects[0] || [0, 0])[1] - (z.rects[0] || [0, 0])[1] || x.id - z.id;
function renderNotes() {
  renderFicha();
  const box = RD.notesBox; if (!box) return;
  const list = RD.notes.filter(n => !n.field).sort(notePos);
  if (!list.length) {
    put(box, el('p', { class: 'meta' }, !RD.a.pdf ? 'Nenhum comentário.' : canNote() ? 'Selecione um trecho no PDF e escolha o campo da ficha, ou guarde como comentário. Sem trecho, use "Nota nesta página".' : 'Nenhum comentário nesta etapa.'));
    return;
  }
  put(box, list.map(noteEl));
}
// Ficha de leitura: nome, autores e ID LaTeX vêm do artigo; cada campo tem o texto escrito por quem lê
// e os trechos marcados no PDF para ele. Quem vê tudo (admin, resultados publicados) vê também a ficha dos outros.
function renderFicha() {
  const box = RD.fichaBox, a = RD.a; if (!box || !a) return;
  const edit = canNote();
  const copyKey = async () => { try { await navigator.clipboard.writeText(RD.key); toast('ID LaTeX copiado.'); } catch { toast('Não foi possível copiar.', true); } };
  const meta = (label, value, extra) => el('div', { class: 'fmeta' }, el('span', { class: 'fl' }, label), el('div', { class: 'fval' }, value || '—', extra || null));
  put(box,
    el('div', { class: 'fmetas' },
      meta('Nome do paper', a.title),
      meta('Autores', a.authors),
      meta('ID LaTeX', RD.key ? el('code', null, RD.key) : '', RD.key ? el('button', { class: 'link sm', type: 'button', onclick: copyKey }, 'Copiar') : null)),
    NOTE_FIELDS.map(([k, label]) => fieldBlock(k, label, edit)));
}
const isMine = (f) => f.user_id === S.targetId && f.stage === S.stage;
function fieldBlock(k, label, edit) {
  const mine = RD.fields.find(f => f.field === k && isMine(f));
  const others = RD.fields.filter(f => f.field === k && !isMine(f));
  const notes = RD.notes.filter(n => n.field === k).sort(notePos);
  let body;
  if (edit) {
    body = el('textarea', { class: 'ftxt', maxlength: '20000', rows: '2', 'aria-label': label, placeholder: 'Escreva aqui ou marque um trecho no PDF…' });
    body.value = mine ? mine.text : '';
    body.addEventListener('change', () => saveField(k, body.value));
  } else body = mine ? el('div', { class: 'txt' }, mine.text) : null;
  return el('div', { class: 'ffld' },
    el('div', { class: 'fhd' }, el('h4', null, label), notes.length ? el('span', { class: 'meta' }, plural(notes.length, 'trecho', 'trechos')) : null),
    body,
    others.map(f => el('div', { class: 'foth' }, el('div', { class: 'who' }, el('b', null, f.user), f.stage !== S.stage ? ' · ' + stageLabel(f.stage) : '', ' · ', el('time', null, fmt(f.updated_at))), el('div', { class: 'txt' }, f.text))),
    notes.length ? el('div', { class: 'ntlist' }, notes.map(noteEl)) : null,
    !body && !others.length && !notes.length ? el('p', { class: 'meta' }, 'Nada anotado.') : null);
}
// Grava o texto de um campo da ficha ao sair dele (vazio apaga). A tela muda na hora; se falhar, volta.
async function saveField(k, text) {
  const a = RD.a, v = text.trim();
  const prev = RD.fields.find(f => f.field === k && isMine(f)) || null;
  if ((prev ? prev.text : '') === v) return;
  const rest = RD.fields.filter(f => !(f.field === k && isMine(f)));
  RD.fields = v ? [...rest, { ...(prev || { user_id: S.targetId, user: userName(S.targetId), stage: S.stage, field: k }), text: v, updated_at: new Date().toISOString() }] : rest;
  try {
    const r = await api('/api/articles/' + a.id + '/fields', { method: 'PUT', body: { field: k, text: v, stage: S.stage, as: acting() ? S.targetId : undefined } });
    if (RD.a !== a) return;
    RD.fields = [...RD.fields.filter(f => !(f.field === k && isMine(f))), ...(r.field ? [r.field] : [])];
    if (r.changed) toast(t('{campo}: salvo.', { campo: t(FIELD_LABEL[k]) }));
  } catch (e) {
    if (RD.a === a) { RD.fields = prev ? [...rest, prev] : rest; renderFicha(); }
    toast(e.message, true);
  }
}
function noteEl(n) {
  const crit = n.code ? S.rb.criteria.find(c => c.id === n.code) : null;
  const own = !viewing() && !closed() && me().role !== 'viewer' && (n.user_id === S.user.id || me().canAdmin) && (n.stage == null || n.stage === curStage());
  const jump = () => jumpTo(n);
  return el('div', { class: 'nt ' + noteCls(n) },
    el('div', { class: 'nh' },
      el('button', { class: 'pgn', type: 'button', title: t('Ir para a página {n}', { n: n.page }), onclick: jump }, t('p. {n}', { n: n.page })),
      n.field ? el('span', { class: 'ncrit F' }, FIELD_LABEL[n.field] || n.field)
        : crit ? el('span', { class: 'ncrit ' + crit.kind, title: crit.full || crit.short }, crit.id + ' ' + crit.short) : el('span', { class: 'ncrit' }, 'Comentário'),
      el('span', { class: 'who' }, el('b', null, n.user), ' ', el('time', null, fmt(n.created_at)), n.edited_at ? ' · ' + t('editado') : '', n.stage && n.stage !== S.stage ? ' · ' + stageLabel(n.stage) : '')),
    n.quote ? el('blockquote', { onclick: jump }, n.quote) : null,
    n.note ? el('div', { class: 'txt' }, n.note) : null,
    RD.key ? el('div', { class: 'cite' }, el('code', null, citeOf(n)), el('button', { type: 'button', title: 'Copia o trecho com a citação no formato Pandoc', onclick: () => copyCite(n) }, 'Copiar citação')) : null,
    own ? el('div', { class: 'act' }, el('button', { type: 'button', onclick: () => openNoteForm(n, n) }, 'Editar'), el('button', { type: 'button', onclick: () => delNote(n) }, 'Remover')) : null);
}
// Citação no formato Pandoc (vira "(Silva et al., 2024, p. 3)" no Word/LaTeX com o .bib exportado).
const citeOf = (n) => '[@' + RD.key + ', p. ' + n.page + ']';
async function copyCite(n) {
  const txt = (n.quote ? '"' + n.quote + '" ' : '') + citeOf(n);
  try { await navigator.clipboard.writeText(txt); toast('Citação copiada.'); }
  catch { toast('Não foi possível copiar. Selecione o texto da citação e copie.', true); }
}
function jumpTo(n) {
  const p = RD.pages[n.page - 1]; if (!p || !RD.pane) return;
  const y = n.rects.length ? n.rects[0][1] * p.el.offsetHeight : 0;
  RD.pane.scrollTo({ top: Math.max(0, p.el.offsetTop + y - 90), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  RD.flash = n.id; drawHl(p);
  clearTimeout(RD.flashT); RD.flashT = setTimeout(() => { RD.flash = null; drawHl(p); }, 1800);
}
function closeNoteForm() { RD.pending = null; put(RD.formBox, null); redrawHl(); }
// Nova anotação (init = {page, quote, rects}) ou edição (ex = a anotação: muda só a nota e o critério).
function openNoteForm(init, ex) {
  if (!ex) { RD.pending = { page: init.page, rects: init.rects }; redrawHl(); getSelection().removeAllRanges(); if (RD.float) RD.float.hidden = true; }
  const ta = el('textarea', { maxlength: '4000', placeholder: init.quote ? 'Comentário (opcional)…' : 'Comentário…', 'aria-label': 'Comentário' });
  ta.value = ex ? ex.note : '';
  // Destino do trecho: um campo da ficha de leitura ou um comentário solto. Anotações antigas com motivo
  // (critério de inclusão/exclusão) continuam editáveis como estavam.
  let kind = ex ? (ex.field || (ex.code ? 'motivo' : 'comentario')) : (RD.lastKind || 'comentario');
  const kinds = [...NOTE_FIELDS, ['comentario', 'Comentário']];
  if (ex && ex.code) kinds.push(['motivo', 'Motivo de inclusão/exclusão']);
  const code = el('select', { 'aria-label': 'Critério' }, el('option', { value: '' }, 'Escolha o critério…'), S.rb.criteria.map(c => el('option', { value: c.id, title: c.full }, c.id + ' · ' + c.short)));
  code.value = ex ? ex.code : '';
  const critBox = el('label', { class: 'fl' }, el('span', null, 'Critério'), code);
  const kindSeg = el('div', { class: 'fpick' });
  const drawKind = () => {
    put(kindSeg, el('span', { class: 'fl' }, 'Guardar em'), seg(kinds, () => kind, v => { kind = v; drawKind(); }));
    critBox.hidden = kind !== 'motivo';
    ta.placeholder = t(FIELD_LABEL[kind] ? (init.quote ? 'Nota (opcional)…' : 'Nota…') : init.quote ? 'Comentário (opcional)…' : 'Comentário…');
  };
  drawKind();
  const save = el('button', { class: 'btn pri sm', type: 'button' }, ex ? 'Salvar' : 'Salvar anotação');
  const go = async () => {
    if (kind === 'motivo' && !code.value) { toast('Escolha o critério do motivo.', true); code.focus(); return; }
    const field = FIELD_LABEL[kind] ? kind : '', codeV = kind === 'motivo' ? code.value : '';
    save.disabled = true;
    try {
      if (ex) {
        const r = await api('/api/annotations/' + ex.id, { method: 'PUT', body: { note: ta.value, code: codeV, field } });
        RD.notes = RD.notes.map(n => n.id === ex.id ? r.annotation : n); toast('Anotação atualizada.');
      } else {
        RD.lastKind = kind;
        const r = await api('/api/articles/' + RD.a.id + '/annotations', { method: 'POST', body: { page: init.page, quote: init.quote, rects: init.rects, note: ta.value, code: codeV, field, stage: S.stage, as: acting() ? S.targetId : undefined } });
        RD.notes.push(r.annotation); RD.a.notes = RD.notes.length; toast('Anotação salva.');
      }
      closeNoteForm(); renderNotes(); refreshCard(RD.a);
    } catch (e) { toast(e.message, true); save.disabled = false; }
  };
  save.addEventListener('click', go);
  ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') go(); if (e.key === 'Escape') closeNoteForm(); });
  put(RD.formBox, el('div', { class: 'nform' },
    el('div', { class: 'nh' }, el('b', null, ex ? 'Editar anotação' : 'Nova anotação'), el('span', { class: 'meta' }, t('página {n}', { n: init.page }))),
    init.quote ? el('blockquote', null, init.quote) : el('p', { class: 'meta' }, 'Nota sobre a página, sem trecho marcado.'),
    kindSeg, critBox, ta,
    el('div', { class: 'row' }, save, el('button', { class: 'btn sm', type: 'button', onclick: closeNoteForm }, 'Cancelar'))));
  RD.formBox.scrollIntoView({ block: 'nearest' });
  ta.focus();
}
async function delNote(n) {
  if (!(await confirmDlg('Remover anotação', 'A anotação será apagada, mas o conteúdo fica guardado no log.', 'Remover'))) return;
  try {
    await api('/api/annotations/' + n.id, { method: 'DELETE' });
    RD.notes = RD.notes.filter(x => x.id !== n.id); RD.a.notes = RD.notes.length;
    renderNotes(); redrawHl(); refreshCard(RD.a); toast('Anotação removida.');
  } catch (e) { toast(e.message, true); }
}

/* ----- página Artigos: PDFs da etapa atual em lote ----- */
let pdfPoll;
async function drawPdfs(box) {
  clearTimeout(pdfPoll);
  let d;
  try { d = await api(R('/pdfs')); } catch (e) { put(box, el('p', { class: 'err' }, e.message)); return; }
  const j = d.job, running = !!(j && j.running);
  const fetchBtn = el('button', { class: 'btn', type: 'button', disabled: !d.withDoi || running }, d.withDoi ? t('Buscar {n} em acesso aberto', { n: d.withDoi }) : t('Buscar em acesso aberto'));
  fetchBtn.addEventListener('click', async () => {
    if (!(await confirmDlg('Buscar PDFs em acesso aberto', t('Procura pelo DOI o PDF de {n} artigos sem arquivo, no OpenAlex, no Unpaywall e no Europe PMC ({tempo}, em segundo plano). Só entram PDFs de acesso aberto; os demais precisam ser enviados.', { n: d.withDoi, tempo: dur(d.eta) }), 'Buscar'))) return;
    try { await api(R('/pdfs/fetch'), { method: 'POST', body: {} }); drawPdfs(box); } catch (e) { toast(e.message, true); }
  });
  let runLine = null;
  if (running) {
    const end = new Date(Date.now() + j.eta * 1000);
    runLine = el('p', { class: 'running' }, t('Buscando PDFs: {a} de {b} artigos verificados', { a: j.done, b: j.total }) + (j.current ? t(' (agora {art})', { art: j.current }) : '') + '. ',
      el('b', null, plural(j.found, 'PDF encontrado', 'PDFs encontrados')), '. ', t('Termina até {h}.', { h: hhmm(end) }), ' ',
      el('button', { class: 'link', type: 'button', onclick: async () => { try { await api(R('/pdfs/fetch'), { method: 'DELETE' }); drawPdfs(box); } catch (e) { toast(e.message, true); } } }, 'Interromper'));
  }
  const bulk = el('div');
  const many = el('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, class: 'file' });
  many.addEventListener('change', () => { const files = [...many.files]; many.value = ''; if (files.length) bulkPdfPreview(bulk, files, () => drawPdfs(box)); });
  put(box, el('h2', { class: 'sec' }, t('PDFs da {etapa}', { etapa: stageLabel(d.stage) })),
    el('p', { class: 'meta' }, 'Cada artigo pode receber o PDF na própria triagem. Aqui dá para buscar de uma vez os de acesso aberto, pelo DOI, e enviar vários arquivos juntos. O Unpaywall só é consultado se a revisão tiver o e-mail do Crossref nas chaves de API.'),
    el('div', { class: 'prog' }, el('div', { class: 'prog-txt' }, el('span', null, 'Com PDF'), el('b', null, d.withPdf, el('small', null, t(' de {n}', { n: d.total })))), trace(d.total ? d.withPdf / d.total * 100 : 0, 'Artigos com PDF')),
    el('p', null, d.missing ? [el('b', null, plural(d.missing, 'artigo sem PDF', 'artigos sem PDF')), ', ' + (d.withDoi === d.missing ? t('todos com DOI.') : t('{n} com DOI.', { n: d.withDoi }))] : 'Todos os artigos desta etapa têm PDF.'),
    d.unavailable ? el('p', { class: 'meta' }, plural(d.unavailable, 'artigo fora da triagem por texto completo não obtido', 'artigos fora da triagem por texto completo não obtido') + '.') : null,
    runLine,
    j && !running ? el('p', { class: 'meta' }, t('Última busca ({d}): {a} de {b} encontrados', { d: fmt(j.finished_at), a: j.found, b: j.total }) +
      (Object.keys(j.stats).length ? ' (' + Object.entries(j.stats).map(([k, v]) => k + ' ' + v).join(', ') + ')' : '') + (j.cancelled ? t('; interrompida') : '') + '.') : null,
    el('div', { class: 'row' }, fetchBtn, el('label', { class: 'btn' }, many, 'Enviar vários PDFs')),
    el('p', { class: 'meta' }, 'Ao enviar vários, cada arquivo é ligado ao artigo pelo código ART (ex.: ART-0012.pdf) ou pelo DOI no nome do arquivo. Confira antes de enviar.'),
    bulk);
  if (running) pdfPoll = setTimeout(() => { if (box.isConnected) drawPdfs(box); }, 2500);
  else if (box._wasRunning) { toast(plural(j.found, 'PDF encontrado', 'PDFs encontrados') + '.'); try { await reloadReview(); } catch { /* */ } }
  box._wasRunning = running;
}
const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
async function bulkPdfPreview(box, files, done) {
  let arts;
  try { arts = (await api(R('/articles?stage=' + curStage()))).articles; } catch (e) { toast(e.message, true); return; }
  const num = (art) => { const m = /(\d+)\s*$/.exec(art || ''); return m ? Number(m[1]) : null; };
  const match = (name) => {
    const base = name.replace(/\.pdf$/i, '');
    const m = /art[\s_-]*(\d{1,6})/i.exec(base);
    if (m) { const a = arts.find(x => num(x.art) === Number(m[1])); if (a) return a; }
    const k = normKey(base);
    return arts.find(x => x.doi && normKey(x.doi).length >= 8 && k.includes(normKey(x.doi))) || null;
  };
  const rows = files.map(f => ({ f, a: match(f.name) }));
  const sels = rows.map(r => {
    const s = el('select', { 'aria-label': t('Artigo para {f}', { f: r.f.name }) }, el('option', { value: '' }, 'Não enviar'),
      arts.map(a => el('option', { value: a.id }, a.art + ' · ' + a.title.slice(0, 80) + (a.pdf ? ' ' + t('(já tem PDF)') : ''))));
    s.value = r.a && r.f.size <= PDF_MAX ? String(r.a.id) : '';
    s.disabled = r.f.size > PDF_MAX;
    return s;
  });
  const status = el('p', { class: 'meta', 'aria-live': 'polite' });
  const send = el('button', { class: 'btn pri', type: 'button' });
  const upd = () => {
    const ids = sels.map(s => s.value).filter(Boolean), dupl = ids.length - new Set(ids).size;
    const repl = ids.filter(id => (arts.find(a => a.id === Number(id)) || {}).pdf).length;
    send.textContent = ids.length ? t('Enviar {x}', { x: plural(ids.length, 'PDF', 'PDFs') }) : t('Nada para enviar');
    send.disabled = !ids.length || dupl > 0;
    put(status, dupl ? el('span', { class: 'err' }, 'Dois arquivos estão ligados ao mesmo artigo. Escolha um.') : repl ? plural(repl, 'arquivo substitui um PDF que já existe.', 'arquivos substituem PDFs que já existem.') : null);
  };
  sels.forEach(s => s.addEventListener('change', upd));
  send.addEventListener('click', async () => {
    send.disabled = true; sels.forEach(s => { s.disabled = true; });
    const todo = rows.map((r, i) => ({ ...r, id: Number(sels[i].value) })).filter(r => r.id);
    let ok = 0; const fail = [];
    for (const [k, r] of todo.entries()) {
      put(status, t('Enviando {a} de {b}…', { a: k + 1, b: todo.length }));
      try { await api('/api/articles/' + r.id + '/pdf', { method: 'PUT', body: { name: r.f.name, data: await fileB64(r.f) } }); ok++; }
      catch (e) { fail.push(r.f.name + ': ' + e.message); }
    }
    toast(plural(ok, 'PDF enviado', 'PDFs enviados') + (fail.length ? t('; {n} com erro', { n: fail.length }) : '.'), !!fail.length, fail.length ? 6000 : 2500);
    try { await reloadReview(); } catch { /* */ }
    if (fail.length) put(box, el('div', { class: 'note' }, el('b', null, 'Não enviados:'), el('ul', null, fail.map(x => el('li', null, x)))));
    else put(box, null);
    done();
  });
  upd();
  put(box, el('div', { class: 'preview' },
    el('h3', null, t('{n} arquivos escolhidos', { n: files.length })),
    el('div', { class: 'ilist' }, rows.map((r, i) => el('div', { class: 'irow pdfmatch' + (sels[i].value ? '' : ' dup') },
      el('div', null, el('div', { class: 'it' }, r.f.name), el('div', { class: 'meta' }, fmtSize(r.f.size) + (r.f.size > PDF_MAX ? ' · ' + t('maior que 25 MB') : r.a ? '' : ' · ' + t('nenhum artigo reconhecido no nome')))),
      sels[i]))),
    status, el('div', { class: 'row' }, send, el('button', { class: 'btn', type: 'button', onclick: () => put(box, null) }, 'Cancelar'))));
}

window.addEventListener('hashchange', () => { if (S.user) route().catch(e => toast(e.message, true)); });
// Versão (release do package.json), mostrada discretamente no rodapé e no login.
function verEl() { return el('span', { class: 'appver' }, S.release ? 'v' + S.release : ''); }
fetch('/api/health').then(r => r.json()).then(h => {
  S.release = h.release || '';
  document.querySelectorAll('.appver').forEach(e => { e.textContent = S.release ? 'v' + S.release : ''; });
}).catch(() => { /* sem versão, sem rodapé */ });

(async () => {
  try { await start(); } catch { renderLogin(); }
})();
