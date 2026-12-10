# Changelog

Versões seguem [SemVer](https://semver.org/lang/pt-BR/). Cada versão tem uma tag `vX.Y.Z` no commit da `main`.
Fluxo de trabalho (branches, PRs, tags): ver "Versões, branches e deploys" no [README](README.md).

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
| (data do deploy) | 1.3.0 | (preencher após o deploy) | aba Etapas e botão Pendências |
