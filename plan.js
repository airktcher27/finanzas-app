// Plan de inversión en pesos (puro, sin navegador): asignación con todo en pesos, próxima compra en
// unidades enteras con comisión, precios estimados, exposición por región, comisiones y datos para la renta.
import { computePositions, sortOps } from './invest.js';

// ETF de EE. UU. que siguen el mismo índice: sirven para estimar cuánto se movió un ETF del MGC desde
// el último precio conocido (el plan gratis de Twelve Data trae EE. UU., no Londres).
export const PROXIES = { ISAC: 'ACWI', EIMI: 'IEMG', IJPA: 'EWJ', CSPX: 'IVV' };

// Reparto por región aproximado (en %): us = EE. UU., dev = otros desarrollados, em = emergentes.
// ISAC según la ficha de iShares del 16 dic 2026 (64,5 % EE. UU.). Editable en la app.
export const REGION_DEFAULTS = {
  ISAC: { us: 64.5, dev: 24.5, em: 11 },
  EIMI: { us: 0, dev: 0, em: 100 },
  IJPA: { us: 0, dev: 100, em: 0 },
  CSPX: { us: 100, dev: 0, em: 0 },
  VOO: { us: 100, dev: 0, em: 0 }, IVV: { us: 100, dev: 0, em: 0 }, SPY: { us: 100, dev: 0, em: 0 },
  VTI: { us: 100, dev: 0, em: 0 }, QQQ: { us: 100, dev: 0, em: 0 },
  VXUS: { us: 0, dev: 73, em: 27 },
  NU: { us: 0, dev: 0, em: 100 },
  NVDA: { us: 100, dev: 0, em: 0 }, META: { us: 100, dev: 0, em: 0 }, AAPL: { us: 100, dev: 0, em: 0 },
  MSFT: { us: 100, dev: 0, em: 0 }, GOOGL: { us: 100, dev: 0, em: 0 }, GOOG: { us: 100, dev: 0, em: 0 },
  AMZN: { us: 100, dev: 0, em: 0 }, TSLA: { us: 100, dev: 0, em: 0 },
};

export const TARGET_PRESETS = {
  p: { name: 'Principal (48 % EE. UU.)', targets: [{ symbol: 'ISAC', pct: 75 }, { symbol: 'EIMI', pct: 15 }, { symbol: 'IJPA', pct: 10 }] },
  v65: { name: '65 % EE. UU.', targets: [{ symbol: 'ISAC', pct: 100 }] },
  v75: { name: '75 % EE. UU.', targets: [{ symbol: 'ISAC', pct: 70 }, { symbol: 'CSPX', pct: 30 }] },
};

// Tarifa de trii (dic 2026): $12.500 + IVA = $14.875 por operación hasta $5.000.000; encima, 0,25 % + IVA.
export const FEE_DEFAULT = { fixed: 14875, upTo: 5000000, pct: 0.2975, minBuy: 1200000 };
export function feeFor(amount, cfg = FEE_DEFAULT) {
  if (!(amount > 0)) return 0;
  return amount <= cfg.upTo ? cfg.fixed : Math.round((amount * cfg.pct) / 100);
}

// Posiciones abiertas valoradas en pesos (las de dólares con la TRM de hoy). Sin TRM, las de dólares quedan fuera.
export function copRows(invRows, fxNow) {
  const rows = [];
  const missing = [];
  for (const r of invRows) {
    if (!r.open) continue;
    if (r.currency === 'COP') rows.push({ symbol: r.symbol, value: r.value, currency: 'COP', unit: r.hasPrice ? r.price : null });
    else if (fxNow > 0) rows.push({ symbol: r.symbol, value: Math.round((r.value / 100) * fxNow), currency: r.currency, unit: r.hasPrice ? Math.round((r.price / 100) * fxNow) : null });
    else missing.push(r.symbol);
  }
  return { rows, missing };
}

// Cuántas unidades enteras alcanzan con `cash` pagando la comisión.
export function unitsFor(cash, price, cfg = FEE_DEFAULT) {
  if (!(price > 0) || !(cash > 0)) return 0;
  let u = Math.floor(cash / price);
  while (u > 0 && u * price + feeFor(u * price, cfg) > cash) u -= 1;
  return u;
}

// Próxima compra: el ETF con objetivo que más pesos le faltan (contando el aporte), en unidades enteras.
// prices: { SÍMBOLO: pesos por unidad }. Devuelve null si no hay objetivos.
export function nextPurchase({ rows, targets, prices, cash, fee = FEE_DEFAULT }) {
  const ts = (targets || []).filter((t) => t.pct > 0);
  if (!ts.length) return null;
  const total = rows.reduce((a, r) => a + r.value, 0);
  const after = total + Math.max(0, cash || 0);
  const gaps = ts.map((t) => {
    const have = rows.filter((r) => r.symbol === t.symbol).reduce((a, r) => a + r.value, 0);
    return { symbol: t.symbol, target: t.pct, have, gap: (t.pct / 100) * after - have, price: prices[t.symbol] || null };
  }).sort((a, b) => b.gap - a.gap);
  const pick = gaps[0];
  const out = { symbol: pick.symbol, price: pick.price, gaps, units: 0, cost: 0, fee: 0, total: 0, leftover: cash || 0, pctFee: null, warn: null };
  if (!pick.price) { out.warn = 'sin-precio'; return out; }
  const units = unitsFor(cash, pick.price, fee);
  if (!units) { out.warn = 'no-alcanza'; out.need = pick.price + feeFor(pick.price, fee); return out; }
  const cost = units * pick.price;
  const f = feeFor(cost, fee);
  Object.assign(out, { units, cost, fee: f, total: cost + f, leftover: cash - cost - f, pctFee: f / cost });
  if (cash < fee.minBuy) out.warn = 'pequena';
  return out;
}

// Exposición por región sumando todo (filas en pesos). regions: overrides por símbolo.
export function exposure(rows, regions = {}) {
  const map = { ...REGION_DEFAULTS, ...regions };
  const out = { us: 0, dev: 0, em: 0, unknown: 0, total: 0, unknownSymbols: [] };
  for (const r of rows) {
    out.total += r.value;
    const w = map[r.symbol];
    if (!w) { out.unknown += r.value; out.unknownSymbols.push(r.symbol); continue; }
    const s = (w.us || 0) + (w.dev || 0) + (w.em || 0) || 100;
    out.us += (r.value * (w.us || 0)) / s;
    out.dev += (r.value * (w.dev || 0)) / s;
    out.em += (r.value * (w.em || 0)) / s;
  }
  const pct = (v) => (out.total > 0 ? (v / out.total) * 100 : 0);
  return { ...out, pct: { us: pct(out.us), dev: pct(out.dev), em: pct(out.em), unknown: pct(out.unknown) } };
}

// Comisiones y compras por año y moneda.
export function feesByYear(ops) {
  const out = {};
  for (const o of ops) {
    if (o.kind !== 'compra' && o.kind !== 'venta') continue;
    const y = o.date.slice(0, 4);
    const t = ((out[y] ||= {})[o.currency] ||= { fees: 0, bought: 0, trades: 0 });
    t.fees += o.fee || 0;
    t.trades += 1;
    if (o.kind === 'compra') t.bought += o.amount;
  }
  return out;
}

// Precio estimado: el último conocido movido como su índice de referencia y como el dólar.
export function estimatePrice({ anchorPrice, proxyAt, proxyNow, fxAt, fxNow }) {
  if (!(anchorPrice > 0 && proxyAt > 0 && proxyNow > 0 && fxAt > 0 && fxNow > 0)) return null;
  return Math.round(anchorPrice * (proxyNow / proxyAt) * (fxNow / fxAt));
}

// Prima: cuánto más caro está el precio del MGC que el valor del fondo (NAV en USD × TRM).
export function premium(pricePesos, navUsd, fx) {
  if (!(pricePesos > 0 && navUsd > 0 && fx > 0)) return null;
  return pricePesos / (navUsd * fx) - 1;
}

// Datos para la renta de un año: por símbolo, lo que tenías al 31 de diciembre (cantidad y costo fiscal),
// lo comprado y vendido en el año, la ganancia realizada y los dividendos.
// En pesos se toma como acciones del MGC (venta en principio exenta, art. 36-1); en dólares, del exterior.
export function taxYear(ops, year) {
  const end = `${year}-12-31`;
  const prevEnd = `${year - 1}-12-31`;
  const upTo = computePositions(ops.filter((o) => o.date <= end));
  const before = computePositions(ops.filter((o) => o.date <= prevEnd));
  const inYear = sortOps(ops.filter((o) => o.date.startsWith(String(year))));
  const rows = [];
  for (const p of upTo.values()) {
    const b = before.get(p.symbol);
    const mine = inYear.filter((o) => o.symbol === p.symbol);
    const sum = (k) => mine.filter((o) => o.kind === k).reduce((a, o) => a + o.amount, 0);
    const r = {
      symbol: p.symbol, currency: p.currency, qty: p.qty, cost: p.cost,
      // Costo en pesos de lo de dólares: lo pagado × TRM de cada compra (null si falta alguna TRM).
      costCop: p.currency === 'COP' ? p.cost : p.lots.some((l) => l.cop === null) ? null : Math.round(p.lots.reduce((a, l) => a + l.cop, 0)),
      bought: sum('compra'), sold: sum('venta'), dividends: sum('dividendo'),
      realized: p.realized - (b ? b.realized : 0),
      exempt: p.currency === 'COP',
    };
    if (r.qty > 0 || r.bought || r.sold || r.dividends) rows.push(r);
  }
  rows.sort((a, b) => a.currency.localeCompare(b.currency) || a.symbol.localeCompare(b.symbol));
  return rows;
}

// UVT por año (DIAN). 2027 es el valor del proyecto de resolución de nov. 2026.
export const UVT = { 2025: 49799, 2026: 52374, 2027: 55673 };

// Precio en pesos desde la cotización en Londres (USD) y la TRM. El dato de Londres manda: la estimación
// parte del último precio que escribiste y puede estar mal. Solo se descarta si está 3 veces lejos de la
// estimación (por ejemplo, llegó en peniques, que da 100 veces más).
export function lsePrice({ usd, fx, estimate }) {
  if (!(usd > 0 && fx > 0)) return null;
  const price = Math.round(usd * fx);
  const suspicious = estimate > 0 && (price / estimate > 3 || price / estimate < 1 / 3);
  return { price, suspicious };
}
