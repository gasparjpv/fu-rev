# Changelog

Versões seguem [SemVer](https://semver.org/lang/pt-BR/). Cada versão tem uma tag `vX.Y.Z` no commit da `main`.
Fluxo de trabalho (branches, PRs, tags): ver "Versões, branches e deploys" no [README](README.md).

## [1.5.7] — 2026-12-11

- **Blocos recolhíveis** em Etapas, Configuração e Resumo/Síntese: clicar no título de um painel (ou da etapa em
  andamento) recolhe o bloco, deixando só o título; "Recolher todos" e "Abrir todos" no topo. O estado fica guardado no
  navegador, por tela e bloco. Funciona pelo teclado (o título é um botão com `aria-expanded`).

## [1.5.6] — 2026-12-10

- **Papel de quem desempata:** no texto completo (sem fila de desempate), o "Ver como" do administrador, o manual
  ("você" na tabela de papéis), o nome no topo e a lista de revisões mostravam "Revisor" para quem desempata. Agora
  mostram "Revisor de desempate" em todas as etapas. O manual marcava o papel de quem estava logado, e não o da pessoa
  escolhida em "Ver como". A API passa a mandar `tbRole` (o papel), separado de `tiebreaker` (trabalha na fila).

## [1.5.5] — 2026-12-10

- Etapas: espaço entre a lista de etapas e o painel do fluxograma PRISMA, igual ao espaço entre as etapas.

## [1.5.4] — 2026-12-10

- **Backup semanal da produção** (`scripts/backup-semanal.sh`, pelo cron do servidor, domingo 03:30): uma pasta por
  semana com o banco comprimido e conferido, as decisões em CSV, os PDFs (hard links do que não mudou) e a origem.
  Ficam as 52 mais novas. `scripts/backup-restaurar.sh` lista os backups e restaura um deles, fazendo antes um backup
  do estado atual para poder desfazer. Ver "Backup semanal" no README. Não muda nada no sistema.

## [1.5.3] — 2026-12-10

- **Fluxograma PRISMA 2020** (Etapas, para o administrador): o diagrama oficial com os números da triagem. As caixas das
  etapas ainda não publicadas ficam tracejadas.
  - Baixar em SVG ou PNG, ou copiar o código TikZ.
  - **Números de antes da importação:** total da busca, números por base (pré-preenchidos com a base de cada registro
    importado), registros de estudos, duplicados removidos antes da importação (por exemplo, no Rayyan), marcados por
    automação e removidos por outros motivos. O painel confere se identificados − removidos = registros triados. As
    alterações ficam no log (`prisma_numeros`).
  - Incluídos: estudos (códigos ART distintos: preprint e versão publicada contam uma vez) e relatórios.
- **Kit LaTeX:** `gerado/prisma.tex` com a figura em TikZ, já colocada nos Resultados dos seis modelos (em duas colunas
  no IEEE). O preâmbulo carrega o `tikz` e ganha as macros `\prismaRelatoriosIncluidos`, `\prismaRegistros`,
  `\prismaAutomacao` e `\prismaOutrosRemovidos`. `\prismaIncluidos` passa a contar estudos.
- Manual: o fluxograma na Síntese e em Arquivos.
- `scripts/prod-compare.mjs` compara as situações pelo id do artigo, e não pelo ART (dois relatórios do mesmo estudo
  dividem o ART e se confundiam na comparação).

## [1.5.2] — 2026-12-10

- **Manual:** "Preparar a revisão" detalha a tela Nova revisão campo a campo e o que fazer depois de criar. Duas seções
  novas: "Qual protocolo usar" (planejamento do Parsifal, protocolo completo PRISMA-P, registro no PROSPERO e checklists
  PRISMA: o que cada um é, onde entra e o que preenche) e "Ler e atualizar o protocolo" (o que sai da leitura, pontos
  para os autores, o que muda ao ler outro PDF depois de uma emenda e o que nunca é alterado).
- O manual ganha tabelas (que empilham as colunas no celular) e subtítulos dentro das seções.
- **Pontos para os autores** (Protocolo e IA): cada ponto mostra "Como está no texto" e "Como fica se aplicar", e a
  explicação diz que o que depende dos resultados pode ficar pendente até a escrita do artigo.

## [1.5.1] — 2026-12-10

- **Correção do deploy da 1.5.0:** a imagem Docker não levava `extraction.js` (o Dockerfile listava os módulos um a um)
  e o container não iniciava. O Dockerfile passa a copiar todos os `.js` da raiz, e um teste novo
  (`tests/docker.test.mjs`) confere que todo módulo que `server.js` carrega está na imagem e que os scripts e estilos
  de `index.html` existem em `public/`.

## [1.5.0] — 2026-12-10

- **Formulário de extração a partir do protocolo** (Configuração → Formulário de extração). Ao ler o protocolo PROSPERO
  pela primeira vez, a IA também monta o formulário, a partir do texto já lido (itens de dados, desfechos, medidas de
  efeito, checklists de qualidade). Também dá para gerar de novo ou começar em branco.
  - Cada campo tem seção, tipo (texto, número com unidade, proporção n/N, escolha única ou múltipla com as opções do
    protocolo), nível (por estudo ou por modelo/configuração), obrigatório, orientação e o trecho do protocolo de
    onde veio. O admin edita, reordena, acrescenta e remove; os ids dos campos ficam estáveis.
  - A IA aponta o que o protocolo deixa em aberto (pontos para os autores).
  - **QUADAS-2 fixo** no sistema, com o texto original das perguntas de sinalização (sim, não, incerto ou não se aplica),
    risco de viés e aplicabilidade por domínio (baixo, alto, incerto) e uma coluna de risco de viés geral, para o gráfico
    de risco de viés e o GRADE (o QUADAS-2 não define o geral: vale a regra que os autores adotarem); liga e desliga.
  - Exportações: dicionário de dados (CSV) e planilha de extração (CSV), uma linha por artigo do texto completo ou da
    síntese, com o mesmo ART e a mesma chave BibTeX do sistema e colunas n e N separadas nas proporções.
  - Log: `ia_formulario` (modelo, campos, custo, tempo), `formulario_extracao` (campos novos e removidos), `formulario_removido`.
- Os adaptadores de IA aceitam texto além de PDF.
- **Manual de instruções** (aba Manual, também fora de uma revisão): o caminho da revisão, os papéis e, para cada
  etapa, quem faz o quê, o que cada tela oferece e o que libera a próxima etapa. Dentro de uma revisão, o manual diz o
  seu papel e a etapa atual, leva direto a ela e marca a sua linha na tabela de papéis. Em português e inglês.
- **Nova revisão:** copiar critérios ou chaves de outra revisão abre uma lista em que os títulos longos quebram linha,
  no lugar da caixa de seleção que passava da largura da tela.

## [1.4.1] — 2026-12-10

Etapa 2 alinhada ao protocolo PROSPERO ("records with discordant decisions will be referred to a third reviewer, whose
decision is final. Reasons for full-text exclusion will be recorded").

- **Texto completo com desempate às cegas:** o revisor de desempate lê e decide todos os artigos, sem a fila de
  divergências e sem ver as decisões dos outros. A decisão dele vale onde os revisores divergem ou ficam ambos no talvez.
  Sai o estado "Divergente (decidir em colegiado)" da v1.4.0.
- Publicar e iniciar a síntese exigem que todos, inclusive o revisor de desempate, tenham lido e decidido todos os artigos.
- **Motivo obrigatório ao excluir** no texto completo (também no leitor de PDF); sem ele, a decisão não conta.
- **Motivos das exclusões (PRISMA):** depois de publicar, cada artigo excluído no texto completo recebe um motivo,
  automático (de quem decidiu) ou escolhido pelo admin em Etapas; sem motivo para todos, a síntese não começa.
  Os motivos vão para o CSV de decisões, para o log e para o kit LaTeX (`\prismaMotivosTexto`).

## [1.4.0] — 2026-12-10

- **Protocolos com IA** (Anthropic, OpenAI ou Google, com o modelo escolhido junto com a chave; a tela mostra
  preço, custo e tempo de cada modelo, medidos ou estimados).
  - Na criação da revisão, o PDF do protocolo de planejamento preenche nome, descrição e critérios.
  - Em Configuração → Protocolo e IA, o PDF do protocolo PROSPERO vira a parte metodológica (itens de Métodos
    do PRISMA 2020, no passado), editável, com pontos para os autores e sugestões que podem ser aplicadas.
  - Kit LaTeX: `gerado/metodos.tex` e autores do protocolo (afiliação e ORCID) no bloco de autoria de cada modelo.
  - Log com modelo, tokens, custo e tempo de cada leitura. Novas variáveis opcionais:
    `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`.
- **Texto completo sem desempate:** na Etapa 2 todos os que fazem triagem leem e decidem, inclusive quem desempatou
  a Etapa 1. Divergência vira "Divergente (decidir em colegiado)", não impede publicar e é decidida depois, com os talvez.
  Quem triou cada etapa e com que papel fica guardado ao iniciar a seguinte (revisões que já estavam na Etapa 2 guardam
  os papéis de agora para a Etapa 1): mudar o papel depois não altera o resultado já fechado.
- **Leitor de PDF:** a decisão é só Incluir, Excluir ou Talvez, sem motivo.
- **Ficha de leitura** no leitor de PDF: nome do paper, autores e ID LaTeX preenchidos do artigo, e os campos Objetivo,
  Contribuições, Dataset, Metodologia, Resultados, Achados principais, Discussão e Limitações. Cada campo recebe texto
  escrito ou trechos marcados no PDF (a anotação escolhe o campo); cada pessoa tem a sua ficha, com a mesma visibilidade
  das anotações, e tudo vai para o log.
- `scripts/prod-snapshot.sh` e `scripts/prod-compare.mjs`: cópia só de leitura dos dados de produção e comparação
  da versão em produção com a nova sobre essa cópia (situações, CSV de decisões e dados existentes), antes de cada deploy.

## [1.3.0] — 2026-12-09

- Aba **Etapas** (admin): a publicação e as etapas saíram da Configuração e viraram um fluxo passo a passo
  (reunir os PDFs, triagem, desempate, publicar, decidir os talvez, iniciar a etapa seguinte; na síntese, ler e
  anotar e escrever no Overleaf). Cada passo aparece como Feito, Agora (em destaque, com o botão certo), Depois
  (com o que o libera) ou Incompleto (publicado com algo em aberto). Etapas encerradas ficam resumidas, com link
  para as decisões; "Desfazer o início da etapa" e "Desfazer publicação" ficam no próprio fluxo.
- Botão "Pendências" no topo da revisão, com o número do que falta do lado de quem abre, na etapa atual,
  e um link para cada item que abre a triagem já filtrada:
  revisor: artigos sem a sua decisão; revisor de desempate: artigos que aguardam o seu desempate;
  admin: artigos sem PDF (etapa 2 em diante), talvez em consenso a decidir depois de publicar,
  "pronta para publicar" e "pronta para iniciar a etapa seguinte", mais o andamento de cada revisor.
- Segue a visibilidade de sempre: o revisor comum nunca recebe a contagem de desempates;
  no "Ver como", o admin vê exatamente as pendências da outra pessoa.
- Na tela de revisões, cada cartão mostra quantas pendências a pessoa tem nela.

## [1.2.1] — 2026-12-09

- Ao iniciar a etapa seguinte, a confirmação avisa quantos artigos ainda aguardam desempate
  (por exemplo, Talvez × Excluir sem a decisão do revisor de desempate), porque eles não passam e o desempate trava.

## [1.2.0] — 2026-12-09

- Filtro "Minha decisão" com várias opções ao mesmo tempo (por exemplo, Sem decisão + Talvez); "Todas" limpa a escolha.
- Correção (PR #2): na síntese some o CSV de decisões, e as exportações de anotações (.csv, .md, .bib)
  trazem as anotações de todas as etapas dos artigos escolhidos; o CSV ganha a coluna Etapa.

## [1.1.0] — 2026-12-09

- Versão do app (por exemplo "v1.1.0") no rodapé das páginas e na tela de login.
- `/api/health` mostra `release` (versão do `package.json`) ao lado de `versao` (resumo do código).

## [1.0.0] — 2026-12-09

Primeira versão estável.

- Revisões múltiplas com papéis (admin, revisor, desempate, visualizador), contas, senhas e log de acessos e alterações.
- Importação de BibTeX com detecção de duplicados; busca de resumos pelo DOI com fila e chaves de API cifradas.
- Etapa 1, título e resumo: decisões, códigos de critério, comentários, fila de desempate e publicação.
- Etapa 2, texto completo: PDFs de acesso aberto ou enviados, leitor com anotações por motivo e "texto completo não obtido".
- Etapa 3, síntese: comentários e anotações de todas as etapas visíveis a todos e pacote LaTeX com seis modelos
  (genérico, Vancouver, Elsevier, IEEE, Springer LNCS e ACM), `referencias.bib`, números PRISMA e rascunho em azul-claro;
  abre no Overleaf ou baixa em .zip.

## Deploys

| Data | Release | `versao` (/api/health) | Observações |
|---|---|---|---|
| 2026-12-09 | 1.0.0 | eb6e3e20ea | primeira versão estável |
| (data do deploy) | 1.1.0 | 177ad3d5f8 | versão no rodapé e no login |
| (data do deploy) | 1.2.0 | adab614179 | filtro de decisão múltiplo; exportações da síntese |
| (data do deploy) | 1.2.1 | 5e93c0f6e6 | aviso de desempates pendentes ao iniciar a etapa |
| (data do deploy) | 1.3.0 | 3a0b0cf196 | aba Etapas e botão Pendências |
| 2026-12-10 | 1.4.0 | b5d237f26d | protocolos com IA, ficha de leitura, texto completo sem desempate |
| 2026-12-10 | 1.4.1 | f582585d21 | etapa 2 conforme o protocolo (desempate às cegas, motivos de exclusão) |
| 2026-12-10 | 1.5.0 | — | não iniciou: faltava `extraction.js` na imagem (corrigido na 1.5.1) |
| 2026-12-10 | 1.5.1 | fa2b5f1107 | formulário de extração, QUADAS-2 e manual (correção da imagem da 1.5.0) |
| 2026-12-10 | 1.5.2 | 04fe3556ff | manual da criação da revisão e dos protocolos |
| 2026-12-10 | 1.5.3 | 0f96154e0d | fluxograma PRISMA 2020 (SVG, PNG, TikZ e kit LaTeX) |
| — | 1.5.4 | — | só scripts de backup no servidor; a imagem não muda |
| 2026-12-10 | 1.5.5 | b8432dd6cf | espaço entre as etapas e o fluxograma PRISMA |
| 2026-12-10 | 1.5.6 | fcdbf9363b | papel de revisor de desempate em todas as etapas |
