// Pruebas de la bandeja «Por revisar». Correr con: node test-bandeja.mjs
// Los avisos de ejemplo son inventados (con la forma típica de un aviso de banco), no copiados de nadie.
import assert from 'node:assert/strict';
import { leerAviso, partirLote, idAviso, sugerirCuenta, sugerirCategoria, cuentaPropiaEn, emparejar, mezclado, montoDe, esSecreto, fuenteDe, limpiables } from './bandeja.js';

let n = 0;
const ok = (s) => console.log(`  ok ${++n}. ${s}`);

// --- montos ---
assert.equal(montoDe('Compraste $25.900 en Tienda').amount, 25900);
assert.equal(montoDe('Pago por $ 1.250.000,00 aprobado').amount, 1250000);
assert.equal(montoDe('Compra de COP 12,500.00').amount, 12500);
assert.equal(montoDe('Te llegaron 80.000 pesos').amount, 80000);
const usd = montoDe('Compra por US$ 9,99 en Spotify');
assert.deepEqual([usd.amount, usd.currency], [999, 'USD']);
assert.equal(montoDe('Sin monto aquí'), null);
ok('montos en pesos y dólares, con punto o coma');

// --- lectura ---
let a = leerAviso({ app: 'Nu', titulo: 'Compra aprobada', texto: 'Compraste $25.900 en RAPPI*RESTAURANTE con tu tarjeta de crédito Nu.', fecha: '2026-12-10' });
assert.equal(a.kind, 'gasto');
assert.equal(a.amount, 25900);
assert.equal(a.comercio, 'RAPPI*RESTAURANTE');
assert.equal(a.fuente, 'nu');
assert.equal(a.tarjeta, 'credito');
assert.equal(a.fecha, '2026-12-10');
ok('compra con tarjeta de crédito: monto, comercio, banco y tipo de tarjeta');

a = leerAviso({ app: 'Nequi', texto: 'Recibiste $50.000 de JUAN PEREZ. Ya está en tu Nequi.' });
assert.equal(a.kind, 'ingreso');
assert.equal(a.comercio, 'JUAN PEREZ');
assert.equal(a.fuente, 'nequi');
ok('plata recibida es ingreso, con quién la mandó');

a = leerAviso({ app: 'Nequi', texto: 'Pagaste $12.000 en Éxito el 12/12/2026' });
assert.deepEqual([a.kind, a.comercio], ['gasto', 'Éxito']);
a = leerAviso({ app: '', texto: 'Enviaste $20.000 a Nequi desde tu cuenta Nu' });
assert.deepEqual([a.kind, a.comercio, a.fuente], ['gasto', 'Nequi', 'nequi']);
ok('pagos y envíos son gastos');

assert.equal(leerAviso({ texto: 'Tu código de verificación es 123456. No lo compartas.' }), null);
assert.equal(leerAviso({ texto: 'Tu clave dinámica es 4521 para el pago de $20.000' }), null);
assert.equal(esSecreto('Código: 999'), true);
assert.equal(leerAviso({ texto: '¡Aprovecha el 2x1 en cines este fin de semana!' }), null);
ok('nunca guarda códigos ni claves, y descarta publicidad sin monto');

assert.equal(fuenteDe('com.nu.production', ''), 'nu');
assert.equal(fuenteDe('Nubank', ''), 'nu');
assert.equal(fuenteDe('', 'RappiPay: compraste'), 'rappi');
ok('reconoce el banco por el nombre de la app, su paquete o el texto');

// --- lote de la macro ---
const lote = [
  '2026-12-10 08:05|Nu|Compra aprobada|Compraste $25.900 en TIENDA | SUCURSAL 2',
  '2026-12-10 9:30|Nequi||Recibiste $50.000',
  'de JUAN PEREZ',
  '',
  '2026-12-11 19:02|Rappi|Pago|Pagaste $8.000 en Cafe',
].join('\n');
const avisos = partirLote(lote);
assert.equal(avisos.length, 3);
assert.deepEqual([avisos[0].fecha, avisos[0].hora, avisos[0].app, avisos[0].titulo], ['2026-12-10', '08:05', 'Nu', 'Compra aprobada']);
assert.equal(avisos[0].texto, 'Compraste $25.900 en TIENDA | SUCURSAL 2');
assert.equal(avisos[1].texto, 'Recibiste $50.000 de JUAN PEREZ');
assert.equal(partirLote('Pagaste $8.000\nen Cafe').length, 1);
assert.equal(partirLote('   ').length, 0);
ok('archivo de la macro: una línea por aviso, líneas sueltas se suman al anterior');

assert.equal(idAviso(avisos[0]), idAviso({ ...avisos[0] }));
assert.notEqual(idAviso(avisos[0]), idAviso(avisos[2]));
ok('el mismo aviso tiene siempre el mismo id');

// --- sugerencias ---
const accounts = [
  { id: 'nq', name: 'Nequi', type: 'billetera', currency: 'COP' },
  { id: 'nud', name: 'Nubank débito', type: 'debito', currency: 'COP' },
  { id: 'nuc', name: 'Nubank crédito', type: 'credito', currency: 'COP' },
  { id: 'rpc', name: 'Rappi crédito', type: 'credito', currency: 'COP' },
  { id: 'rpd', name: 'Rappi débito', type: 'debito', currency: 'COP' },
  { id: 'hapi', name: 'Hapi', type: 'inversion', currency: 'USD' },
];
const lec = (o) => ({ kind: 'gasto', amount: 1000, currency: 'COP', comercio: '', fuente: '', tarjeta: '', ...o });
assert.equal(sugerirCuenta(lec({ fuente: 'nu', tarjeta: 'credito' }), accounts).id, 'nuc');
assert.equal(sugerirCuenta(lec({ fuente: 'nu', tarjeta: 'debito' }), accounts).id, 'nud');
assert.equal(sugerirCuenta(lec({ fuente: 'nu' }), accounts).id, 'nud');
assert.equal(sugerirCuenta(lec({ fuente: 'nequi' }), accounts).id, 'nq');
assert.equal(sugerirCuenta(lec({ fuente: 'rappi', tarjeta: 'credito' }), accounts).id, 'rpc');
assert.equal(sugerirCuenta(lec({ fuente: '' }), accounts), null);
ok('sugiere la cuenta por banco y tipo de tarjeta');

const cats = [{ id: 'cat-g-comida', kind: 'gasto' }, { id: 'cat-i-ingresos', kind: 'ingreso' }];
const rules = [{ pattern: 'rappi restaurante', categoryId: 'cat-g-comida' }];
assert.equal(sugerirCategoria(lec({ comercio: 'RAPPI*RESTAURANTE' }), rules, cats), 'cat-g-comida');
assert.equal(sugerirCategoria(lec({ comercio: 'RAPPI*RESTAURANTE', kind: 'ingreso' }), rules, cats), '');
assert.equal(sugerirCategoria(lec({ comercio: 'Otro' }), rules, cats), '');
ok('usa tus reglas por comercio para la categoría');

assert.equal(cuentaPropiaEn(lec({ comercio: 'Nequi' }), accounts, 'nud').id, 'nq');
assert.equal(cuentaPropiaEn(lec({ comercio: 'Panadería' }), accounts, 'nud'), null);
ok('detecta que el destino es una de tus cuentas');

const pares = emparejar([
  { id: 'g1', kind: 'gasto', accountId: 'nud', amount: 50000, currency: 'COP', fecha: '2026-12-10' },
  { id: 'i1', kind: 'ingreso', accountId: 'nq', amount: 50000, currency: 'COP', fecha: '2026-12-11' },
  { id: 'g2', kind: 'gasto', accountId: 'nq', amount: 50000, currency: 'COP', fecha: '2026-12-15' },
  { id: 'i2', kind: 'ingreso', accountId: 'nq', amount: 9000, currency: 'COP', fecha: '2026-12-15' },
]);
assert.deepEqual(pares, [['g1', 'i1']]);
ok('junta un gasto y un ingreso iguales en dos cuentas tuyas como transferencia');

// Avisos reales (12 dic 2026): Nu → Nequi por Bre-B. Nu nombra a Nequi como destino, no como quien avisa.
const nequiReal = { app: 'Nequi Colombia', titulo: 'Te enviaron plata por Bre-B', texto: 'Te enviaron $1.000. Entra a tu app y revisa tu saldo.', fecha: '2026-12-12' };
const nuReal = { app: 'Nubank', titulo: 'Enviaste $1.000,00', texto: 'Le enviaste a Mat**** Ber***** Ram****** en su cuenta de Nequi S.A. CF.', fecha: '2026-12-12' };
for (const conApp of [true, false]) {
  const quitar = (a) => (conApp ? a : { ...a, app: '' });
  const lq = leerAviso(quitar(nequiReal));
  const ln = leerAviso(quitar(nuReal));
  assert.equal(lq.kind, 'ingreso'); assert.equal(lq.amount, 1000);
  assert.equal(ln.kind, 'gasto'); assert.equal(ln.amount, 1000); assert.equal(ln.destino, 'nequi');
  assert.equal(ln.fuente, conApp ? 'nu' : '');
  if (conApp) {
    assert.equal(sugerirCuenta(lq, accounts).id, 'nq');
    assert.equal(sugerirCuenta(ln, accounts).id, 'nud');
    assert.equal(cuentaPropiaEn(ln, accounts, 'nud').id, 'nq');
  }
}
ok('lee los avisos reales de Nu y Nequi ($1.000 y $1.000,00) y ve a Nequi como destino');

// Archivo real de la macro (12 dic 2026): fecha con segundos y dos avisos pegados en una línea.
const pegado = '2026-12-12 15:29:44|Nubank|Enviaste $100,00|Le enviaste a Mat**** Ber***** Ram****** en su cuenta de Nequi S.A. CF. 2026-12-12 15:29:44|Nequi Colombia|Te enviaron plata por Bre-B|Te enviaron $100. Entra a tu app y revisa…';
const partidos = partirLote(pegado);
assert.equal(partidos.length, 2);
assert.deepEqual(partidos.map((a) => [a.fecha, a.hora, a.app]), [['2026-12-12', '15:29', 'Nubank'], ['2026-12-12', '15:29', 'Nequi Colombia']]);
const [pNu, pNq] = partidos.map((a) => leerAviso(a));
assert.deepEqual([pNu.kind, pNu.amount, pNu.fuente, pNu.destino], ['gasto', 100, 'nu', 'nequi']);
assert.deepEqual([pNq.kind, pNq.amount, pNq.fuente], ['ingreso', 100, 'nequi']);
const iNu = { id: 'x', kind: 'gasto', accountId: sugerirCuenta(pNu, accounts).id, amount: 100, currency: 'COP', fecha: '2026-12-12' };
const iNq = { id: 'y', kind: 'ingreso', accountId: sugerirCuenta(pNq, accounts).id, amount: 100, currency: 'COP', fecha: '2026-12-12' };
assert.deepEqual([iNu.accountId, iNq.accountId], ['nud', 'nq']);
assert.deepEqual(emparejar([iNu, iNq]), [['x', 'y']]);
assert.equal(mezclado({ texto: pegado }).length, 2);
assert.equal(partirLote(pegado.split('|').slice(3).join('|')).length, 2);
assert.equal(mezclado({ texto: 'Te enviaron $100.' }), null);
const [l1, l2] = [pegado.slice(0, pegado.indexOf(' 2026-12-12 15:29:44|Nequi')), pegado.slice(pegado.indexOf('2026-12-12 15:29:44|Nequi'))];
for (const salto of ['\n', '\r\n', '\r', '\u2028', '\n\n']) assert.equal(partirLote(l1 + salto + l2 + salto).length, 2, JSON.stringify(salto));
ok('parte los avisos pegados o con cualquier salto de línea de la macro (con segundos) y arma la transferencia Nu → Nequi');

// Nubank, dinero recibido por llave (12 dic 2026; nombre y monto cambiados): «en tu cuenta», monto en el título.
for (const titulo of ['Recibiste $1.181.700,00 en tu cuenta', 'Recibiste $1.181.700 en tu cuenta', 'Recibiste 1.181.700,00 en tu cuenta']) {
  const [a] = partirLote(`2026-12-12 18:35:17|Nubank|${titulo}|Te llegó dinero de PERSONA EJEMPLO con tu llave.`);
  const l = leerAviso(a);
  assert.deepEqual([l.kind, l.amount, l.fuente, l.sinMonto], ['ingreso', 1181700, 'nu', false], titulo);
  assert.equal(sugerirCuenta(l, accounts).id, 'nud');
}
const oculto = leerAviso(partirLote('2026-12-12 18:35:17|Nubank|Recibiste dinero en tu cuenta|Te llegó dinero de PERSONA EJEMPLO con tu llave.')[0]);
assert.deepEqual([oculto.kind, oculto.amount, oculto.sinMonto], ['ingreso', 0, true]);
assert.equal(leerAviso({ titulo: 'Rappi', texto: 'Hoy hay descuentos: paga con tu tarjeta y compra más' }), null);
assert.deepEqual(emparejar([{ id: 'a', kind: 'gasto', accountId: 'nud', amount: 0, currency: 'COP', fecha: '2026-12-12' }, { id: 'b', kind: 'ingreso', accountId: 'nq', amount: 0, currency: 'COP', fecha: '2026-12-12' }]), []);
ok('lee «Recibiste $… en tu cuenta» de Nu como ingreso, y deja entrar sin monto lo que es claramente un movimiento');

const ahora = Date.parse('2026-12-31T00:00:00Z');
const regs = [
  { col: 'bandeja', id: 'a', estado: 'hecho', revisado: Date.parse('2026-11-01T00:00:00Z') },
  { col: 'bandeja', id: 'b', estado: 'pendiente', recibido: Date.parse('2026-10-01T00:00:00Z') },
  { col: 'bandeja', id: 'c', estado: 'descartado', revisado: Date.parse('2026-12-20T00:00:00Z') },
];
assert.deepEqual(limpiables(regs, ahora).map((r) => r.id), ['a']);
ok('limpia los avisos revisados hace más de 30 días, nunca los pendientes');

console.log(`\nBandeja: ${n} pruebas pasaron.`);
