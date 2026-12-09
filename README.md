# Triagem · Revisão sistemática (review-funnel)

Sistema próprio para a triagem de títulos e resumos, com login, tela de administração,
log de alterações e visual da Unicamp. Node 22 + SQLite, **sem dependências externas** (nada de `npm install`).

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

## Primeiro acesso

- Na primeira inicialização o banco recebe os **557 artigos**, as decisões, os códigos e os comentários
  vindos do Rayyan, cada um já registrado no log como "Importação (Rayyan)".
- Usuários criados: `joao` (administrador, senha = `ADMIN_PASSWORD`), `daniel` e `artur` (senhas geradas,
  mostradas nos logs do contêiner). Artur entra como **revisor de desempate**.
- Em **Administração** você redefine senhas, cria usuários, ativa/desativa e baixa CSVs.

## Como funciona

| Quem | O que vê antes de publicar | Depois de publicar |
|---|---|---|
| Revisor | só as próprias decisões, códigos, comentários e log | tudo de todos, com a situação final |
| Revisor de desempate | idem, mais a **fila de desempate** (artigos em que os demais divergiram), sem ver quem votou o quê | tudo |
| Administrador | tudo sempre; pode atuar em nome de outro usuário (fica no log com os dois nomes) | tudo |

- Decisões: Incluir, Excluir, Talvez ou Limpar (indefinido). Motivos: códigos I1–I7 e E1–E10, com o texto completo ao passar o mouse e na legenda.
- Situação final: consenso entre os revisores comuns; havendo divergência, vale a decisão de quem é de desempate.
- Publicar e despublicar pelo botão em Administração; ambos ficam no log.
- O servidor aplica as regras de visibilidade: o que não pode ser visto nem sai pela API.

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

## Testes

```bash
node --test tests/api.test.mjs    # 10 testes de API (visibilidade, log, permissões, CSV, limites)
```

## Estrutura

`server.js` API e arquivos estáticos · `db.js` banco, senhas e carga inicial · `public/` interface ·
`seed/` dados do Rayyan e critérios · `tests/` testes.
