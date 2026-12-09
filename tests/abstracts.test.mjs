// Busca de resumos com respostas simuladas das bases (sem rede).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { findAbstracts, fromInverted, parsePubmed, xmlText, retryAfterMs } = require('../abstracts.js');

const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o) });
const text = (t) => ({ ok: true, status: 200, json: async () => JSON.parse(t), text: async () => t });

const PUBMED_XML = `<PubmedArticleSet><PubmedArticle><MedlineCitation><Article><Abstract>
<AbstractText Label="BACKGROUND">Stroke imaging is &lt;hard&gt; to read quickly.</AbstractText>
<AbstractText Label="RESULTS">The model reached an AUC of 0.91 in <i>external</i> validation.</AbstractText>
</Abstract><AuthorList><Author><LastName>Souza</LastName><ForeName>Ana</ForeName></Author></AuthorList></Article></MedlineCitation>
<PubmedData><ArticleIdList><ArticleId IdType="pubmed">1</ArticleId><ArticleId IdType="doi">10.2/PUB</ArticleId></ArticleIdList></PubmedData></PubmedArticle></PubmedArticleSet>`;

test('conversões: índice invertido, XML do PubMed e JATS do Crossref', () => {
  assert.equal(fromInverted({ deep: [0], learning: [1, 3], and: [2] }), 'deep learning and learning');
  const p = parsePubmed(PUBMED_XML).get('10.2/pub');
  assert.equal(p.abstract, 'Background: Stroke imaging is <hard> to read quickly.\nResults: The model reached an AUC of 0.91 in external validation.');
  assert.equal(p.authors, 'Souza, Ana');
  assert.equal(xmlText('<jats:title>Abstract</jats:title><jats:p>First &amp; second.</jats:p><jats:p>Third.</jats:p>'), 'First & second.\nThird.');
});

test('cada base só recebe o que as anteriores não acharam; falhas não param a busca', async () => {
  const calls = [];
  const long = (s) => s + ' '.repeat(2) + 'with enough words to pass the minimum abstract length check.';
  const fake = async (url, opts) => {
    calls.push(url.split('?')[0]);
    if (url.includes('openalex')) return json({ results: [{ doi: 'https://doi.org/10.1/OA', abstract_inverted_index: Object.fromEntries(long('openalex text').split(' ').map((w, i) => [w + '_' + i, [i]])), authorships: [{ author: { display_name: 'Ana' } }] }] });
    if (url.includes('esearch')) return json({ esearchresult: { idlist: ['1'] } });
    if (url.includes('efetch')) return text(PUBMED_XML);
    if (url.includes('semanticscholar')) return json({ message: 'Too Many Requests' }, 429);
    if (url.includes('crossref')) return url.includes(encodeURIComponent('10.4/cr')) ? json({ message: { abstract: '<jats:p>' + long('crossref text') + '</jats:p>', author: [{ family: 'Lima', given: 'Rui' }] } }) : json({}, 404);
    throw new Error('url inesperada ' + url);
  };
  const found = [];
  const r = await findAbstracts([{ id: 1, doi: '10.1/oa' }, { id: 2, doi: 'https://doi.org/10.2/pub' }, { id: 3, doi: '10.4/CR' }, { id: 4, doi: '10.9/none' }, { id: 5, doi: '10.1/OA' }],
    { fetchImpl: fake, onFound: (ids, v) => found.push([ids, v.source]) });
  assert.deepEqual(r.stats, { OpenAlex: 1, PubMed: 1, Crossref: 1 });
  assert.equal(r.found, 3); assert.equal(r.total, 4);
  assert.deepEqual(found, [[[1, 5], 'OpenAlex'], [[2], 'PubMed'], [[3], 'Crossref']]);
  assert.equal(r.errors.length, 1); assert.match(r.errors[0], /Semantic Scholar: HTTP 429/);
  assert.ok(!calls.filter(u => u.includes('crossref')).some(u => u.includes('10.1')), 'Crossref não recebe o que o OpenAlex achou');
});

test('Semantic Scholar: no máximo 1 chamada/s, mesmo com buscas simultâneas, e respeita Retry-After', async () => {
  assert.equal(retryAfterMs({ headers: new Headers({ 'retry-after': '2' }) }), 2000);
  assert.equal(retryAfterMs({ headers: new Headers() }), null);
  const s2 = []; let first429 = true;
  const fake = async (url) => {
    if (url.includes('openalex')) return json({ results: [] });
    if (url.includes('esearch')) return json({ esearchresult: { idlist: [] } });
    if (url.includes('crossref')) return json({}, 404);
    if (url.includes('semanticscholar')) {
      s2.push(Date.now());
      if (first429) { first429 = false; return { ok: false, status: 429, headers: new Headers({ 'retry-after': '1' }), json: async () => ({}) }; }
      return json([null]);
    }
    throw new Error('url inesperada ' + url);
  };
  await Promise.all([findAbstracts([{ id: 1, doi: '10.5/a' }], { fetchImpl: fake }), findAbstracts([{ id: 2, doi: '10.5/b' }], { fetchImpl: fake })]);
  assert.equal(s2.length, 3, '1 recusada + 2 aceitas');
  for (let i = 1; i < s2.length; i++) assert.ok(s2[i] - s2[i - 1] >= 1000, `intervalo ${s2[i] - s2[i - 1]}ms entre chamadas ao S2`);
});

test('fila global: no máximo 1 chamada por segundo, somando bases e buscas simultâneas', async () => {
  const at = [];
  const long = 'an abstract long enough to pass the minimum length check of the module';
  const fake = async (url) => {
    at.push(Date.now());
    if (url.includes('openalex')) return json({ results: url.includes('10.7%2Fa') || url.includes('10.7/a') ? [{ doi: '10.7/a', abstract_inverted_index: Object.fromEntries(long.split(' ').map((w, i) => [w + i, [i]])) }] : [] });
    if (url.includes('esearch')) return json({ esearchresult: { idlist: ['1'] } });
    if (url.includes('efetch')) return text(PUBMED_XML.replace('10.2/PUB', '10.7/b'));
    throw new Error('url inesperada ' + url);
  };
  const [a, b] = await Promise.all([findAbstracts([{ id: 1, doi: '10.7/a' }], { fetchImpl: fake }), findAbstracts([{ id: 2, doi: '10.7/b' }], { fetchImpl: fake })]);
  assert.equal(a.found + b.found, 2);
  assert.equal(at.length, 4, 'OpenAlex ×2, PubMed esearch + efetch');
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 990, `intervalo ${at[i] - at[i - 1]}ms`);
});
