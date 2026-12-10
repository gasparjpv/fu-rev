// IA: adaptadores dos três fornecedores (HTTP simulado), validação da saída e catálogo. Nenhuma chamada real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const ai = createRequire(import.meta.url)('../ai.js');

const PDF = Buffer.from('%PDF-1.4 teste');
const PLAN = { title: 'Título', description: 'Desc', criteria: [{ kind: 'E', short: 'Fewer than 10 cases', full: 'Fewer than 10 cases.' }, { kind: 'I', short: 'x'.repeat(80), full: 'Inclusão' }, { kind: 'Z', short: 'a', full: 'b' }] };
const fake = (status, json) => { const calls = []; const post = async (url, headers, body) => { calls.push({ url, headers, body }); return { status, json, text: JSON.stringify(json) }; }; return { calls, post }; };

test('catálogo: três fornecedores, três modelos cada, custo medido ou estimado por tarefa', () => {
  const c = ai.catalog();
  assert.deepEqual(c.map(p => p.id), ['anthropic', 'openai', 'google']);
  for (const p of c) {
    assert.deepEqual(p.models.map(m => m.tier), ['economico', 'intermediario', 'topo'], p.id);
    for (const m of p.models) for (const t of ai.TASKS) assert.ok(m.tasks[t].usd > 0 && typeof m.tasks[t].tested === 'boolean', m.id + ' ' + t);
  }
  const haiku = c[0].models[0];
  assert.equal(haiku.id, 'claude-haiku-5-5'); assert.equal(haiku.tasks.prospero.tested, true);
  assert.equal(c[1].models[0].tasks.prospero.tested, false);
  assert.ok(!JSON.stringify(c).match(/sk-|key"\s*:\s*"[^"]/), 'sem chaves');
});

test('Anthropic: documento PDF, esquema imposto, esforço baixo no Haiku para o PROSPERO', async () => {
  const f = fake(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(PLAN) }], usage: { input_tokens: 1000, output_tokens: 200 } });
  const r = await ai.run('planejamento', { provider: 'anthropic', model: 'claude-haiku-5-5', key: 'k-123456789', pdf: PDF, post: f.post });
  const { url, headers, body } = f.calls[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages'); assert.equal(headers['x-api-key'], 'k-123456789');
  assert.equal(body.messages[0].content[0].source.media_type, 'application/pdf');
  assert.equal(body.output_config.format.type, 'json_schema'); assert.equal(body.output_config.effort, undefined);
  assert.ok(body.system.startsWith('Você extrai dados'), 'prompt sem o cabeçalho do arquivo');
  assert.deepEqual(r.data.criteria.map(c => c.kind), ['I', 'E'], 'inclusão antes, tipo inválido fora');
  assert.equal(r.data.criteria[0].short.length, 60);
  assert.equal(r.usage.usd, +((1000 * 0.1 + 200 * 0.5) / 1e6).toFixed(4));
  const g = fake(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"authors":[],"sections":{},"references":[],"review_notes":[]}' }], usage: { input_tokens: 1, output_tokens: 1 } });
  await ai.run('prospero', { provider: 'anthropic', model: 'claude-haiku-5-5', key: 'k', pdf: PDF, post: g.post });
  assert.equal(g.calls[0].body.output_config.effort, 'low');
  const cut = fake(200, { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 1, output_tokens: 1 } });
  await assert.rejects(ai.run('planejamento', { provider: 'anthropic', model: 'claude-opus-5-5', key: 'k', pdf: PDF, post: cut.post }), /cortada/);
});

test('OpenAI: Responses API com input_file e json_schema estrito', async () => {
  const f = fake(200, { status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(PLAN) }] }], usage: { input_tokens: 10, output_tokens: 5 } });
  const r = await ai.run('planejamento', { provider: 'openai', model: 'gpt-6-luna', key: 'sk-teste', pdf: PDF, post: f.post });
  const { url, headers, body } = f.calls[0];
  assert.equal(url, 'https://api.openai.com/v1/responses'); assert.equal(headers.authorization, 'Bearer sk-teste');
  assert.ok(body.input[0].content[0].file_data.startsWith('data:application/pdf;base64,'));
  assert.equal(body.text.format.strict, true); assert.equal(body.text.format.type, 'json_schema');
  assert.equal(r.data.title, 'Título');
  const inc = fake(200, { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [], usage: {} });
  await assert.rejects(ai.run('planejamento', { provider: 'openai', model: 'gpt-6-luna', key: 'k', pdf: PDF, post: inc.post }), /incompleta/);
});

test('Google: inlineData, esquema sem $ref, tokens de raciocínio contam como saída', async () => {
  const f = fake(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'pensando' }, { text: JSON.stringify(PLAN) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, thoughtsTokenCount: 30 } });
  const r = await ai.run('prospero', { provider: 'google', model: 'gemini-4-carbon', key: 'AIza-teste', pdf: PDF, post: f.post });
  const { url, headers, body } = f.calls[0];
  assert.match(url, /models\/gemini-4-carbon:generateContent$/); assert.equal(headers['x-goog-api-key'], 'AIza-teste');
  assert.equal(body.contents[0].parts[0].inlineData.mimeType, 'application/pdf');
  assert.ok(!JSON.stringify(body.generationConfig.responseJsonSchema).includes('$ref'));
  assert.equal(r.usage.output, 40);
  assert.equal(Object.keys(r.data.sections).length, ai.SECTIONS.length);
});

test('erros: chave recusada vira 400 sem ecoar a chave; fornecedor e modelo desconhecidos', async () => {
  const f = fake(401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } });
  await assert.rejects(ai.run('planejamento', { provider: 'anthropic', model: 'claude-haiku-5-5', key: 'segredo-123456', pdf: PDF, post: f.post }),
    (e) => e.status === 400 && /recusou a chave/.test(e.message) && !e.message.includes('segredo'));
  await assert.rejects(ai.run('planejamento', { provider: 'outro', model: 'x', key: 'k', pdf: PDF, post: f.post }), /desconhecido/);
  await assert.rejects(ai.run('planejamento', { provider: 'openai', model: 'claude-haiku-5-5', key: 'k', pdf: PDF, post: f.post }), /Modelo desconhecido/);
  const bad = fake(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'não é json' }], usage: { input_tokens: 1, output_tokens: 1 } });
  await assert.rejects(ai.run('planejamento', { provider: 'anthropic', model: 'claude-haiku-5-5', key: 'k', pdf: PDF, post: bad.post }), /JSON/);
});

test('PROSPERO: blocos limpos, notas só de seções conhecidas, autores sem nome ficam fora', () => {
  const d = ai.cleanProspero({
    sections: { rationale: { blocks: [{ type: 'paragraph', label: '', text: ' Texto. ' }, { type: 'paragraph', text: '' }, { type: 'outro' }] },
      search_strategy: { blocks: [{ type: 'code', label: 'PubMed', text: 'a\r\nb' }, { type: 'list', ordered: true, entries: ['x', ''] }] } },
    authors: [{ name: 'Ana', role: 'R', orcid: '0000-0002-1825-0097', affiliation: 'U', email: '' }, { name: '' }],
    references: ['Ref 1', ''], review_notes: [{ section: 'rationale', excerpt: 'Texto.', reason: 'r', suggestion: 's' }, { section: 'inventada', excerpt: 'x' }],
  });
  assert.deepEqual(d.sections.rationale, [{ type: 'paragraph', label: '', text: 'Texto.' }]);
  assert.equal(d.sections.search_strategy[0].text, 'a\nb'); assert.deepEqual(d.sections.search_strategy[1].entries, ['x']);
  assert.deepEqual(d.sections.outcomes, []);
  assert.equal(d.authors.length, 1); assert.deepEqual(d.references, ['Ref 1']); assert.equal(d.notes.length, 1);
});

test('tarefas em segundo plano: só o dono consulta; erro vira mensagem', async () => {
  const id = ai.startJob(7, async () => ({ ok: 1 }));
  assert.equal(ai.getJob(id, 8), null);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(ai.getJob(id, 7).state, 'done');
  const e = ai.startJob(7, async () => { throw new ai.AiError('falhou', 400); });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(ai.getJob(e, 7).error, 'falhou');
});
