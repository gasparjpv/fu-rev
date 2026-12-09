'use strict';
// Detecção de duplicados pelo título e pelo início do resumo (e pelo DOI, quando houver).
// Para não comparar todos com todos, só compara pares que compartilham alguma "chave de bloco".

const ABS_PREFIX = 250;   // "primeiras linhas" do resumo, em caracteres normalizados

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const normDoi = (d) => String(d || '').toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '').trim();

function bigrams(s) {
  const t = s.replace(/ /g, ''); const m = new Map();
  for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
function dice(a, b) {
  let inter = 0, na = 0, nb = 0;
  for (const v of a.values()) na += v;
  for (const v of b.values()) nb += v;
  if (!na || !nb) return na === nb ? 1 : 0;
  for (const [g, v] of a) { const w = b.get(g); if (w) inter += Math.min(v, w); }
  return 2 * inter / (na + nb);
}

function prep(x) {
  const t = norm(x.title);
  const ab = norm(x.abstract).slice(0, ABS_PREFIX);
  const doi = normDoi(x.doi);
  const keys = ['t:' + t];
  if (t.length >= 24) keys.push('tp:' + t.slice(0, 40), 'ts:' + t.slice(-40));
  if (doi) keys.push('d:' + doi);
  if (ab.length >= 60) keys.push('a:' + ab.slice(0, 120));
  return { id: x.id, t, ab, doi, tb: bigrams(t), abb: ab.length >= 40 ? bigrams(ab) : null, keys };
}

// Devolve {score, reason} se p e q parecem o mesmo artigo; senão null.
function compare(p, q) {
  if (p.doi && q.doi && p.doi === q.doi) return { score: 1, reason: 'Mesmo DOI' };
  const ts = dice(p.tb, q.tb);
  const as = p.abb && q.abb ? dice(p.abb, q.abb) : null;
  if (ts >= 0.97 && (as === null || as >= 0.6)) return { score: ts, reason: as === null ? 'Mesmo título' : 'Mesmo título e início do resumo parecido' };
  if (ts >= 0.85 && as !== null && as >= 0.85) return { score: (ts + as) / 2, reason: 'Título e início do resumo parecidos' };
  if (as !== null && as >= 0.95 && ts >= 0.6) return { score: (ts + as) / 2, reason: 'Mesmo início de resumo' };
  return null;
}

// items: [{id, title, abstract, doi}] → pares [{a, b, score, reason}] (a < b na ordem de entrada)
function findPairs(items) {
  const P = items.map(prep);
  const order = new Map(P.map((p, i) => [p.id, i]));
  const buckets = new Map();
  for (const p of P) for (const k of p.keys) { if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(p); }
  const seen = new Set(); const pairs = [];
  for (const list of buckets.values()) {
    if (list.length < 2 || list.length > 200) continue;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      let p = list[i], q = list[j];
      if (order.get(p.id) > order.get(q.id)) [p, q] = [q, p];
      const key = p.id + '|' + q.id; if (seen.has(key)) continue; seen.add(key);
      const r = compare(p, q);
      if (r) pairs.push({ a: p.id, b: q.id, score: Math.round(r.score * 100) / 100, reason: r.reason });
    }
  }
  return pairs;
}

// Agrupa pares em grupos conectados (união-busca).
function groupPairs(pairs) {
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const { a, b } of pairs) {
    if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b);
    const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra);
  }
  const groups = new Map();
  for (const x of parent.keys()) { const r = find(x); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(x); }
  return [...groups.values()].map(ids => ({ ids, pairs: pairs.filter(p => ids.includes(p.a)) }));
}

module.exports = { findPairs, groupPairs, norm };
