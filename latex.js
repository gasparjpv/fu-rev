'use strict';
// Kit LaTeX da síntese: modelo de revista + referencias.bib + pasta gerado/ (preâmbulo e rascunho em azul-claro).
// O .zip vai para o Overleaf pela API "Open in Overleaf" (cria um projeto novo) ou é baixado.
const fs = require('node:fs');
const prisma = require('./prisma');
const path = require('node:path');
const zlib = require('node:zlib');

/* ---------- .zip (sem dependências): deflate por arquivo, com diretório central ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (const b of buf) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(files, date = new Date()) {
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals = [], centrals = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 9 }), crc = crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(dosTime, 10); h.writeUInt16LE(dosDate, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(dosTime, 12); cd.writeUInt16LE(dosDate, 14); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(off, 42);
    locals.push(h, name, comp); centrals.push(cd, name);
    off += 30 + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}

/* ---------- texto → LaTeX ---------- */
const TEXESC = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '_': '\\_', '%': '\\%', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
// Símbolos comuns em textos científicos que as fontes padrão não têm em modo texto.
const TEXSYM = { '≥': '$\\geq$', '≤': '$\\leq$', '±': '$\\pm$', '×': '$\\times$', '→': '$\\rightarrow$', '←': '$\\leftarrow$', '≈': '$\\approx$', '≠': '$\\neq$', '∼': '$\\sim$',
  'µ': '$\\mu$', 'μ': '$\\mu$', 'α': '$\\alpha$', 'β': '$\\beta$', 'γ': '$\\gamma$', 'δ': '$\\delta$', 'κ': '$\\kappa$', 'λ': '$\\lambda$', 'σ': '$\\sigma$', 'χ': '$\\chi$', 'Δ': '$\\Delta$', '∞': '$\\infty$', '•': '$\\bullet$', 'ı': '{\\i}' };
function tex(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/[\\{}$&#_%~^]/g, c => TEXESC[c]).replace(/[≥≤±×→←≈≠∼µμαβγδκλσχΔ∞•ı]/g, c => TEXSYM[c])
    .replace(/"([^"\n]+)"/g, '``$1\'\'');
}
// .bib para o BibTeX clássico: letras acentuadas viram comandos do LaTeX ({\"o}, {\c c}…). O BibTeX abrevia
// prenomes byte a byte e, com UTF-8, corta a letra ao meio ("Ö." vira um byte inválido e a compilação para).
const ACC = { '́': "'", '̀': '`', '̂': '^', '̈': '"', '̃': '~', '̄': '=', '̇': '.', '̆': 'u', '̌': 'v', '̋': 'H', '̧': 'c', '̨': 'k', '̊': 'r' };
const LIG = { 'ß': '{\\ss}', 'æ': '{\\ae}', 'Æ': '{\\AE}', 'œ': '{\\oe}', 'Œ': '{\\OE}', 'ø': '{\\o}', 'Ø': '{\\O}', 'ł': '{\\l}', 'Ł': '{\\L}', 'ı': '{\\i}', 'đ': '{\\dj}', 'Đ': '{\\DJ}',
  '–': '--', '—': '---', '‘': '`', '’': "'", '“': '``', '”': "''", ' ': '~' };
function bibAscii(bib) {
  return bib.split('\n').map(line => /^\s*(url|doi)\s*=/i.test(line) ? line : line.normalize('NFD')
    .replace(/([A-Za-zı])([\u0300-\u036f]+)/g, (m, base, marks) => [...marks].reduce((acc, mk) => ACC[mk] ? '{\\' + ACC[mk] + (/[a-z]/i.test(ACC[mk]) ? ' ' : '') + acc + '}' : acc, base === 'i' || base === 'ı' ? '\\i' : base))
    .replace(/[ßæÆœŒøØłŁıđĐ–—‘’“”\u00a0]/g, c => LIG[c]).normalize('NFC')).join('\n');
}
// Títulos entre chaves duplas: estilos como IEEE e Vancouver deixariam em minúsculas siglas como LLM, CT e AVC.
const keepCase = (bib) => bib.replace(/(\btitle\s*=\s*)\{((?:[^{}]|\{[^{}]*\})*)\}/gi, (m, k, v) => v.startsWith('{') ? m : k + '{{' + v + '}}');
// Parágrafos: linha em branco separa; quebra simples vira espaço.
const texPar = (s) => tex(String(s || '').trim()).split(/\n\s*\n+/).map(p => p.replace(/\s*\n\s*/g, ' ')).join('\\par ');

/* ---------- modelos ---------- */
const TPL_DIR = path.join(__dirname, 'templates', 'latex');
let tplCache = null;
function templates() {
  if (!tplCache) tplCache = JSON.parse(fs.readFileSync(path.join(TPL_DIR, 'index.json'), 'utf8'));
  return tplCache;
}
const templateList = () => templates().map(({ id, name, desc, cls, engine }) => ({ id, name, desc, cls, engine }));

// Autores do protocolo PROSPERO (nome, afiliação, ORCID), no formato de cada modelo.
const orcidOf = (a) => (/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(a.orcid || '') ? a.orcid : '');
const affsOf = (list) => [...new Set(list.map(a => a.affiliation).filter(Boolean))];
function protocolAuthors(t, list) {
  const affs = affsOf(list), n = (a) => affs.indexOf(a.affiliation) + 1;
  if (t.id === 'elsevier') return list.map(a => '\\author' + (n(a) ? '[' + n(a) + ']' : '') + '{' + tex(a.name) + '}').join('\n') + '\n'
    + affs.map((x, i) => '\\affiliation[' + (i + 1) + ']{organization={' + tex(x) + '}}').join('\n');
  if (t.id === 'acm') return list.map(a => {
    const parts = (a.affiliation || '').split(','), country = parts.length > 1 ? parts.pop().trim() : '';
    return '\\author{' + tex(a.name) + '}' + (orcidOf(a) ? '\n\\orcid{' + orcidOf(a) + '}' : '')
      + '\n\\affiliation{\\institution{' + tex(parts.join(',').trim() || 'Instituição') + '}\\country{' + tex(country || 'País') + '}}';
  }).join('\n');
  if (t.id === 'springer') return '\\author{' + list.map(a => tex(a.name) + (n(a) ? '\\inst{' + n(a) + '}' : '') + (orcidOf(a) ? '\\orcidID{' + orcidOf(a) + '}' : '')).join(' \\and ') + '}';
  if (t.id === 'ieee') return '\\author{' + list.map(a => tex(a.name)).join(', ')
    + '\\thanks{' + list.map(a => tex(a.name) + (a.affiliation ? ': ' + tex(a.affiliation) : '') + (orcidOf(a) ? ' (ORCID ' + orcidOf(a) + ')' : '')).join('. ') + '.}}';
  return '\\author{' + list.map(a => tex(a.name) + (a.affiliation ? '\\\\{\\small ' + tex(a.affiliation) + '}' : '') + (orcidOf(a) ? '\\\\{\\small ORCID ' + orcidOf(a) + '}' : '')).join(' \\and ') + '}';
}

function authorBlock(t, names) {
  const list = names.length ? names : ['Autor'];
  if (t.authors.join) return t.authors.wrap.replace('%s', list.map(tex).join(t.authors.join));
  return list.map(n => t.authors.each.replace('%s', tex(n))).join('\n');
}

const STAGE_TXT = { 1: 'título e resumo', 2: 'texto completo', 3: 'síntese' };
function preamble(d) {
  const p = d.prisma;
  const macro = (name, v) => '\\newcommand{\\prisma' + name + '}{' + v + '}';
  return ['% Gerado pela Triagem em ' + d.date + '. Não edite: este arquivo é substituído a cada exportação.',
    '% Carregue no preâmbulo do main.tex com \\input{gerado/preambulo}.',
    '\\usepackage{xcolor}', '\\usepackage{framed}',
    '\\definecolor{rascunhofundo}{HTML}{E6F1FE}', '\\definecolor{rascunhoborda}{HTML}{8DB9EE}',
    '% Bloco de rascunho em azul-claro: some quando o texto for levado para as seções e o \\input do rascunho for apagado.',
    '\\newenvironment{rascunho}{\\def\\FrameCommand{\\fboxsep=7pt\\fcolorbox{rascunhoborda}{rascunhofundo}}\\MakeFramed{\\advance\\hsize-\\width\\FrameRestore}\\small}{\\endMakeFramed}',
    '% Números do fluxograma PRISMA 2020, calculados pela triagem.',
    macro('Identificados', p.identified), macro('Duplicados', p.duplicates), macro('Triados', p.screened),
    macro('ExcluidosTriagem', p.excludedScreening), macro('Buscados', p.sought), macro('NaoObtidos', p.notRetrieved),
    macro('Avaliados', p.assessed), macro('ExcluidosTexto', p.excludedFullText), macro('Incluidos', p.included),
    '% Motivos das exclusões no texto completo (um por artigo), para a caixa "Reports excluded" do fluxograma.',
    macro('MotivosTexto', (p.fullTextReasons || []).map(r => (r.code ? tex(r.code) + ' ' : '') + tex(r.short) + ' (' + r.n + ')').join('; ') || '--'),
    macro('RelatoriosIncluidos', p.reports ?? p.included), macro('Registros', p.registers || 0), macro('Automacao', p.automation || 0), macro('OutrosRemovidos', p.otherRemoved || 0),
    '% Fluxograma PRISMA (gerado/prisma.tex, em TikZ).', '\\usepackage{tikz}', '\\usetikzlibrary{calc,fit,arrows.meta}',
    ...(d.protocol ? ['% Tabelas dos métodos (gerado/metodos.tex).', '\\usepackage{tabularx}', '\\usepackage{booktabs}'] : []), ''].join('\n');
}

// Métodos vindos do protocolo PROSPERO, um \\subsection por item do PRISMA 2020, em azul-claro como o rascunho.
const PRISMA_GROUPS = [
  ['Introduction', [['rationale', 'Rationale'], ['objectives', 'Objectives']]],
  ['Methods', [['eligibility', 'Eligibility criteria'], ['information_sources', 'Information sources'], ['search_strategy', 'Search strategy'],
    ['selection_process', 'Selection process'], ['data_collection', 'Data collection process'], ['data_items', 'Data items'],
    ['outcomes', 'Outcomes'], ['risk_of_bias', 'Study risk of bias assessment'], ['effect_measures', 'Effect measures'],
    ['synthesis', 'Synthesis methods'], ['reporting_bias', 'Reporting bias assessment'], ['certainty', 'Certainty assessment']]],
  ['Other information', [['registration', 'Registration and protocol'], ['support', 'Support'], ['competing_interests', 'Competing interests'], ['other', 'Other']]],
];
// Rótulo igual ao título da subseção ("Rationale" em Rationale) não se repete.
const sameAsTitle = (label, title) => !!label && title.toLowerCase().startsWith(label.toLowerCase().replace(/ of evidence$/, ''));
function blockTex(b, title) {
  if (b.type === 'paragraph') return (b.label && !sameAsTitle(b.label, title) ? '\\textbf{' + tex(b.label) + '.} ' : '') + texPar(b.text) + '\\par';
  if (b.type === 'list') {
    const env = b.ordered ? 'enumerate' : 'itemize';
    return '\\begin{' + env + '}\n' + b.entries.map(e => '\\item ' + tex(e)).join('\n') + '\n\\end{' + env + '}';
  }
  if (b.type === 'table') {
    const cols = Math.max(b.header.length, ...b.rows.map(r => r.length), 1);
    const spec = cols === 1 ? 'X' : 'l' + ' X'.repeat(cols - 1);
    const line = (r) => Array.from({ length: cols }, (_, i) => tex(r[i] || '')).join(' & ') + ' \\\\';
    return '\\begin{center}\\footnotesize\n' + (b.caption ? '\\textbf{' + tex(b.caption) + '}\\par\\smallskip\n' : '')
      + '\\begin{tabularx}{\\linewidth}{' + spec + '}\n\\toprule\n'
      + (b.header.length ? Array.from({ length: cols }, (_, i) => '\\textbf{' + tex(b.header[i] || '') + '}').join(' & ') + ' \\\\\n\\midrule\n' : '')
      + b.rows.map(line).join('\n') + '\n\\bottomrule\n\\end{tabularx}\n\\end{center}';
  }
  if (b.type === 'code') return '\\noindent\\textit{' + tex(b.label) + '}\n\\begin{verbatim}\n' + String(b.text).replace(/\\end\{verbatim\}/g, '\\end {verbatim}') + '\n\\end{verbatim}';
  return '';
}
function methods(d) {
  const p = d.protocol;
  const out = ['% Gerado pela Triagem em ' + d.date + ' a partir do protocolo PROSPERO, já no passado. Bloco azul-claro: revise e leve cada parte',
    '% para a seção correspondente do artigo; depois apague o \\input{gerado/metodos} do main.tex.', ''];
  if (p.notes && p.notes.length) {
    out.push('% Pontos que pedem a atenção dos autores (também listados em Configuração, Protocolo e IA):');
    for (const n of p.notes) out.push('%  - ' + String(n.excerpt).replace(/\s+/g, ' ').slice(0, 300), '%    sugestão: ' + String(n.suggestion).replace(/\s+/g, ' ').slice(0, 300));
    out.push('');
  }
  for (const [g, secs] of PRISMA_GROUPS) {
    const filled = secs.filter(([k]) => p.sections[k] && p.sections[k].length);
    if (!filled.length) continue;
    out.push('\\section{' + g + '}', '');
    for (const [k, title] of filled) out.push('\\subsection{' + title + '}', '\\begin{rascunho}', p.sections[k].map(b => blockTex(b, title)).join('\n\n'), '\\end{rascunho}', '');
  }
  return out.join('\n');
}

function draft(d) {
  const out = ['% Gerado pela Triagem em ' + d.date + '. Rascunho com o material da triagem, em azul-claro.',
    '% Leve cada trecho para a seção correspondente do artigo; depois apague o \\input{gerado/rascunho} do main.tex.', '',
    '\\section*{Rascunho da triagem}', '',
    '\\begin{rascunho}',
    '\\textbf{Como usar.} Este bloco azul reúne os comentários e os trechos anotados nos PDFs durante a triagem da revisão ``' + tex(d.review) + '\'\'. '
      + 'As citações já apontam para o referencias.bib. Mova cada parte para a seção do artigo a que pertence e, no fim, apague a linha \\texttt{\\textbackslash input\\{gerado/rascunho\\}} do main.tex.\\par',
    '\\medskip\\textbf{Fluxo PRISMA.} \\prismaIdentificados{} registros identificados; \\prismaDuplicados{} duplicados removidos; '
      + '\\prismaTriados{} triados por título e resumo, com \\prismaExcluidosTriagem{} excluídos; \\prismaBuscados{} buscados em texto completo, '
      + '\\prismaNaoObtidos{} não obtidos; \\prismaAvaliados{} avaliados, com \\prismaExcluidosTexto{} excluídos (motivos: \\prismaMotivosTexto{}); \\prismaIncluidos{} estudos incluídos, em \\prismaRelatoriosIncluidos{} relatórios. O fluxograma está na Figura~\\ref{fig:prisma} (gerado/prisma.tex).\\par',
    d.articles.length ? '\\medskip\\textbf{Estudos incluídos.} \\cite{' + d.articles.map(a => a.key).join(',') + '}.' : '',
    '\\end{rascunho}', ''];
  for (const a of d.articles) {
    const items = [];
    for (const c of a.comments) items.push('\\item \\textit{' + tex(c.user) + ' (comentário, ' + STAGE_TXT[c.stage] + '):} ' + texPar(c.text));
    for (const n of a.notes) {
      const who = '\\textit{' + tex(n.user) + ', p.~' + n.page + (n.code ? ' (motivo ' + tex(n.code) + (n.codeName ? ': ' + tex(n.codeName) : '') + ')' : '') + ':} ';
      const quote = n.quote ? '``' + tex(n.quote) + '\'\' \\cite[p.~' + n.page + ']{' + a.key + '}' : '\\cite[p.~' + n.page + ']{' + a.key + '}';
      items.push('\\item ' + who + quote + (n.note ? '. ' + texPar(n.note) : ''));
    }
    out.push('\\begin{rascunho}',
      '\\noindent\\textbf{' + tex(a.title) + '} \\cite{' + a.key + '}\\par',
      '{\\footnotesize ' + tex([a.art, a.authorsShort, a.journal, a.year].filter(Boolean).join(' · ')) + '}\\par',
      items.length ? '\\begin{itemize}\n' + items.join('\n') + '\n\\end{itemize}' : '\\textit{Sem comentários nem anotações.}\\par',
      '\\end{rascunho}', '');
  }
  return out.join('\n');
}

// d = { review, date, authors[], protocol (PROSPERO importado, opcional), prisma{}, articles[{key, art, title, authorsShort, journal, year, bib, comments[], notes[]}] }
function buildKit(templateId, d) {
  const t = templates().find(x => x.id === templateId);
  if (!t) return null;
  const pa = d.protocol && d.protocol.authors && d.protocol.authors.length ? d.protocol.authors : null;
  let main = fs.readFileSync(path.join(TPL_DIR, t.id + '.tex'), 'utf8')
    .replace('%%TITULO%%', () => tex(d.review)).replace('%%AUTORES%%', () => (pa ? protocolAuthors(t, pa) : authorBlock(t, d.authors)));
  if (pa && t.id === 'springer' && affsOf(pa).length) main = main.replace('\\institute{Instituição, País}', () => '\\institute{' + affsOf(pa).map(tex).join(' \\and ') + '}');
  if (pa && t.id === 'elsevier' && affsOf(pa).length) main = main.replace('\\affiliation{organization={Instituição},country={País}}\n', '');
  if (d.protocol) main = main.replace('\\input{gerado/rascunho}', '% Métodos vindos do protocolo PROSPERO (bloco azul-claro). Apague esta linha quando o texto estiver nas seções acima.\n\\input{gerado/metodos}\n\\input{gerado/rascunho}');
  const bib = '% Referências dos estudos incluídos na revisão "' + String(d.review).replace(/[\r\n]+/g, ' ') + '" (gerado pela Triagem em ' + d.date + ').\n\n'
    + d.articles.map(a => keepCase(bibAscii(a.bib))).join('\n\n') + '\n';
  const files = [{ name: 'main.tex', data: main }, { name: 'referencias.bib', data: bib },
    { name: 'gerado/preambulo.tex', data: preamble(d) }, { name: 'gerado/rascunho.tex', data: draft(d) }];
  if (d.protocol) files.push({ name: 'gerado/metodos.tex', data: methods(d) });
  files.push({ name: 'gerado/prisma.tex', data: prisma.tikz(d.prisma, tex, d.date) });
  return { template: t, files, zip: zip(files) };
}

const prismaTex = (p, date) => prisma.tikz(p, tex, date);

module.exports = { zip, crc32, tex, bibAscii, keepCase, templateList, buildKit, prismaTex };
