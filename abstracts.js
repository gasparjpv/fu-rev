'use strict';
// Busca de resumos (e autores) pelo DOI em bases públicas, nesta ordem:
// OpenAlex (lotes de 50) → PubMed (lotes de 50) → Semantic Scholar (lotes de 400) → Crossref (um a um).
// Cada base só recebe os DOIs que as anteriores não resolveram. Uma base que falha é pulada, sem derrubar as outras.
// Todas as chamadas passam por uma fila única do processo: no máximo 1 chamada por segundo, somando todas as
// bases e todas as revisões, na ordem em que foram pedidas. Além disso, respeita o limite próprio de cada base
// (ver gapFor) e o Retry-After das respostas 429.
// Chaves opcionais: configuradas por revisão na tela (cifradas no banco) ou, como padrão do servidor, nas
// variáveis de ambiente OPENALEX_API_KEY, NCBI_API_KEY, S2_API_KEY, CROSSREF_MAILTO.

const UA = 'review-funnel/1.0 (triagem de revisoes sistematicas)';
const MIN_ABSTRACT = 40;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const normDoi = (d) => String(d || '').toLowerCase().trim().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
// XML/JATS → texto. Mantém quebras entre parágrafos e seções.
function xmlText(s) {
  return decodeEntities(String(s || '')
    .replace(/<(jats:)?title>\s*abstract\s*<\/(jats:)?title>/gi, '')
    .replace(/<\/(jats:)?(p|sec)>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
    .replace(/^abstract[:.\s]+/i, '').trim();
}
function fromInverted(idx) {
  if (!idx || typeof idx !== 'object') return '';
  const words = [];
  for (const [w, pos] of Object.entries(idx)) for (const p of pos) words[p] = w;
  return words.filter(w => w !== undefined).join(' ').replace(/\s+/g, ' ').trim();
}

// Intervalo mínimo entre o início de duas chamadas à mesma base, em ms. Vale para o processo inteiro:
// duas revisões buscando ao mesmo tempo dividem a mesma fila, e cada nova tentativa também espera a vez.
// Semantic Scholar: 1 chamada/s em todos os endpoints (com ou sem chave). PubMed: 3/s sem chave, 10/s com.
function gapFor(host, keys) {
  if (host === 'api.semanticscholar.org') return 1100;
  if (host === 'eutils.ncbi.nlm.nih.gov') return keys.ncbi ? 110 : 350;
  if (host === 'api.crossref.org') return 250;
  if (host === 'api.openalex.org') return 110;
  return 0;
}
// Fila global: cada chamada reserva, na hora em que é pedida, o próximo horário livre (FIFO).
// ABSTRACT_GAP_MS muda o intervalo (padrão 1000 ms = 1 chamada por segundo).
const GLOBAL_GAP = Math.max(0, Number(process.env.ABSTRACT_GAP_MS ?? 1000)) || 0;
const nextSlot = new Map();
let nextGlobal = 0;
function waitTurn(host, gap) {
  const now = Date.now();
  const at = Math.max(now, nextGlobal, gap ? nextSlot.get(host) || 0 : 0);
  nextGlobal = at + GLOBAL_GAP;
  if (gap) nextSlot.set(host, at + gap);
  return sleep(at - now);
}
// Quanto tempo, em ms, uma chamada pedida agora esperaria na fila.
const queueWaitMs = () => Math.max(0, nextGlobal - Date.now());
// Retry-After em segundos ou data HTTP; null se ausente ou inválido.
function retryAfterMs(r) {
  const v = r.headers && typeof r.headers.get === 'function' ? r.headers.get('retry-after') : null;
  if (!v) return null;
  const s = Number(v);
  const ms = Number.isFinite(s) ? s * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 60000) : null;
}

function client(fetchImpl, keys) {
  async function req(url, opts = {}, tries = 3) {
    const host = new URL(url).host, gap = gapFor(host, keys);
    for (let t = 0; ; t++) {
      await waitTurn(host, gap);
      let r;
      try { r = await fetchImpl(url, { ...opts, headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) }, signal: AbortSignal.timeout(25000) }); }
      catch (e) { if (t + 1 >= tries) throw new Error('sem resposta (' + (e.name === 'TimeoutError' ? 'tempo esgotado' : e.message) + ')'); await sleep(1500 * (t + 1)); continue; }
      if (r.status === 429 || r.status >= 500) {
        if (t + 1 >= tries) throw new Error('HTTP ' + r.status + (r.status === 429 ? ' (limite de uso; configure uma chave)' : ''));
        const wait = (r.status === 429 ? retryAfterMs(r) : null) ?? 2000 * 2 ** t;
        if (r.status === 429) nextSlot.set(host, Math.max(nextSlot.get(host) || 0, Date.now() + wait));
        await sleep(wait); continue;
      }
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r;
    }
  }
  return {
    keys,
    json: async (url, opts) => { const r = await req(url, opts); return r ? r.json() : null; },
    text: async (url, opts) => { const r = await req(url, opts); return r ? r.text() : null; },
  };
}

async function openalex(dois, c) {
  const out = new Map();
  for (let i = 0; i < dois.length; i += 50) {
    const chunk = dois.slice(i, i + 50);
    const url = 'https://api.openalex.org/works?per-page=50&select=doi,abstract_inverted_index,authorships&filter=doi:' +
      chunk.map(d => encodeURIComponent(d)).join('|') + (c.keys.openalex ? '&api_key=' + encodeURIComponent(c.keys.openalex) : '');
    const j = await c.json(url);
    for (const r of (j && j.results) || []) {
      out.set(normDoi(r.doi), { abstract: fromInverted(r.abstract_inverted_index), authors: (r.authorships || []).map(a => a.author && a.author.display_name).filter(Boolean).join('; ') });
    }
  }
  return out;
}

function parsePubmed(xml) {
  const out = new Map();
  for (const block of String(xml || '').split(/<PubmedArticle[\s>]/).slice(1)) {
    const doi = (/<ArticleId IdType="doi">([^<]+)<\/ArticleId>/.exec(block) || /<ELocationID EIdType="doi"[^>]*>([^<]+)<\/ELocationID>/.exec(block) || [])[1];
    if (!doi) continue;
    const parts = [];
    for (const m of block.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)) {
      const label = (/Label="([^"]+)"/.exec(m[1]) || [])[1];
      const t = xmlText(m[2]).replace(/\n/g, ' ');
      if (t) parts.push(label ? label.charAt(0) + label.slice(1).toLowerCase() + ': ' + t : t);
    }
    const authors = [...block.matchAll(/<Author[\s>][\s\S]*?<\/Author>/g)].map(m => {
      const last = (/<LastName>([^<]+)<\/LastName>/.exec(m[0]) || [])[1], fore = (/<ForeName>([^<]+)<\/ForeName>/.exec(m[0]) || [])[1];
      const coll = (/<CollectiveName>([^<]+)<\/CollectiveName>/.exec(m[0]) || [])[1];
      return last ? decodeEntities(last + (fore ? ', ' + fore : '')) : coll ? decodeEntities(coll) : null;
    }).filter(Boolean).join('; ');
    out.set(normDoi(decodeEntities(doi)), { abstract: parts.join('\n'), authors });
  }
  return out;
}
async function pubmed(dois, c) {
  const out = new Map();
  const key = c.keys.ncbi ? '&api_key=' + encodeURIComponent(c.keys.ncbi) : '';
  for (let i = 0; i < dois.length; i += 50) {
    const chunk = dois.slice(i, i + 50).filter(d => !/["\[\]]/.test(d));
    if (!chunk.length) continue;
    const term = chunk.map(d => `"${d}"[doi]`).join(' OR ');
    const s = await c.json('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=200&term=' + encodeURIComponent(term) + key);
    const ids = (s && s.esearchresult && s.esearchresult.idlist) || [];
    if (!ids.length) continue;
    const xml = await c.text('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=' + ids.join(',') + key, { headers: { Accept: 'application/xml' } });
    for (const [d, v] of parsePubmed(xml)) out.set(d, v);
  }
  return out;
}

async function semanticScholar(dois, c) {
  const out = new Map();
  for (let i = 0; i < dois.length; i += 400) {
    const chunk = dois.slice(i, i + 400);
    const j = await c.json('https://api.semanticscholar.org/graph/v1/paper/batch?fields=abstract,authors,externalIds', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(c.keys.s2 ? { 'x-api-key': c.keys.s2 } : {}) }, body: JSON.stringify({ ids: chunk.map(d => 'DOI:' + d) }) });
    (j || []).forEach((p, k) => { if (p) out.set(chunk[k], { abstract: (p.abstract || '').trim(), authors: (p.authors || []).map(a => a.name).filter(Boolean).join('; ') }); });
  }
  return out;
}

async function crossref(dois, c) {
  const out = new Map();
  const mail = c.keys.crossrefMailto ? '?mailto=' + encodeURIComponent(c.keys.crossrefMailto) : '';
  let i = 0;
  const worker = async () => {
    while (i < dois.length) {
      const d = dois[i++];
      const j = await c.json('https://api.crossref.org/works/' + encodeURIComponent(d) + mail).catch(() => null);
      const m = j && j.message;
      if (m) out.set(d, { abstract: xmlText(m.abstract), authors: (m.author || []).map(a => [a.family, a.given].filter(Boolean).join(', ') || a.name).filter(Boolean).join('; ') });
    }
  };
  await worker(); // um por vez: a fila global já limita a 1 chamada/s
  return out;
}

const SOURCES = [['OpenAlex', openalex], ['PubMed', pubmed], ['Semantic Scholar', semanticScholar], ['Crossref', crossref]];

// items: [{id, doi}] → chama onFound(ids, {abstract, authors, source}) a cada resumo achado.
async function findAbstracts(items, { fetchImpl = fetch, keys = {}, onFound = () => {}, onPhase = () => {} } = {}) {
  const byDoi = new Map();
  for (const x of items) { const d = normDoi(x.doi); if (!d) continue; if (!byDoi.has(d)) byDoi.set(d, []); byDoi.get(d).push(x.id); }
  const c = client(fetchImpl, keys);
  const done = new Set(); const authorsDone = new Set();
  const stats = {}; const errors = [];
  for (const [name, fn] of SOURCES) {
    const pending = [...byDoi.keys()].filter(d => !done.has(d));
    if (!pending.length) break;
    onPhase(name, pending.length);
    let res;
    try { res = await fn(pending, c); } catch (e) { errors.push(name + ': ' + e.message); continue; }
    for (const [d, v] of res) {
      if (!byDoi.has(d) || done.has(d)) continue;
      const abstract = v.abstract && v.abstract.length >= MIN_ABSTRACT ? v.abstract : '';
      const authors = !authorsDone.has(d) && v.authors ? v.authors : '';
      if (!abstract && !authors) continue;
      if (abstract) { done.add(d); stats[name] = (stats[name] || 0) + 1; }
      if (authors) authorsDone.add(d);
      onFound(byDoi.get(d), { abstract, authors, source: name });
    }
  }
  return { total: byDoi.size, found: done.size, stats, errors };
}

module.exports = { GLOBAL_GAP, UA, waitTurn, gapFor, queueWaitMs, findAbstracts, fromInverted, parsePubmed, xmlText, normDoi, retryAfterMs };
