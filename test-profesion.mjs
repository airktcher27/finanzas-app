// node test-profesion.mjs
import assert from 'node:assert/strict';
import { aportes, fspPct, calcular, conTarifa, desglose, rutaConFechas, sumarDias, cobradoEnMes, OFICIAL, tablaSesiones } from './profesion.js';

const S = OFICIAL.smmlv;
let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('✓', name); };

t('sin obligación por debajo de 1 SMMLV', () => {
  const a = aportes(1500000, 0, {});
  assert.equal(a.obligado, false);
  assert.equal(a.total, 0);
});
t('IBC mínimo 1 SMMLV', () => {
  const a = aportes(2000000, 0, {});
  assert.equal(a.ibc, S);
  assert.equal(Math.round(a.salud), Math.round(S * 0.125));
  assert.equal(Math.round(a.pension), Math.round(S * 0.16));
});
t('IBC 40 % del neto', () => {
  const a = aportes(10000000, 1000000, {});
  assert.equal(a.ibc, 9000000 * 0.4);
});
t('presunción de costos', () => {
  const a = aportes(20000000, 0, { costosModo: 'presuncion' });
  assert.ok(Math.abs(a.costos - 20000000 * 0.6324) < 1);
});
t('tope 25 SMMLV', () => {
  const a = aportes(1e10, 0, {});
  assert.equal(a.ibc, S * 25);
  assert.equal(a.fspPct, 2);
});
t('fondo de solidaridad', () => {
  assert.equal(fspPct(3.9 * S, S), 0);
  assert.equal(fspPct(4 * S, S), 1);
  assert.equal(fspPct(16.5 * S, S), 1.2);
  assert.equal(fspPct(19.2 * S, S), 1.8);
  assert.equal(fspPct(21 * S, S), 2);
});
t('la tarifa deja al menos el neto pedido', () => {
  const c = { netoDeseado: 4000000, sesionesSemana: 20, semanasAnio: 46, inasistenciaPct: 10, gastos: 800000, reservaPct: 10, redondeo: 5000 };
  const r = calcular(c);
  assert.ok(r.ok);
  assert.ok(r.d.libre >= 4000000, `libre ${r.d.libre}`);
  const menos = conTarifa(r.tarifa - 5000, c);
  assert.ok(menos.d.libre < 4000000);
  console.log('   tarifa', r.tarifa, 'sesiones/mes', r.sesionesMes.toFixed(1), 'aportes', Math.round(r.d.aportesTotal));
});
t('tabla de sesiones baja la tarifa con más sesiones', () => {
  const tb = tablaSesiones({ netoDeseado: 3000000, gastos: 500000 });
  for (let i = 1; i < tb.length; i++) assert.ok(tb[i].tarifa <= tb[i - 1].tarifa);
});
t('desglose cuadra', () => {
  const d = desglose(8000000, { gastos: 1000000, reservaPct: 10 });
  assert.ok(Math.abs(d.bruto - d.gastos - d.aportesTotal - d.reserva - d.libre) < 1e-6);
});
t('ruta: fechas y siguiente paso', () => {
  assert.equal(sumarDias('2027-06-30', 3), '2027-07-03');
  const r = rutaConFechas({ grado: '2027-06-30' }, { grado: { hecho: true } }, '2027-07-10');
  assert.equal(r.filas.some((f) => f.id === 'reps'), false);
  assert.equal(r.siguiente.id, 'tarjeta');
  assert.equal(r.siguiente.atrasado, true);
  const c = rutaConFechas({ grado: '2027-06-30', consultorio: true }, {}, '2027-01-01');
  assert.ok(c.filas.some((f) => f.id === 'reps') && c.filas.some((f) => f.id === 'rethus'));
  const sin = rutaConFechas({}, {}, '2027-01-01');
  assert.equal(sin.siguiente.id, 'grado');
});
t('cobrado en el mes', () => {
  const movs = [
    { kind: 'ingreso', categoryId: 'h', date: '2027-08-03', amount: 100 },
    { kind: 'ingreso', categoryId: 'h', date: '2027-08-20', amount: 50 },
    { kind: 'ingreso', categoryId: 'x', date: '2027-08-20', amount: 999 },
    { kind: 'ingreso', categoryId: 'h', date: '2027-09-01', amount: 7 },
  ];
  assert.equal(cobradoEnMes(movs, 'h', '2027-08'), 150);
});
console.log(`${ok} pruebas bien`);
