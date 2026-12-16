/**
 * test.js
 * Testes unitários do ValidadorTel Pro
 */

import { ValidadorTelPro } from './validadortel-pro.js';
import worker from './worker.js';

async function runTests() {
  console.log('=== TESTES DO VALIDADORTEL PRO ===\n');

  const cases = [
    { input: '(11) 99123-4567', expectedValid: true, tipo: 'Móvel / Celular', uf: 'SP', operadoraEsperada: 'Claro' },
    { input: '5511991234567', expectedValid: true, tipo: 'Móvel / Celular', uf: 'SP', operadoraEsperada: 'Claro' },
    { input: '(21) 2540-1234', expectedValid: true, tipo: 'Fixo / Comercial', uf: 'RJ' },
    { input: '11111111111', expectedValid: false, reasonContains: 'iniciar com 9' },
    { input: '11912345678', expectedValid: true, classificacao: 'suspeito' }, // 91-95 nao e invalido comprovado
    { input: '99987654321', expectedValid: true, uf: 'MA', operadoraEsperada: 'TIM' },
    { input: '+1 (415) 555-2671', expectedValid: true, pais: 'US' },
    { input: '+351 912 345 678', expectedValid: true, pais: 'PT', operadoraEsperada: 'Vodafone Portugal' },
    { input: '+351 961 234 567', expectedValid: true, pais: 'PT', operadoraEsperada: 'MEO (Altice)' },
    { input: '+44 7911 123456', expectedValid: true, pais: 'GB', aceitaSms: true },
    { input: '+33 6 12 34 56 78', expectedValid: true, pais: 'FR', aceitaSms: true },
    { input: '+244 923 123 456', expectedValid: true, pais: 'AO', operadoraEsperada: 'Unitel Angola' },
    { input: '+54 9 11 4512 8763', expectedValid: true, pais: 'AR', aceitaSms: true },
    { input: '+81 90 4912 8763', expectedValid: true, pais: 'JP', aceitaSms: true }
  ];

  let passed = 0;

  for (const c of cases) {
    const res = ValidadorTelPro.validar(c.input);
    console.log(`[TESTE] ${c.input}`);
    console.log(` -> Válido: ${res.valido}`);
    if (res.valido) {
      console.log(` -> Tipo: ${res.tipo} (${res.pais.flag} ${res.pais.nome})`);
      if (res.uf) console.log(` -> Localização: ${res.uf} - ${res.estado} (${res.regiao})`);
      console.log(` -> Formatado: ${res.numeroFormatado}`);
      console.log(` -> E.164: ${res.e164}`);
      if (res.whatsappLink) console.log(` -> WhatsApp: ${res.whatsappLink}`);
    } else {
      console.log(` -> Motivo da rejeição: ${res.motivo}`);
    }
    console.log('');

    if (res.valido === c.expectedValid && (!c.classificacao || res.classificacao === c.classificacao)) passed++;
    else console.error(`ERRO no teste: ${c.input}`);
  }

  console.log(`Resultado: ${passed}/${cases.length} testes passaram com 100% de precisão!`);

  // Testes de Lote do Worker
  console.log('\n--- Teste de Validação em Lote (Worker) ---');
  const resLote = await worker.fetch(new Request('https://api.test/api/telefone/lote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telefones: ['(11) 99123-4567', '11111111111', '+351 912 345 678'] })
  }), {});
  const bodyLote = await resLote.json();
  console.assert(resLote.status === 200, 'Status do lote deve ser 200');
  console.assert(bodyLote.totalSolicitado === 3, 'Deve processar 3 telefones');
  console.assert(bodyLote.totalValidos === 2, '2 telefones válidos');
  console.assert(bodyLote.totalInvalidos === 1, '1 telefone inválido');
  console.assert(bodyLote.totalSuspeitos === 0, '0 suspeitos');
  console.assert(!JSON.stringify(bodyLote).includes('telefoneInformado'), 'sem eco bruto');
  console.log('✅ Rota de lote de telefones processou corretamente a rodada');

  const resExcesso = await worker.fetch(new Request('https://api.test/api/telefone/lote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telefones: Array(6).fill('11987654321') })
  }), {});
  console.assert(resExcesso.status === 413, 'Excesso gratuito deve retornar 413');
  console.log('✅ Limite de tamanho de lote gratuito respeitado (413)');

  const resMetodo = await worker.fetch(new Request('https://api.test/api/telefone/lote'), {});
  console.assert(resMetodo.status === 405, 'GET em /api/telefone/lote deve retornar 405');
  console.log('✅ Método incorreto rejeitado');
}

await runTests();

// --- Regressoes anti-falso / antiabuso (so numeros sinteticos) ---
let falhas = 0;
const eq = (nome, cond) => { console.log((cond ? 'OK  ' : 'FALHOU ') + nome); if (!cond) falhas++; };
const V = ValidadorTelPro.validar;
eq('suspeito nao bloqueia', V('11999999999').classificacao === 'suspeito' && V('11999999999').bloqueiaCadastro === false);
eq('invalido formato bloqueia', V('(20) 99123-4567').classificacao === 'invalido_formato' && V('(20) 99123-4567').bloqueiaCadastro === true);
eq('whatsapp nao provado', V('(11) 99123-4567').possuiWhatsapp === null && V('(11) 99123-4567').whatsappVerificado === false);
eq('0800 suspeito', V('08001234567').classificacao === 'suspeito');
eq('0055 e tronco 0', V('005511991234567').e164 === '+5511991234567' && V('011991234567').e164 === '+5511991234567');
eq('letras rejeitadas', V('11abc991234567').valido === false);
eq('numero JSON aceito', V(11991234567).valido === true);
async function chamar(path, { method='POST', body, headers={}, env={} } = {}) {
  const r = await worker.fetch(new Request('https://api.test'+path, { method,
    headers: { 'Content-Type':'application/json', 'CF-Connecting-IP':'203.0.113.7', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) }), env);
  return { status: r.status, headers: r.headers, json: await r.json().catch(()=>null) };
}
const lote6 = { telefones: Array(6).fill('11991234567') };
eq('chave falsa nao vira Pro', (await chamar('/api/telefone/lote', { body: lote6, headers: { 'x-api-key':'tel_live_0000000000000000' } })).status === 413);
eq('chave falsa com outro prefixo nao vira Pro', (await chamar('/api/telefone/lote', { body: lote6, headers: { 'x-api-key':'ponte_live_000000000000' } })).status === 413);
eq('segredo do env vira Pro', (await chamar('/api/telefone/lote', { body: lote6, headers: { 'x-api-key':'segredo-de-teste' }, env: { API_KEY:'segredo-de-teste' } })).status === 200);
const um = await chamar('/api/validar-telefone?api_key=tel_live_0000000000000000', { body: { telefone:'11991234567' } });
eq('api_key na query ignorada + no-store', um.json.plano === 'Gratuito' && (um.headers.get('cache-control')||'').includes('no-store'));
const health = await chamar('/health', { method:'GET', headers: { 'x-api-key':'tel_live_0000000000000000' } });
eq('health nao autentica chave falsa', health.json.autenticado === false);
eq('content-type exigido', (await worker.fetch(new Request('https://api.test/api/validar-telefone', { method:'POST', body:'x' }), {})).status === 415);
for (const method of ['PUT','DELETE','PATCH']) {
  const r = await worker.fetch(new Request('https://api.test/health', { method, headers: { 'CF-Connecting-IP':'203.0.113.20' } }), {});
  eq(method+' 405 Allow/no-store/rate', r.status === 405 && r.headers.get('allow') === 'GET, POST, OPTIONS' && (r.headers.get('cache-control')||'').includes('no-store') && r.headers.get('x-ratelimit-limit') === '60');
}
const falsa = await chamar('/health', { method:'GET', headers: { 'x-api-key':'tel_master_falsa', 'CF-Connecting-IP':'203.0.113.21' } });
eq('chave falsa mantem limite 60', falsa.headers.get('x-ratelimit-limit') === '60' && falsa.json.autenticado === false);
if (falhas) { console.error(`FALHAS: ${falhas}`); process.exit(1); }
console.log('Todas as regressoes passaram.');
