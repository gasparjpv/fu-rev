'use strict';
/* Manual de instruções (aba Manual). Texto por idioma, em blocos que app.js desenha:
   { p }, { ul: [texto | [termo, descrição]] }, { ol: [...] }, { flow: [...] }, { keys: [[tecla, ação]] },
   { roles: { admin, reviewer, tiebreaker, viewer } } (tabela "quem faz o quê"; a linha do papel de quem lê fica destacada), { tip },
   { h } (subtítulo dentro da seção), { table: { head: [...], rows: [[...]] } } (no celular, cada linha empilha as colunas).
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
        { h: 'A tela Nova revisão, de cima para baixo' },
        { ol: [
          ['Protocolo com IA (opcional)', 'escolha o fornecedor (Anthropic, OpenAI ou Google) e o modelo. Cada cartão mostra o preço e o custo de cada leitura: "medido" quando foi testado com os PDFs do projeto, "estimado" quando não. Cole a chave de API do fornecedor, se o servidor ainda não tiver uma.'],
          ['Ler protocolo de planejamento (PDF)', 'envie o protocolo de planejamento (veja Qual protocolo usar). A IA copia do documento o nome, a descrição e os critérios de inclusão e exclusão, e escreve só o rótulo curto de cada critério. O que veio da IA fica marcado com uma faixa azul até você editar. O modelo e a chave ficam guardados na revisão e servem depois para o protocolo completo.'],
          ['Sobre a revisão', 'nome e descrição (a descrição aparece na lista de revisões). Desmarque "Também vou fazer a triagem" se você só vai administrar: as suas decisões deixam de contar no consenso.'],
          ['Critérios de elegibilidade', 'escreva, cole ou confira o que a IA trouxe. "Copiar de outra revisão…" troca os critérios abaixo pelos da revisão escolhida.'],
          ['Chaves de API para buscar resumos', 'OpenAlex, PubMed, Semantic Scholar e Crossref (este só pede um e-mail). Nenhuma é obrigatória, mas com chave as buscas falham bem menos. Dá para usar as chaves de outra revisão sua.'],
          ['Criar revisão', 'você vira administrador e vai direto para a aba Artigos.'],
        ] },
        { tip: 'Tudo o que se preenche nesta tela pode ser mudado depois, em Configuração. O protocolo de planejamento, porém, só é lido aqui: depois de criada a revisão, os critérios se editam à mão.' },
        { h: 'Depois de criar' },
        { ol: [
          ['Critérios', 'em Configuração → Critérios de elegibilidade. Cada critério tem um texto curto (vira botão na triagem) e o texto do protocolo (aparece ao passar o mouse). Os códigos (I1, E3…) não mudam ao editar; critérios já usados não podem ser removidos.'],
          ['Pessoas', 'em Configuração → Pessoas: inclua pelo nome de usuário ou crie a conta ali mesmo, com uma senha inicial que a pessoa troca no primeiro acesso. Marque quem é o revisor de desempate.'],
          ['Artigos', 'na aba Artigos, envie os arquivos .bib das bases. Referências que parecem duplicadas vêm desmarcadas. Depois, procure duplicados entre os já importados e busque pelo DOI os resumos que faltarem.'],
          ['Protocolo completo', 'em Configuração → Protocolo e IA (veja Ler e atualizar o protocolo). Pode ser feito a qualquer momento, sem mexer na triagem.'],
        ] },
      ] },
      { id: 'protocolos', title: 'Qual protocolo usar', blocks: [
        { p: 'Uma revisão costuma ter vários documentos de protocolo. O sistema lê dois deles, em momentos diferentes, e cada um preenche uma parte.' },
        { table: { head: ['Documento', 'O que é', 'Onde entra', 'O que preenche'], rows: [
          ['Protocolo de planejamento', 'O plano inicial, como a exportação do Parsifal: objetivo, PICOC, perguntas, palavras-chave, bases, critérios de seleção, checklist de qualidade e formulário de extração.', 'Nova revisão → Protocolo com IA, só na criação.', 'Nome, descrição e critérios de inclusão e exclusão. O resto do documento é ignorado.'],
          ['Protocolo completo (PRISMA-P)', 'O documento detalhado submetido ao PROSPERO, com justificativa, busca, seleção, extração, desfechos, risco de viés e síntese.', 'Configuração → Protocolo e IA, a qualquer momento.', 'Os métodos do artigo (por item do PRISMA 2020), autores, referências, pontos para os autores e, na primeira leitura, o formulário de extração.'],
          ['Registro no PROSPERO', 'O formulário preenchido no site do PROSPERO, com o número CRD. O PDF do rascunho traz a marca "PREVIEW".', 'Não é enviado ao sistema.', 'Nada. Os campos resumem o protocolo completo, e a marca "PREVIEW" se mistura ao texto. Use o registro para citar o número CRD.'],
          ['Checklists PRISMA', 'PRISMA-P (o que o protocolo deve ter), PRISMA 2020 (o que o artigo deve relatar) e PRISMA-S (como relatar a busca).', 'Não são enviados.', 'Nada: são guias. O sistema já organiza os métodos pelos itens do PRISMA 2020.'],
        ] } },
        { tip: 'Na dúvida, envie em Protocolo e IA o protocolo completo, o mais longo e detalhado: é dele que saem os métodos e o formulário de extração.' },
      ] },
      { id: 'protocolo', title: 'Ler e atualizar o protocolo', blocks: [
        { p: 'Em Configuração → Protocolo e IA. Só o administrador vê esta parte.' },
        { ol: [
          ['Modelo de IA', 'confira o modelo escolhido na criação, ou escolha um agora, e clique em Salvar escolha. A chave fica guardada cifrada no servidor.'],
          ['Ler protocolo PROSPERO (PDF)', 'envie o protocolo completo. A leitura leva de 1 a 2 minutos; na primeira vez, de 2 a 3, porque a IA também monta o formulário de extração.'],
          ['Conferir os métodos', 'a IA distribui o texto pelos itens de Métodos do PRISMA 2020 e passa os procedimentos para o passado ("will screen" vira "screened"), sem resumir nem traduzir. Seção sem trecho no protocolo fica vazia.'],
          ['Pontos para os autores', 'frases que só fazem sentido no protocolo (cronograma, "the final review will…", referências a seções numeradas). cada ponto mostra a frase como está no texto e como fica se aplicar a sugestão, que é editável. "Aplicar sugestão" troca a frase; antes, complete o que estiver entre colchetes (o número do material suplementar, datas, se houve emenda). "Dispensar" mantém a frase como está. O que depende dos resultados pode ficar pendente até a escrita do artigo: os pontos pendentes vão como lembrete no topo do metodos.tex.'],
          ['Salvar protocolo', 'grava as suas edições. Na síntese, o texto vai para o kit LaTeX como metodos.tex, com os autores, ORCID e afiliações no bloco de autoria.'],
        ] },
        { h: 'Atualizar depois de uma emenda' },
        { ul: [
          ['Ler outro PDF', 'substitui o texto guardado e as suas edições pelo novo protocolo (o sistema pede confirmação).'],
          ['O formulário de extração não muda sozinho', 'ao ler outro PDF, o formulário fica como está. Para remontá-lo a partir do novo texto, use "Gerar de novo a partir do protocolo" em Formulário de extração, o que também substitui as edições; ou ajuste os campos à mão.'],
          ['Os critérios também não', 'se a emenda mexeu na elegibilidade, edite em Configuração → Critérios de elegibilidade.'],
          ['Registre a emenda', 'no PROSPERO, com data e motivo, e cite-a nos métodos.'],
        ] },
        { tip: 'Ler, reler ou remover o protocolo nunca altera artigos, decisões, comentários, critérios, pessoas, PDFs ou etapas. Cada leitura fica no log, com o modelo, o custo e o tempo.' },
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
          ['Pacote LaTeX', 'abre direto no Overleaf ou baixa em .zip: main.tex no modelo escolhido, referencias.bib, a figura do fluxograma PRISMA 2020 (prisma.tex, já colocada nos Resultados) e um rascunho em azul-claro com os números do PRISMA, os comentários e os trechos citados. Com o protocolo lido, vai também a seção de métodos (metodos.tex).'],
          ['Fluxograma PRISMA 2020', 'em Etapas, para o administrador: o diagrama oficial com os números da triagem, que se completa a cada etapa publicada. Baixe em SVG ou PNG para colar no texto, ou copie o código TikZ. O sistema só conhece os registros importados: o total que cada busca trouxe e os duplicados removidos antes (no Rayyan, no Parsifal…) você informa em "Números de antes da importação", e o painel confere se a conta fecha com os registros triados. Na caixa dos incluídos, preprint e versão publicada com o mesmo ART contam como um estudo e dois relatórios.'],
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
          ['Fluxograma PRISMA', 'SVG, PNG e código TikZ, em Etapas.'],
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
        { h: 'The New review screen, top to bottom' },
        { ol: [
          ['Protocol with AI (optional)', 'choose the provider (Anthropic, OpenAI or Google) and the model. Each card shows the price and the cost of each reading: "measured" when it was tested with the project PDFs, "estimated" when not. Paste the provider\'s API key if the server does not have one yet.'],
          ['Read planning protocol (PDF)', 'upload the planning protocol (see Which protocol to use). The AI copies the name, the description and the inclusion and exclusion criteria from the document, and writes only the short label of each criterion. What came from the AI is marked with a blue band until you edit it. The model and key are stored in the review and are used later for the full protocol.'],
          ['About the review', 'name and description (the description appears in the list of reviews). Uncheck "I will also screen" if you will only administer: your decisions no longer count in the consensus.'],
          ['Eligibility criteria', 'write, paste or check what the AI brought. "Copy from another review…" replaces the criteria below with those of the chosen review.'],
          ['API keys for fetching abstracts', 'OpenAlex, PubMed, Semantic Scholar and Crossref (which only asks for an e-mail). None is required, but with keys the searches fail much less. You can use the keys of another review of yours.'],
          ['Create review', 'you become the administrator and go straight to the Articles tab.'],
        ] },
        { tip: 'Everything filled in on this screen can be changed later, in Settings. The planning protocol, however, is only read here: once the review exists, criteria are edited by hand.' },
        { h: 'After creating' },
        { ol: [
          ['Criteria', 'in Settings → Eligibility criteria. Each criterion has a short text (a button in screening) and the protocol text (shown on hover). Codes (I1, E3…) do not change when edited; criteria already used cannot be removed.'],
          ['People', 'in Settings → People: add by username or create the account right there, with an initial password the person changes on first sign-in. Mark who is the tiebreak reviewer.'],
          ['Articles', 'in the Articles tab, upload the .bib files from the databases. References that look like duplicates come unchecked. Then look for duplicates among those already imported and fetch missing abstracts by DOI.'],
          ['Full protocol', 'in Settings → Protocol and AI (see Read and update the protocol). It can be done at any time, without touching screening.'],
        ] },
      ] },
      { id: 'protocolos', title: 'Which protocol to use', blocks: [
        { p: 'A review usually has several protocol documents. The system reads two of them, at different moments, and each fills a different part.' },
        { table: { head: ['Document', 'What it is', 'Where it goes', 'What it fills'], rows: [
          ['Planning protocol', 'The initial plan, such as the Parsifal export: goal, PICOC, questions, keywords, databases, selection criteria, quality checklist and extraction form.', 'New review → Protocol with AI, only when creating.', 'Name, description and inclusion and exclusion criteria. The rest of the document is ignored.'],
          ['Full protocol (PRISMA-P)', 'The detailed document submitted to PROSPERO, with rationale, search, selection, extraction, outcomes, risk of bias and synthesis.', 'Settings → Protocol and AI, at any time.', 'The article\'s methods (by PRISMA 2020 item), authors, references, points for the authors and, on the first reading, the extraction form.'],
          ['PROSPERO record', 'The form filled in on the PROSPERO website, with the CRD number. The draft PDF carries the "PREVIEW" mark.', 'Not uploaded to the system.', 'Nothing. Its fields summarise the full protocol, and the "PREVIEW" mark mixes with the text. Use the record to cite the CRD number.'],
          ['PRISMA checklists', 'PRISMA-P (what the protocol should contain), PRISMA 2020 (what the article should report) and PRISMA-S (how to report the search).', 'Not uploaded.', 'Nothing: they are guides. The system already organises the methods by PRISMA 2020 item.'],
        ] } },
        { tip: 'When in doubt, upload the full protocol in Protocol and AI, the longest and most detailed one: the methods and the extraction form come from it.' },
      ] },
      { id: 'protocolo', title: 'Read and update the protocol', blocks: [
        { p: 'In Settings → Protocol and AI. Only the administrator sees this part.' },
        { ol: [
          ['AI model', 'check the model chosen at creation, or choose one now, and click Save choice. The key is stored encrypted on the server.'],
          ['Read PROSPERO protocol (PDF)', 'upload the full protocol. Reading takes 1 to 2 minutes; the first time, 2 to 3, because the AI also builds the extraction form.'],
          ['Check the methods', 'the AI distributes the text across the PRISMA 2020 Methods items and puts procedures in the past tense ("will screen" becomes "screened"), without summarising or translating. A section with no passage in the protocol stays empty.'],
          ['Points for the authors', 'sentences that only make sense in a protocol (timeline, "the final review will…", references to numbered sections). each point shows the sentence as it is in the text and how it reads if the suggestion, which is editable, is applied. "Apply suggestion" replaces the sentence; before that, fill in whatever is in square brackets (the supplementary material number, dates, whether there was an amendment). "Dismiss" keeps the sentence as it is. What depends on the results can stay pending until the article is written: pending points go as a reminder at the top of metodos.tex.'],
          ['Save protocol', 'stores your edits. In the synthesis, the text goes into the LaTeX kit as metodos.tex, with authors, ORCID and affiliations in the author block.'],
        ] },
        { h: 'Updating after an amendment' },
        { ul: [
          ['Read another PDF', 'replaces the stored text and your edits with the new protocol (the system asks for confirmation).'],
          ['The extraction form does not change by itself', 'when you read another PDF, the form stays as it is. To rebuild it from the new text, use "Generate again from the protocol" in Extraction form, which also replaces the edits; or adjust the fields by hand.'],
          ['Neither do the criteria', 'if the amendment changed eligibility, edit them in Settings → Eligibility criteria.'],
          ['Record the amendment', 'in PROSPERO, with date and reason, and cite it in the methods.'],
        ] },
        { tip: 'Reading, re-reading or removing the protocol never changes articles, decisions, comments, criteria, people, PDFs or stages. Each reading is logged with the model, cost and time.' },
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
          ['LaTeX package', 'opens straight in Overleaf or downloads as .zip: main.tex in the chosen template, referencias.bib, the PRISMA 2020 flow diagram figure (prisma.tex, already placed in the Results) and a light-blue draft with the PRISMA numbers, comments and quoted passages. With the protocol read, the methods section (metodos.tex) goes too.'],
          ['PRISMA 2020 flow diagram', 'in Stages, for the administrator: the official diagram with the screening numbers, which fills in as each stage is published. Download it as SVG or PNG to paste into your text, or copy the TikZ code. The system only knows the imported records: the total each search returned and the duplicates removed beforehand (in Rayyan, Parsifal…) you enter in "Numbers from before the import", and the panel checks that the sum matches the records screened. In the included box, a preprint and its published version with the same ART count as one study and two reports.'],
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
          ['PRISMA flow diagram', 'SVG, PNG and TikZ code, in Stages.'],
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
