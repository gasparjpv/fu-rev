'use strict';
/* Manual de instruções (aba Manual). Texto por idioma, em blocos que app.js desenha:
   { p }, { ul: [texto | [termo, descrição]] }, { ol: [...] }, { flow: [...] }, { keys: [[tecla, ação]] },
   { roles: { admin, reviewer, tiebreaker, viewer } } (tabela "quem faz o quê"; a linha do papel de quem lê fica destacada), { tip }.
   Ao mudar o comportamento do sistema, atualize aqui nos dois idiomas. */
const MANUAL = {
  'pt-BR': {
    ui: {
      title: 'Manual de instruções', toc: 'Neste manual', who: 'Quem faz o quê', you: 'você', tip: 'Dica',
      here: 'Nesta revisão você é {papel}, e a revisão está na {etapa}.', goHere: 'Ir para a sua etapa',
      roles: { master: 'Admin master', admin: 'Administrador', reviewer: 'Revisor', tiebreaker: 'Revisor de desempate', viewer: 'Visualizador' },
    },
    intro: 'Como a revisão anda, etapa por etapa, e o que cada pessoa faz em cada uma. As regras seguem o protocolo registrado no PROSPERO e o PRISMA 2020.',
    sections: [
      { id: 'caminho', title: 'O caminho de uma revisão', blocks: [
        { flow: ['Preparar a revisão', 'Etapa 1 · Título e resumo', 'Etapa 2 · Texto completo', 'Síntese', 'Extração e qualidade'] },
        { p: 'Cada etapa tem decisões próprias. Enquanto a etapa está aberta, quem faz triagem vê só o que é seu. Quando o administrador publica os resultados, as decisões travam e todos passam a ver as de todos. Ao iniciar a etapa seguinte, a anterior fica encerrada e pode ser consultada, mas não muda mais.' },
        { ul: [
          ['Pendências', 'o botão no topo da revisão mostra o que falta do seu lado na etapa atual, com um link para a lista já filtrada.'],
          ['Log', 'toda alteração (decisão, comentário, critério, pessoa, publicação) fica registrada com quem fez e quando. Só o administrador abre o log.'],
        ] },
      ] },
      { id: 'papeis', title: 'Papéis', blocks: [
        { ul: [
          ['Administrador', 'prepara a revisão (pessoas, critérios, artigos, PDFs), publica cada etapa e envia os artigos para a seguinte. Por padrão também faz triagem; dá para desmarcar. Pode atuar em nome de um revisor (fica no log com os dois nomes) e usar "Ver como" para ver exatamente o que outra pessoa vê.'],
          ['Revisor', 'decide cada artigo e comenta. Antes da publicação, vê só as próprias decisões e comentários.'],
          ['Revisor de desempate', 'é o terceiro revisor do protocolo. Na Etapa 1, decide só os artigos em que os dois revisores divergiram, sem saber quem votou o quê. Na Etapa 2, lê e decide todos os artigos às cegas.'],
          ['Visualizador', 'acompanha tudo (decisões, comentários, situação), sem alterar nada e sem contar no consenso.'],
          ['Admin master', 'administra o sistema todo: vê todas as revisões e cria, desativa e redefine contas na aba Contas.'],
        ] },
        { p: 'Qualquer pessoa pode criar uma revisão e fica como administradora dela. Cada revisão tem as próprias pessoas, critérios, artigos e log.' },
      ] },
      { id: 'preparar', title: 'Preparar a revisão', blocks: [
        { roles: {
          admin: 'Faz tudo desta seção.',
          reviewer: 'Nada a fazer ainda. Ao receber a conta, troque a senha inicial no primeiro acesso.',
          tiebreaker: 'Nada a fazer ainda. Ao receber a conta, troque a senha inicial no primeiro acesso.',
          viewer: 'Nada a fazer.',
        } },
        { ol: [
          ['Criar a revisão', 'em Nova revisão. O PDF do protocolo de planejamento (por exemplo, a exportação do Parsifal) pode preencher nome, descrição e critérios com IA; confira tudo antes de criar. Dá para copiar critérios e chaves de outra revisão.'],
          ['Critérios', 'cada critério tem um texto curto (vira botão na triagem) e o texto do protocolo (aparece ao passar o mouse). Os códigos (I1, E3…) não mudam ao editar; critérios já usados não podem ser removidos.'],
          ['Pessoas', 'em Configuração → Pessoas: inclua pelo nome de usuário ou crie a conta ali mesmo, com uma senha inicial que a pessoa troca no primeiro acesso. Marque quem é o revisor de desempate.'],
          ['Artigos', 'na aba Artigos, envie os arquivos .bib das bases. Referências que parecem duplicadas vêm desmarcadas. Depois, procure duplicados entre os já importados e busque pelo DOI os resumos que faltarem (as chaves de API ficam em Configuração).'],
          ['Protocolo e formulário', 'em Configuração → Protocolo e IA, envie o PDF completo do protocolo PROSPERO. Ele vira a seção de métodos do artigo e, na primeira leitura, monta também o formulário de extração (veja Extração e qualidade).'],
        ] },
      ] },
      { id: 'etapa1', stage: 1, title: 'Etapa 1 · Título e resumo', blocks: [
        { roles: {
          admin: 'Acompanha o andamento em Pendências e Etapas, publica os resultados quando todos terminarem, decide os talvez e inicia a Etapa 2.',
          reviewer: 'Lê título e resumo de cada artigo e decide Incluir, Excluir ou Talvez, marcando os códigos dos critérios que justificam. Comente quando quiser explicar.',
          tiebreaker: 'Abre a fila de desempate e decide os artigos em que os dois revisores divergiram, sem saber quem votou o quê.',
          viewer: 'Acompanha as decisões e os comentários de todos.',
        } },
        { p: 'A triagem pode ser feita em lista ou um artigo por vez. No modo "Um por vez", o teclado ajuda:' },
        { keys: [['I', 'Incluir'], ['E', 'Excluir'], ['T', 'Talvez'], ['→ ou J', 'Próximo artigo'], ['← ou K', 'Artigo anterior']] },
        { ul: [
          ['Situação final', 'quando os dois revisores concordam, vale o consenso. Quando divergem, vale a decisão do revisor de desempate.'],
          ['Mudar de ideia', 'a decisão pode ser trocada ou limpa até a publicação. Depois de publicada, fica travada (o administrador pode despublicar).'],
          ['Publicar', 'feito pelo administrador em Etapas. Todos passam a ver as decisões de todos.'],
          ['Ir para o texto completo', 'os incluídos passam sozinhos; os talvez e outros casos o administrador escolhe um a um, em Etapas.'],
        ] },
      ] },
      { id: 'etapa2', stage: 2, title: 'Etapa 2 · Texto completo', blocks: [
        { roles: {
          admin: 'Anexa os PDFs (ou marca "texto completo não obtido", com o motivo), acompanha a leitura, publica quando todos tiverem decidido todos os artigos, confere os motivos das exclusões e inicia a síntese.',
          reviewer: 'Lê o PDF completo de cada artigo, anota trechos, preenche a ficha de leitura e decide. Ao excluir, escolhe o motivo.',
          tiebreaker: 'Lê e decide todos os artigos, como os outros revisores, sem ver as decisões deles. A sua decisão vale onde os dois divergem ou ficam ambos no talvez.',
          viewer: 'Acompanha as decisões, as anotações e as fichas.',
        } },
        { ul: [
          ['Leitor de PDF', 'abre pelo cartão do artigo. Marque um trecho para anotar ou para ligar a um campo da ficha; a decisão fica ao lado.'],
          ['Ficha de leitura', 'nome, autores e ID LaTeX vêm do artigo. Os campos (objetivo, contribuições, dataset, metodologia, resultados, achados principais, discussão, limitações) recebem texto escrito ou trechos marcados no PDF. Cada pessoa tem a sua ficha.'],
          ['Motivo da exclusão', 'excluir exige um código de exclusão. Sem ele, a decisão não conta e o artigo aparece como pendente.'],
          ['Texto completo não obtido', 'o artigo fica na etapa, mas fora da triagem, e entra no fluxograma PRISMA como não obtido.'],
        ] },
        { p: 'Publicar exige que todos, inclusive o revisor de desempate, tenham decidido todos os artigos. Depois de publicar, cada artigo excluído recebe um motivo para o PRISMA: o automático é o primeiro código de exclusão de quem decidiu, e o administrador pode trocar em Etapas → Motivos das exclusões. Sem motivo para todos, a síntese não começa.' },
      ] },
      { id: 'sintese', stage: 3, title: 'Síntese', blocks: [
        { roles: {
          admin: 'Escolhe o modelo de revista e gera o pacote LaTeX; baixa as anotações e as referências.',
          reviewer: 'Revê os artigos incluídos e comenta; todos veem os comentários e as anotações de todos.',
          tiebreaker: 'Como os demais revisores.',
          viewer: 'Acompanha tudo.',
        } },
        { ul: [
          ['Sem decisões', 'na síntese não se decide mais nada: a tela reúne os artigos incluídos com os comentários e as anotações de todas as etapas.'],
          ['Pacote LaTeX', 'abre direto no Overleaf ou baixa em .zip: main.tex no modelo escolhido, referencias.bib e um rascunho em azul-claro com o PRISMA, os comentários e os trechos citados. Com o protocolo lido, vai também a seção de métodos (metodos.tex).'],
          ['Exportações', 'anotações em CSV e em Markdown (com as citações prontas) e as referências dos artigos anotados em .bib.'],
        ] },
      ] },
      { id: 'extracao', title: 'Extração e qualidade', blocks: [
        { roles: {
          admin: 'Revê o formulário de extração gerado do protocolo, salva e baixa a planilha. Organiza quem extrai, quem confere e quem resolve.',
          reviewer: 'Extrai os dados dos estudos incluídos na planilha, ou confere a extração de outra pessoa.',
          tiebreaker: 'Resolve as divergências da extração e do QUADAS-2.',
          viewer: 'Acompanha.',
        } },
        { ul: [
          ['Formulário', 'em Configuração → Formulário de extração. A IA monta os campos a partir do protocolo: cada um com tipo, opções, unidade, o trecho do protocolo de onde veio e se vale por estudo ou por modelo/configuração. O que o protocolo deixa em aberto aparece como ponto para os autores. Confira e salve antes de baixar.'],
          ['Planilha de extração', 'uma linha por artigo, com o mesmo ART e a mesma chave BibTeX do sistema. Proporções têm uma coluna para n e outra para N. Quando um estudo testa vários modelos, use uma linha por configuração e repita os dados do estudo.'],
          ['Dicionário de dados', 'lista cada coluna com o tipo, as respostas aceitas e a orientação para quem extrai.'],
          ['Como o protocolo pede', 'um revisor extrai e outro confere todas as entradas; as divergências vão para o terceiro revisor.'],
        ] },
        { p: 'QUADAS-2 (risco de viés e aplicabilidade). Dois revisores avaliam cada estudo de forma independente, cada um na sua cópia da planilha, e o terceiro resolve as divergências. Para cada um dos quatro domínios (seleção de pacientes, teste índice, padrão de referência, fluxo e tempo):' },
        { ol: [
          ['Descrição', 'o que o estudo fez, em texto livre.'],
          ['Perguntas de sinalização', 'yes, no, unclear ou not applicable (para perguntas que não cabem na revisão, como o limiar pré-especificado num laudo gerado por IA).'],
          ['Risco de viés', 'low, high ou unclear. As perguntas orientam, mas o julgamento é do revisor: todas em yes sugerem low; qualquer no abre a possibilidade de viés.'],
          ['Aplicabilidade', 'low, high ou unclear, nos três primeiros domínios.'],
        ] },
        { tip: 'O risco de viés geral (última coluna) não é definido pelo QUADAS-2: use a regra que os autores combinaram. A mais comum é baixo só se os quatro domínios forem baixos, alto se algum for alto e incerto nos demais.' },
      ] },
      { id: 'arquivos', title: 'Arquivos e registros', blocks: [
        { ul: [
          ['Decisões (CSV)', 'uma linha por artigo, com a decisão e os códigos de cada revisor, a situação final e, no texto completo, o motivo da exclusão para o PRISMA. Um arquivo por etapa.'],
          ['Anotações (CSV e .md) e referências (.bib)', 'em Configuração → Exportação.'],
          ['Log (CSV)', 'todas as alterações da revisão, com quem fez e quando.'],
          ['Formulário', 'dicionário de dados e planilha de extração, em Configuração → Formulário de extração.'],
        ] },
      ] },
      { id: 'duvidas', title: 'Dúvidas frequentes', blocks: [
        { ul: [
          ['Não vejo as decisões dos outros.', 'A etapa ainda não foi publicada. Até lá, cada um vê só o que é seu.'],
          ['A minha exclusão no texto completo não conta.', 'Falta o motivo: marque um código de exclusão.'],
          ['Não consigo publicar a Etapa 2.', 'Alguém, talvez o revisor de desempate, ainda não decidiu todos os artigos. Veja em Pendências.'],
          ['A síntese não começa.', 'Algum artigo excluído no texto completo está sem motivo: confira em Etapas → Motivos das exclusões.'],
          ['O artigo não tem PDF.', 'O administrador anexa o PDF ou marca "texto completo não obtido", com o motivo.'],
          ['Decidi errado.', 'Até a publicação, é só trocar ou limpar a decisão. Depois, fale com o administrador.'],
        ] },
      ] },
    ],
  },
  'en-US': {
    ui: {
      title: 'User manual', toc: 'In this manual', who: 'Who does what', you: 'you', tip: 'Tip',
      here: 'In this review you are {papel}, and the review is in {etapa}.', goHere: 'Go to your stage',
      roles: { master: 'Master admin', admin: 'Administrator', reviewer: 'Reviewer', tiebreaker: 'Tiebreak reviewer', viewer: 'Viewer' },
    },
    intro: 'How the review moves forward, stage by stage, and what each person does in each one. The rules follow the protocol registered in PROSPERO and PRISMA 2020.',
    sections: [
      { id: 'caminho', title: 'The path of a review', blocks: [
        { flow: ['Prepare the review', 'Stage 1 · Title and abstract', 'Stage 2 · Full text', 'Synthesis', 'Extraction and quality'] },
        { p: 'Each stage has its own decisions. While a stage is open, screeners see only their own work. When the administrator publishes the results, decisions are locked and everyone sees everyone\'s. When the next stage starts, the previous one is closed: it can be consulted but no longer changes.' },
        { ul: [
          ['To do', 'the button at the top of the review shows what is left on your side in the current stage, with a link to the filtered list.'],
          ['Log', 'every change (decision, comment, criterion, person, publication) is recorded with who did it and when. Only the administrator opens the log.'],
        ] },
      ] },
      { id: 'papeis', title: 'Roles', blocks: [
        { ul: [
          ['Administrator', 'prepares the review (people, criteria, articles, PDFs), publishes each stage and sends the articles to the next. Also screens by default; this can be unchecked. Can act on behalf of a reviewer (logged with both names) and use "View as" to see exactly what another person sees.'],
          ['Reviewer', 'decides each article and comments. Before publication, sees only their own decisions and comments.'],
          ['Tiebreak reviewer', 'is the protocol\'s third reviewer. In Stage 1, decides only the articles on which the two reviewers disagreed, without knowing who voted what. In Stage 2, reads and decides every article blind.'],
          ['Viewer', 'follows everything (decisions, comments, status) without changing anything and without counting in the consensus.'],
          ['Master admin', 'administers the whole system: sees every review and creates, deactivates and resets accounts in the Accounts tab.'],
        ] },
        { p: 'Anyone can create a review and becomes its administrator. Each review has its own people, criteria, articles and log.' },
      ] },
      { id: 'preparar', title: 'Prepare the review', blocks: [
        { roles: {
          admin: 'Does everything in this section.',
          reviewer: 'Nothing to do yet. When you receive your account, change the initial password on first sign-in.',
          tiebreaker: 'Nothing to do yet. When you receive your account, change the initial password on first sign-in.',
          viewer: 'Nothing to do.',
        } },
        { ol: [
          ['Create the review', 'in New review. The planning protocol PDF (for example, the Parsifal export) can fill in the name, description and criteria with AI; check everything before creating. Criteria and keys can be copied from another review.'],
          ['Criteria', 'each criterion has a short text (a button in screening) and the protocol text (shown on hover). Codes (I1, E3…) do not change when edited; criteria already used cannot be removed.'],
          ['People', 'in Settings → People: add by username or create the account right there, with an initial password the person changes on first sign-in. Mark who is the tiebreak reviewer.'],
          ['Articles', 'in the Articles tab, upload the .bib files from the databases. References that look like duplicates come unchecked. Then look for duplicates among those already imported and fetch missing abstracts by DOI (API keys are in Settings).'],
          ['Protocol and form', 'in Settings → Protocol and AI, upload the full PROSPERO protocol PDF. It becomes the article\'s methods section and, on the first reading, also builds the extraction form (see Extraction and quality).'],
        ] },
      ] },
      { id: 'etapa1', stage: 1, title: 'Stage 1 · Title and abstract', blocks: [
        { roles: {
          admin: 'Follows progress in To do and Stages, publishes the results when everyone is done, decides the maybes and starts Stage 2.',
          reviewer: 'Reads the title and abstract of each article and decides Include, Exclude or Maybe, marking the codes of the criteria that justify it. Comment when you want to explain.',
          tiebreaker: 'Opens the tiebreak queue and decides the articles on which the two reviewers disagreed, without knowing who voted what.',
          viewer: 'Follows everyone\'s decisions and comments.',
        } },
        { p: 'Screening can be done as a list or one article at a time. In "One at a time" mode, the keyboard helps:' },
        { keys: [['I', 'Include'], ['E', 'Exclude'], ['T', 'Maybe'], ['→ or J', 'Next article'], ['← or K', 'Previous article']] },
        { ul: [
          ['Final status', 'when the two reviewers agree, the consensus stands. When they disagree, the tiebreak reviewer\'s decision stands.'],
          ['Changing your mind', 'a decision can be changed or cleared until publication. Once published, it is locked (the administrator can unpublish).'],
          ['Publish', 'done by the administrator in Stages. Everyone then sees everyone\'s decisions.'],
          ['Moving to full text', 'included articles move on automatically; the administrator picks maybes and other cases one by one in Stages.'],
        ] },
      ] },
      { id: 'etapa2', stage: 2, title: 'Stage 2 · Full text', blocks: [
        { roles: {
          admin: 'Attaches the PDFs (or marks "full text not retrieved", with the reason), follows the reading, publishes when everyone has decided every article, checks the exclusion reasons and starts the synthesis.',
          reviewer: 'Reads the full PDF of each article, annotates passages, fills in the reading sheet and decides. When excluding, picks the reason.',
          tiebreaker: 'Reads and decides every article, like the other reviewers, without seeing their decisions. Your decision stands where the two disagree or both chose maybe.',
          viewer: 'Follows the decisions, annotations and sheets.',
        } },
        { ul: [
          ['PDF reader', 'opens from the article card. Select a passage to annotate it or to link it to a reading-sheet field; the decision is alongside.'],
          ['Reading sheet', 'name, authors and LaTeX ID come from the article. The fields (objective, contributions, dataset, methodology, results, main findings, discussion, limitations) take written text or passages marked in the PDF. Each person has their own sheet.'],
          ['Exclusion reason', 'excluding requires an exclusion code. Without it, the decision does not count and the article shows as pending.'],
          ['Full text not retrieved', 'the article stays in the stage but out of screening, and enters the PRISMA flow diagram as not retrieved.'],
        ] },
        { p: 'Publishing requires everyone, including the tiebreak reviewer, to have decided every article. After publishing, each excluded article gets a reason for PRISMA: the automatic one is the first exclusion code of whoever decided it, and the administrator can change it in Stages → Exclusion reasons. Without a reason for all of them, the synthesis does not start.' },
      ] },
      { id: 'sintese', stage: 3, title: 'Synthesis', blocks: [
        { roles: {
          admin: 'Chooses the journal template and builds the LaTeX package; downloads annotations and references.',
          reviewer: 'Reviews the included articles and comments; everyone sees everyone\'s comments and annotations.',
          tiebreaker: 'Same as the other reviewers.',
          viewer: 'Follows everything.',
        } },
        { ul: [
          ['No decisions', 'nothing is decided in the synthesis: the screen gathers the included articles with the comments and annotations of every stage.'],
          ['LaTeX package', 'opens straight in Overleaf or downloads as .zip: main.tex in the chosen template, referencias.bib and a light-blue draft with PRISMA, comments and quoted passages. With the protocol read, the methods section (metodos.tex) goes too.'],
          ['Exports', 'annotations as CSV and Markdown (with citations ready) and the references of annotated articles as .bib.'],
        ] },
      ] },
      { id: 'extracao', title: 'Extraction and quality', blocks: [
        { roles: {
          admin: 'Reviews the extraction form generated from the protocol, saves it and downloads the spreadsheet. Organises who extracts, who checks and who resolves.',
          reviewer: 'Extracts data from the included studies in the spreadsheet, or checks someone else\'s extraction.',
          tiebreaker: 'Resolves disagreements in extraction and QUADAS-2.',
          viewer: 'Follows along.',
        } },
        { ul: [
          ['Form', 'in Settings → Extraction form. The AI builds the fields from the protocol: each with type, options, unit, the protocol excerpt it came from, and whether it applies per study or per model/configuration. What the protocol leaves open appears as points for the authors. Check and save before downloading.'],
          ['Extraction spreadsheet', 'one row per article, with the same ART and BibTeX key as the system. Proportions have one column for n and another for N. When a study tests several models, use one row per configuration and repeat the study data.'],
          ['Data dictionary', 'lists each column with its type, accepted answers and guidance for the extractor.'],
          ['As the protocol requires', 'one reviewer extracts and another checks every entry; disagreements go to the third reviewer.'],
        ] },
        { p: 'QUADAS-2 (risk of bias and applicability). Two reviewers assess each study independently, each in their own copy of the spreadsheet, and the third resolves disagreements. For each of the four domains (patient selection, index test, reference standard, flow and timing):' },
        { ol: [
          ['Description', 'what the study did, as free text.'],
          ['Signalling questions', 'yes, no, unclear or not applicable (for questions that do not fit the review, such as a pre-specified threshold for an AI-generated report).'],
          ['Risk of bias', 'low, high or unclear. The questions guide, but the judgement is the reviewer\'s: all yes suggests low; any no opens the possibility of bias.'],
          ['Applicability', 'low, high or unclear, in the first three domains.'],
        ] },
        { tip: 'The overall risk of bias (last column) is not defined by QUADAS-2: use the rule the authors agreed on. The most common is low only if all four domains are low, high if any is high, and unclear otherwise.' },
      ] },
      { id: 'arquivos', title: 'Files and records', blocks: [
        { ul: [
          ['Decisions (CSV)', 'one row per article, with each reviewer\'s decision and codes, the final status and, in full text, the PRISMA exclusion reason. One file per stage.'],
          ['Annotations (CSV and .md) and references (.bib)', 'in Settings → Export.'],
          ['Log (CSV)', 'every change in the review, with who made it and when.'],
          ['Form', 'data dictionary and extraction spreadsheet, in Settings → Extraction form.'],
        ] },
      ] },
      { id: 'duvidas', title: 'Frequently asked questions', blocks: [
        { ul: [
          ['I can\'t see the others\' decisions.', 'The stage has not been published yet. Until then, everyone sees only their own.'],
          ['My full-text exclusion does not count.', 'The reason is missing: mark an exclusion code.'],
          ['I can\'t publish Stage 2.', 'Someone, perhaps the tiebreak reviewer, has not decided every article yet. Check To do.'],
          ['The synthesis does not start.', 'An article excluded at full text has no reason: check Stages → Exclusion reasons.'],
          ['The article has no PDF.', 'The administrator attaches the PDF or marks "full text not retrieved", with the reason.'],
          ['I decided wrong.', 'Until publication, just change or clear the decision. After that, talk to the administrator.'],
        ] },
      ] },
    ],
  },
};
