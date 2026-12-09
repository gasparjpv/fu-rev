# Regras do projeto

- A `main` é estável desde a v1.0.0. **Nunca fazer commit nem push direto na `main`**: criar uma branch
  (`feat/…`, `fix/…`, `docs/…`) a partir da `main` e abrir um Pull Request.
- Versão em `package.json` (SemVer) + tag `vX.Y.Z` + entrada no `CHANGELOG.md` a cada versão que vai para produção.
  Detalhes em "Versões, branches e deploys" no README.
- Repositório público: nunca versionar `data/`, `.env`, chaves, PDFs nem resumos.
- Sem dependências npm; bibliotecas e fontes servidas localmente; CSP sem `style=""` nem scripts inline.
- Testes: `node --test tests/*.mjs`.
