'use strict';
// Busca do PDF do texto completo em acesso aberto, pelo DOI, nesta ordem: OpenAlex → Unpaywall → Europe PMC.
// Cada base só é consultada se as anteriores não renderam um PDF que baixe. As consultas e os downloads
// passam pela mesma fila de abstracts.js (no máximo 1 chamada por segundo no processo inteiro).
// Downloads: só http(s) para endereços públicos (cada redirecionamento é conferido de novo), até 25 MB,
// e só arquivos que sejam PDF de fato (editores costumam devolver uma página HTML no lugar).
const dns = require('node:dns').promises;
const net = require('node:net');
const { UA, waitTurn, gapFor, normDoi } = require('./abstracts');

const MAX_PDF = 25 * 1024 * 1024;
const PER_SOURCE = 4;   // links tentados por base, no máximo

// Endereços internos (rede local, loopback, link-local, etc.) nunca são baixados.
function privateIp(ip) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (m) return privateIp(m[1]);
    return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v);
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !(n >= 0 && n <= 255))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19));
}
async function publicUrl(u, lookup) {
  let url; try { url = new URL(u); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/(^|\.)localhost$/i.test(host)) return null;
  let addrs;
  if (net.isIP(host)) addrs = [host];
  else { try { addrs = (await lookup(host, { all: true })).map(a => a.address); } catch { return null; } }
  return addrs.length && !addrs.some(privateIp) ? url : null;
}

const isPdf = (buf) => buf.length > 64 && buf.subarray(0, 1024).indexOf('%PDF-') !== -1;
async function readCapped(r, max) {
  if (Number(r.headers.get('content-length')) > max) throw new Error('arquivo maior que 25 MB');
  const chunks = []; let n = 0;
  for await (const c of r.body || []) {
    n += c.length;
    if (n > max) throw new Error('arquivo maior que 25 MB');
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks);
}

async function download(u, ctx) {
  let url = u;
  for (let hop = 0; hop < 6; hop++) {
    const ok = await publicUrl(url, ctx.lookup);
    if (!ok) throw new Error('endereço não permitido');
    await waitTurn(ok.host, 1000);
    const r = await ctx.fetchImpl(ok.href, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'application/pdf,*/*;q=0.8' }, signal: AbortSignal.timeout(45000) });
    const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (loc) { try { await r.body?.cancel(); } catch { /* */ } url = new URL(loc, ok).href; continue; }
    if (!r.ok) { try { await r.body?.cancel(); } catch { /* */ } throw new Error('HTTP ' + r.status); }
    const buf = await readCapped(r, MAX_PDF);
    if (!isPdf(buf)) throw new Error('não é um PDF (o site devolveu uma página)');
    return { buf, url: ok.href };
  }
  throw new Error('redirecionamentos demais');
}

async function getJson(url, ctx) {
  const host = new URL(url).host;
  await waitTurn(host, gapFor(host, ctx.keys));
  const r = await ctx.fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 429 ? ' (limite de uso)' : ''));
  return r.json();
}
// DOI no caminho da URL: codifica tudo, menos as barras.
const pathDoi = (d) => encodeURIComponent(d).replace(/%2F/gi, '/');

const SOURCES = [
  ['OpenAlex', async (doi, ctx) => {
    const j = await getJson('https://api.openalex.org/works/doi:' + pathDoi(doi) + '?select=best_oa_location,locations' + (ctx.keys.openalex ? '&api_key=' + encodeURIComponent(ctx.keys.openalex) : ''), ctx);
    return j ? [j.best_oa_location && j.best_oa_location.pdf_url, ...(j.locations || []).map(l => l && l.pdf_url)] : [];
  }],
  // O Unpaywall exige um e-mail de contato: usa o mesmo configurado para o Crossref na revisão.
  ['Unpaywall', async (doi, ctx) => {
    if (!ctx.keys.crossrefMailto) return [];
    const j = await getJson('https://api.unpaywall.org/v2/' + pathDoi(doi) + '?email=' + encodeURIComponent(ctx.keys.crossrefMailto), ctx);
    return j ? [j.best_oa_location && j.best_oa_location.url_for_pdf, ...(j.oa_locations || []).map(l => l && l.url_for_pdf)] : [];
  }],
  ['Europe PMC', async (doi, ctx) => {
    const j = await getJson('https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=3&query=' + encodeURIComponent('DOI:"' + doi + '"'), ctx);
    const res = (j && j.resultList && j.resultList.result) || [];
    return res.filter(r => r.pmcid && (r.isOpenAccess === 'Y' || r.inEPMC === 'Y'))
      .map(r => 'https://europepmc.org/backend/ptpmcrender.fcgi?accid=' + encodeURIComponent(r.pmcid) + '&blobtype=pdf');
  }],
];

// → {buf, url, source, errors} se achou; {buf: null, errors} se não.
async function findPdf(doi, { fetchImpl = fetch, lookup = dns.lookup, keys = {}, onPhase = () => {} } = {}) {
  const ctx = { fetchImpl, lookup, keys };
  const d = normDoi(doi), tried = new Set(), errors = [];
  if (!d) return { buf: null, errors: ['sem DOI'] };
  for (const [name, fn] of SOURCES) {
    onPhase(name);
    let urls;
    try { urls = (await fn(d, ctx)).filter(Boolean); } catch (e) { errors.push(name + ': ' + e.message); continue; }
    let n = 0;
    for (const u of urls) {
      if (tried.has(u) || n >= PER_SOURCE) continue;
      tried.add(u); n++;
      try { return { ...(await download(u, ctx)), source: name, errors }; }
      catch (e) { let h = u; try { h = new URL(u).host; } catch { /* */ } errors.push(name + ' (' + h + '): ' + e.message); }
    }
  }
  return { buf: null, errors };
}

// BibTeX completo pelo DOI (Crossref), pela mesma fila. null se não houver.
async function fetchBibtex(doi, { fetchImpl = fetch, keys = {} } = {}) {
  const d = normDoi(doi); if (!d) return null;
  const url = 'https://api.crossref.org/works/' + encodeURIComponent(d) + '/transform/application/x-bibtex' + (keys.crossrefMailto ? '?mailto=' + encodeURIComponent(keys.crossrefMailto) : '');
  await waitTurn('api.crossref.org', gapFor('api.crossref.org', keys));
  const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/x-bibtex' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  const t = (await r.text()).trim();
  return /^@\w+\s*\{[^,]*,/.test(t) && t.length < 20000 ? t : null;
}

module.exports = { findPdf, fetchBibtex, isPdf, privateIp, publicUrl, MAX_PDF };
