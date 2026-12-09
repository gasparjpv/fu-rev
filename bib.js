'use strict';
// Leitura de BibTeX sem dependências: @tipo{chave, campo = {valor} | "valor" | número | macro # ...}.
// Tolerante a erros: entradas malformadas são puladas, não derrubam o arquivo inteiro.

const MONTHS = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June', jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December' };
const MARK = { "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄', '.': '̇', u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊' };
const SPECIAL = { ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ' };

// Converte a marcação LaTeX mais comum em texto Unicode simples.
function decodeLatex(s) {
  if (!s) return '';
  let t = String(s);
  t = t.replace(/\\([`'^"~=.])\s*\{?\s*(\\[ij](?![A-Za-z])|[A-Za-z])\s*\}?/g, (m, a, ch) => (ch === '\\i' ? 'i' : ch === '\\j' ? 'j' : ch) + MARK[a]);
  t = t.replace(/\\([uvHckr])\s*\{\s*(\\[ij](?![A-Za-z])|[A-Za-z])\s*\}/g, (m, a, ch) => (ch === '\\i' ? 'i' : ch === '\\j' ? 'j' : ch) + MARK[a]);
  t = t.replace(/\\([uvHckr]) +([A-Za-z])/g, (m, a, ch) => ch + MARK[a]);
  t = t.replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i|j)(?![A-Za-z])\s*/g, (m, k) => SPECIAL[k]);
  t = t.replace(/\\([&%$#_{}])/g, (m, c) => (c === '{' ? '\u0001' : c === '}' ? '\u0002' : c));
  t = t.replace(/---/g, '—').replace(/--/g, '–').replace(/``|''/g, '"');
  t = t.replace(/\\(?:textendash)\b\s*/g, '–').replace(/\\(?:textemdash)\b\s*/g, '—');
  t = t.replace(/\\[a-zA-Z]+\*?\s*/g, '');   // demais comandos: some o comando, fica o argumento
  t = t.replace(/\\./g, '');
  t = t.replace(/[{}$]/g, '').replace(/~/g, ' ').replace(/\u0001/g, '{').replace(/\u0002/g, '}');
  return t.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function readDelimited(s, i, n) {
  // s[i] é '{' ou '"'; devolve [conteúdo, próximo índice]
  if (s[i] === '{') {
    let d = 0, k = i;
    for (; k < n; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') { d--; if (d === 0) break; } }
    return [s.slice(i + 1, k), k + 1];
  }
  let d = 0, k = i + 1;
  for (; k < n; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') d--; else if (c === '"' && d === 0) break; }
  return [s.slice(i + 1, k), k + 1];
}

function parseFields(s, strings) {
  const f = {}; const n = s.length; let i = 0;
  while (i < n) {
    while (i < n && /[\s,]/.test(s[i])) i++;
    let j = i; while (j < n && /[^\s=,{}"#]/.test(s[j])) j++;
    const name = s.slice(i, j).toLowerCase(); i = j;
    while (i < n && /\s/.test(s[i])) i++;
    if (s[i] !== '=') { const c = s.indexOf(',', i); if (c < 0) break; i = c + 1; continue; }
    i++;
    let val = '';
    for (;;) {
      while (i < n && /\s/.test(s[i])) i++;
      if (s[i] === '{' || s[i] === '"') { const [v, k] = readDelimited(s, i, n); val += v; i = k; }
      else { let k = i; while (k < n && /[^\s,#}]/.test(s[k])) k++; const w = s.slice(i, k); val += strings[w.toLowerCase()] ?? w; i = k; }
      while (i < n && /\s/.test(s[i])) i++;
      if (s[i] === '#') { i++; continue; }
      break;
    }
    if (name) f[name] = val;
  }
  return f;
}

// Devolve { entries: [{type, key, fields}], skipped: n }
function parseBib(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const n = s.length; const entries = []; const strings = { ...MONTHS }; let skipped = 0; let i = 0;
  while (i < n) {
    const at = s.indexOf('@', i); if (at < 0) break;
    let j = at + 1; while (j < n && /[A-Za-z]/.test(s[j])) j++;
    const type = s.slice(at + 1, j).toLowerCase();
    while (j < n && /\s/.test(s[j])) j++;
    const open = s[j];
    if (!type || (open !== '{' && open !== '(')) { i = at + 1; continue; }
    let k = j, d = 0;
    if (open === '{') { for (; k < n; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') { d--; if (d === 0) break; } } }
    else { for (k = j + 1; k < n; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') d--; else if (c === ')' && d === 0) break; } }
    const body = s.slice(j + 1, k); i = k + 1;
    if (type === 'comment' || type === 'preamble') continue;
    if (type === 'string') { Object.assign(strings, Object.fromEntries(Object.entries(parseFields(body, strings)).map(([a, b]) => [a, b]))); continue; }
    const comma = body.indexOf(',');
    if (comma < 0) { skipped++; continue; }
    const key = body.slice(0, comma).trim();
    entries.push({ type, key, fields: parseFields(body.slice(comma + 1), strings) });
  }
  return { entries, skipped };
}

const cleanDoi = (d) => String(d || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim();

// Entrada BibTeX → campos de artigo. Sem título, devolve null.
function toArticle(e, file) {
  const f = e.fields;
  const title = decodeLatex(f.title).replace(/\.$/, '');
  if (!title) return null;
  const authors = decodeLatex(f.author).split(/\s+and\s+/i).map(a => a.trim()).filter(Boolean).join('; ');
  const year = ((f.year || f.date || '').match(/\d{4}/) || [''])[0];
  const doi = cleanDoi(decodeLatex(f.doi));
  let url = decodeLatex(f.url).split(/\s+/)[0] || '';
  if (!/^https?:\/\//i.test(url)) url = doi ? 'https://doi.org/' + doi : '';
  return {
    title, authors, year, doi, url,
    abstract: decodeLatex(f.abstract),
    journal: decodeLatex(f.journaltitle || f.journal || f.booktitle || f.publisher || ''),
    bibkey: e.key || '',
    source: file || 'BibTeX',
    scholar: 'https://scholar.google.com/scholar?q=' + encodeURIComponent(title),
  };
}

module.exports = { parseBib, toArticle, decodeLatex, cleanDoi };
