// Kit LaTeX: escape de texto, .bib para o BibTeX clássico e .zip. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const { zip, crc32, tex, bibAscii, keepCase, templateList, buildKit } = createRequire(import.meta.url)('../latex.js');

test('texto vira LaTeX seguro: especiais escapados, símbolos e aspas convertidos', () => {
  assert.equal(tex('50% & $x_1$ #2 {a} ~b ^c \\d'), '50\\% \\& \\$x\\_1\\$ \\#2 \\{a\\} \\textasciitilde{}b \\textasciicircum{}c \\textbackslash{}d');
  assert.equal(tex('p ≥ 0,05 e "erro crítico" em Kapıcı'), "p $\\geq$ 0,05 e ``erro crítico'' em Kap{\\i}c{\\i}");
});
test('.bib: acentos viram comandos (BibTeX abrevia prenomes sem cortar letras) e títulos mantêm as maiúsculas', () => {
  assert.equal(bibAscii('author = {Gómez, Özge and Kaya, Şule and Dvořák, A and Øster, B}'), 'author = {G{\\\'o}mez, {\\"O}zge and Kaya, {\\c S}ule and Dvo{\\v r}{\\\'a}k, A and {\\O}ster, B}');
  assert.equal(bibAscii(' url = {https://x.org/ı}'), ' url = {https://x.org/ı}', 'URL não muda');
  assert.equal(keepCase('@article{k, title={LLM in CT {A}}, booktitle={X}}'), '@article{k, title={{LLM in CT {A}}}, booktitle={X}}');
  assert.equal(keepCase('title = {{Já protegido}}'), 'title = {{Já protegido}}');
});
test('.zip: entradas íntegras (CRC e deflate) e nomes em UTF-8', () => {
  const files = [{ name: 'main.tex', data: 'olá' }, { name: 'gerado/rascunho.tex', data: 'x'.repeat(5000) }];
  const z = zip(files);
  assert.equal(z.readUInt32LE(0), 0x04034b50);
  let off = 0;
  for (const f of files) {
    const nl = z.readUInt16LE(off + 26), csize = z.readUInt32LE(off + 18), crc = z.readUInt32LE(off + 14);
    assert.equal(z.subarray(off + 30, off + 30 + nl).toString(), f.name);
    const data = zlib.inflateRawSync(z.subarray(off + 30 + nl, off + 30 + nl + csize));
    assert.equal(data.toString(), f.data); assert.equal(crc, crc32(Buffer.from(f.data)));
    if (zlib.crc32) assert.equal(crc, zlib.crc32(Buffer.from(f.data)));
    off += 30 + nl + csize;
  }
});
test('modelos: todos montam o kit com título, autores e o rascunho', () => {
  const d = { review: 'Revisão & teste', date: '2026-01-01', authors: ['Ana Silva', 'João'], prisma: { identified: 10, duplicates: 1, screened: 9, excludedScreening: 5, sought: 4, notRetrieved: 1, assessed: 3, excludedFullText: 1, included: 2 },
    articles: [{ key: 'silva2024', art: 'ART-0001', title: 'Um título', authorsShort: 'Silva et al.', journal: 'J', year: '2024', bib: '@article{silva2024, title={X}}', comments: [{ user: 'Ana', stage: 1, text: 'ok' }], notes: [] }] };
  assert.ok(templateList().length >= 6);
  for (const t of templateList()) {
    const k = buildKit(t.id, d);
    const main = k.files.find(f => f.name === 'main.tex').data;
    assert.ok(main.includes('Revisão \\& teste'), t.id); assert.ok(main.includes('Ana Silva'), t.id);
    assert.ok(main.includes('\\input{gerado/preambulo}') && main.includes('\\input{gerado/rascunho}') && main.includes('\\bibliography{referencias}'), t.id);
    assert.ok(!main.includes('%%'), t.id + ': marcador sobrando');
    assert.ok(main.includes('\\input{gerado/prisma}'), t.id + ': figura do PRISMA');
    assert.ok(k.files.some(f => f.name === 'gerado/prisma.tex'), t.id);
  }
  assert.equal(buildKit('nada', d), null);
});
test('protocolo PROSPERO: metodos.tex por item do PRISMA e autores com afiliação e ORCID', () => {
  const protocol = { authors: [{ name: 'Ana Silva', role: 'Guarantor', orcid: '0000-0002-1825-0097', affiliation: 'Universidade X, Brasil', email: '' }, { name: 'Bruno', role: 'Reviewer', orcid: '', affiliation: 'Universidade X, Brasil', email: '' }],
    sections: { rationale: [{ type: 'paragraph', label: 'Rationale', text: 'Errors cost 5% & more.' }], outcomes: [{ type: 'table', caption: 'Error severity', header: ['Severity', 'Definition'], rows: [['Critical', 'Changes management']] }],
      search_strategy: [{ type: 'code', label: 'PubMed', text: '"Stroke"[Mesh] AND CT[tiab]' }], data_items: [{ type: 'list', ordered: false, entries: ['Study: authors'] }], effect_measures: [] },
    references: [], notes: [{ section: 'rationale', excerpt: 'x', reason: 'r', suggestion: 'see [Supplementary Material S1]' }] };
  const d = { review: 'R', date: '2026-01-01', authors: ['Membro'], protocol, prisma: { identified: 1, duplicates: 0, screened: 1, excludedScreening: 0, sought: 1, notRetrieved: 0, assessed: 1, excludedFullText: 0, included: 1 }, articles: [] };
  for (const t of templateList()) {
    const k = buildKit(t.id, d), files = Object.fromEntries(k.files.map(f => [f.name, f.data]));
    const main = files['main.tex'];
    assert.ok(main.includes('Ana Silva') && !main.includes('Membro'), t.id + ': autores do protocolo');
    assert.ok(main.includes('\\input{gerado/metodos}\n\\input{gerado/rascunho}'), t.id);
    assert.ok(!main.includes('Instituição'), t.id + ': sem afiliação de exemplo');
    if (t.id !== 'elsevier') assert.ok(main.includes('0000-0002-1825-0097'), t.id + ': ORCID');
    assert.ok(files['gerado/preambulo.tex'].includes('\\usepackage{tabularx}'));
  }
  const m = buildKit('generico', d).files.find(f => f.name === 'gerado/metodos.tex').data;
  assert.ok(m.includes('\\section{Introduction}') && m.includes('\\subsection{Rationale}') && m.includes('\\section{Methods}'));
  assert.ok(m.includes('Errors cost 5\\% \\& more.') && !m.includes('\\textbf{Rationale.}'), 'escapa e não repete o rótulo igual ao título');
  assert.ok(m.includes('\\begin{verbatim}\n"Stroke"[Mesh] AND CT[tiab]\n\\end{verbatim}'), 'string de busca sem escapar');
  assert.ok(m.includes('\\textbf{Severity} & \\textbf{Definition}') && m.includes('Critical & Changes management \\\\'));
  assert.ok(!m.includes('Effect measures'), 'seção vazia fica de fora');
  assert.ok(m.includes('%    sugestão: see [Supplementary Material S1]'), 'pontos pendentes como comentário');
  assert.ok(!buildKit('generico', { ...d, protocol: null }).files.some(f => f.name === 'gerado/metodos.tex'));
});
