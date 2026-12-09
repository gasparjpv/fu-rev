'use strict';
/* Idiomas da interface: pt-BR (original) e en-US.
   O texto em português é a própria chave; t() devolve a tradução em inglês quando o idioma é en-US.
   Textos com dados usam marcadores: t('Criada em {d}', { d: '08/12/2026' }).
   el() (app.js) já passa por t() todo texto e os atributos placeholder, aria-label, title e alt.
   Mensagens de erro do servidor também estão aqui, para aparecerem traduzidas. */
const LANGS = [
  ['pt-BR', 'PT', 'Português (Brasil)', '/img/flag-br.svg'],
  ['en-US', 'EN', 'English (US)', '/img/flag-us.svg'],
];
let LANG = (() => {
  let v = null;
  try { v = localStorage.getItem('triagem.idioma'); } catch { /* */ }
  if (LANGS.some(l => l[0] === v)) return v;
  return /^en\b/i.test(navigator.language || '') ? 'en-US' : 'pt-BR';
})();
document.documentElement.lang = LANG;

const EN = {
  // decisões, papéis, situações e ações do log
  'Incluir': 'Include', 'Excluir': 'Exclude', 'Excluir|apagar': 'Delete', 'Talvez': 'Maybe', 'Incluiu': 'Included', 'Excluiu': 'Excluded',
  'Administrador': 'Administrator', 'Revisor': 'Reviewer', 'Visualizador': 'Viewer',
  'Incluído (consenso)': 'Included (consensus)', 'Excluído (consenso)': 'Excluded (consensus)', 'Em dúvida (consenso)': 'Undecided (consensus)',
  'Incluído (desempate)': 'Included (tiebreak)', 'Excluído (desempate)': 'Excluded (tiebreak)', 'Talvez (desempate)': 'Maybe (tiebreak)',
  'Aguardando desempate': 'Awaiting tiebreak', 'Aguardando outro revisor': 'Awaiting another reviewer', 'Sem decisões': 'No decisions',
  'Decisão': 'Decision', 'Comentário': 'Comment', 'Comentário editado': 'Comment edited', 'Comentário removido': 'Comment removed',
  'Importação (Rayyan)': 'Import (Rayyan)', 'Importação BibTeX': 'BibTeX import', 'Marcado como duplicado': 'Marked as duplicate', 'Duplicado restaurado': 'Duplicate restored',
  'Não são duplicados': 'Not duplicates', 'Publicação': 'Publication', 'Despublicação': 'Unpublication', 'Revisão criada': 'Review created', 'Revisão alterada': 'Review changed',
  'Critérios alterados': 'Criteria changed', 'Pessoa adicionada': 'Person added', 'Papel alterado': 'Role changed', 'Pessoa removida': 'Person removed', 'Conta criada': 'Account created',
  'Revisão excluída': 'Review deleted', 'Resumos buscados pelo DOI': 'Abstracts fetched by DOI', 'Resumo de um artigo buscado pelo DOI': 'Abstract of one article fetched by DOI',
  'Admin master': 'Master admin', 'Revisor de desempate': 'Tiebreak reviewer', 'Administrador e revisor': 'Administrator and reviewer', 'revisor de desempate': 'tiebreak reviewer',

  // geral
  'menos de 1 minuto': 'less than 1 minute', 'até {x}': 'up to {x}', 'minuto': 'minute', 'minutos': 'minutes',
  'Sessão expirada.': 'Session expired.', 'Erro {s}': 'Error {s}', 'Confirmar': 'Confirm', 'Cancelar': 'Cancel', 'Salvar': 'Save', 'Remover': 'Remove', 'Ok': 'OK',
  'Idioma': 'Language', 'Usar tema claro': 'Use light theme', 'Usar tema escuro': 'Use dark theme', 'Faculdade de Tecnologia': 'School of Technology',
  'Carregando…': 'Loading…', 'Procurando…': 'Searching…', 'Buscando…': 'Searching…', 'sim': 'yes', 'não': 'no', 'Nenhuma': 'None', 'Todos': 'All', 'Todas': 'All',

  // decantador
  'Incluídos': 'Included', 'Excluídos': 'Excluded', 'Sem decisão': 'Undecided', 'Andamento da triagem': 'Screening progress', ' de {n}': ' of {n}',
  'Em andamento': 'In progress', 'Situação final dos artigos': 'Final status of the articles',

  // login e cabeçalho
  'Entrar': 'Sign in', 'Usuário': 'Username', 'Senha': 'Password', 'Sair': 'Sign out',
  'Triagem de revisões sistemáticas': 'Systematic review screening',
  'Títulos e resumos avaliados por mais de um revisor, com critérios do protocolo, desempate e registro de cada alteração.': 'Titles and abstracts assessed by more than one reviewer, with protocol criteria, tiebreaks and a record of every change.',
  'Revisões': 'Reviews', 'Contas': 'Accounts', 'Triagem': 'Screening', 'Resumo': 'Summary', 'Log': 'Log', 'Artigos': 'Articles', 'Configuração': 'Settings', 'Seções': 'Sections',
  'Ver como': 'View as', 'Minha visão': 'My view', ', inativo': ', inactive',
  'Todas as revisões': 'All reviews', 'Triagem de títulos e resumos': 'Title and abstract screening', 'Revisões sistemáticas': 'Systematic reviews',

  // avisos
  'Vendo como {nome} ({papel}).': 'Viewing as {nome} ({papel}).',
  ' É exatamente o que essa pessoa vê. Só visualização, nada pode ser alterado.': ' This is exactly what this person sees. View only; nothing can be changed.',
  ' É exatamente o que essa pessoa vê: só as próprias decisões e comentários. Só visualização, nada pode ser alterado.': ' This is exactly what this person sees: only their own decisions and comments. View only; nothing can be changed.',
  'Voltar à minha visão': 'Back to my view',
  'Atuando em nome de {nome}.': 'Acting on behalf of {nome}.', ' As alterações ficam no log com o seu nome e o dele.': ' Changes are logged under your name and theirs.',
  'Modo de visualização:': 'View mode:', ' você acompanha as decisões e os comentários de todos os revisores, sem alterar nada.': ' you follow every reviewer’s decisions and comments without changing anything.',
  'Você administra esta revisão sem fazer triagem.': 'You administer this review without screening.', ' Vê tudo; para decidir em nome de alguém, use "Atuar em nome de".': ' You see everything; to decide on someone’s behalf, use “Act on behalf of”.',
  'Resultados publicados:': 'Results published:', 'Decisões travadas: os resultados foram publicados.': 'Decisions locked: the results have been published.', 'Decisões travadas: os resultados foram publicados. Para alterar, desfaça a publicação em Configuração.': 'Decisions locked: the results have been published. To change them, undo the publication in Settings.', 'Resultados publicados: as decisões estão travadas. Para alterar, o administrador precisa desfazer a publicação.': 'Results published: decisions are locked. To change them, the administrator must undo the publication.', ' todos veem as decisões e comentários dos demais, e as decisões estão travadas.': ' everyone sees the others’ decisions and comments, and decisions are locked.',
  'Resultados não publicados:': 'Results not published:', ' os revisores veem apenas o que eles mesmos escolheram. Você enxerga tudo.': ' reviewers see only their own choices. You see everything.',
  'Resultados ainda não publicados:': 'Results not published yet:', ' você vê apenas as suas próprias decisões e comentários.': ' you see only your own decisions and comments.',

  // senha
  'Alterar senha': 'Change password', 'Senha atual': 'Current password', 'Nova senha': 'New password', 'Mínimo de 8 caracteres.': 'At least 8 characters.', 'Senha alterada.': 'Password changed.', 'Senha alterada': 'Password changed', 'Crie a sua senha': 'Create your password', 'Você entrou com uma senha gerada pelo administrador. Para continuar, crie uma senha só sua; depois, entre de novo com ela.': 'You signed in with a password generated by the administrator. To continue, create a password of your own; then sign in again with it.', 'A nova senha precisa ser diferente da atual.': 'The new password must be different from the current one.', 'Troque a senha gerada antes de continuar.': 'Change the generated password before continuing.', 'Mostrar senha': 'Show password', 'Ocultar senha': 'Hide password', 'Repita a nova senha': 'Repeat the new password', 'Informe a senha atual.': 'Enter your current password.', 'As duas senhas novas não são iguais.': 'The two new passwords do not match.', 'Sua senha foi alterada com sucesso. Entre novamente com a nova senha.': 'Your password was changed successfully. Sign in again with the new password.', 'Entre com a nova senha.': 'Sign in with the new password.',

  // início
  'Suas revisões': 'Your reviews', 'Como admin master, você vê e administra todas.': 'As master admin, you see and manage all of them.',
  'Só aparecem as revisões em que você tem um papel.': 'Only reviews where you have a role appear here.', 'Nova revisão': 'New review',
  'Você ainda não participa de nenhuma revisão': 'You are not part of any review yet',
  'Crie uma revisão nova, ou peça ao administrador de uma revisão para incluir você.': 'Create a new review, or ask a review’s administrator to add you.',
  'Criar revisão': 'Create review', 'Publicada': 'Published', 'Excluir a revisão {nome}': 'Delete the review {nome}',
  'artigo': 'article', 'artigos': 'articles', 'pessoa': 'person', 'pessoas': 'people', 'Criada em {d}': 'Created on {d}',
  'Você decidiu {a} de {b}': 'You decided {a} of {b}', 'Seu progresso': 'Your progress',
  'Nome da revisão': 'Review name', 'Excluir revisão': 'Delete review', 'Isto apaga de vez ': 'This permanently deletes ',
  ' e todas as decisões, comentários, critérios e pessoas desta revisão. Não dá para desfazer. O log de auditoria é mantido.': ' and every decision, comment, criterion and person in this review. It cannot be undone. The audit log is kept.',
  'Se quiser guardar os resultados, baixe antes o CSV de decisões em Configuração.': 'To keep the results, first download the decisions CSV in Settings.',
  'Digite o nome da revisão para confirmar: {nome}': 'Type the review name to confirm: {nome}', 'Revisão excluída.': 'Review deleted.',

  // critérios e nova revisão
  'Critérios de inclusão': 'Inclusion criteria', 'Critérios de exclusão': 'Exclusion criteria', 'Nenhum critério ainda.': 'No criteria yet.',
  'Ex.: Estudos em adultos': 'E.g.: Studies in adults', 'Texto curto': 'Short text', 'Texto completo, como está no protocolo': 'Full text, as written in the protocol',
  'Texto do protocolo': 'Protocol text', 'novo': 'new', 'Adicionar critério de inclusão': 'Add inclusion criterion', 'Adicionar critério de exclusão': 'Add exclusion criterion',
  'Ex.: Erros de VLMs em laudos de TC de AVC': 'E.g.: VLM errors in stroke CT reports', 'Pergunta de pesquisa, PICO, link para o protocolo…': 'Research question, PICO, link to the protocol…',
  'Copiar critérios de': 'Copy criteria from', 'Começar do zero': 'Start from scratch', 'Critérios copiados. Ajuste o que precisar.': 'Criteria copied. Adjust as needed.',
  'Revisão criada.': 'Review created.', 'Você fica como administrador desta revisão e pode incluir outras pessoas depois.': 'You become this review’s administrator and can add other people later.',
  'Sobre a revisão': 'About the review', 'Nome': 'Name', 'Descrição': 'Description', 'Opcional. Aparece na lista de revisões.': 'Optional. Shown in the list of reviews.',
  'Também vou fazer a triagem (minhas decisões contam no consenso)': 'I will also screen (my decisions count towards consensus)',
  'Critérios de elegibilidade': 'Eligibility criteria', 'Copiar de outra revisão': 'Copy from another review',
  'O texto curto aparece nos botões da triagem. O texto do protocolo aparece ao passar o mouse e na legenda. Dá para editar depois, em Configuração.': 'The short text appears on the screening buttons. The protocol text appears on hover and in the legend. You can edit them later in Settings.',

  // triagem
  'Critérios de inclusão e exclusão (legenda dos códigos)': 'Inclusion and exclusion criteria (code legend)', 'Código': 'Code', 'Protocolo': 'Protocol',
  'Esta revisão ainda não tem artigos': 'This review has no articles yet', 'Importe um ou mais arquivos BibTeX exportados das bases de busca.': 'Import one or more BibTeX files exported from the search databases.',
  'Importar artigos': 'Import articles', 'Quando o administrador importar as referências, elas aparecem aqui.': 'When the administrator imports the references, they will appear here.',
  'título, autor, resumo, comentário, código ART…': 'title, author, abstract, comment, ART code…', 'Buscar': 'Search', 'Código de motivo': 'Reason code',
  'Exibição': 'Display', 'Lista': 'List', 'Um por vez': 'One at a time', 'Busca': 'Search', 'Decisão de {nome}': '{nome}’s decision', 'Minha decisão': 'My decision',
  'Só fila de desempate': 'Tiebreak queue only', '{nome} (só acompanhar)': '{nome} (follow only)', '{nome} (eu)': '{nome} (me)', 'Atuar em nome de': 'Act on behalf of',
  'Mostrar decisões dos outros': 'Show others’ decisions', 'Situação final': 'Final status', 'Limpar filtros': 'Clear filters', 'Busca e filtros': 'Search and filters', 'ativos': 'active',
  'Andamento e filtros': 'Progress and filters', 'Dispensar aviso': 'Dismiss notice', 'artigo está': 'article has', 'artigos estão': 'articles have',
  ' sem resumo. Busque pelo DOI no próprio artigo, quando precisar.': ' no abstract. Fetch it by DOI on the article itself when needed.',
  'Com situação final': 'With final status', '{nome} decidiu': '{nome} decided', 'Você decidiu': 'You decided',
  '{a} de {b} artigos': '{a} of {b} articles', 'Nenhum artigo com esses filtros.': 'No articles match these filters.', 'Mostrar mais {n}': 'Show {n} more', 'Fim da lista.': 'End of the list.',
  '{a} de {b} artigos com esses filtros': '{a} of {b} articles match these filters', 'Anterior': 'Previous', 'Próximo': 'Next',
  'Atalhos: I incluir, E excluir, T talvez, setas para os lados navegam.': 'Shortcuts: I include, E exclude, T maybe, left and right arrows navigate.',
  'Atalhos: setas para os lados navegam.': 'Shortcuts: left and right arrows navigate.',
  'Resumo encontrado no {fonte}.': 'Abstract found in {fonte}.', 'Resumo encontrado.': 'Abstract found.',
  'Nenhuma base tem o resumo deste artigo (algumas não responderam; tente mais tarde). Ele pode vir de um .bib.': 'No database has this article’s abstract (some did not respond; try again later). It can come from a .bib file.',
  'Nenhuma base tem o resumo deste artigo. Ele pode vir de um .bib.': 'No database has this article’s abstract. It can come from a .bib file.',
  'Buscar resumo pelo DOI': 'Fetch abstract by DOI', 'Resumo não disponível para este artigo.': 'No abstract available for this article.',
  'Sem DOI: o resumo só pode vir de um .bib.': 'No DOI: the abstract can only come from a .bib file.', 'Não encontrado nas bases. Pode vir de um .bib.': 'Not found in the databases. It can come from a .bib file.',
  'Sem resumo.': 'No abstract.', 'Sem resumo': 'No abstract', 'Ler resumo completo': 'Read full abstract', 'Recolher resumo': 'Collapse abstract', 'desempate': 'tiebreak',
  'Abrir artigo': 'Open article', 'Buscar título': 'Search title', 'Situação: ': 'Status: ',
  'Remove a decisão (volta a indefinido)': 'Removes the decision (back to undecided)', 'Limpar': 'Clear', 'Inclusão': 'Inclusion', 'Exclusão': 'Exclusion',
  'Escolha uma decisão para marcar os motivos.': 'Choose a decision to mark the reasons.', 'Códigos de inclusão': 'Inclusion codes', 'Códigos de exclusão': 'Exclusion codes',
  'Comentário em nome de {nome}…': 'Comment on behalf of {nome}…', 'Escreva um comentário…': 'Write a comment…', 'Novo comentário': 'New comment',
  'Comentário salvo.': 'Comment saved.', 'Comentar': 'Comment', 'editado': 'edited', 'Editar': 'Edit', 'Comentário atualizado.': 'Comment updated.',
  'Remover comentário': 'Remove comment', 'Comentário removido.': 'Comment removed.', 'O comentário será apagado, mas o texto fica guardado no log.': 'The comment will be deleted, but its text stays in the log.',
  'Salvo e registrado no log.': 'Saved and logged.',

  // resumo da revisão
  'incluídos': 'included', 'excluídos': 'excluded', 'em dúvida': 'undecided', 'pendentes': 'pending',
  'Decisões por revisor': 'Decisions by reviewer', 'Ninguém faz triagem nesta revisão ainda.': 'Nobody screens in this review yet.', 'Situação': 'Status', 'Ainda não há artigos.': 'No articles yet.',

  // log
  'indefinido': 'undecided', 'códigos: {a} → {b}': 'codes: {a} → {b}', 'Carga inicial: {n} artigos ({origem})': 'Initial load: {n} articles ({origem})',
  'Resumos importados: {n} artigos ({origem})': 'Abstracts imported: {n} articles ({origem})', 'Comentário importado: {texto}': 'Imported comment: {texto}',
  'Importado: {dec}': 'Imported: {dec}', '; códigos: {c}': '; codes: {c}', '{a} importados, {b} ignorados como duplicados': '{a} imported, {b} skipped as duplicates',
  ', {n} com resumo no .bib': ', {n} with abstract in the .bib', ', {n} resumos completados': ', {n} abstracts filled in', 'Encontrado no {fonte}': 'Found in {fonte}', 'Encontrado': 'Found',
  '{a} de {b} encontrados': '{a} of {b} found', '; falhas: {e}': '; failures: {e}', '{a} é duplicado de {b}': '{a} is a duplicate of {b}', '{a} voltou para a triagem': '{a} returned to screening',
  ' (critérios {c})': ' (criteria {c})', 'Descrição alterada': 'Description changed', 'incluidos': 'added', 'editados': 'edited', 'removidos': 'removed',
  '{u} como {papel}': '{u} as {papel}', ' de desempate': ' (tiebreak)', '{a} artigos, {b} decisões': '{a} articles, {b} decisions',
  'Decisões e comentários liberados para todos os revisores': 'Decisions and comments released to all reviewers', 'Cada revisor volta a ver apenas o que escolheu': 'Each reviewer again sees only their own choices',
  'Exportação do Rayyan (RIS + log de customizações)': 'Rayyan export (RIS + customization log)', 'Planilha CSV (Artigos da Revisão 05112026)': 'CSV spreadsheet (Artigos da Revisão 05112026)',
  '{a} de {b} registros': '{a} of {b} entries', 'Sistema': 'System', 'em nome de {nome}': 'on behalf of {nome}', 'Carregar mais': 'Load more', 'Pessoa': 'Person', 'Ação': 'Action',
  'artigo, código ART, texto…': 'article, ART code, text…', 'Buscar no log': 'Search the log', 'Você vê todos os registros desta revisão.': 'You see every entry in this review.', 'Você vê todos os registros desta revisão. Só administradores têm acesso ao log.': 'You see every entry in this review. Only administrators can access the log.',
  'Registros de decisões e comentários de todos os revisores.': 'Decision and comment entries from all reviewers.', 'Aqui aparecem só as suas alterações e as importações em seu nome.': 'Only your own changes and imports on your behalf appear here.',
  'Data e hora': 'Date and time', 'Quem': 'Who', 'Artigo': 'Article', 'Detalhe': 'Detail',

  // artigos: importação, resumos, duplicados
  'Escolher arquivos .bib': 'Choose .bib files', 'Um ou vários de uma vez (Scopus, Web of Science, PubMed via Zotero, IEEE…)': 'One or several at once (Scopus, Web of Science, PubMed via Zotero, IEEE…)',
  'Analisando…': 'Analyzing…', 'Analisar arquivos': 'Analyze files', 'Importar referências': 'Import references',
  'Antes de importar, o sistema compara cada referência com as que já estão na revisão e com as dos outros arquivos enviados, pelo título, pelo início do resumo e pelo DOI. Você decide o que entra.': 'Before importing, each reference is compared with those already in the review and with those in the other uploaded files, by title, by the start of the abstract and by DOI. You decide what goes in.',
  'Duplicados na revisão': 'Duplicates in the review', 'Procurar duplicados': 'Find duplicates',
  'Procura artigos repetidos entre os que já estão na triagem. O duplicado sai da triagem, mas continua guardado e pode ser restaurado.': 'Looks for repeated articles among those already in screening. The duplicate leaves screening but is kept and can be restored.',
  'Importações anteriores': 'Previous imports', 'Importar {x}': 'Import {x}', 'referência': 'reference', 'referências': 'references', 'Nada para importar': 'Nothing to import',
  'referência traz': 'reference includes', 'referências trazem': 'references include', ' o resumo no próprio .bib': ' the abstract in the .bib itself', '; {x} sem': '; {x} without it',
  'vem': 'comes', 'vêm': 'come', ' ({n} sem DOI, que só um outro .bib completa)': ' ({n} without DOI, which only another .bib can fill in)',
  'Depois de importar, buscar pelo DOI só {o} ({tempo}, em segundo plano)': 'After importing, fetch by DOI only {o} ({tempo}, in the background)',
  'o resumo que falta': 'the missing abstract', 'os {n} resumos que faltam': 'the {n} missing abstracts', 'Importar': 'Import',
  'Já está na revisão como {ref}: ': 'Already in the review as {ref}: ', 'Repete outra referência enviada ({f}): ': 'Repeats another uploaded reference ({f}): ',
  'Se não for importada, o resumo dela completa o de {ref}, que está sem resumo.': 'If not imported, its abstract fills in {ref}, which has none.',
  '{a}, {b} com resumo do .bib': '{a}, {b} with abstract from the .bib', 'artigo importado': 'article imported', 'artigos importados': 'articles imported',
  'resumo completado': 'abstract filled in', 'resumos completados': 'abstracts filled in', '. Buscando {x} pelo DOI ({tempo}).': '. Fetching {x} by DOI ({tempo}).',
  'resumo': 'abstract', 'resumos': 'abstracts',
  'Completar 1 artigo que já está na revisão': 'Complete 1 article already in the review', 'Completar {n} artigos que já estão na revisão': 'Complete {n} articles already in the review', 'Autores completados.': 'Authors filled in.',
  'referências lidas': 'references read', 'novas': 'new', 'já na revisão': 'already in the review', 'repetidas entre arquivos': 'repeated across files', 'completam resumos': 'fill in abstracts',
  'sem título, ignoradas': 'no title, skipped', 'Possíveis duplicados': 'Possible duplicates', 'Desmarcados: não serão importados. Marque os que forem artigos diferentes.': 'Unchecked: they will not be imported. Check those that are different articles.',
  'Referências novas ({n})': 'New references ({n})', 'Buscando os resumos que faltaram na importação': 'Fetching the abstracts missing from the import', 'Buscando': 'Fetching',
  ', agora no {f}': ', now in {f}', 'resumo encontrado': 'abstract found', 'resumos encontrados': 'abstracts found', ' de {n} procurados. Começou às {h}': ' of {n} searched. Started at {h}',
  '; termina até {h}.': '; ends by {h}.', '; está quase no fim.': '; almost done.', 'Resumos': 'Abstracts',
  'Para buscar o resumo de um artigo pelo DOI (no OpenAlex, no PubMed, no Semantic Scholar e no Crossref), use o botão no próprio artigo, na triagem. Outra forma é reimportar um .bib com resumos: as referências que já estão na revisão completam o que falta.': 'To fetch an article’s abstract by DOI (from OpenAlex, PubMed, Semantic Scholar and Crossref), use the button on the article itself, in screening. You can also re-import a .bib with abstracts: references already in the review fill in what is missing.',
  'Com resumo': 'With abstract', 'Artigos com resumo': 'Articles with abstract', 'artigo sem resumo': 'article without abstract', 'artigos sem resumo': 'articles without abstract',
  'todos com DOI.': 'all with DOI.', '{n} com DOI. Os sem DOI só podem ser completados por .bib.': '{n} with DOI. Those without a DOI can only be filled in from a .bib.',
  'Todos os artigos têm resumo.': 'Every article has an abstract.', 'Última busca ({d}): {a} de {b} encontrados': 'Last search ({d}): {a} of {b} found', ' Falhas: {e}.': ' Failures: {e}.',
  'decisão': 'decision', 'decisões': 'decisions', 'comentário': 'comment', 'comentários': 'comments', 'Manter {art}': 'Keep {art}',
  'Os outros ({lista}) saem da triagem como duplicados. As decisões deles ficam guardadas e dá para restaurar depois.': 'The others ({lista}) leave screening as duplicates. Their decisions are kept and they can be restored later.',
  'Manter este': 'Keep this one', 'Duplicados removidos da triagem.': 'Duplicates removed from screening.', 'Marcados como artigos diferentes.': 'Marked as different articles.',
  'grupo': 'group', 'grupos': 'groups', ' de possíveis duplicados.': ' of possible duplicates.', 'Nenhum duplicado encontrado na última verificação.': 'No duplicates found in the last check.',
  'Nenhum duplicado encontrado.': 'No duplicates found.', 'Marcados como duplicados ({n})': 'Marked as duplicates ({n})', 'duplicado de {x}': 'duplicate of {x}',
  '{art} voltou para a triagem.': '{art} returned to screening.', 'Restaurar': 'Restore', 'Data': 'Date', 'Arquivos': 'Files', 'Lidas': 'Read', 'Importadas': 'Imported', 'Ignoradas': 'Skipped',
  'Nenhuma importação de BibTeX ainda.': 'No BibTeX imports yet.',
  'Mesmo DOI': 'Same DOI', 'Mesmo título': 'Same title', 'Mesmo título e início do resumo parecido': 'Same title and similar abstract start',
  'Título e início do resumo parecidos': 'Similar title and abstract start', 'Mesmo início de resumo': 'Same abstract start',

  // configuração e pessoas
  'Revisão atualizada.': 'Review updated.', 'Publicação dos resultados': 'Publishing results', 'Publicado': 'Published', 'Não publicado': 'Not published',
  'Todos os revisores veem decisões, códigos, comentários e a situação final de cada artigo. As decisões estão travadas: ninguém altera, nem o administrador, até desfazer a publicação.': 'All reviewers see decisions, codes, comments and each article’s final status. Decisions are locked: nobody can change them, not even the administrator, until publication is undone.',
  'Cada revisor vê somente as próprias decisões e comentários. Administradores e visualizadores veem tudo.': 'Each reviewer sees only their own decisions and comments. Administrators and viewers see everything.',
  'Desfazer publicação': 'Undo publication', 'Publicar resultados': 'Publish results', 'Os revisores voltarão a ver apenas o que escolheram. Confirmar?': 'Reviewers will again see only their own choices. Confirm?',
  'A partir de agora todos os revisores poderão ver as decisões e comentários uns dos outros, e ninguém poderá alterar as decisões, nem você, até desfazer a publicação. Confirmar?': 'From now on, all reviewers will see each other’s decisions and comments, and nobody, including you, will be able to change decisions until publication is undone. Confirm?',
  'Despublicar': 'Unpublish', 'Publicar': 'Publish', 'Publicação desfeita.': 'Publication undone.', 'Resultados publicados.': 'Results published.', 'Publicar para todos': 'Publish to everyone',
  'Pessoas': 'People', 'Os códigos (I1, E3…) não mudam ao editar o texto. Critérios já usados em alguma decisão não podem ser removidos.': 'Codes (I1, E3…) do not change when you edit the text. Criteria already used in a decision cannot be removed.',
  'Critérios salvos.': 'Criteria saved.', 'Salvar critérios': 'Save criteria', 'Exportação': 'Export', 'Baixar decisões (CSV)': 'Download decisions (CSV)', 'Baixar log da revisão (CSV)': 'Download review log (CSV)',
  'Uma linha por artigo, com a decisão e os códigos de cada revisor e a situação final.': 'One row per article, with each reviewer’s decision and codes and the final status.',
  'Papel atualizado.': 'Role updated.', 'Papel de {nome}': '{nome}’s role', 'Desempate': 'Tiebreak', 'Faz triagem': 'Screens', 'Remover {nome}': 'Remove {nome}',
  '{nome} deixa de ver esta revisão. As decisões e comentários já feitos ficam guardados no log, mas deixam de contar no consenso.': '{nome} will no longer see this review. Decisions and comments already made stay in the log but no longer count towards consensus.',
  '{nome} saiu da revisão.': '{nome} left the review.', ' (conta desativada)': ' (account disabled)', 'ex.: maria.silva': 'e.g.: maria.silva',
  'Usuário: {u}': 'Username: {u}', 'Senha inicial: {p}': 'Initial password: {p}', 'Anote agora e envie à pessoa. No primeiro acesso, ela terá de criar uma senha própria.': 'Write it down now and send it to the person. On first sign-in, they will have to create their own password.',
  'Pessoa adicionada.': 'Person added.', 'Adicionar': 'Add', 'Papel': 'Role', 'Decisões': 'Decisions', 'Comentários': 'Comments',
  'Administradores gerenciam a revisão e, se marcado, também fazem triagem. Revisores de desempate decidem só os conflitos. Visualizadores acompanham tudo sem alterar nada.': 'Administrators manage the review and, if checked, also screen. Tiebreak reviewers decide only the conflicts. Viewers follow everything without changing anything.',
  'Adicionar pessoa': 'Add person', 'A pessoa ainda não tem conta? Crie aqui': 'No account yet? Create one here', 'Nome completo': 'Full name', 'Senha inicial': 'Initial password',
  'Criar sem chaves de API?': 'Create without API keys?', 'Nenhuma chave foi informada e o servidor também não tem chaves configuradas.': 'No key was entered and the server has none configured either.',
  'Os resumos que faltarem nos arquivos .bib ainda serão buscados pelo DOI, mas com os limites públicos de cada base, que são bem menores. Em revisões grandes, parte dos resumos pode não chegar e terá de ser buscada de novo depois.': 'Abstracts missing from the .bib files will still be looked up by DOI, but under each database’s public limits, which are much lower. In large reviews, some abstracts may not arrive and will have to be fetched again later.',
  'Você pode cadastrar as chaves a qualquer momento em Configuração.': 'You can add the keys at any time under Settings.',
  'Voltar e preencher': 'Go back and fill in', 'Criar sem chaves': 'Create without keys',
  'Usar as chaves de outra revisão': 'Use the keys from another review', 'Não, vou informar agora': 'No, I’ll enter them now',
  'Copiada de {r}': 'Copied from {r}', 'O servidor já tem uma': 'The server already has one', 'Opcional': 'Optional',
  'Para usar outra, cole aqui; a digitada vale no lugar da copiada.': 'To use a different one, paste it here; it replaces the copied one.',
  'Quando um artigo chega sem resumo no .bib, o sistema procura pelo DOI em quatro bases públicas: OpenAlex, PubMed, Semantic Scholar e Crossref. Todas funcionam sem chave, mas com limites menores; com chave, as buscas falham bem menos. Nenhuma é obrigatória, e dá para mudar depois em Configuração.': 'When an article arrives without an abstract in the .bib, the system looks it up by DOI in four public databases: OpenAlex, PubMed, Semantic Scholar and Crossref. All work without a key, but with lower limits; with a key, lookups fail far less often. None is required, and you can change them later under Settings.',
  'As chaves ficam guardadas cifradas no servidor e nunca voltam para o navegador.': 'Keys are stored encrypted on the server and never sent back to the browser.',
  'Conta alterada': 'Account changed', 'Senha redefinida': 'Password reset',
  'Entrou com a senha': 'Signed in with password', 'Voltou ao sistema': 'Came back', 'Saiu': 'Signed out', 'Senha incorreta': 'Wrong password', 'Criou ou trocou a senha': 'Created or changed password',
  'Alterações': 'Changes', 'Acessos': 'Access',
  'Entradas, visitas, saídas e trocas de senha das pessoas desta revisão. Uma nova visita é registrada quando a pessoa volta depois de 30 minutos sem usar o sistema.': 'Sign-ins, visits, sign-outs and password changes of the people in this review. A new visit is recorded when someone comes back after 30 minutes away.',
  'Acessos de todas as contas': 'Access for all accounts',
  'Entradas, visitas, saídas e trocas de senha de todas as contas do sistema, inclusive tentativas com usuários que não existem.': 'Sign-ins, visits, sign-outs and password changes for every account, including attempts with usernames that don’t exist.',
  'Por pessoa': 'By person', 'Registro de acessos': 'Access record', 'Evento': 'Event', 'De': 'From', 'Até': 'To',
  'Baixar acessos (CSV)': 'Download access (CSV)', 'Último uso': 'Last used', 'Visitas (30 dias)': 'Visits (30 days)', 'Senha incorreta (30 dias)': 'Wrong password (30 days)',
  'Conta desativada': 'Account deactivated', 'Ainda não criou a própria senha': 'Hasn’t created their own password yet', 'Nunca entrou': 'Never signed in',
  'Ver só os acessos de {nome}': 'Show only {nome}’s access', 'usuário inexistente': 'unknown username', 'por {nome}': 'by {nome}', 'Navegador': 'Browser',
  'Só o admin master vê os acessos de todas as contas.': 'Only a master admin can see access for all accounts.',
  'Conta atualizada.': 'Account updated.', 'Ativa': 'Active', 'Redefinir senha de {nome}': 'Reset {nome}’s password', 'Anote e envie à pessoa; no próximo acesso, ela terá de criar uma senha própria.': 'Write it down and send it to the person; on next sign-in, they will have to create their own password.',
  'Editar nome': 'Edit name', 'Editar nome de {nome}': 'Edit {nome}’s name', 'O usuário de acesso não muda.': 'The sign-in username stays the same.',
  'Informe um nome.': 'Enter a name.', 'Nome atualizado.': 'Name updated.',
  'Redefinir': 'Reset','Senha redefinida. As sessões dessa pessoa foram encerradas.': 'Password reset. This person’s sessions were ended.', 'Redefinir senha': 'Reset password',
  'Anote agora e envie à pessoa. No próximo acesso, ela terá de criar uma senha própria.': 'Write it down now and send it to the person. On next sign-in, they will have to create their own password.', 'Criar conta': 'Create account',
  'Todas as contas do sistema. O papel de cada pessoa é definido dentro de cada revisão.': 'Every account in the system. Each person’s role is set within each review.',
  'Desativar uma conta encerra as sessões dela; o histórico permanece. Admins master veem e administram todas as revisões.': 'Disabling an account ends its sessions; its history remains. Master admins see and manage every review.',
  'Nova conta': 'New account', 'Log completo': 'Full log', 'Baixar log de todas as revisões (CSV)': 'Download the log of all reviews (CSV)', 'Inclui acessos e alterações de contas.': 'Includes sign-ins and account changes.',

  // chaves de API
  'Chaves de API alteradas': 'API keys changed', 'Gravadas': 'Saved', 'Removidas': 'Removed',
  'Buscando… (fila de 1 consulta por segundo)': 'Searching… (queue of 1 request per second)',
  'Chaves de API para buscar resumos': 'API keys for fetching abstracts',
  'Como obter a chave do OpenAlex': 'How to get an OpenAlex key', 'Como obter a chave do NCBI': 'How to get an NCBI key',
  'Pedir a chave do Semantic Scholar': 'Request a Semantic Scholar key', 'Recomendações do Crossref': 'Crossref recommendations',
  'Catálogo aberto de trabalhos acadêmicos e primeira base consultada. A chave é gratuita: crie uma conta no OpenAlex e copie a chave em Settings → API key. Com ela, o limite diário de uso fica 10 vezes maior.': 'Open catalog of scholarly works and the first database queried. The key is free: create an OpenAlex account and copy the key from Settings → API key. With it, the daily usage limit is 10 times higher.',
  'Base biomédica da Biblioteca Nacional de Medicina dos EUA. A chave é gratuita: entre na sua conta NCBI, abra Account Settings e, em API Key Management, clique em Create an API Key. Sem chave, o limite é de 3 consultas por segundo; com ela, 10.': 'Biomedical database of the US National Library of Medicine. The key is free: sign in to your NCBI account, open Account Settings and, under API Key Management, click Create an API Key. Without a key the limit is 3 requests per second; with one, 10.',
  'Base do Allen Institute for AI. A chave é pedida por um formulário na página da API e a aprovação pode levar alguns dias. Sem chave, as consultas dividem o limite com todos os usuários anônimos e às vezes são recusadas.': 'Database from the Allen Institute for AI. The key is requested through a form on the API page, and approval can take a few days. Without a key, requests share the limit with every anonymous user and are sometimes refused.',
  'Registro oficial dos DOIs e última base consultada. Não usa chave: basta um e-mail de contato, enviado junto com as consultas, que as coloca no grupo "polite", mais estável.': 'Official DOI registry and the last database queried. It uses no key: a contact e-mail sent with the requests is enough, and it puts them in the more stable “polite” pool.',
  'Novo e-mail, para trocar': 'New e-mail, to replace it', 'Nova chave, para trocar': 'New key, to replace it', 'E-mail de contato': 'Contact e-mail', 'Cole a chave aqui': 'Paste the key here',
  'Configurada: {h}': 'Set: {h}', 'Usando a do servidor': 'Using the server’s', 'Não configurada': 'Not set',
  'E-mail salvo.': 'E-mail saved.', 'Chave salva.': 'Key saved.', 'E-mail removido.': 'E-mail removed.', 'Chave removida.': 'Key removed.',
  'O e-mail deixa de ser enviado ao Crossref nas buscas desta revisão.': 'The e-mail will no longer be sent to Crossref in this review’s searches.',
  'A chave é apagada do servidor e as buscas desta revisão voltam a usar o limite sem chave.': 'The key is deleted from the server and this review’s searches go back to the keyless limit.',
  'Alterada por {nome} em {d}.': 'Changed by {nome} on {d}.', 'E-mail de contato do {nome}': '{nome} contact e-mail', 'Chave do {nome}': '{nome} key',
  'O botão "Buscar resumo pelo DOI" consulta quatro bases públicas, nesta ordem: OpenAlex, PubMed, Semantic Scholar e Crossref. Todas funcionam sem chave, mas com limites menores; com chave, as consultas são recusadas com menos frequência.': 'The “Fetch abstract by DOI” button queries four public databases, in this order: OpenAlex, PubMed, Semantic Scholar and Crossref. All of them work without a key, but with lower limits; with a key, requests are refused less often.',
  'Fila: as consultas saem uma de cada vez, no máximo uma chamada a cada {s} s, somando todas as bases e todas as revisões. Por isso a busca de um artigo pode levar alguns segundos.': 'Queue: requests go out one at a time, at most one call every {s} s, across all databases and all reviews. That is why fetching one article can take a few seconds.',
  'Segurança: cada chave fica guardada cifrada no servidor e nunca volta para o navegador; aqui aparece só o final dela. Para trocar, cole a nova e salve.': 'Security: each key is stored encrypted on the server and is never sent back to the browser; only its last characters are shown here. To replace it, paste the new one and save.',
  'Envie as chaves.': 'Send the keys.', 'Base desconhecida.': 'Unknown database.', 'Chave inválida.': 'Invalid key.',
  'Informe um e-mail válido para o Crossref.': 'Enter a valid e-mail for Crossref.',
  'Chave inválida: use só o texto da chave, sem espaços (8 a 200 caracteres).': 'Invalid key: use only the key text, with no spaces (8 to 200 characters).',

  // mensagens do servidor
  'Acesso restrito ao administrador desta revisão.': 'Restricted to this review’s administrator.', 'Acesso restrito ao admin master.': 'Restricted to the master admin.',
  'A descrição passa de 4000 caracteres.': 'The description exceeds 4000 characters.', 'Algum artigo não está mais disponível. Atualize a lista.': 'Some article is no longer available. Refresh the list.',
  'A nova senha deve ter ao menos 8 caracteres.': 'The new password must have at least 8 characters.', 'Apenas o administrador da revisão pode agir em nome de outro usuário.': 'Only the review’s administrator can act on behalf of another user.',
  'A revisão precisa de pelo menos um administrador. Promova outra pessoa antes.': 'The review needs at least one administrator. Promote someone else first.',
  'Artigo não encontrado.': 'Article not found.', 'Para mudar a sua senha, use o botão Senha no topo.': 'To change your own password, use the Password button at the top.',
  'A senha de um administrador só pode ser redefinida pelo admin master.': 'Only a master admin can reset an administrator’s password.',
  'Essa pessoa também participa de revisões que você não administra. Peça ao admin master para redefinir a senha.': 'This person also takes part in reviews you don’t administer. Ask a master admin to reset the password.',
  'Só um admin master pode mudar o nome de um admin master.': 'Only a master admin can rename a master admin.',
  'A senha deve ter ao menos 8 caracteres.': 'The password must have at least 8 characters.',
  'Cada critério precisa de um texto curto de até 60 caracteres.': 'Each criterion needs a short text of up to 60 characters.', 'Código de motivo inválido.': 'Invalid reason code.',
  'Comentário não encontrado.': 'Comment not found.', 'Comentário vazio ou longo demais.': 'Comment empty or too long.', 'Comentário vazio ou longo demais (máx. 4000 caracteres).': 'Comment empty or too long (max. 4000 characters).',
  'Decisão inválida.': 'Invalid decision.', 'Dê um nome à revisão (3 a 200 caracteres).': 'Give the review a name (3 to 200 characters).', 'Envie até 80 critérios.': 'Send up to 80 criteria.',
  'Envie de 1 a 50 arquivos .bib.': 'Send 1 to 50 .bib files.', 'Escolha pelo menos dois artigos.': 'Choose at least two articles.',
  'Essa conta está desativada. Peça ao admin master para reativá-la.': 'This account is disabled. Ask the master admin to reactivate it.',
  'Essa pessoa não faz triagem nesta revisão.': 'This person does not screen in this review.', 'Essa pessoa não participa desta revisão.': 'This person is not part of this review.',
  'Esse artigo não está marcado como duplicado.': 'This article is not marked as a duplicate.', 'Esse usuário já existe.': 'This username already exists.',
  'Este artigo foi marcado como duplicado.': 'This article was marked as a duplicate.', 'Este artigo não tem DOI. O resumo só pode vir de um .bib.': 'This article has no DOI. The abstract can only come from a .bib file.',
  'Informe o nome (até 80 caracteres).': 'Enter the name (up to 80 characters).', 'Informe o usuário.': 'Enter the username.', 'Informe usuário e senha.': 'Enter username and password.',
  'JSON inválido': 'Invalid JSON', 'Modo "Ver como": esta tela não está disponível.': '“View as” mode: this screen is not available.',
  'Modo "Ver como": só visualização, nada pode ser alterado.': '“View as” mode: view only, nothing can be changed.', 'Muitas tentativas. Aguarde 15 minutos.': 'Too many attempts. Wait 15 minutes.',
  'Nenhuma referência com título encontrada. Confira se os arquivos são BibTeX (.bib).': 'No reference with a title was found. Check that the files are BibTeX (.bib).',
  'Nome da revisão: 3 a 200 caracteres.': 'Review name: 3 to 200 characters.', 'Nome inválido.': 'Invalid name.', 'Origem não permitida.': 'Origin not allowed.',
  'O texto do protocolo de um critério passa de 4000 caracteres.': 'A criterion’s protocol text exceeds 4000 characters.', 'Papel inválido.': 'Invalid role.',
  'Para excluir, digite o nome da revisão exatamente como está.': 'To delete, type the review name exactly as it is.', 'Requisição não permitida.': 'Request not allowed.',
  'Revisão não encontrada.': 'Review not found.', 'Rota não encontrada.': 'Route not found.', 'São mais de 20.000 referências de uma vez. Divida em envios menores.': 'That is more than 20,000 references at once. Split them into smaller uploads.',
  'Sem permissão.': 'Not allowed.', 'Senha atual incorreta.': 'Incorrect current password.', 'Sessão expirada. Entre novamente.': 'Session expired. Sign in again.',
  'Só o administrador da revisão pode ver como outro membro.': 'Only the review’s administrator can view as another member.', 'Tipo de critério inválido.': 'Invalid criterion type.',
  'Usuário: 3–32 caracteres (letras, números, ponto, hífen, sublinhado).': 'Username: 3–32 characters (letters, numbers, dot, hyphen, underscore).',
  'Usuário inválido.': 'Invalid username.', 'Usuário não encontrado.': 'User not found.', 'Usuário ou senha incorretos.': 'Incorrect username or password.',
  'Visualizadores só podem consultar a triagem.': 'Viewers can only browse the screening.', 'Você não pode remover o próprio acesso de admin master.': 'You cannot remove your own master admin access.',
};

function t(s, vars) {
  if (typeof s !== 'string') return s;
  let out = LANG === 'en-US' && Object.prototype.hasOwnProperty.call(EN, s) ? EN[s] : s;
  // 'texto|contexto' separa palavras iguais com sentidos diferentes; o contexto nunca aparece.
  if (out === s) out = s.replace(/\|[^|{}]*$/, '');
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out;
}
function setLang(code) {
  LANG = code;
  try { localStorage.setItem('triagem.idioma', code); } catch { /* */ }
  document.documentElement.lang = code;
  document.title = t('Triagem de revisões sistemáticas');
}
document.title = t('Triagem de revisões sistemáticas');
