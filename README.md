# 📞 ValidadorTel Pro

> **Documentação Oficial da API & SDK de Integração Telefônica (ANATEL & ITU E.164).**  
> 🔒 **Atenção:** Este repositório contém a documentação técnica e o cliente SDK. A API roda em **Cloudflare Workers** (borda). O acesso gratuito **não exige chave** (antiabuso por IP). Chave opcional só eleva a cota — chave falsa/inventada não eleva nada e cai no plano gratuito.
>
> **Linguagem:** JavaScript (ES modules; SDK para Node.js/navegador e Worker Cloudflare). Nos exemplos HTTP, host público conferido em 2026-12-15: `https://validadortel-pro-api.diffstoregja2.workers.dev` (`GET /health` 200, `PUT` 405).

[![CI/CD Tests](https://github.com/clepta2/validadortel-pro/actions/workflows/test.yml/badge.svg)](https://github.com/clepta2/validadortel-pro/actions)
[![Padrão](https://img.shields.io/badge/Padrão-ANATEL%20%26%20ITU%20E.164-blue.svg)](#)
[![Chave](https://img.shields.io/badge/Chave-N%C3%A3o%20obrigat%C3%B3ria-success.svg)](#)
[![License: Proprietary](https://img.shields.io/badge/License-Propriet%C3%A1ria-red.svg)](LICENSE)

---

## 🔒 Acesso à API e Chaves

Sem chave: plano gratuito (**60 itens/min por IP**, lote até 5) — é o único
plano em vigor hoje, sem secret de elevação configurado no Worker vivo.
**Prefixo de chave não autentica** — chave falsa/inventada cai no gratuito e
não eleva nada (conferido no vivo: lote de 6 com chave falsa = `413`,
`X-RateLimit-Limit: 60`). Chave nunca na query string (vaza em
log/histórico). Prefira `POST` com o telefone no corpo JSON, fora da URL.
Métodos fora de GET/POST/OPTIONS retornam `405` com `Allow` e `no-store`;
toda resposta traz `X-RateLimit-Limit/Remaining/Reset`.

```bash
curl -X POST "https://validadortel-pro-api.diffstoregja2.workers.dev/api/validar-telefone" \
  -H "Content-Type: application/json" \
  -d '{"telefone": "(11) 99123-4567"}'
```

## Classificação (anti telefone falso, sem bloquear inocente)

| `classificacao` | Significado | `bloqueiaCadastro` |
|---|---|---|
| `valido` | formato BR/internacional consistente | não |
| `suspeito` | formato ok, padrão de teste/chute (repetição, sequência, sufixo zerado, faixa móvel 91–95, 0800) — **não é prova de falso** | **não** — permitir e pedir confirmação |
| `invalido_formato` | DDD inexistente, tamanho errado, celular sem 9, fixo fora de 2–5, letras/ramal | sim, corrigir formato |

Formato **não prova** linha ativa, WhatsApp nem SMS: `possuiWhatsapp: null`,
`whatsappVerificado: false`, `aceitaSms: null`. `whatsappLink` é só o link
montado. Respostas com telefone vão com `Cache-Control: private, no-store`;
não registre telefone completo nem chave em log.

---

## 🚀 Uso local (clone)

O pacote não é publicado no npm; use a partir de um clone deste repositório:

```bash
git clone https://github.com/clepta2/validadortel-pro.git
cd validadortel-pro
npm test   # node test.js
```

---

## ⚡ Uso com o SDK Oficial

```javascript
import { ValidadorTelPro } from 'validadortel-pro';

// 1. Validação de Celular com DDD (0ms em Memória RAM)
const resCelular = ValidadorTelPro.validar('(11) 98765-4321');

console.log(resCelular.valido);          // true
console.log(resCelular.tipo);            // "Móvel / Celular"
console.log(resCelular.uf);              // "SP"
console.log(resCelular.estado);          // "São Paulo (Região Metropolitana)"
console.log(resCelular.whatsappLink);    // "https://wa.me/5511987654321"
console.log(resCelular.e164);            // "+5511987654321"

// 2. Telefone Fixo Comercial
const resFixo = ValidadorTelPro.validar('(21) 2540-1234');
console.log(resFixo.tipo);               // "Fixo / Comercial"
console.log(resFixo.possuiWhatsapp);     // null (desconhecido)

// 3. Detecção de Números Falsos / Chutes de Teclado
const resFake = ValidadorTelPro.validar('11999999999');
console.log(resFake.classificacao);      // "suspeito" (não bloqueia cadastro)
console.log(resFake.motivosSuspeita);    // ["assinante_todo_repetido"]

// 4. Suporte a DDI Internacional (+1 EUA, +351 Portugal, +44 UK, +33 França, etc.)
const resInternacional = ValidadorTelPro.validar('+351 912 345 678');
console.log(resInternacional.pais.nome);        // "Portugal"
console.log(resInternacional.pais.flag);        // "🇵🇹"
console.log(resInternacional.operadora);        // "Vodafone Portugal"
console.log(resInternacional.comunicacao.aceitaSms); // null (desconhecido)
console.log(resInternacional.whatsappLink);    // "https://wa.me/351912345678"
```

---

## 🌐 Endpoint público (sem chave)

* **Host:** `https://validadortel-pro-api.diffstoregja2.workers.dev`
* **Rotas:** `GET /health`, `POST /api/validar-telefone` (telefone no corpo
  JSON; `GET` com query existe, mas expõe o número na URL — prefira `POST`),
  `POST /api/telefone/lote` (até 5 telefones por requisição na cota pública).
* No SDK, `validarRemoto` usa esse host por padrão; `options.endpoint`
  permite apontar para outra implantação. Sem chave.

```bash
curl "https://validadortel-pro-api.diffstoregja2.workers.dev/health"
curl -X POST "https://validadortel-pro-api.diffstoregja2.workers.dev/api/telefone/lote" \
  -H "Content-Type: application/json" \
  -d '{"telefones": ["(11) 98765-4321", "(21) 2540-1234"]}'
```

## 🛡️ Rate Limiting & Proteção de Cotas

- **Cota pública (sem chave):** até 60 itens/min por IP e isolate; lote de até 5, consumindo 1 por item. Nenhuma chave eleva essa cota hoje.
- O contador em memória do Worker é local por isolate e não representa uma cota diária global centralizada.

### Exemplo de Resposta JSON:
```json
{
  "ok": true,
  "valido": true,
  "tipo": "Móvel / Celular",
  "ehCelular": true,
  "ehFixo": false,
  "possuiWhatsapp": null,
  "whatsappVerificado": false,
  "classificacao": "valido",
  "pais": {
    "codigo": "BR",
    "nome": "Brasil",
    "ddi": "55",
    "flag": "🇧🇷"
  },
  "ddd": "11",
  "uf": "SP",
  "estado": "São Paulo (Região Metropolitana)",
  "regiao": "Sudeste",
  "numeroNacional": "11987654321",
  "numeroFormatado": "(11) 98765-4321",
  "internacionalFormatado": "+55 (11) 98765-4321",
  "e164": "+5511987654321",
  "e164Limpo": "5511987654321",
  "whatsappLink": "https://wa.me/5511987654321",
  "orgaoRegulador": "ANATEL (Agência Nacional de Telecomunicações)",
  "edge": "cloudflare-worker"
}
```

---

## 📄 Licença

Licença proprietária — todos os direitos reservados. Veja `LICENSE` (o `package.json` declara `SEE LICENSE IN LICENSE`, seguindo o arquivo existente).

Copyright (c) 2026 clepta2
