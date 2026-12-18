// Simulador (puro, sin navegador): tu año frente a los años históricos y proyección con aportes.
//
// Rendimientos anuales en dólares (NAV, % total) que publica iShares en "Rentabilidad por año natural".
// Orden de cada fila: ISAC, EIMI, IJPA, CSPX. Consultados el 17 dic 2026.
export const SIM_ETFS = ['ISAC', 'EIMI', 'IJPA', 'CSPX'];
export const HIST = {
  2016: [7.8, 9.6, 3.1, 11.5],
  2017: [23.9, 37.0, 25.1, 21.4],
  2018: [-9.5, -14.8, -13.6, -4.7],
  2019: [26.4, 17.5, 19.4, 31.0],
  2020: [15.6, 18.4, 13.0, 18.0],
  2021: [18.7, -0.2, 0.9, 28.4],
  2022: [-18.2, -19.8, -15.9, -18.3],
  2023: [22.3, 11.6, 18.9, 25.9],
  2024: [17.4, 7.2, 7.5, 24.7],
  2025: [22.4, 31.6, 25.4, 17.6],
};
// Año en curso, todavía incompleto (hasta el 15–16 dic 2026): se muestra pero no entra en las cuentas.
export const PARTIAL = { 2026: [2.06, 2.56, 8.75, 2.80] };

export const VARIANTS = {
  p: { name: 'Principal (48 % EE. UU.)', w: [0.75, 0.15, 0.10, 0] },
  v65: { name: '65 % EE. UU. (solo ISAC)', w: [1, 0, 0, 0] },
  v75: { name: '75 % EE. UU. (ISAC + CSPX)', w: [0.7, 0, 0, 0.3] },
  sp: { name: '100 % S&P 500 (CSPX)', w: [0, 0, 0, 1] },
};

const isRow = (r) => Array.isArray(r) && r.length === 4 && r.every((v) => Number.isFinite(Number(v)));

// Filas usadas: las fijas más las que agregaste (las tuyas mandan si repiten año). extra: { año: [4 números] }
export function histRows(extra = {}) {
  const all = { ...HIST };
  for (const [y, r] of Object.entries(extra || {})) if (isRow(r)) all[y] = r.map(Number);
  return Object.keys(all).map(Number).sort((a, b) => a - b).map((y) => ({ y, r: all[y], mine: !!(extra && isRow(extra[y])) }));
}

export const mix = (r, w) => (r[0] * w[0] + r[1] * w[1] + r[2] * w[2] + r[3] * w[3]) / 100;

export function variantReturns(extra, key) {
  const w = (VARIANTS[key] || VARIANTS.p).w;
  return histRows(extra).map((x) => ({ y: x.y, r: mix(x.r, w) }));
}

const dayNum = (d) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd) / 864e5; };

// Compras (+) y ventas (−) de inversiones del año hasta la fecha de corte, en pesos y en dólares.
// f = fracción del periodo ya pasada cuando entró la plata (0 = 1 de enero, 1 = fecha de corte).
// TRM de cada una: la de la operación (en dólares) o una interpolada entre t0 y t1.
export function yearFlows(ops, year, cut, t0, t1) {
  const start = `${year}-01-01`;
  const span = Math.max(1, dayNum(cut) - dayNum(start));
  const out = [];
  for (const o of ops) {
    if (o.kind !== 'compra' && o.kind !== 'venta') continue;
    if (o.date < start || o.date > cut) continue;
    const f = Math.min(1, Math.max(0, (dayNum(o.date) - dayNum(start)) / span));
    const trmGuess = t0 > 0 && t1 > 0 ? t0 + (t1 - t0) * f : (t1 > 0 ? t1 : t0 > 0 ? t0 : 0);
    const sign = o.kind === 'compra' ? 1 : -1;
    let cop;
    let usd;
    if (o.currency === 'USD') {
      usd = o.amount / 100;
      const trm = o.fx > 0 ? o.fx : trmGuess;
      cop = trm > 0 ? usd * trm : null;
    } else {
      cop = o.amount;
      usd = trmGuess > 0 ? cop / trmGuess : null;
    }
    out.push({ date: o.date, symbol: o.symbol, f, cop: cop === null ? null : sign * cop, usd: usd === null ? null : sign * usd });
  }
  return out;
}

// Rendimiento del periodo (Dietz modificado): (fin − inicio − aportes) / (inicio + aportes ponderados por el tiempo que estuvieron).
export function dietz(v0, v1, flows) {
  const net = flows.reduce((a, x) => a + x.m, 0);
  const den = v0 + flows.reduce((a, x) => a + x.m * (1 - x.f), 0);
  return den > 0 ? (v1 - v0 - net) / den : null;
}

// Tu año frente a cada año histórico en el mismo periodo.
// p: { year, cut, v0, v1, t0, t1, flows, rets } con v0, v1 en pesos y t0, t1 TRM (0 si no hay).
export function yearCompare({ year, cut, v0, v1, t0, t1, flows, rets }) {
  const ty = Math.max(1, dayNum(cut) - dayNum(`${year}-01-01`)) / 365;
  const copFlows = flows.filter((x) => x.cop !== null).map((x) => ({ m: x.cop, f: x.f }));
  const rc = v1 > 0 && copFlows.length === flows.length ? dietz(v0, v1, copFlows) : null;
  const usdOk = t1 > 0 && (v0 === 0 || t0 > 0) && flows.every((x) => x.usd !== null);
  const usdFlows = usdOk ? flows.map((x) => ({ m: x.usd, f: x.f })) : [];
  const ru = usdOk && v1 > 0 ? dietz(v0 > 0 ? v0 / t0 : 0, v1 / t1, usdFlows) : null;
  const rows = rets.map(({ y, r }) => {
    const p = (1 + r) ** ty - 1;
    let value = null;
    if (usdOk) {
      const u = (v0 > 0 ? v0 / t0 : 0) * (1 + r) ** ty + usdFlows.reduce((a, x) => a + x.m * (1 + r) ** (ty * (1 - x.f)), 0);
      value = Math.round(u * t1);
    }
    return { y, p, value };
  });
  const sorted = rows.map((x) => x.p).sort((a, b) => a - b);
  const me = ru !== null ? ru : rc;
  return {
    rc, ru, me, ty, rows,
    fxEffect: rc !== null && ru !== null ? (1 + rc) / (1 + ru) - 1 : null,
    net: flows.reduce((a, x) => a + (x.cop || 0), 0),
    beat: me === null ? null : sorted.filter((p) => p < me).length,
    median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
    avg: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null,
    lo: sorted[0], hi: sorted[sorted.length - 1],
  };
}

// Proyección: cada año toma al azar el rendimiento de un año histórico (con reemplazo).
// phases: [{ from: año, monthly: pesos }] (el aporte de un año es el de la última fase que ya empezó).
// Los aportes del año entran a mitad de año. Sin inflación, sin dólar y sin comisiones.
export function project({ start = 0, fromYear, years, phases, rets, n = 3000, seed = 12345 }) {
  const N = Math.min(50, Math.max(1, Math.round(years)));
  const rs = rets.map((x) => x.r);
  const ph = [...phases].filter((p) => Number.isFinite(p.from)).sort((a, b) => a.from - b.from);
  const monthly = (y) => { let m = 0; for (const p of ph) if (y >= p.from) m = p.monthly || 0; return m; };
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const vals = Array.from({ length: N }, () => new Float64Array(n));
  const paid = [];
  let acc = start;
  for (let i = 0; i < N; i++) { acc += monthly(fromYear + i) * 12; paid.push(acc); }
  if (rs.length) {
    for (let k = 0; k < n; k++) {
      let v = start;
      for (let i = 0; i < N; i++) {
        const r = rs[Math.floor(rnd() * rs.length)];
        v = v * (1 + r) + monthly(fromYear + i) * 12 * Math.sqrt(1 + r);
        vals[i][k] = v;
      }
    }
  }
  const q = (a, p) => { const x = Array.from(a).sort((m, o) => m - o); return x[Math.floor(p * (x.length - 1))]; };
  return {
    years: Array.from({ length: N }, (_, i) => fromYear + i),
    paid,
    lo: vals.map((a) => Math.round(q(a, 0.1))),
    md: vals.map((a) => Math.round(q(a, 0.5))),
    hi: vals.map((a) => Math.round(q(a, 0.9))),
  };
}
