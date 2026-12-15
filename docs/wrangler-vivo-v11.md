# wrangler.toml × Worker vivo v11

Data: 2026-12-15 · Worker `validadortel-pro-api`, versão viva **v11**
`927222fd-1677-49a6-aca1-06be23c96cfa`, deployment
`e613a843-72d5-41b1-abe6-ee70d78b70d5` a 100% (reconfirmado em leitura
antes deste lote). Host: `validadortel-pro-api.diffstoregja2.workers.dev`.
Rollback conhecido: v10 `6c6376c0-2e97-4063-80c1-481a39dc3e27`, só em
emergência — ela reexpõe a falha de elevação por chave falsa que a v11
corrigiu. Nenhum deploy foi feito a partir desta branch.

## Divergência encontrada (única)

O `wrangler.toml` do `main` declarava só `[observability] enabled = true`.
O vivo tem observability completa, e publicar do repo sem declarar o
resto pode desligar a redação da query string nos logs:

- `head_sampling_rate = 1` e `redact_query_string = true` (o telefone
  vai na query; sem redação ele aparece nos logs).
- `[observability.logs]`: `enabled = true`, `head_sampling_rate = 1`,
  `persist = true`, `invocation_logs = true`.
- `[observability.traces]`: `enabled = false`, `persist = true`,
  `head_sampling_rate = 1`.

Este lote declara exatamente isso. Nada foi inventado: cada valor foi
lido dos settings do script vivo v11.

## Já equivalente (preservado, sem alteração)

- `name`, `main = "worker.js"`, `compatibility_date = "2026-10-01"`
  (flags de compatibilidade vivas: nenhuma).
- `workers_dev = true` (subdomínio vivo habilitado, previews
  habilitados). Nenhuma rota/domínio declarado: a conta não tem zona
  para este Worker e o vivo só responde no `workers.dev`.
- `[vars]` com as 5 `plain_text` vivas (`SERVICE_NAME`, `ENVIRONMENT`,
  `GITHUB_REPO`, `DOCS_URL`, `API_VERSION`), valores conferidos iguais
  aos do vivo.
- Bindings vivos são só essas `plain_text`: nenhum KV/R2/D1/DO/fila/
  service e **nenhum secret** — sem secret Pro configurado, ninguém tem
  elevação (chave falsa/prefixo não autentica). Nada disso é declarado
  aqui; secret nunca vai no `wrangler.toml`.

## Ordem de merge

Arquivos disjuntos do PR #4 (`docs/sync-vivo-v11.md`), então a ordem
entre #4 e este lote não conflita. Workers Builds desta conta foi
provado desligado (404, código `12040`), mas merge continua sendo
ordem separada do coordenador/dono — este PR é draft e nada aqui
autoriza merge nem deploy.

Não publicar do repo antes da equivalência completa: além deste
`wrangler.toml`, valem os itens do PR #4 (lib viva antiga não volta;
assets do repo que não estão no vivo; divergência de licença).

## Checklist pré-merge / pré-deploy

- [ ] Reconfirmar deployment vivo ainda na v11 a 100% (se mudou,
      refazer a conferência em vez de mergear equivalência velha).
- [ ] Merge só com ordem separada; deploy é outro passo, também com
      ordem separada, a partir do `main` já mergeado.
- [ ] Depois de um eventual deploy, conferir settings: observability
      com `redact_query_string = true` e bindings só `plain_text`.
- [ ] Não criar secret Pro sem decisão do dono (hoje: sem elevação).

## Rollback deste lote

Fechar o PR e apagar a branch `fix/wrangler-vivo-v11`. Produção v11
não é tocada por este lote.
