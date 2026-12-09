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
| Revisor | uma revisão | decide Incluir, Excluir ou Talvez com os códigos dos critérios; o de desempate decide só os conflitos |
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

## Primeiro acesso

- Na primeira inicialização, o admin master é criado com `ADMIN_USER`/`ADMIN_PASSWORD`. Se existir `seed/seed.json`, nasce também a revisão importada do Rayyan, com os 557 artigos, decisões, códigos e comentários, e as contas `daniel` e `artur` (senhas geradas, mostradas nos logs uma vez).
- Bancos criados por versões anteriores (uma revisão só) são migrados automaticamente na inicialização: tudo vira a revisão nº 1, e o antigo administrador vira admin master.

## Como funciona a triagem

| Quem | O que vê antes de publicar | Depois de publicar |
|---|---|---|
| Revisor | só as próprias decisões, códigos e comentários | tudo de todos, com a situação final |
| Revisor de desempate | idem, mais a **fila de desempate** (artigos em que os demais divergiram), sem ver quem votou o quê | tudo |
| Administrador e visualizador | tudo sempre | tudo |

- Situação final: consenso entre os revisores comuns; havendo divergência, vale a decisão de quem é de desempate.
- **Pendências:** o botão no topo da revisão mostra o que falta do lado de cada um na etapa atual (decisões, desempates; para o admin, PDFs, talvez a decidir, publicação e andamento dos revisores), com link para a triagem já filtrada. Segue as mesmas regras de visibilidade, inclusive no "Ver como".
- O servidor aplica as regras de visibilidade: o que não pode ser visto nem sai pela API. Quem não participa de uma revisão recebe "não encontrada".

Etapas: **1. Título e resumo** → **2. Texto completo** (PDFs, leitor com anotações, "texto completo não obtido") → **3. Síntese**.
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

## Segurança (resumo)

Senhas com scrypt; sessões em cookie `HttpOnly` + `SameSite=Strict` (+ `Secure` em HTTPS); proteção contra CSRF
(cabeçalho próprio + checagem de origem); limite de tentativas de login (8 por 15 min); CSP restritiva;
todo texto exibido é escapado. O seletor "atuar em nome de" só existe para o administrador.
Chaves de API cifradas com AES-256-GCM (chave-mestra em `SECRET_KEY` ou `data/secret.key`), visíveis só pelo final.

## Testes

```bash
node --test tests/*.mjs           # API (papéis, importação, duplicados, critérios, CSV, chaves de API, limites, PDFs, síntese), busca de resumos e exportação LaTeX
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
`abstracts.js` busca de resumos · `apikeys.js` chaves de API · `pdfs.js` PDFs do texto completo · `latex.js` pacote LaTeX/Overleaf da síntese ·
`templates/latex/` modelos de revista · `public/` interface · `seed/` dados do Rayyan e critérios · `tests/` testes.
