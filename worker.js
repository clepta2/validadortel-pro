/**
 * worker.js
 * Cloudflare Worker Anycast para ValidadorTel Pro API
 * Validação de telefonia brasileira e internacional: 67 DDDs ANATEL, 9º dígito,
 * ITU E.164, links de WhatsApp e bloqueio de números falsos.
 *
 * Rate limiter local por isolate; não define cota diária global. Lotes reduzem chamadas.
 *
 * Licença proprietária — ver LICENSE.
 * @see https://github.com/clepta2/validadortel-pro
 */

import { ValidadorTelPro } from './validadortel-pro.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key',
  'Access-Control-Expose-Headers': 'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After',
  'Access-Control-Max-Age': '86400'
};

const ipBuckets = new Map();
const MAX_BODY_BYTES = 16384;
// Resposta com telefone NUNCA em cache compartilhado nem log: no-store.
const NO_STORE = { 'Cache-Control': 'private, no-store', 'Vary': 'Authorization, x-api-key' };

function mascarar(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 6 ? `${d.slice(0, 2)}*****-${d.slice(-4)}` : '***';
}
// Comparacao sem early-exit obvio; segredo so via env (wrangler secret).
function segredoConfere(informado, esperado) {
  if (!informado || !esperado || typeof esperado !== 'string') return false;
  let diff = informado.length ^ esperado.length;
  for (let i = 0; i < Math.max(informado.length, esperado.length); i++) {
    diff |= (informado.charCodeAt(i) || 0) ^ (esperado.charCodeAt(i) || 0);
  }
  return diff === 0;
}

// Custo por item: lote de 50 consome 50, nao 1.
function checkRateLimit(bucket, limit = 60, windowMs = 60000, custo = 1) {
  const now = Date.now();
  let entry = ipBuckets.get(bucket);
  if (!entry || now > entry.resetAt) {
    if (ipBuckets.size > 10000) { // teto de memoria do isolate
      for (const [k, v] of ipBuckets) if (now > v.resetAt) ipBuckets.delete(k);
      if (ipBuckets.size > 10000) ipBuckets.clear();
    }
    entry = { count: 0, resetAt: now + windowMs };
    ipBuckets.set(bucket, entry);
  }
  entry.count += custo;
  return { ok: entry.count <= limit, remaining: Math.max(0, limit - entry.count), resetAt: entry.resetAt };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/$/, '');
    const wantsJson = url.searchParams.get('format') === 'json' ||
      (request.headers.get('Accept') && request.headers.get('Accept').includes('application/json'));

    // 1. CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    let bodyJson = null;
    if (request.method === 'POST') {
      const ct = request.headers.get('Content-Type') || '';
      if (!ct.includes('application/json')) {
        return new Response(JSON.stringify({ ok: false, error: 'Use Content-Type: application/json.' }),
          { status: 415, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...NO_STORE } });
      }
      const texto = await request.text();
      if (texto.length > MAX_BODY_BYTES) {
        return new Response(JSON.stringify({ ok: false, error: 'Corpo grande demais.' }),
          { status: 413, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...NO_STORE } });
      }
      try { bodyJson = texto ? JSON.parse(texto) : null; } catch (_) {
        return new Response(JSON.stringify({ ok: false, error: 'JSON invalido.' }),
          { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...NO_STORE } });
      }
    }

    // 3. Autenticação & Rate Limiting
    // Chave OPCIONAL (antiabuso sem chave obrigatoria): sem chave, plano
    // gratuito. Chave so em header -- query string vaza em log/historico.
    // Prefixo de chave NAO autentica nada: antes qualquer
    // chave falsa com prefixo ganhava Pro (300/min + lote 50) e rotacionar
    // chaves falsas zerava o rate-limit. Pro so com segredo do env.
    const cleanKey = String(request.headers.get('x-api-key') ||
      request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') || '').trim();
    const isPro = segredoConfere(cleanKey, env?.API_KEY) || segredoConfere(cleanKey, env?.PRO_KEY);
    const clientIp = request.headers.get('CF-Connecting-IP') || 'sem-ip';
    const maxReqs = isPro ? 300 : 60;
    // Bucket sempre por IP (chave falsa rotacionada nao escapa); custo do
    // lote aplicado na rota. Toda resposta expoe X-RateLimit-* (como o vivo).
    const rl = checkRateLimit(clientIp, maxReqs, 60000, 1);
    const RH = { 'X-RateLimit-Limit': String(maxReqs), 'X-RateLimit-Remaining': String(rl.remaining), 'X-RateLimit-Reset': String(Math.ceil(rl.resetAt / 1000)) };

    if (!rl.ok) {
      return new Response(JSON.stringify({
        ok: false,
        error: 'Limite temporário de requisições excedido. Aguarde o período indicado em Retry-After.',
        retryAfterSeconds: Math.ceil((rl.resetAt - Date.now()) / 1000)
      }, null, 2), {
        status: 429,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...CORS_HEADERS,
          'Retry-After': String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))),
          ...NO_STORE, ...RH
        }
      });
    }

    // Blindagem HTTP (apenas GET e POST): escrita nao existe nesta API.
    if (request.method !== 'GET' && request.method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, error: 'Método não permitido.', code: 'METHOD_NOT_ALLOWED' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, 'Allow': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store', ...RH }
      });
    }

    // 4. Healthcheck
    if (pathname === '/health' || pathname === '/status') {
      return new Response(JSON.stringify({
        ok: true,
        service: 'ValidadorTel Pro API',
        version: env?.API_VERSION || '1.0.0',
        cluster: 'Cloudflare Edge',
        status: 'online',
        autenticado: isPro,
        recursos: [
          '67 DDDs Oficiais ANATEL',
          'Detecção de Celular vs Fixo',
          'Validação do Nono Dígito',
          'Padrão Internacional ITU E.164',
          'Link Direto para WhatsApp'
        ],
        github: 'https://github.com/clepta2/validadortel-pro'
      }, null, 2), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, 'Cache-Control': 'public, max-age=30', ...RH }
      });
    }

    // 5. Landing Page / Interface Web
    if (pathname === '' || pathname === '/' || pathname === '/demo' || pathname === '/index.html') {
      if (wantsJson) {
        return new Response(JSON.stringify({
          ok: true,
          service: 'ValidadorTel Pro API',
          cluster: 'Cloudflare Edge',
          rotas: {
            validar: 'GET /api/validar-telefone?telefone=... ou POST /api/validar-telefone',
            lote: 'POST /api/telefone/lote (até 50 telefones Pro ou 5 gratuitos)'
          },
          github: 'https://github.com/clepta2/validadortel-pro'
        }, null, 2), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
        });
      }
      return new Response(getHtmlDemo(), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }

    // Validação em Lote de Telefones (POST /api/telefone/lote ou /api/validar-telefone/lote)
    if (pathname === '/api/telefone/lote' || pathname === '/api/validar-telefone/lote') {
      if (request.method !== 'POST') {
        return new Response(JSON.stringify({ ok: false, error: 'Use POST com um array "telefones".' }), {
          status: 405,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, 'Allow': 'POST, OPTIONS', 'Cache-Control': 'no-store', ...RH }
        });
      }

      const lista = bodyJson && Array.isArray(bodyJson.telefones) ? bodyJson.telefones : null;
      if (!lista || lista.length === 0) {
        return new Response(JSON.stringify({ ok: false, error: 'Envie um array não vazio "telefones" no corpo JSON.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
        });
      }

      const maxItems = isPro ? 50 : 5;
      if (lista.length > maxItems) {
        return new Response(JSON.stringify({
          ok: false,
          error: `O lote aceita até ${maxItems} telefones por requisição neste plano.`,
          maxItems
        }), {
          status: 413,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
        });
      }

      // Itens extras consomem cota (o 1o ja contou na entrada da rota).
      if (lista.length > 1 && !checkRateLimit(clientIp, maxReqs, 60000, lista.length - 1).ok) {
        return new Response(JSON.stringify({ ok: false, error: 'Limite temporario de requisicoes excedido.' }),
          { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...NO_STORE, 'Retry-After': '60' } });
      }
      const resultados = lista.map((item, indice) => {
        const res = (typeof item === 'string' || typeof item === 'number')
          ? ValidadorTelPro.validar(item)
          : { valido: false, classificacao: 'invalido_formato', motivo: 'Item deve ser texto.' };
        // Sem eco do valor bruto (lixo/XSS/telefone completo em log do cliente)
        return { indice, telefoneMascarado: mascarar(item), ok: res.valido, ...res };
      });
      return new Response(JSON.stringify({
        ok: true,
        totalSolicitado: lista.length,
        totalValidos: resultados.filter((i) => i.classificacao === 'valido').length,
        totalSuspeitos: resultados.filter((i) => i.classificacao === 'suspeito').length,
        totalInvalidos: resultados.filter((i) => i.classificacao === 'invalido_formato').length,
        resultados
      }, null, 2), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS, ...NO_STORE, ...RH }
      });
    }

    // 6. Rota Principal de Validação de Telefone
    if (pathname === '/api/validar-telefone' || pathname === '/api/telefone/validar' || pathname === '/api/validar' || pathname === '/api/telefone') {
      let telInput = url.searchParams.get('telefone') || url.searchParams.get('numero') || url.searchParams.get('valor') || '';

      if (!telInput && bodyJson) {
        telInput = bodyJson.telefone || bodyJson.numero || bodyJson.valor || '';
      }

      if (!telInput) {
        return new Response(JSON.stringify({
          ok: false,
          valido: false,
          error: 'Informe o telefone via parâmetro ?telefone=+5511987654321 ou no corpo JSON {"telefone": "..."}'
        }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
        });
      }

      const res = ValidadorTelPro.validar(telInput);
      return new Response(JSON.stringify({
        ok: res.valido,
        ...res,
        plano: isPro ? 'Pro' : 'Gratuito',
        edge: 'cloudflare',
        audit: { timestamp: new Date().toISOString() }
      }, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...CORS_HEADERS,
          ...NO_STORE,
          ...RH
        }
      });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Endpoint não encontrado. Use /api/validar-telefone' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
    });
  }
};

function getHtmlDemo() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ValidadorTel Pro — Validação de Telefonia &amp; WhatsApp</title>
  <style>
    :root {
      --bg: #090d16;
      --card: #111827;
      --accent: #0ea5e9;
      --text: #f9fafb;
      --text-muted: #94a3b8;
      --border: rgba(255,255,255,0.08);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Plus Jakarta Sans', sans-serif;
      padding: 30px 20px;
      display: flex;
      flex-direction: column;
      align-items: center;
      min-height: 100vh;
    }
    .container { max-width: 820px; width: 100%; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: 99px;
      background: rgba(14,165,233,0.12);
      border: 1px solid rgba(14,165,233,0.3);
      color: var(--accent);
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 16px;
    }
    h1 { font-size: 30px; font-weight: 800; margin-bottom: 8px; letter-spacing: -0.5px; }
    p.lead { color: var(--text-muted); font-size: 14.5px; margin-bottom: 24px; line-height: 1.6; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 24px;
      margin-bottom: 24px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.4);
    }
    .input-row { display: flex; gap: 10px; margin-bottom: 16px; flex-wrap: wrap; }
    input {
      flex: 1;
      min-width: 240px;
      background: #040711;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 16px;
      color: #fff;
      font-size: 14px;
      font-family: 'JetBrains Mono', monospace;
      outline: none;
    }
    input:focus { border-color: var(--accent); }
    button {
      background: var(--accent);
      color: #fff;
      font-weight: 700;
      border: none;
      border-radius: 10px;
      padding: 12px 24px;
      font-size: 14px;
      cursor: pointer;
    }
    .output-box {
      background: #040711;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      color: #38bdf8;
      max-height: 380px;
      overflow-y: auto;
      white-space: pre-wrap;
      line-height: 1.5;
    }
    footer { color: var(--text-muted); font-size: 12.5px; margin-top: 20px; text-align: center; }
    footer a { color: var(--accent); text-decoration: none; }
  </style>
</head>
<body>
  <div class="container">
    <div class="badge">⚡ 67 DDDs ANATEL &bull; Celular vs Fixo &bull; ITU E.164 &bull; WhatsApp</div>
    <h1>ValidadorTel Pro — API Oficial</h1>
    <p class="lead">Validação profunda de telefonia com resolução de cidades dos DDDs, verificação do nono dígito, links diretos para WhatsApp e bloqueio de números falsos.</p>
    <div class="card">
      <div class="input-row">
        <input type="text" id="telInput" placeholder="ex: (11) 98765-4321 ou +5511987654321" value="(11) 98765-4321">
        <button onclick="validar()">Validar Telefone</button>
      </div>
      <div class="output-box" id="resultOutput">Clique em "Validar Telefone" para testar.</div>
    </div>
    <footer>
      Documentação Técnica &bull; <a href="https://github.com/clepta2/validadortel-pro" target="_blank">GitHub (clepta2/validadortel-pro)</a>
    </footer>
  </div>
  <script>
    async function validar() {
      const val = document.getElementById('telInput').value.trim();
      const out = document.getElementById('resultOutput');
      out.innerText = 'Validando DDD e nono dígito na borda...';
      try {
        const res = await fetch('/api/validar-telefone', { method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telefone: val }) });
        const data = await res.json();
        out.innerText = JSON.stringify(data, null, 2);
      } catch (e) {
        out.innerText = 'Erro: ' + e.message;
      }
    }
  </script>
</body>
</html>`;
}
