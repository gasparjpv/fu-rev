// Busca de PDF em acesso aberto com respostas simuladas (sem rede).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
process.env.ABSTRACT_GAP_MS = '0';
const require = createRequire(import.meta.url);
const { findPdf, fetchBibtex, privateIp, publicUrl, isPdf } = require('../pdfs.js');

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32)]);
const res = (body, { status = 200, headers = {} } = {}) => new Response(body, { status, headers });
const lookup = async (h) => [{ address: h === 'interno.example' ? '10.0.0.5' : '93.184.216.34' }];

test('endereços internos nunca são baixados', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.10', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.ok(privateIp(ip), ip);
  for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700::1111']) assert.ok(!privateIp(ip), ip);
  assert.equal(await publicUrl('http://localhost/x.pdf', lookup), null);
  assert.equal(await publicUrl('file:///etc/passwd', lookup), null);
  assert.equal(await publicUrl('https://interno.example/a.pdf', lookup), null);
  assert.ok(await publicUrl('https://editora.example/a.pdf', lookup));
  assert.ok(isPdf(PDF)); assert.ok(!isPdf(Buffer.from('<html>' + ' '.repeat(100))));
});

test('ordem das bases; página HTML no lugar do PDF é pulada; redirecionamento é conferido', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(url.split('?')[0]);
    if (url.startsWith('https://api.openalex.org/works/doi:10.1/x')) return res(JSON.stringify({ best_oa_location: { pdf_url: 'https://editora.example/landing.pdf' }, locations: [{ pdf_url: 'https://interno.example/a.pdf' }] }));
    if (url === 'https://editora.example/landing.pdf') return res('<html>login</html>' + ' '.repeat(100), { headers: { 'content-type': 'text/html' } });
    if (url.startsWith('https://api.unpaywall.org/v2/10.1/x')) return res(JSON.stringify({ oa_locations: [{ url_for_pdf: 'https://repo.example/r' }] }));
    if (url === 'https://repo.example/r') { assert.equal(opts.redirect, 'manual'); return res(null, { status: 302, headers: { location: '/files/x.pdf' } }); }
    if (url === 'https://repo.example/files/x.pdf') return res(PDF, { headers: { 'content-type': 'application/pdf' } });
    throw new Error('inesperado: ' + url);
  };
  const r = await findPdf('https://doi.org/10.1/X', { fetchImpl, lookup, keys: { crossrefMailto: 'equipe@example.org' } });
  assert.equal(r.source, 'Unpaywall'); assert.equal(r.url, 'https://repo.example/files/x.pdf'); assert.ok(r.buf.equals(PDF));
  assert.ok(!calls.includes('https://interno.example/a.pdf'), 'endereço interno não é chamado');
  assert.ok(r.errors.some(e => /não é um PDF/.test(e)));
  assert.ok(!calls.some(u => u.includes('europepmc')), 'achou antes: não consulta o Europe PMC');
});

test('sem e-mail não consulta o Unpaywall; Europe PMC dá o PDF pelo PMCID; nada achado devolve os erros', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url.split('?')[0]);
    if (url.includes('openalex')) return res('{}', { status: 404 });
    if (url.includes('europepmc/webservices')) return res(JSON.stringify({ resultList: { result: [{ pmcid: 'PMC123', isOpenAccess: 'Y' }] } }));
    if (url.startsWith('https://europepmc.org/backend/ptpmcrender.fcgi?accid=PMC123')) return res(PDF);
    throw new Error('inesperado: ' + url);
  };
  const r = await findPdf('10.2/y', { fetchImpl, lookup });
  assert.equal(r.source, 'Europe PMC');
  assert.ok(!calls.some(u => u.includes('unpaywall')));
  const none = await findPdf('10.3/z', { fetchImpl: async () => res('{}', { status: 404 }), lookup });
  assert.equal(none.buf, null);
  const big = await findPdf('10.4/w', { lookup, fetchImpl: async (url) => url.includes('openalex') ? res(JSON.stringify({ best_oa_location: { pdf_url: 'https://e.example/b.pdf' } })) : url.includes('e.example') ? res(PDF, { headers: { 'content-length': String(30 * 1024 * 1024) } }) : res('{}', { status: 404 }) });
  assert.equal(big.buf, null); assert.ok(big.errors.some(e => /25 MB/.test(e)));
});

test('BibTeX completo pelo DOI no Crossref; resposta que não é BibTeX é descartada', async () => {
  let got;
  const ok = await fetchBibtex('https://doi.org/10.5/AB', { fetchImpl: async (url, o) => { got = [url, o.headers.Accept]; return res('@article{Silva_2024, title={X}, year={2024}}'); } });
  assert.equal(ok, '@article{Silva_2024, title={X}, year={2024}}');
  assert.deepEqual(got, ['https://api.crossref.org/works/10.5%2Fab/transform/application/x-bibtex', 'application/x-bibtex']);
  assert.equal(await fetchBibtex('10.5/x', { fetchImpl: async () => res('<html>erro</html>') }), null);
  assert.equal(await fetchBibtex('10.5/x', { fetchImpl: async () => res('', { status: 404 }) }), null);
});
