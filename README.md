# 📞 ValidadorTel Pro

> **Documentação Oficial da API & SDK de Integração Telefônica (ANATEL & ITU E.164).**  
> 🔒 **Atenção:** Este repositório contém a documentação técnica e o cliente SDK. A API roda em **Cloudflare Workers** (borda). O acesso gratuito **não exige chave** (antiabuso por IP). Chave opcional só eleva a cota — chave falsa/inventada não eleva nada e cai no plano gratuito.
>
> **Linguagem:** JavaScript (ES modules; SDK para Node.js/navegador e Worker Cloudflare). Nos exemplos HTTP, troque `<endpoint-cloudflare>` pelo host do Worker publicado da sua implantação — nenhum host é embutido neste README.

[![Status](https://img.shields.io/badge/Status-Cloudflare%20Edge%20API-success.svg)](#)
[![CI/CD Tests](https://github.com/clepta2/validadortel-pro/actions/workflows/test.yml/badge.svg)](https://github.com/clepta2/validadortel-pro/actions)
[![Padrão](https://img.shields.io/badge/Padrão-ANATEL%20%26%20ITU%20E.164-blue.svg)](#)
[![Autenticação](https://img.shields.io/badge/Autenticação-x--api--key%20Opcional-orange.svg)](#)
[![License: Proprietary](https://img.shields.io/badge/License-Proprietária%20%2F%20Portal%20de%20APIs-red.svg)](LICENSE)

---

## 🔒 Acesso à API e Chaves

Sem chave: plano gratuito (60 itens/min por IP, lote até 5). Com chave válida
emitida pela OZPro no header `x-api-key` ou
`Authorization: Bearer`: 300 itens/min, lote até 50. **Prefixo de chave não
autentica** — chave falsa/inventada cai no gratuito. Chave nunca na query string
(vaza em log/histórico). Prefira `POST` com o telefone no corpo JSON, fora da URL:

```http
POST /api/validar-telefone HTTP/1.1
Host: <endpoint-cloudflare>
Content-Type: application/json

{"telefone": "(11) 99123-4567"}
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

## 🚀 Instalação (NPM)

```bash
npm install validadortel-pro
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

## 🌐 Endpoint Anycast Edge (chave opcional)

* **Endpoint Cloudflare Worker:** `POST https://<endpoint-cloudflare>/api/validar-telefone` (telefone no corpo JSON; `GET` com query existe, mas expõe o número na URL — prefira `POST`)
* **Infraestrutura:** Cloudflare Workers (Anycast). Configure o host no cliente: no SDK, passe `endpoint` explicitamente nas opções da chamada remota.
* **Autenticação:** opcional — header `x-api-key` ou `Authorization: Bearer <key>` só eleva a cota
* **Latência:** `<5ms`

### Exemplo via cURL:
```bash
curl -X POST "https://<endpoint-cloudflare>/api/validar-telefone" \
  -H "Content-Type: application/json" \
  -H "x-api-key: SUA_CHAVE_AQUI" \
  -d '{"telefone": "(11) 98765-4321"}'
```
```bash
# Sem chave (gratuito, antiabuso por IP):
curl -X POST "https://<endpoint-cloudflare>/api/validar-telefone" \
  -H "Content-Type: application/json" \
  -d '{"telefone": "(11) 98765-4321"}'

# Validação em lote (Batch) — até 50 telefones Pro ou 5 gratuitos
curl -X POST "https://<endpoint-cloudflare>/api/telefone/lote" \
  -H "Content-Type: application/json" \
  -H "x-api-key: SUA_CHAVE_AQUI" \
  -d '{"telefones": ["(11) 98765-4321", "(21) 2540-1234", "+351 912 345 678"]}'
```

---

## 🛡️ Rate Limiting & Proteção de Cotas

- **Plano Gratuito (sem chave):** até 60 itens/min por IP e isolate.
- **Plano Pro / Enterprise (chave válida):** até 300 itens/min. Lote consome 1 por item.
- Para higienização de listas de contatos (CRM/WhatsApp/SMS), utilize a rota de lote (`/api/telefone/lote`) para processar até 50 números por chamada.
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

Licença proprietária do SDK/documentação. Veja `LICENSE`.

Copyright (c) 2026 clepta2
