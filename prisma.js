'use strict';
// Fluxograma PRISMA 2020 (revisão nova, bases e registros): SVG para a tela e TikZ para o LaTeX, com os mesmos números.
// p = prismaCounts() do server.js. Números ainda desconhecidos (etapa não concluída) vêm como null e saem como "…".

const n = (v) => (v === null || v === undefined ? '…' : String(v));
const nn = (v) => '(n = ' + n(v) + ')';

// Caixas do diagrama, na ordem e com o texto oficial (em inglês, como no artigo).
// Cada linha: { t, indent?, bold? }. pending = algum número da caixa ainda não existe.
function boxes(p) {
  const L = (t, o = {}) => ({ t, ...o });
  const dbs = (p.databases || []).filter(d => d.name);
  const reasons = p.fullTextReasons || [];
  const fullOk = p.ready && p.ready.fulltext, scrOk = p.ready && p.ready.screening;
  return {
    id: { lines: [L('Records identified from:', { bold: true }), L('Databases ' + nn(p.dbTotal)), ...dbs.map(d => L(d.name + ' ' + nn(d.n), { indent: true })), L('Registers ' + nn(p.registers))] },
    removed: { lines: [L('Records removed before screening:', { bold: true }), L('Duplicate records removed ' + nn(p.duplicates)),
      L('Records marked as ineligible by automation tools ' + nn(p.automation)), L('Records removed for other reasons ' + nn(p.otherRemoved))] },
    screened: { lines: [L('Records screened'), L(nn(p.screened))] },
    excluded: { lines: [L('Records excluded'), L(nn(scrOk ? p.excludedScreening : null))], pending: !scrOk },
    sought: { lines: [L('Reports sought for retrieval'), L(nn(scrOk ? p.sought : null))], pending: !scrOk },
    notRetrieved: { lines: [L('Reports not retrieved'), L(nn(scrOk ? p.notRetrieved : null))], pending: !scrOk },
    assessed: { lines: [L('Reports assessed for eligibility'), L(nn(scrOk ? p.assessed : null))], pending: !scrOk },
    reportsExcluded: { lines: [L('Reports excluded:', { bold: true }), ...(fullOk ? (reasons.length ? reasons : [{ short: 'Total', n: p.excludedFullText }])
      .map(r => L([r.code, r.short].filter(Boolean).join(' ') + ' ' + nn(r.n), { indent: true })) : [L(nn(null), { indent: true })])], pending: !fullOk },
    included: { lines: [L('Studies included in review ' + nn(fullOk ? p.studies : null)), L('Reports of included studies ' + nn(fullOk ? p.reports : null))], pending: !fullOk },
  };
}
const ROWS = [['id', 'removed'], ['screened', 'excluded'], ['sought', 'notRetrieved'], ['assessed', 'reportsExcluded'], ['included', null]];
const PHASES = [['Identification', 0, 0], ['Screening', 1, 3], ['Included', 4, 4]];
const HEAD = 'Identification of studies via databases and registers';

/* ---------- SVG ---------- */
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Quebra por palavras, com a largura em caracteres (Arial 13 px: ~6,9 px por caractere em média).
function wrap(text, max) {
  const out = []; let cur = '';
  // "(n = 12)" não quebra no meio: os espaços dele viram espaços que não quebram.
  for (const w of String(text).replace(/\(n = ([^)]*)\)/g, '(n\u00a0=\u00a0$1)').split(/[ \t\n]+/).filter(Boolean)) {
    if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}
function svg(p) {
  const B = boxes(p);
  const FS = 13, LH = 17, PAD = 10, CW = 300, GAP = 56, BAR = 30, X0 = 12, XL = X0 + BAR + 14, XR = XL + CW + GAP, W = XR + CW + 12, VGAP = 30;
  const chars = Math.floor((CW - 2 * PAD) / 6.9);
  const lay = (b) => {
    const lines = [];
    for (const l of b.lines) wrap(l.t, l.indent ? chars - 3 : chars).forEach((t, i) => lines.push({ t, bold: l.bold, indent: l.indent, cont: i > 0 }));
    return { ...b, lines, h: lines.length * LH + 2 * PAD - (LH - FS) + 4 };
  };
  const L = {}; for (const k of Object.keys(B)) L[k] = lay(B[k]);
  L.included.h = Math.max(L.included.h, 84); // altura para o rótulo "Included" na barra ao lado
  const out = [], y0 = 12, headH = 34;
  let y = y0 + headH + 22;
  const rowY = [];
  for (const [a, b] of ROWS) {
    const h = Math.max(L[a].h, b ? L[b].h : 0);
    rowY.push({ y, h, a, b });
    y += h + VGAP;
  }
  const H = y - VGAP + 14;
  const box = (k, x, yy) => {
    const b = L[k]; b.x = x; b.y = yy;
    out.push(`<rect x="${x}" y="${yy}" width="${CW}" height="${b.h}" fill="#ffffff" stroke="${b.pending ? '#8a8f98' : '#222222'}" stroke-width="1.2"${b.pending ? ' stroke-dasharray="5 4"' : ''}/>`);
    b.lines.forEach((l, i) => out.push(`<text x="${x + PAD + (l.indent ? 14 : 0)}" y="${yy + PAD + FS + i * LH}" font-size="${FS}"${l.bold ? ' font-weight="bold"' : ''} fill="${b.pending ? '#6b7079' : '#111111'}">${xml(l.t)}</text>`));
  };
  out.push(`<rect x="${XL}" y="${y0}" width="${XR + CW - XL}" height="${headH}" rx="3" fill="#ffd966" stroke="#222222" stroke-width="1.2"/>`,
    `<text x="${(XL + XR + CW) / 2}" y="${y0 + headH / 2 + 5}" font-size="14" font-weight="bold" text-anchor="middle" fill="#111111">${xml(HEAD)}</text>`);
  for (const r of rowY) { box(r.a, XL, r.y); if (r.b) box(r.b, XR, r.y); }
  const arrow = (x1, y1, x2, y2) => out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#222222" stroke-width="1.4" marker-end="url(#ah)"/>`);
  for (let i = 0; i < rowY.length; i++) {
    const r = rowY[i], a = L[r.a];
    if (r.b) { const b = L[r.b], yy = Math.min(a.y + a.h / 2, b.y + b.h / 2); arrow(XL + CW, yy, XR - 2, yy); }
    if (i + 1 < rowY.length) arrow(XL + CW / 2, a.y + a.h, XL + CW / 2, L[rowY[i + 1].a].y - 2);
  }
  for (const [name, from, to] of PHASES) {
    const top = rowY[from].y, bot = L[rowY[to].a].y + L[rowY[to].a].h, cy = (top + bot) / 2, cx = X0 + BAR / 2;
    out.push(`<rect x="${X0}" y="${top}" width="${BAR}" height="${bot - top}" rx="4" fill="#bdd7ee" stroke="#222222" stroke-width="1"/>`,
      `<text x="${cx}" y="${cy}" font-size="13" font-weight="bold" text-anchor="middle" dominant-baseline="middle" transform="rotate(-90 ${cx} ${cy})" fill="#111111">${xml(name)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif" role="img" aria-label="PRISMA 2020 flow diagram">`
    + `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#222222"/></marker></defs>`
    + `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>` + out.join('') + '</svg>';
}

/* ---------- TikZ ---------- */
// tex: a função de escape do latex.js. Precisa de \usepackage{tikz} e \usetikzlibrary{calc,fit,arrows.meta}.
function tikz(p, tex, date) {
  const B = boxes(p);
  const body = (k) => B[k].lines.map(l => (l.indent ? '\\quad ' : '') + (l.bold ? '\\textbf{' + tex(l.t) + '}' : tex(l.t))).join('\\\\ ');
    const out = ['% Fluxograma PRISMA 2020 gerado pela Triagem' + (date ? ' em ' + date : '') + '.',
    '% Precisa de \\usepackage{tikz} e \\usetikzlibrary{calc,fit,arrows.meta} (o gerado/preambulo.tex já carrega).',
    '\\resizebox{\\linewidth}{!}{%',
    '\\begin{tikzpicture}[font=\\sffamily\\small,',
    '  box/.style={draw, align=left, text width=6.4cm, inner sep=5pt, anchor=north west},',
    '  wait/.style={box, dashed, text=black!60},',
    '  phase/.style={draw, fill=blue!12, rounded corners=2pt, inner xsep=3.5mm, inner ysep=0pt},',
    '  arr/.style={-{Stealth[length=2.2mm]}, thick}]'];
  // A caixa dos incluídos tem altura mínima para caber o rótulo "Included" na barra ao lado.
  const st = (k) => (B[k].pending ? 'wait' : 'box') + (k === 'included' ? ', minimum height=2.3cm' : '');
  out.push(`\\node[${st('id')}] (id) at (0,0) {${body('id')}};`);
  out.push(`\\node[draw, fill=yellow!45, anchor=south west, text width=14.35cm, align=center, inner sep=5pt, font=\\sffamily\\small\\bfseries] (head) at ([yshift=6mm]id.north west) {${tex(HEAD)}};`);
  let prev = null;
  const names = { id: 'id', removed: 'rm', screened: 'scr', excluded: 'exc', sought: 'sou', notRetrieved: 'nr', assessed: 'ass', reportsExcluded: 'rex', included: 'inc' };
  for (const [a, b] of ROWS) {
    if (prev) {
      // A próxima linha começa 7 mm abaixo da caixa mais baixa da linha anterior (calculado pelo TikZ, que sabe a altura real).
      const [pa, pb] = prev, low = pb ? `let \\p1=(${names[pa]}.south), \\p2=(${names[pb]}.south) in` : `let \\p1=(${names[pa]}.south), \\p2=(${names[pa]}.south) in`;
      out.push(`\\path ${low} node[${st(a)}] (${names[a]}) at (0pt,{min(\\y1,\\y2)-7mm}) {${body(a)}};`);
      out.push(`\\draw[arr] (${names[pa]}.south) -- (${names[a]}.north);`);
    }
    if (b) {
      out.push(`\\node[${st(b)}] (${names[b]}) at ([xshift=12mm]${names[a]}.north east) {${body(b)}};`);
      // Caixas alinhadas pelo topo: a seta fica na altura do centro da mais baixa, para cair dentro das duas.
      out.push(`\\draw[arr] let \\p1=(${names[a]}.east), \\p2=(${names[b]}.west) in ({\\x1},{max(\\y1,\\y2)}) -- ({\\x2},{max(\\y1,\\y2)});`);
    }
    prev = [a, b];
  }
  for (const [name, from, to] of PHASES) {
    const a = names[ROWS[from][0]], z = names[ROWS[to][0]];
    out.push(`\\node[phase, fit=(${a}.north west)(${z}.south west), xshift=-8mm] (ph${from}) {};`,
      `\\node[rotate=90, font=\\sffamily\\small\\bfseries] at (ph${from}) {${name}};`);
  }
  out.push('\\end{tikzpicture}}', '');
  return out.join('\n');
}

module.exports = { svg, tikz, boxes };
