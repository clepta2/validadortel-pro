# Sync com o Worker vivo v11 (antiabuso)

Data: 2026-12-15 · Worker `validadortel-pro-api` (conta Cloudflare padrão do projeto),
versão viva **v11** `927222fd-1677-49a6-aca1-06be23c96cfa`, deployment
`e613a843-72d5-41b1-abe6-ee70d78b70d5` a 100%. Rollback: v10
`6c6376c0-2e97-4063-80c1-481a39dc3e27`. Host: `validadortel-pro-api.diffstoregja2.workers.dev`.
Este documento registra a conferência código vivo × `main` (`52cc517f`); nenhum deploy
foi feito a partir desta branch.

## Resultado da comparação

Módulos vivos (fonte, sem bundle): `worker.js`, `validadortel-pro.js`,
`data/countries.js`, `data/timezones.js`.

- `worker.js`: **idêntico** ao do `main` (o antiabuso do PR #1 já está mergeado e é o
  que roda na v11). Por isso esta branch não altera `worker.js` — não há hunk a reaplicar.
- `data/countries.js` e `data/timezones.js`: idênticos ao `main`.
- `validadortel-pro.js`: o vivo ainda é o anterior ao PR #3 — `validarRemoto` usa um
  host padrão embutido da antiga Ponte. O `main` já corrigiu (endpoint configurável,
  sem host padrão). **Não sincronizar a lib do vivo para o repo**; o próximo deploy a
  partir do `main` é que leva a correção para produção. Até lá, quem chama
  `validarRemoto` sem `options.endpoint` no Worker vivo cai no host antigo.

## Antiabuso confirmado no vivo

- Sem chave obrigatória: sem chave = plano gratuito (60 req/min por IP, lote até 5).
- Elevação Pro (300/min, lote até 50) só com secret exato `API_KEY`/`PRO_KEY` no env;
  prefixo de chave não autentica nada e rotacionar chave falsa não escapa do teto
  (bucket sempre por IP, custo do lote por item).
- Bindings vivos: só `plain_text` (`API_VERSION`, `DOCS_URL`, `ENVIRONMENT`,
  `GITHUB_REPO`, `SERVICE_NAME`) — **nenhum secret configurado**, ou seja, hoje ninguém
  tem elevação Pro (`sem_elevacao`).
- Corpo POST até 16.384 bytes (413 acima), método fora de GET/POST = 405, resposta com
  telefone em `private, no-store`, lote sem eco do valor bruto (só mascarado).
- Número suspeito (padrão de teste/chute) **não bloqueia cadastro**:
  `bloqueiaCadastro: false`, `acaoRecomendada: "permitir_e_pedir_confirmacao"`.
- Observabilidade viva com `redact_query_string = true`.

## Divergências repo × vivo (não publicar do repo sem tratar)

1. `wrangler.toml` não declara `redact_query_string` (só existe no vivo, em
   `[observability]` falta a chave). Publicar do repo pode desligar a redação.
2. Assets do repo (`index.html`, `ponte-icons.js`, `ponte-suite.css`) **não** estão nos
   módulos vivos — a página do Worker é o HTML embutido em `worker.js`. Publicar o site
   do repo os traria de volta; sincronizar/remover antes.
3. Lib viva com host padrão antigo (item acima) × lib do `main` corrigida: o próximo
   deploy precisa sair do `main`, não de uma cópia do vivo.
4. Licença divergente, pré-existente: `package.json` e o cabeçalho de `worker.js` dizem
   MIT, mas o `LICENSE` é de termos próprios e ainda afirma chave de API obrigatória —
   o que contradiz o comportamento vivo (chave opcional). Decisão do dono; nada foi
   alterado aqui.
5. Workers Builds desligado (provado fora desta branch): merge não publica sozinho,
   mas merge continua sendo decisão do dono/orquestrador.

## Validação local

- `node --check` em `worker.js` e `validadortel-pro.js`: OK.
- Harness local stubado (zero rede, env sem secret): 9/9 — health com chave falsa
  `autenticado: false`, suspeito sem bloquear, lote 6 com chave falsa = 413
  (`maxItems: 5`), lote 5 sem chave = 200, DELETE = 405, GET no lote = 405, corpo
  > 16.384 = 413, 61ª requisição do mesmo IP rotacionando chave falsa = 429.
- Scan do conteúdo: nenhum segredo/token; `worker.js` só cita o prefixo antigo em
  comentário explicando que ele não autentica.
