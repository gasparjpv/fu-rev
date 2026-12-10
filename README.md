# Triagem · Revisão sistemática (review-funnel)

Sistema próprio para a triagem de títulos e resumos, com login, tela de administração,
log de alterações e identidade visual da Faculdade de Tecnologia (FT/Unicamp): logo oficial, fontes Literata e Atkinson Hyperlegible Next e cores da marca, tudo servido localmente. Node 22 + SQLite, **sem dependências externas** (nada de `npm install`).

## Subir

```bash
cp .env.example .env      # edite ADMIN_PASSWORD
docker compose up -d --build
docker compose logs triagem   # mostra as senhas iniciais de Daniel e Artur (aparecem UMA vez)
```

O serviço escuta só em `127.0.0.1:3000`. Para expor ao exterior, aponte um túnel ou proxy reverso
com HTTPS para essa porta (por exemplo Cloudflare Tunnel: `cloudflared tunnel --url http://localhost:3000`,
ou um hostname público apontando para `http://localhost:3000`). Mantenha `COOKIE_SECURE=true` e `TRUST_PROXY=true`.
Para testar em `http://localhost` no Safari, use `COOKIE_SECURE=false`.

Se o `cloudflared` roda em um container, ligue o sistema à rede dele com `docker-compose.tunnel.yml`
(rede `portainer_default` por padrão; mude com `TUNNEL_NETWORK`) e use `http://triagem:3000` como Service no Cloudflare:

```bash
docker compose -f docker-compose.yml -f docker-compose.tunnel.yml up -d --build
```

No Portainer, com o stack vindo do Git: *Compose path* `docker-compose.yml` e, em *Additional paths*, `docker-compose.tunnel.yml`.

## Revisões, papéis e contas

O sistema guarda várias revisões ao mesmo tempo. Cada uma tem seus próprios artigos, critérios, membros, log e publicação.

| Papel | Onde vale | O que faz |
|---|---|---|
| Admin master | o sistema todo | vê e administra todas as revisões; cria, desativa e redefine contas (aba Contas) |
| Administrador | uma revisão | gerencia pessoas, critérios, importação, duplicados, publicação e CSVs; é o único que vê o log; por padrão também faz triagem (dá para desmarcar) e pode atuar em nome de um revisor |
| Revisor | uma revisão | decide Incluir, Excluir ou Talvez com os códigos dos critérios; o de desempate decide os conflitos (na etapa 1, só eles; no texto completo, lê e decide todos os artigos às cegas) |
| Visualizador | uma revisão | acompanha tudo (decisões, comentários, situação e resumo), sem alterar nada e sem contar no consenso |

- Ao entrar, a pessoa vê só as revisões em que tem papel. Qualquer pessoa pode criar uma revisão nova e fica como administradora dela.
- O administrador inclui pessoas pelo nome de usuário ou cria a conta ali mesmo (nome e senha inicial).
- Cada revisão precisa de pelo menos um administrador.
- Critérios têm texto curto (aparece nos botões) e texto do protocolo (aparece ao passar o mouse e na legenda). Os códigos (I1, E3…) não mudam ao editar; critérios já usados em decisões não podem ser removidos.

## Importação de BibTeX e duplicados

Na aba **Artigos** o administrador envia um ou vários arquivos `.bib`. Antes de importar, cada referência é comparada com as que já estão na revisão e com as dos outros arquivos, pelo título, pelo início do resumo (primeiros ~250 caracteres) e pelo DOI. As que parecem duplicadas vêm desmarcadas, e você decide o que entra.

A mesma aba procura duplicados entre os artigos já importados. Ao escolher qual manter, os outros saem da triagem (as decisões ficam guardadas) e podem ser restaurados.

## Resumos pelo DOI e chaves de API

Quando um artigo não tem resumo, o administrador pode buscá-lo pelo DOI no próprio artigo. A busca consulta OpenAlex, PubMed, Semantic Scholar e Crossref, nessa ordem, e para na primeira que tiver o resumo.

- **Fila:** todas as chamadas passam por uma fila única do servidor, no máximo 1 por segundo, somando todas as bases e todas as revisões, na ordem em que foram pedidas (`ABSTRACT_GAP_MS` muda o intervalo). Os limites próprios de cada base e o `Retry-After` das respostas 429 continuam valendo.
- **Chaves por revisão:** em **Configuração → Chaves de API para buscar resumos**, o administrador da revisão cadastra as chaves (OpenAlex, NCBI/PubMed, Semantic Scholar) e o e-mail de contato do Crossref. A tela explica cada uma e traz o link de onde obtê-la. Sem chave na revisão, vale a do servidor (`OPENALEX_API_KEY` etc.), se houver.
- **Armazenamento:** cada valor é cifrado com AES-256-GCM, ligado à revisão e à base, e nunca volta ao navegador: a tela mostra só o final. A chave-mestra vem de `SECRET_KEY` ou, na falta dela, de `secret.key` no diretório de dados (criado com permissão 0600). Em produção, prefira `SECRET_KEY`, para que um backup do banco não leve junto a chave que o decifra. O log registra quem alterou quais chaves, nunca os valores.

## Protocolos com IA

A IA entra só para ler protocolos; ela copia o texto do documento e não escreve conteúdo novo.

- **Escolha do modelo:** junto com a chave, o admin escolhe o fornecedor (Anthropic, OpenAI ou Google) e o modelo (econômico, intermediário ou topo de linha). A tela mostra o preço de cada modelo e o custo e o tempo de uma leitura: medidos para os modelos já testados com os PDFs de exemplo, estimados (preço oficial × tamanho típico) para os demais. Catálogo e preços ficam em `ai.js`.
- **Protocolo de planejamento (na criação da revisão):** o PDF (por exemplo, a exportação do Parsifal) preenche nome, descrição e critérios de inclusão e exclusão, que a pessoa confere antes de criar. Nada é gravado antes de "Criar revisão".
- **Protocolo PROSPERO (Configuração → Protocolo e IA):** o PDF completo vira a parte metodológica, distribuída pelos itens de Métodos do PRISMA 2020 e passada para o passado. Frases que só fazem sentido no protocolo ("will be reported in the final review", cronograma, emendas) aparecem como pontos para os autores, com uma sugestão que pode ser aplicada; o que falta fica entre colchetes. Tudo é editável. No kit LaTeX, vira `gerado/metodos.tex` (bloco azul-claro), e os autores do protocolo, com afiliação e ORCID, vão para o bloco de autoria.
- **Prompts:** `templates/prompts/protocolo-*.md` (o texto depois da linha `---` é o prompt de sistema) e os esquemas JSON ao lado, impostos pela API de cada fornecedor.
- **Chaves:** cifradas como as das bases de resumos. Sem chave na revisão, vale a do servidor (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`). O log registra modelo, tokens, custo e tempo de cada leitura.
- **Formulário de extração (Configuração → Formulário de extração):** na primeira leitura do PROSPERO, a IA também monta o formulário de extração a partir do texto já lido (itens de dados, desfechos, checklists de qualidade), sem enviar o PDF de novo. Cada campo traz o trecho do protocolo de onde veio, e o que o protocolo deixa em aberto vira ponto para os autores. O admin edita tudo (tipo, opções, unidade, nível por estudo ou por modelo/configuração, obrigatório). O QUADAS-2 é fixo no sistema, com o texto original. Saem um dicionário de dados e uma planilha de extração (CSV) com o mesmo ART e a mesma chave BibTeX do sistema.
- A leitura do PROSPERO leva de 1 a 2 minutos (de 2 a 3 com o formulário): o servidor responde na hora e a tela acompanha o andamento, para não esbarrar no limite de tempo de proxies reversos.

## Primeiro acesso

- Na primeira inicialização, o admin master é criado com `ADMIN_USER`/`ADMIN_PASSWORD`. Se existir `seed/seed.json`, nasce também a revisão importada do Rayyan, com os 557 artigos, decisões, códigos e comentários, e as contas `daniel` e `artur` (senhas geradas, mostradas nos logs uma vez).
- Bancos criados por versões anteriores (uma revisão só) são migrados automaticamente na inicialização: tudo vira a revisão nº 1, e o antigo administrador vira admin master.

## Manual de instruções

A aba **Manual** (em `#/manual` ou `#/r/<id>/manual`) explica o caminho da revisão, os papéis e cada etapa. Dentro de uma revisão, mostra o papel de quem lê e a etapa atual. O texto fica em `public/manual.js` (português e inglês): ao mudar uma regra de etapa, atualizar também o manual.

## Como funciona a triagem

| Quem | O que vê antes de publicar | Depois de publicar |
|---|---|---|
| Revisor | só as próprias decisões, códigos e comentários | tudo de todos, com a situação final |
| Revisor de desempate | idem; na etapa 1, mais a **fila de desempate** (artigos em que os demais divergiram), sem ver quem votou o quê; no texto completo, nem a fila | tudo |
| Administrador e visualizador | tudo sempre | tudo |

- Situação final: consenso entre os revisores comuns; havendo divergência, vale a decisão de quem é de desempate (protocolo:
  "records with discordant decisions will be referred to a third reviewer, whose decision is final").
  No texto completo, o revisor de desempate lê e decide **todos** os artigos sem ver as decisões dos outros; a decisão dele vale
  onde os revisores divergem ou ficam ambos no talvez. Publicar e iniciar a síntese exigem a leitura completa de todos.
  Quem triou cada etapa e com que papel fica guardado ao iniciar a seguinte: mudar o papel depois não altera o resultado de
  uma etapa encerrada.
- **Motivos no texto completo:** excluir exige um código de exclusão (sem ele a decisão não conta). Depois de publicar, cada
  artigo excluído recebe um motivo para o fluxograma PRISMA: o automático é o primeiro código de exclusão de quem decidiu o artigo,
  e o admin pode trocar (Etapas → Motivos das exclusões). Sem motivo para todos, a síntese não começa. Os motivos vão para o
  CSV de decisões e para o kit LaTeX (`\prismaMotivosTexto`).
- **Pendências:** o botão no topo da revisão mostra o que falta do lado de cada um na etapa atual (decisões, desempates; para o admin, PDFs, talvez a decidir, publicação e andamento dos revisores), com link para a triagem já filtrada. Segue as mesmas regras de visibilidade, inclusive no "Ver como".
- O servidor aplica as regras de visibilidade: o que não pode ser visto nem sai pela API. Quem não participa de uma revisão recebe "não encontrada".

Etapas: **1. Título e resumo** → **2. Texto completo** (PDFs, leitor com anotações e ficha de leitura, "texto completo não obtido") → **3. Síntese**.
No leitor de PDF, decide-se Incluir, Excluir ou Talvez; ao excluir, escolhe-se o motivo. A **ficha de leitura** traz nome, autores e ID LaTeX
do artigo e um campo para cada parte (objetivo, contribuições, dataset, metodologia, resultados, achados principais, discussão,
limitações): escreve-se no campo ou marca-se um trecho do PDF e escolhe-se o campo; cada pessoa tem a sua ficha.
Só o administrador publica uma etapa e envia os artigos para a seguinte, pela aba **Etapas**: um fluxo passo a passo que marca o que já foi feito, destaca o que falta agora (com o botão certo) e diz o que libera os passos seguintes. Na síntese não há decisões: todos veem
os comentários e anotações de todos, e o painel gera o pacote LaTeX (`main.tex` do modelo escolhido, `referencias.bib`
e uma seção "Rascunho da triagem" em azul-claro com PRISMA, comentários e trechos citados) para abrir no Overleaf ou baixar em .zip.

## Dados e backup

Tudo fica no volume `triagem-data` (arquivo `triagem.db`, SQLite).

```bash
docker volume ls | grep triagem-data       # descubra o nome completo
docker compose stop
docker run --rm -v <nome-do-volume>:/data -v "$PWD":/out busybox tar czf /out/backup-triagem.tgz -C /data .
docker compose start
```

### Backup semanal (servidor)

`scripts/backup-semanal.sh` guarda uma versão por semana, no próprio servidor, sem parar o container nem gravar no
volume (o banco é copiado com `VACUUM INTO` para o `/tmp` do container e conferido por SHA-256 e `integrity_check`).
Cada pasta `/var/backups/triagem/AAAA-MM-DD_HHMMSS/` tem:

- `triagem.db.zst`: o banco inteiro (decisões, comentários, anotações, fichas, protocolo, log…), comprimido;
- `decisoes.csv`: as escolhas de cada pessoa em cada etapa (revisão, ART, título, etapa, usuário, decisão, códigos,
  data), para comparar semanas sem restaurar nada;
- `pdfs/`: os PDFs do texto completo (os que não mudaram são hard links da semana anterior e não ocupam espaço);
- `origem.json`: versão do sistema, SHA-256 do banco e contagem de cada tabela.

`ultimo` aponta para a mais recente; ficam as 52 mais novas (`TRIAGEM_BACKUP_KEEP`). Instalação no servidor:

```bash
mkdir -p /opt/triagem-backup && cp scripts/backup-*.sh /opt/triagem-backup/   # os dois juntos
cat > /etc/cron.d/triagem-backup <<'EOF'
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * 0 root [ "$(date +\%Y\%m\%d)" -le 20270315 ] && /opt/triagem-backup/backup-semanal.sh >> /var/backups/triagem/backup.log 2>&1
EOF
```

Domingo às 03:30, até a data da condição (para continuar depois, mude a data ou tire a condição). Resultado de cada
semana em `/var/backups/triagem/backup.log` (uma linha `OK` ou `FALHOU`).

Para voltar atrás: `/opt/triagem-backup/backup-restaurar.sh` lista os backups; `backup-restaurar.sh <pasta>` confere o
backup, pede que se digite `RESTAURAR`, faz um backup do estado atual, para o container, troca banco e PDFs e sobe o
container de novo. No fim mostra o comando que desfaz a restauração. Os arquivos crus de antes ficam em
`/var/backups/triagem/.antes-de-restaurar-<data-hora>/`. Os backups ficam no mesmo disco da produção: para se proteger
de falha do disco, copie `/var/backups/triagem` para outra máquina de vez em quando.

### Cópia de produção antes de deploys e testes

Antes de cada deploy (e antes de testar uma mudança que mexe em dados), copie os dados de produção e confira
que a versão nova não altera nada do que já existe. Os dois scripts só leem a produção: o banco é copiado com
`VACUUM INTO` para o `/tmp` do container (fora do volume), conferido por SHA-256 e `integrity_check` e apagado de lá.

```bash
PROD_SSH=root@<servidor> scripts/prod-snapshot.sh   # → data/prod/<data-hora>/ (banco + PDFs + origem.json)
node scripts/prod-compare.mjs                       # produção (origin/main) × esta pasta, na cópia mais recente
```

`prod-compare.mjs` roda as duas versões, cada uma numa cópia temporária, e compara, revisão por revisão e etapa
por etapa, as situações dos artigos, o CSV de decisões e quem tem trabalho na etapa atual; depois confere linha a
linha que nenhum dado já existente sumiu ou mudou (só linhas, colunas e tabelas novas). Sai com código 1 se algo
mudar. Aceita outra cópia e outro ref: `node scripts/prod-compare.mjs data/prod/<data-hora> v1.3.0`.

Para trabalhar localmente com os dados de produção: `scripts/prod-snapshot.sh --instalar` (com o servidor local
parado) guarda o banco e os PDFs locais em `data/backup/local-antes-prod-<data-hora>/` e instala a cópia em
`data/triagem.db`. Variáveis: `PROD_SSH` (obrigatória), `PROD_CONTAINER` (padrão `triagem`), `PROD_DATA` (padrão `/data`).

## Segurança (resumo)

Senhas com scrypt; sessões em cookie `HttpOnly` + `SameSite=Strict` (+ `Secure` em HTTPS); proteção contra CSRF
(cabeçalho próprio + checagem de origem); limite de tentativas de login (8 por 15 min); CSP restritiva;
todo texto exibido é escapado. O seletor "atuar em nome de" só existe para o administrador.
Chaves de API cifradas com AES-256-GCM (chave-mestra em `SECRET_KEY` ou `data/secret.key`), visíveis só pelo final.

## Testes

```bash
node --test tests/*.mjs           # API (papéis, importação, duplicados, critérios, CSV, chaves de API, IA, limites, PDFs, síntese), IA (fornecedores simulados), busca de resumos e exportação LaTeX
```

## Versões, branches e deploys

A partir da **v1.0.0** a `main` é estável: cada commit nela corresponde a uma versão publicada.

- **Não fazer commit direto na `main`.** Todo trabalho novo nasce numa branch a partir da `main`
  (`feat/…`, `fix/…`, `docs/…`) e entra por Pull Request, depois dos testes (`node --test tests/*.mjs`).
- Ao juntar um PR que vai para produção: suba a versão em `package.json` (SemVer: `MAJOR.MINOR.PATCH`;
  correção = PATCH, função nova = MINOR, mudança que quebra dados ou fluxo = MAJOR), registre-a no
  [CHANGELOG.md](CHANGELOG.md) e crie a tag `vX.Y.Z` no commit da `main` (`git tag -a vX.Y.Z -m "…" && git push origin vX.Y.Z`).
- Deploy: Portainer → *Pull and redeploy*. Depois confira em `/api/health`:
  `release` é a versão do `package.json` e `versao` é o resumo do código que está rodando.
  Anote data, versão e `versao` na tabela de deploys do [CHANGELOG.md](CHANGELOG.md).

## Estrutura

`server.js` API e arquivos estáticos · `db.js` banco, migrações, senhas e carga inicial · `bib.js` leitura de BibTeX · `dedup.js` detecção de duplicados ·
`abstracts.js` busca de resumos · `apikeys.js` chaves de API · `ai.js` leitura de protocolos com IA · `extraction.js` formulário de extração e QUADAS-2 · `prisma.js` fluxograma PRISMA 2020 (SVG e TikZ) · `pdfs.js` PDFs do texto completo · `latex.js` pacote LaTeX/Overleaf da síntese ·
`templates/latex/` modelos de revista · `templates/prompts/` prompts e esquemas da IA · `public/` interface (`public/manual.js` texto do manual) · `seed/` dados do Rayyan e critérios · `tests/` testes ·
`scripts/` cópia de produção e comparação antes de deploys.
