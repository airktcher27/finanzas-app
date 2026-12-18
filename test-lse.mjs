import assert from 'node:assert/strict';
import { parseAvQuote, fetchLseQuotes } from './prices.js';
import { lsePrice } from './plan.js';
let n = 0; const ok = (m) => { n++; console.log('ok', m); };

assert.deepEqual(parseAvQuote({ 'Global Quote': { '01. symbol': 'ISAC.LON', '05. price': '111.3600', '07. latest trading day': '2026-12-16' } }), { usd: 111.36, day: '2026-12-16' }); ok('cotización');
assert.ok(parseAvQuote({ 'Global Quote': {} }).error); ok('símbolo vacío');
assert.ok(/25 al día/.test(parseAvQuote({ Information: 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.' }).fatal)); ok('límite');
assert.ok(/no es válida/.test(parseAvQuote({ 'Error Message': 'the parameter apikey is invalid or missing.' }).fatal)); ok('clave mala');

const calls = [];
const fake = async (url) => { calls.push(url); const s = new URL(url).searchParams.get('symbol');
  return { json: async () => (s === 'EIMI.LON' ? { 'Global Quote': {} } : { 'Global Quote': { '05. price': '100', '07. latest trading day': '2026-12-16' } }) }; };
const r = await fetchLseQuotes(['ISAC', 'EIMI', 'VOO'], 'k', fake);
assert.equal(calls.length, 2); assert.equal(r.quotes.ISAC.usd, 100); assert.ok(r.errors.EIMI); assert.equal(r.fatal, null); ok('consulta solo ETF de Londres');

const lim = async () => ({ json: async () => ({ Information: 'rate limit 25 requests per day' }) });
const r2 = await fetchLseQuotes(['ISAC', 'EIMI'], 'k', lim); assert.ok(r2.fatal); ok('para al llegar al límite');

assert.deepEqual(lsePrice({ usd: 100, fx: 3700, estimate: 380000 }), { price: 370000, suspicious: false }); ok('precio en pesos');
assert.equal(lsePrice({ usd: 1.0, fx: 3700, estimate: 380000 }).suspicious, true); ok('dato sospechoso');
assert.equal(lsePrice({ usd: 111.36, fx: 3517, estimate: 300000 }).suspicious, false); ok('Londres manda aunque tu precio escrito esté mal');
assert.equal(lsePrice({ usd: 11136, fx: 3517, estimate: 392000 }).suspicious, true); ok('peniques');
assert.equal(lsePrice({ usd: 100, fx: 3700 }).suspicious, false); ok('sin estimación');
console.log(`test-lse: ${n} pruebas`);
