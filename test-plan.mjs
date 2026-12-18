import assert from 'node:assert/strict';
import { feeFor, unitsFor, copRows, nextPurchase, exposure, feesByYear, estimatePrice, premium, taxYear, FEE_DEFAULT, TARGET_PRESETS } from './plan.js';

let n = 0;
const ok = (s) => console.log(`  ok ${++n}. ${s}`);

// --- comisión y unidades ---
assert.equal(feeFor(1200000), 14875);
assert.equal(feeFor(5000000), 14875);
assert.equal(feeFor(10000000), 29750);
assert.equal(feeFor(0), 0);
assert.equal(unitsFor(1200000, 392000), 3, '3 × 392.000 + 14.875 = 1.190.875');
assert.equal(unitsFor(1190000, 392000), 2, 'la comisión no deja comprar la tercera');
assert.equal(unitsFor(100000, 392000), 0);
ok('comisión de trii y unidades enteras que alcanzan');

// --- filas en pesos ---
const inv = [
  { symbol: 'ISAC', currency: 'COP', open: true, value: 3000000, hasPrice: true, price: 400000 },
  { symbol: 'VOO', currency: 'USD', open: true, value: 100000, hasPrice: true, price: 60000 },
  { symbol: 'OLD', currency: 'COP', open: false, value: 0 },
];
let cr = copRows(inv, 4000);
assert.equal(cr.rows.length, 2);
assert.equal(cr.rows[1].value, 4000000, 'US$1.000 × 4.000');
assert.equal(cr.rows[1].unit, 2400000);
cr = copRows(inv, 0);
assert.deepEqual(cr.missing, ['VOO']);
ok('posiciones valoradas en pesos con la TRM');

// --- próxima compra ---
const targets = TARGET_PRESETS.p.targets;
const rows = [{ symbol: 'ISAC', value: 3000000 }];
let np = nextPurchase({ rows, targets, prices: { ISAC: 392000, EIMI: 163000, IJPA: 261000 }, cash: 1200000 });
assert.equal(np.symbol, 'EIMI', 'lo que más le falta es EIMI');
assert.equal(np.units, 7);
assert.equal(np.total, 7 * 163000 + 14875);
assert.equal(np.leftover, 1200000 - np.total);
assert.equal(np.warn, null);
np = nextPurchase({ rows, targets, prices: { ISAC: 392000 }, cash: 1200000 });
assert.equal(np.symbol, 'EIMI'); assert.equal(np.warn, 'sin-precio');
np = nextPurchase({ rows: [], targets, prices: { ISAC: 392000, EIMI: 163000, IJPA: 261000 }, cash: 500000 });
assert.equal(np.symbol, 'ISAC'); assert.equal(np.units, 1); assert.equal(np.warn, 'pequena');
np = nextPurchase({ rows: [], targets, prices: { ISAC: 392000 }, cash: 300000 });
assert.equal(np.warn, 'no-alcanza'); assert.equal(np.need, 392000 + 14875);
assert.equal(nextPurchase({ rows, targets: [], prices: {}, cash: 1 }), null);
ok('próxima compra: el que más falta, unidades enteras, comisión, sobrante y avisos');

// --- exposición ---
const ex = exposure([{ symbol: 'ISAC', value: 750 }, { symbol: 'EIMI', value: 150 }, { symbol: 'IJPA', value: 100 }]);
assert.ok(Math.abs(ex.pct.us - 48.375) < 1e-9);
assert.ok(Math.abs(ex.pct.us + ex.pct.dev + ex.pct.em - 100) < 1e-9);
const ex2 = exposure([{ symbol: 'XYZ', value: 100 }, { symbol: 'ABC', value: 100 }], { ABC: { us: 50, dev: 50, em: 0 } });
assert.deepEqual(ex2.unknownSymbols, ['XYZ']);
assert.equal(ex2.pct.us, 25);
ok('exposición por región, con tus repartos y lo sin clasificar');

// --- comisiones por año ---
const ops = [
  { id: 'a', symbol: 'ISAC', kind: 'compra', date: '2027-04-01', qty: 3, amount: 1190875, fee: 14875, currency: 'COP', createdAt: 1 },
  { id: 'b', symbol: 'ISAC', kind: 'compra', date: '2027-08-01', qty: 3, amount: 1200000, fee: 14875, currency: 'COP', createdAt: 2 },
  { id: 'c', symbol: 'ISAC', kind: 'venta', date: '2028-03-01', qty: 2, amount: 900000, fee: 14875, currency: 'COP', createdAt: 3 },
  { id: 'd', symbol: 'VOO', kind: 'compra', date: '2027-02-01', qty: 1, amount: 50000, fee: 100, currency: 'USD', fx: 4000, createdAt: 4 },
  { id: 'e', symbol: 'VOO', kind: 'dividendo', date: '2027-12-01', amount: 300, currency: 'USD', createdAt: 5 },
];
const fy = feesByYear(ops);
assert.deepEqual(fy['2027'].COP, { fees: 29750, bought: 2390875, trades: 2 });
assert.equal(fy['2027'].USD.fees, 100);
assert.equal(fy['2028'].COP.bought, 0);
ok('comisiones y compras por año y moneda');

// --- precio estimado y prima ---
assert.equal(estimatePrice({ anchorPrice: 400000, proxyAt: 10000, proxyNow: 11000, fxAt: 4000, fxNow: 3600 }), Math.round(400000 * 1.1 * 0.9));
assert.equal(estimatePrice({ anchorPrice: 400000, proxyAt: 0, proxyNow: 1, fxAt: 1, fxNow: 1 }), null);
assert.ok(Math.abs(premium(404000, 100, 4000) - 0.01) < 1e-12);
assert.equal(premium(0, 100, 4000), null);
ok('precio estimado con el índice y la TRM; prima frente al NAV');

// --- renta ---
const t27 = taxYear(ops, 2027);
const isac = t27.find((r) => r.symbol === 'ISAC');
assert.equal(isac.qty, 6); assert.equal(isac.cost, 2390875); assert.equal(isac.costCop, 2390875); assert.ok(isac.exempt);
assert.equal(isac.bought, 2390875); assert.equal(isac.realized, 0);
const voo = t27.find((r) => r.symbol === 'VOO');
assert.equal(voo.costCop, 2000000, 'US$500 × 4.000'); assert.equal(voo.exempt, false); assert.equal(voo.dividends, 300);
const t28 = taxYear(ops, 2028).find((r) => r.symbol === 'ISAC');
assert.equal(t28.qty, 4); assert.equal(t28.sold, 900000);
assert.equal(t28.realized, 900000 - Math.round(2390875 * 2 / 6), 'ganancia de la venta con costo promedio');
assert.equal(taxYear(ops, 2026).length, 0);
ok('renta: costo fiscal en pesos, compras, ventas, ganancia realizada y trato por plataforma');

console.log(`\nTodas las pruebas del plan pasaron (${n}).`);
