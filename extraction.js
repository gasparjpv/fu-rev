'use strict';
// Formulário de extração de dados: campos tirados do protocolo (pela IA ou à mão) e o QUADAS-2, fixo no código.
// Os ids dos campos são estáveis: a extração (v1.6) vai gravar as respostas por id.

const SECTIONS = ['estudo', 'populacao', 'teste', 'referencia', 'desfechos', 'qualidade', 'outros'];
const TYPES = ['text', 'longtext', 'number', 'proportion', 'choice', 'multi'];
const SCOPES = ['study', 'config'];
const MAX_FIELDS = 200;

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
// Id a partir do rótulo: minúsculas sem acento, palavras inteiras até 32 caracteres.
function slug(s) {
  const words = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let out = '';
  for (const w of words) { const next = out ? out + '_' + w : w; if (next.length > 32) break; out = next; }
  return out || (words[0] || 'campo').slice(0, 32);
}
const ID_RE = /^[a-z][a-z0-9_]{0,39}$/;

// Normaliza um formulário (vindo da IA ou da tela). Ids válidos e únicos ficam; os outros são gerados do rótulo.
function cleanForm(j) {
  j = j && typeof j === 'object' ? j : {};
  const used = new Set();
  const fields = [];
  for (const f of (Array.isArray(j.fields) ? j.fields : []).slice(0, MAX_FIELDS)) {
    if (!f || typeof f !== 'object') continue;
    const label = str(f.label, 300);
    if (!label) continue;
    const type = TYPES.includes(f.type) ? f.type : 'text';
    const options = (type === 'choice' || type === 'multi')
      ? [...new Set((Array.isArray(f.options) ? f.options : []).map(o => str(o, 200)).filter(Boolean))].slice(0, 40) : [];
    let id = typeof f.id === 'string' && ID_RE.test(f.id) && !used.has(f.id) ? f.id : '';
    if (!id) {
      const base = /^[a-z]/.test(slug(label)) ? slug(label) : 'c_' + slug(label);
      id = base; for (let i = 2; used.has(id); i++) id = base.slice(0, 36) + '_' + i;
    }
    used.add(id);
    fields.push({
      id, section: SECTIONS.includes(f.section) ? f.section : 'outros', label, type, options,
      unit: type === 'number' ? str(f.unit, 60) : '', help: str(f.help, 1000), required: !!f.required,
      scope: SCOPES.includes(f.scope) ? f.scope : 'study', source: str(f.source, 2000),
    });
  }
  // Agrupa por seção, mantendo a ordem dentro de cada uma.
  fields.sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section));
  const notes = (Array.isArray(j.notes) ? j.notes : []).map(n => str(n, 1000)).filter(Boolean).slice(0, 50);
  return { fields, quadas2: j.quadas2 !== false, notes };
}

// QUADAS-2 (Whiting et al., Ann Intern Med 2011;155:529-536), com o texto original das perguntas.
const QUADAS2 = [
  { id: 'd1', name: 'Patient selection',
    questions: ['Was a consecutive or random sample of patients enrolled?', 'Was a case-control design avoided?', 'Did the study avoid inappropriate exclusions?'],
    bias: 'Could the selection of patients have introduced bias?',
    applicability: 'Are there concerns that the included patients do not match the review question?' },
  { id: 'd2', name: 'Index test',
    questions: ['Were the index test results interpreted without knowledge of the results of the reference standard?', 'If a threshold was used, was it pre-specified?'],
    bias: 'Could the conduct or interpretation of the index test have introduced bias?',
    applicability: 'Are there concerns that the index test, its conduct, or interpretation differ from the review question?' },
  { id: 'd3', name: 'Reference standard',
    questions: ['Is the reference standard likely to correctly classify the target condition?', 'Were the reference standard results interpreted without knowledge of the results of the index test?'],
    bias: 'Could the reference standard, its conduct, or its interpretation have introduced bias?',
    applicability: 'Are there concerns that the target condition as defined by the reference standard does not match the review question?' },
  { id: 'd4', name: 'Flow and timing',
    questions: ['Was there an appropriate interval between index test(s) and reference standard?', 'Did all patients receive a reference standard?',
      'Did patients receive the same reference standard?', 'Were all patients included in the analysis?'],
    bias: 'Could the patient flow have introduced bias?', applicability: null },
];
// "not applicable": o QUADAS-2 prevê adaptar as perguntas à revisão (ex.: limiar pré-especificado não se aplica a laudos gerados).
const Q_SIGNAL = ['yes', 'no', 'unclear', 'not applicable'], Q_JUDGE = ['low', 'high', 'unclear'];
// O QUADAS-2 não define julgamento geral; a coluna existe para o robvis e para o GRADE, com a regra que a revisão adotar.
const OVERALL = { id: 'q2_overall', label: 'Overall risk of bias',
  help: 'QUADAS-2 does not define an overall rating; apply the rule set by the review authors (commonly: low only if all four domains are low, high if any domain is high, otherwise unclear).' };

// Itens do QUADAS-2 como campos (id, rótulo, tipo, opções), na ordem do instrumento.
function quadasItems() {
  const out = [];
  for (const d of QUADAS2) {
    out.push({ id: `q2_${d.id}_desc`, domain: d.name, label: `${d.name}: description`, type: 'longtext', options: [] });
    d.questions.forEach((q, i) => out.push({ id: `q2_${d.id}_q${i + 1}`, domain: d.name, label: q, type: 'choice', options: Q_SIGNAL }));
    out.push({ id: `q2_${d.id}_rob`, domain: d.name, label: `Risk of bias: ${d.bias}`, type: 'choice', options: Q_JUDGE });
    if (d.applicability) out.push({ id: `q2_${d.id}_app`, domain: d.name, label: `Applicability: ${d.applicability}`, type: 'choice', options: Q_JUDGE });
  }
  out.push({ id: OVERALL.id, domain: 'Overall', label: OVERALL.label, type: 'choice', options: Q_JUDGE, help: OVERALL.help });
  return out;
}

const SECTION_LABEL = { estudo: 'Estudo', populacao: 'População', teste: 'Teste índice (modelo)', referencia: 'Padrão de referência', desfechos: 'Desfechos', qualidade: 'Qualidade (outros instrumentos)', outros: 'Outros' };
const TYPE_LABEL = { text: 'Texto curto', longtext: 'Texto longo', number: 'Número', proportion: 'Proporção (n/N)', choice: 'Escolha única', multi: 'Múltipla escolha' };
const SCOPE_LABEL = { study: 'Por estudo', config: 'Por modelo/configuração' };

// Dicionário de dados: uma linha por campo (e por item do QUADAS-2, se estiver ligado).
function dictionaryRows(form) {
  const rows = [['Seção', 'Id', 'Campo', 'Tipo', 'Opções', 'Unidade', 'Obrigatório', 'Nível', 'Orientação', 'Trecho do protocolo']];
  for (const f of form.fields) rows.push([SECTION_LABEL[f.section], f.id, f.label, TYPE_LABEL[f.type], f.options.join(' | '), f.unit, f.required ? 'sim' : 'não', SCOPE_LABEL[f.scope], f.help, f.source]);
  if (form.quadas2) for (const q of quadasItems()) rows.push(['QUADAS-2: ' + q.domain, q.id, q.label, TYPE_LABEL[q.type], q.options.join(' | '), '', 'sim', SCOPE_LABEL.study, q.help || '', '']);
  return rows;
}
// Cabeçalho da planilha de extração (plano B fora do sistema), com os mesmos identificadores do sistema.
// Campos "por configuração" pedem uma linha por modelo/configuração; os do estudo se repetem nessas linhas.
function templateHeader(form) {
  const perConfig = form.fields.some(f => f.scope === 'config');
  const h = ['ART', 'Chave BibTeX', 'Título', 'Extraído por', 'Conferido por'];
  if (perConfig) h.push('Configuração (modelo/versão)', 'Configuração principal (sim/não)');
  const col = (f) => f.label + (f.type === 'proportion' ? ' (n/N)' : f.unit ? ` (${f.unit})` : '') + ' [' + f.id + ']';
  for (const f of form.fields) {
    if (f.type === 'proportion') h.push(f.label + ' — n [' + f.id + '_n]', f.label + ' — N [' + f.id + '_N]');
    else h.push(col(f));
  }
  if (form.quadas2) for (const q of quadasItems()) h.push('QUADAS-2 ' + q.label + ' [' + q.id + ']');
  return h;
}

// Texto do protocolo guardado (saída da leitura do PROSPERO) com as seções que definem o que extrair: é a entrada da IA.
const FORM_SOURCES = [['objectives', 'Objectives'], ['eligibility', 'Eligibility criteria'], ['data_collection', 'Data collection process'], ['data_items', 'Data items'],
  ['outcomes', 'Outcomes'], ['risk_of_bias', 'Study risk of bias assessment'], ['effect_measures', 'Effect measures'], ['synthesis', 'Synthesis methods'], ['certainty', 'Certainty assessment']];
function protocolText(data) {
  const secs = (data && data.sections) || {};
  const block = (b) => {
    if (b.type === 'paragraph') return (b.label ? b.label + '. ' : '') + b.text;
    if (b.type === 'list') return b.entries.map((e, i) => (b.ordered ? (i + 1) + '. ' : '- ') + e).join('\n');
    if (b.type === 'table') return [b.caption, b.header.join(' | '), ...b.rows.map(r => r.join(' | '))].filter(Boolean).join('\n');
    return '';
  };
  return FORM_SOURCES.map(([k, title]) => {
    const body = (secs[k] || []).map(block).filter(Boolean).join('\n\n');
    return body ? '## ' + title + '\n\n' + body : '';
  }).filter(Boolean).join('\n\n');
}

module.exports = { SECTIONS, TYPES, SCOPES, QUADAS2, OVERALL, Q_SIGNAL, Q_JUDGE, cleanForm, quadasItems, dictionaryRows, templateHeader, protocolText };
