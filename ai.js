'use strict';
// Leitura de protocolos com IA: Anthropic (Claude), OpenAI (GPT) e Google (Gemini), por HTTP direto, sem dependências.
// - O admin escolhe o fornecedor e o modelo junto com a chave; o catálogo abaixo mostra custo e desempenho de cada um.
// - Prompts de sistema e esquemas JSON ficam em templates/prompts/ (o texto depois da linha "---" é o prompt).
// - A resposta é sempre JSON validado pelo esquema (structured outputs de cada API).
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const PROMPT_DIR = path.join(__dirname, 'templates', 'prompts');
const TASKS = ['planejamento', 'prospero', 'formulario'];
const { cleanForm } = require('./extraction');

// Preços em US$ por milhão de tokens (entrada, saída), conferidos nas páginas oficiais em 2026-12-09.
// "tested": medido com os PDFs de exemplo do projeto (planejamento ~22 mil tokens de entrada; PROSPERO ~26 mil;
// formulário ~7 mil de entrada, o texto do protocolo já lido, e ~16 mil de saída, 2026-12-10).
const CATALOG = {
  anthropic: {
    name: 'Anthropic (Claude)', env: 'ANTHROPIC_API_KEY', keyUrl: 'https://platform.claude.com/settings/keys',
    pricing: 'https://platform.claude.com/docs/en/about-claude/pricing',
    models: [
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', tier: 'economico', price: [0.10, 0.50], effort: { prospero: 'low' },
        tested: { planejamento: { usd: 0.003, s: 6 }, prospero: { usd: 0.016, s: 99, notes: 6 }, formulario: { usd: 0.009, s: 59, notes: 8 } },
        verdict: 'Copia nome, descrição e critérios com exatidão. No PROSPERO, passa tudo para o passado e aponta as frases principais que pedem ajuste dos autores.' },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', tier: 'intermediario', price: [2, 10],
        tested: { prospero: { usd: 0.26, s: 123, notes: 7 } },
        verdict: 'Mesma fidelidade, com notas um pouco mais criteriosas (por exemplo, pede para confirmar se a meta-análise planejada foi feita).' },
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', tier: 'topo', price: [4, 20],
        tested: { prospero: { usd: 0.44, s: 125, notes: 10 } },
        verdict: 'O mais criterioso: põe cada trecho no item certo do PRISMA 2020 e aponta mais pontos para os autores (string de busca executada, versões de software, figura do fluxograma).' },
    ],
  },
  openai: {
    name: 'OpenAI (GPT)', env: 'OPENAI_API_KEY', keyUrl: 'https://platform.openai.com/api-keys',
    pricing: 'https://developers.openai.com/api/docs/pricing',
    models: [
      { id: 'gpt-6-luna', name: 'GPT-6 Luna', tier: 'economico', price: [0.10, 0.50] },
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', tier: 'intermediario', price: [2, 10] },
      { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', tier: 'topo', price: [8, 40] },
    ],
  },
  google: {
    name: 'Google (Gemini)', env: 'GEMINI_API_KEY', keyUrl: 'https://aistudio.google.com/apikey',
    pricing: 'https://ai.google.dev/gemini-api/docs/pricing',
    models: [
      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', tier: 'economico', price: [0.30, 2.50] },
      { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', tier: 'intermediario', price: [1.50, 7.50] },
      { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', tier: 'topo', price: [4, 20] },
    ],
  },
};
const PROVIDERS = Object.keys(CATALOG);
// Tokens típicos de cada tarefa (dos testes), para estimar o custo dos modelos ainda não testados.
const TYPICAL = { planejamento: [22000, 1500], prospero: [26000, 20000], formulario: [8000, 16000] };
const estimate = (price, task) => +((TYPICAL[task][0] * price[0] + TYPICAL[task][1] * price[1]) / 1e6).toFixed(3);

const modelOf = (provider, id) => CATALOG[provider] && CATALOG[provider].models.find(m => m.id === id);
const defaultModel = (provider) => CATALOG[provider].models[0].id;
const serverKey = (provider) => (CATALOG[provider] && process.env[CATALOG[provider].env]) || '';

// Catálogo para a tela: sem chaves, com custo medido ou estimado por tarefa.
function catalog() {
  return PROVIDERS.map(p => ({
    id: p, name: CATALOG[p].name, keyUrl: CATALOG[p].keyUrl, pricing: CATALOG[p].pricing, server: !!serverKey(p),
    models: CATALOG[p].models.map(m => ({
      id: m.id, name: m.name, tier: m.tier, price: m.price, verdict: m.verdict || '',
      tasks: Object.fromEntries(TASKS.map(t => [t, m.tested && m.tested[t] ? { ...m.tested[t], tested: true } : { usd: estimate(m.price, t), tested: false }])),
    })),
  }));
}

/* ---------- prompts e esquemas ---------- */
const cache = {};
function task(name) {
  if (!TASKS.includes(name)) throw new Error('Tarefa desconhecida: ' + name);
  if (!cache[name]) {
    const md = fs.readFileSync(path.join(PROMPT_DIR, `protocolo-${name}.md`), 'utf8');
    const i = md.indexOf('\n---\n');
    cache[name] = { system: md.slice(i + 5).trim(), schema: JSON.parse(fs.readFileSync(path.join(PROMPT_DIR, `protocolo-${name}.schema.json`), 'utf8')) };
  }
  return cache[name];
}
// O Gemini aceita $ref, mas o esquema sem referências é o caminho mais seguro: expande #/$defs/... no lugar.
function inlineRefs(schema) {
  const defs = schema.$defs || {};
  const walk = (n) => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== 'object') return n;
    if (n.$ref) return walk(defs[n.$ref.replace('#/$defs/', '')]);
    return Object.fromEntries(Object.entries(n).filter(([k]) => k !== '$defs').map(([k, v]) => [k, walk(v)]));
  };
  return walk(schema);
}

/* ---------- HTTP ---------- */
// https em vez de fetch: o fetch do Node desiste após 300 s sem resposta, e um protocolo longo num modelo grande pode passar disso.
function postJson(url, headers, body, timeoutMs = 10 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    const req = https.request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch { /* corpo não JSON */ }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Tempo esgotado esperando a resposta da IA.')));
    req.on('error', reject);
    req.end(data);
  });
}

class AiError extends Error { constructor(msg, status = 502) { super(msg); this.status = status; } }
// Mensagem da API do fornecedor, sem ecoar a chave.
function apiError(provider, r) {
  const j = r.json || {};
  const msg = (j.error && (j.error.message || j.error.type)) || (Array.isArray(j) && j[0] && j[0].error && j[0].error.message) || r.text.slice(0, 200);
  const name = CATALOG[provider].name;
  if (r.status === 401 || r.status === 403) return new AiError(`${name} recusou a chave (${r.status}): ${msg}`, 400);
  if (r.status === 404) return new AiError(`${name} não encontrou o modelo (${r.status}): ${msg}`, 400);
  if (r.status === 429) return new AiError(`${name} limitou o uso agora (429). Tente de novo em alguns minutos. ${msg}`, 429);
  return new AiError(`${name} respondeu com erro ${r.status}: ${msg}`);
}

/* ---------- adaptadores ---------- */
// O documento vai como PDF (pdf, em base64) ou como texto (text: o protocolo já lido e guardado na revisão).
const USER_TEXT = { planejamento: 'Extraia os dados deste protocolo seguindo as regras.', prospero: 'Extraia os dados deste protocolo seguindo as regras.',
  formulario: 'Monte o formulário de extração a partir deste protocolo, seguindo as regras.' };
const docText = (text) => '<protocolo>\n' + text + '\n</protocolo>';

async function callAnthropic({ key, model, t, pdf, text, name, post }) {
  const m = modelOf('anthropic', model);
  const effort = m && m.effort && m.effort[name];
  const r = await post('https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2026-10-21' }, {
    model, max_tokens: model === 'claude-haiku-5-5' ? 32000 : 64000, system: t.system,
    output_config: { format: { type: 'json_schema', schema: t.schema }, ...(effort ? { effort } : {}) },
    messages: [{ role: 'user', content: [
      pdf ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } } : { type: 'text', text: docText(text) },
      { type: 'text', text: USER_TEXT[name] }] }],
  });
  if (r.status !== 200) throw apiError('anthropic', r);
  const j = r.json;
  if (j.stop_reason === 'refusal') throw new AiError('O modelo recusou o pedido. Tente outro modelo.');
  if (j.stop_reason === 'max_tokens') throw new AiError('A resposta ficou grande demais e foi cortada. Tente um modelo maior.');
  return { text: j.content.filter(b => b.type === 'text').map(b => b.text).join(''), input: j.usage.input_tokens, output: j.usage.output_tokens };
}

async function callOpenAI({ key, model, t, pdf, text, name, post }) {
  const r = await post('https://api.openai.com/v1/responses', { authorization: 'Bearer ' + key }, {
    model, instructions: t.system, max_output_tokens: 64000,
    input: [{ role: 'user', content: [
      pdf ? { type: 'input_file', filename: 'protocolo.pdf', file_data: 'data:application/pdf;base64,' + pdf } : { type: 'input_text', text: docText(text) },
      { type: 'input_text', text: USER_TEXT[name] }] }],
    text: { format: { type: 'json_schema', name: 'protocolo', schema: t.schema, strict: true } },
  });
  if (r.status !== 200) throw apiError('openai', r);
  const j = r.json;
  if (j.status === 'incomplete') throw new AiError('A resposta ficou incompleta (' + ((j.incomplete_details && j.incomplete_details.reason) || 'motivo não informado') + '). Tente um modelo maior.');
  const parts = (j.output || []).filter(o => o.type === 'message').flatMap(o => o.content || []);
  if (parts.some(p => p.type === 'refusal')) throw new AiError('O modelo recusou o pedido. Tente outro modelo.');
  return { text: parts.filter(p => p.type === 'output_text').map(p => p.text).join(''), input: j.usage.input_tokens, output: j.usage.output_tokens };
}

async function callGoogle({ key, model, t, pdf, text, name, post }) {
  const r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, {
    systemInstruction: { parts: [{ text: t.system }] },
    contents: [{ role: 'user', parts: [pdf ? { inlineData: { mimeType: 'application/pdf', data: pdf } } : { text: docText(text) }, { text: USER_TEXT[name] }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: inlineRefs(t.schema), maxOutputTokens: 64000 },
  });
  if (r.status !== 200) throw apiError('google', r);
  const j = r.json, c = j.candidates && j.candidates[0];
  if (!c) throw new AiError('O Gemini não devolveu resposta' + (j.promptFeedback && j.promptFeedback.blockReason ? ' (bloqueado: ' + j.promptFeedback.blockReason + ')' : '') + '.');
  if (c.finishReason === 'MAX_TOKENS') throw new AiError('A resposta ficou grande demais e foi cortada. Tente um modelo maior.');
  const u = j.usageMetadata || {};
  return { text: ((c.content && c.content.parts) || []).filter(p => !p.thought).map(p => p.text || '').join(''),
    input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) };
}
const CALL = { anthropic: callAnthropic, openai: callOpenAI, google: callGoogle };

/* ---------- validação da saída ---------- */
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
function cleanPlan(j) {
  const criteria = (Array.isArray(j.criteria) ? j.criteria : []).filter(c => c && (c.kind === 'I' || c.kind === 'E'))
    .map(c => ({ kind: c.kind, short: str(c.short, 60), full: str(c.full, 4000) })).filter(c => c.short || c.full).slice(0, 80);
  criteria.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'I' ? -1 : 1));
  return { title: str(j.title, 200), description: str(j.description, 4000), criteria };
}
const SECTIONS = ['rationale', 'objectives', 'eligibility', 'information_sources', 'search_strategy', 'selection_process', 'data_collection', 'data_items', 'outcomes',
  'risk_of_bias', 'effect_measures', 'synthesis', 'reporting_bias', 'certainty', 'registration', 'support', 'competing_interests', 'other'];
const BLOCK_TYPES = ['paragraph', 'list', 'table', 'code'];
function cleanBlock(b) {
  if (!b || !BLOCK_TYPES.includes(b.type)) return null;
  const arr = (a) => (Array.isArray(a) ? a : []).map(x => str(x, 20000));
  if (b.type === 'paragraph') return str(b.text, 20000) ? { type: 'paragraph', label: str(b.label, 120), text: str(b.text, 20000) } : null;
  if (b.type === 'list') { const entries = arr(b.entries).filter(Boolean); return entries.length ? { type: 'list', ordered: !!b.ordered, entries } : null; }
  if (b.type === 'table') { const rows = (Array.isArray(b.rows) ? b.rows : []).map(arr); return rows.length ? { type: 'table', caption: str(b.caption, 300), header: arr(b.header), rows } : null; }
  return str(b.text, 20000) ? { type: 'code', label: str(b.label, 120), text: String(b.text).replace(/\r\n?/g, '\n').trim().slice(0, 20000) } : null;
}
function cleanProspero(j) {
  const sections = Object.fromEntries(SECTIONS.map(k => [k, ((j.sections && j.sections[k] && j.sections[k].blocks) || []).map(cleanBlock).filter(Boolean).slice(0, 200)]));
  const authors = (Array.isArray(j.authors) ? j.authors : []).slice(0, 50).map(a => ({ name: str(a.name, 200), role: str(a.role, 200), orcid: str(a.orcid, 40), affiliation: str(a.affiliation, 400), email: str(a.email, 254) })).filter(a => a.name);
  const references = (Array.isArray(j.references) ? j.references : []).map(r => str(r, 2000)).filter(Boolean).slice(0, 300);
  const notes = (Array.isArray(j.review_notes) ? j.review_notes : []).filter(n => n && SECTIONS.includes(n.section))
    .map(n => ({ section: n.section, excerpt: str(n.excerpt, 4000), reason: str(n.reason, 1000), suggestion: str(n.suggestion, 4000) })).filter(n => n.excerpt).slice(0, 100);
  return { sections, authors, references, notes };
}

const CLEAN = { planejamento: cleanPlan, prospero: cleanProspero, formulario: cleanForm };
// Roda uma tarefa sobre um PDF (Buffer) ou um texto. Devolve { data, usage: {provider, model, input, output, usd, seconds} }.
async function run(name, { provider, model, key, pdf, text, post = postJson }) {
  if (!CATALOG[provider]) throw new AiError('Fornecedor de IA desconhecido.', 400);
  const m = modelOf(provider, model);
  if (!m) throw new AiError('Modelo desconhecido para ' + CATALOG[provider].name + '.', 400);
  if (!key) throw new AiError('Falta a chave de API de ' + CATALOG[provider].name + '.', 400);
  if (!pdf && !String(text || '').trim()) throw new AiError('Falta o protocolo.', 400);
  const t0 = Date.now();
  const out = await CALL[provider]({ key, model, t: task(name), pdf: pdf ? pdf.toString('base64') : null, text, name, post });
  let json;
  try { json = JSON.parse(out.text); } catch { throw new AiError('A IA devolveu uma resposta que não é JSON válido. Tente de novo ou use outro modelo.'); }
  const usd = +((out.input * m.price[0] + out.output * m.price[1]) / 1e6).toFixed(4);
  return { data: CLEAN[name](json),
    usage: { provider, model, input: out.input, output: out.output, usd, seconds: Math.round((Date.now() - t0) / 100) / 10 } };
}

/* ---------- tarefas em segundo plano ---------- */
// O PROSPERO leva 1 a 2 minutos; proxies reversos costumam cortar a conexão em 60 s. O navegador consulta o andamento.
const jobs = new Map();
let seq = 0;
function startJob(owner, fn) {
  const id = Date.now().toString(36) + '-' + (++seq);
  const job = { id, owner, state: 'running', started: Date.now(), result: null, error: null };
  jobs.set(id, job);
  Promise.resolve().then(fn).then(r => { job.state = 'done'; job.result = r; }, e => { job.state = 'error'; job.error = e.message || String(e); job.status = e.status || 502; if (!(e instanceof AiError)) console.error(e); });
  for (const [k, j] of jobs) if (Date.now() - j.started > 60 * 60 * 1000) jobs.delete(k);
  return id;
}
const getJob = (id, owner) => { const j = jobs.get(id); return j && j.owner === owner ? j : null; };

module.exports = { PROVIDERS, CATALOG, TASKS, SECTIONS, catalog, modelOf, defaultModel, serverKey, run, startJob, getJob, inlineRefs, cleanPlan, cleanProspero, AiError };
