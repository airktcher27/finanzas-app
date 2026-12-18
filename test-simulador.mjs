import assert from 'node:assert/strict';
import { HIST, histRows, variantReturns, yearFlows, dietz, yearCompare, project, mix, VARIANTS } from './simulador.js';

let n = 0;
const ok = (s) => console.log(`  ok ${++n}. ${s}`);
const near = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) < eps, `${msg || ''} ${a} ≠ ${b}`);

// --- históricos y variantes ---
assert.equal(histRows().length, Object.keys(HIST).length);
const ext = histRows({ 2026: [10, 20, 30, 40], 2017: [1, 1, 1, 1], 2030: ['x', 1, 1, 1] });
assert.equal(ext.length, Object.keys(HIST).length + 1, 'agrega 2026, ignora filas mal escritas');
assert.deepEqual(ext.find((x) => x.y === 2017).r, [1, 1, 1, 1], 'tu fila reemplaza la fija');
assert.ok(ext.find((x) => x.y === 2026).mine);
near(mix([10, 20, 30, 40], VARIANTS.p.w), 0.075 + 0.03 + 0.03);
near(variantReturns({}, 'sp').find((x) => x.y === 2022).r, -0.183);
near(variantReturns({}, 'v75').find((x) => x.y === 2025).r, (0.7 * 22.4 + 0.3 * 17.6) / 100);
assert.equal(variantReturns({}, 'nada').length, Object.keys(HIST).length, 'variante desconocida = principal');
ok('históricos: filas tuyas, variantes y pesos');

// --- Dietz ---
near(dietz(100, 110, []), 0.1);
near(dietz(0, 1100, [{ m: 1000, f: 0 }]), 0.1, 1e-9, 'aporte el 1 de enero');
near(dietz(0, 1050, [{ m: 1000, f: 0.5 }]), 0.1, 1e-9, 'aporte a mitad: cuenta medio periodo');
assert.equal(dietz(0, 0, []), null);
ok('rendimiento del periodo (Dietz modificado)');

// --- flujos del año ---
const ops = [
  { symbol: 'ISAC', kind: 'compra', date: '2027-04-01', amount: 1200000, currency: 'COP' },
  { symbol: 'VOO', kind: 'compra', date: '2027-07-01', amount: 10000, currency: 'USD', fx: 4000 },
  { symbol: 'ISAC', kind: 'venta', date: '2027-10-01', amount: 300000, currency: 'COP' },
  { symbol: 'ISAC', kind: 'dividendo', date: '2027-05-01', amount: 999, currency: 'COP' },
  { symbol: 'ISAC', kind: 'compra', date: '2026-12-31', amount: 5, currency: 'COP' },
  { symbol: 'ISAC', kind: 'compra', date: '2028-01-01', amount: 5, currency: 'COP' },
];
const fl = yearFlows(ops, 2027, '2027-12-31', 3600, 3800);
assert.equal(fl.length, 3, 'solo compras y ventas del año');
assert.equal(fl[0].cop, 1200000);
assert.ok(fl[0].usd > 0 && fl[0].f > 0.2 && fl[0].f < 0.26);
assert.equal(fl[1].cop, 400000, 'USD con su TRM: 100 × 4000');
assert.equal(fl[1].usd, 100);
assert.ok(fl[2].cop === -300000 && fl[2].usd < 0, 'venta resta');
const noTrm = yearFlows(ops, 2027, '2027-12-31', 0, 0);
assert.equal(noTrm[0].usd, null, 'sin TRM no hay dólares para lo comprado en pesos');
ok('flujos del año: pesos, dólares, ventas y TRM');

// --- comparación ---
const rets = [{ y: 2018, r: -0.1 }, { y: 2019, r: 0.2 }, { y: 2020, r: 0.1 }];
let c = yearCompare({ year: 2027, cut: '2027-12-31', v0: 1000000, v1: 1150000, t0: 4000, t1: 4000, flows: [], rets });
near(c.rc, 0.15); near(c.ru, 0.15); near(c.fxEffect, 0);
assert.equal(c.beat, 2, 'le gana a -10 % y +10 %');
near(c.rows.find((x) => x.y === 2019).p, 1.2 ** (364 / 365) - 1, 1e-9);
assert.ok(Math.abs(c.rows.find((x) => x.y === 2019).value - 1000000 * 1.2 ** (364 / 365)) < 2);
c = yearCompare({ year: 2027, cut: '2027-12-31', v0: 1000000, v1: 1100000, t0: 4000, t1: 4400, flows: [], rets });
near(c.rc, 0.1); near(c.ru, 0, 1e-9, 'el peso perdió 10 %: en dólares quedaste igual');
near(c.fxEffect, 0.1);
c = yearCompare({ year: 2027, cut: '2027-12-31', v0: 0, v1: 1000000, t0: 0, t1: 0, flows: [{ cop: 900000, usd: null, f: 0.5 }], rets });
assert.equal(c.ru, null); assert.ok(c.rc > 0 && c.me === c.rc, 'sin TRM compara en pesos');
assert.ok(c.rows.every((x) => x.value === null));
ok('tu año frente a los históricos: pesos, dólares, efecto del dólar y "si hubiera sido como"');

// --- proyección ---
let p = project({ start: 0, fromYear: 2027, years: 3, phases: [{ from: 2027, monthly: 100 }], rets: [{ y: 1, r: 0 }], n: 50 });
assert.deepEqual(p.paid, [1200, 2400, 3600]);
assert.deepEqual(p.md, [1200, 2400, 3600], 'rendimiento 0: valor = aportado');
p = project({ start: 1000, fromYear: 2027, years: 2, phases: [{ from: 2028, monthly: 100 }, { from: 2027, monthly: 0 }], rets: [{ y: 1, r: 0.1 }], n: 10 });
near(p.md[0], 1100, 1); near(p.md[1], Math.round(1210 + 1200 * Math.sqrt(1.1)), 1);
const a = project({ start: 0, fromYear: 2027, years: 30, phases: [{ from: 2027, monthly: 300000 }], rets: variantReturns({}, 'p'), n: 500 });
const b = project({ start: 0, fromYear: 2027, years: 30, phases: [{ from: 2027, monthly: 300000 }], rets: variantReturns({}, 'p'), n: 500 });
assert.deepEqual(a.md, b.md, 'misma semilla, mismo resultado');
assert.ok(a.lo[29] <= a.md[29] && a.md[29] <= a.hi[29]);
assert.equal(project({ start: 0, fromYear: 2027, years: 99, phases: [], rets: [] }).years.length, 50, 'máximo 50 años');
ok('proyección: aportes por etapa, percentiles ordenados y repetible');

console.log(`\nTodas las pruebas del simulador pasaron (${n}).`);
