// Bandeja «Por revisar» (puro, sin navegador): leer avisos de los bancos (notificaciones, SMS, texto
// compartido o pegado), sacar monto, tipo, comercio y fecha, sugerir cuenta y categoría, y emparejar
// las transferencias entre tus propias cuentas. Nada de esto se guarda solo: tú aceptas cada aviso.
import { parseAmount } from './money.js';
import { fold, merchantKey, ruleFor } from './importer.js';

// Bancos y billeteras que reconoce por nombre de la app, remitente o texto del aviso.
export const FUENTES = [
  { id: 'nequi', nombre: 'Nequi', claves: ['nequi'] },
  { id: 'nu', nombre: 'Nu', claves: ['nubank', 'nu colombia', 'banco nu', 'cajita', 'nu'] },
  { id: 'rappi', nombre: 'Rappi', claves: ['rappipay', 'rappicard', 'rappi'] },
  { id: 'daviplata', nombre: 'Daviplata', claves: ['daviplata'] },
  { id: 'bancolombia', nombre: 'Bancolombia', claves: ['bancolombia'] },
  { id: 'davivienda', nombre: 'Davivienda', claves: ['davivienda'] },
  { id: 'hapi', nombre: 'Hapi', claves: ['hapi'] },
];

const palabra = (t, w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t);

export function fuenteDe(app, texto) {
  for (const src of [fold(app), fold(texto)]) {
    if (!src) continue;
    for (const f of FUENTES) if (f.claves.some((c) => palabra(src, c))) return f.id;
  }
  return '';
}

// Avisos que nunca se guardan: códigos de verificación, claves, publicidad sin monto.
const SECRETO_RE = /\b(codigo|clave|contrasena|otp|token|pin)\b/;
export const esSecreto = (texto) => SECRETO_RE.test(fold(texto));

const INGRESO_RE = /\b(recibiste|te (enviaron|envio|llego|llegaron|consignaron|abonaron|transfirieron|pagaron)|recibido|ingreso|ingresaron|abono a tu|consignacion|devolucion|reembolso|reversion|reverso|cashback|te devolvimos|rendimientos?)\b/;
const GASTO_RE = /\b(compraste|compra|pagaste|pago|enviaste|envio|transferiste|transferencia|retiraste|retiro|debito|debitamos|cargo|cobro|cobramos|suscripcion|recargaste)\b/;
// Movimiento ya hecho, en pasado (no publicidad del tipo «paga con tu tarjeta»).
const HECHO_RE = /\b(recibiste|te (llego|enviaron|consignaron|abonaron|transfirieron|pagaron)|enviaste|compraste|pagaste|transferiste|retiraste|recargaste)\b/;
const CREDITO_RE = /\b(tarjeta de credito|credito|tc|cuotas?)\b/;
const DEBITO_RE = /\b(tarjeta debito|tarjeta de debito|debito|cuenta|bolsillo|cajita|saldo)\b/;

// Montos: "$12.500", "$ 12,500.00", "COP 12.500", "12.500 pesos", "US$ 9,99", "USD 10".
const MONTO_RE = /(US\$|USD|U\$S)\s?([\d][\d.,]*)|(\$|COP)\s?([\d][\d.,]*)|([\d][\d.,]*)\s?(COP|pesos|USD|dolares)\b/i;

// Sin símbolo: una cifra con separador de miles («1.181.700,00»), solo si no hay otra cosa.
const CIFRA_RE = /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)(?![\d.,]*\d)/;

export function montoDe(texto) {
  const t = String(texto || '').replace(/[\uFF04\uFE69]/g, '$');
  let m = MONTO_RE.exec(t);
  if (!m) {
    const c = CIFRA_RE.exec(t);
    if (!c) return null;
    m = [c[0], undefined, undefined, undefined, undefined, c[1], undefined];
    m.index = c.index;
  }
  const usd = !!m[1] || /usd|dolares/i.test(m[6] || '');
  const cifra = (m[2] || m[4] || m[5] || '').replace(/[.,]$/, '');
  const currency = usd ? 'USD' : 'COP';
  const amount = parseAmount(cifra, currency);
  if (!amount || amount <= 0) return null;
  return { amount, currency, index: m.index, length: m[0].length };
}

// Comercio o persona: lo que sigue a "en", "a", "de" o "para" cerca del monto.
const CORTE = /\s+(por|con|el|la|desde|hoy|ayer|a las|el dia|fecha|ref|referencia|aprobad[ao]|exitos[ao]|en (su|tu) (cuenta|bolsillo|llave))\b|[.,;:!|()\n]|\s+-\s+|$/i;
function comercioDe(texto, monto) {
  const t = String(texto || '').replace(/\s+/g, ' ');
  const zonas = monto ? [t.slice(monto.index + monto.length), t.slice(0, monto.index)] : [t];
  for (const z of zonas) {
    const m = /\b(?:en|a|de|para)\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9*][^]*)/i.exec(z);
    if (!m) continue;
    const resto = m[1];
    const corte = CORTE.exec(resto);
    const nombre = (corte ? resto.slice(0, corte.index) : resto).trim().replace(/\s+/g, ' ');
    const f = fold(nombre);
    if (nombre.length < 2 || /^(tu|su|la|el|tus|sus)\b/.test(f) || /^\d/.test(f)) continue;
    return nombre.slice(0, 60);
  }
  return '';
}

// Banco de destino: "en su cuenta de Nequi", "a tu cuenta Nu", "a su llave de Rappi". Ese banco no es
// el que manda el aviso (Nu avisa que enviaste plata a una cuenta de Nequi).
const DESTINO_RE = /\b(?:en|a)\s+(?:su|tu)\s+(?:cuenta|bolsillo|llave|deposito)\s+(?:de\s+|en\s+)?([^.;|\n]{2,40})/i;
function destinoDe(texto) {
  const m = DESTINO_RE.exec(String(texto || ''));
  return m ? { id: fuenteDe('', m[1]), frase: m[0] } : { id: '', frase: '' };
}

// Lee un aviso. Devuelve null si es un código o clave, o si no trae monto ni parece un movimiento.
// Un movimiento claro sin monto legible («Recibiste … en tu cuenta») entra con monto 0, para completarlo.
export function leerAviso({ texto = '', titulo = '', app = '', fecha = '' } = {}) {
  const todo = [titulo, texto].filter(Boolean).join('. ');
  if (!todo.trim() || esSecreto(todo)) return null;
  const f = fold(todo);
  const ingreso = INGRESO_RE.test(f);
  const gasto = GASTO_RE.test(f);
  const monto = montoDe(texto) || montoDe(titulo) || (HECHO_RE.test(f) ? { amount: 0, currency: 'COP', index: 0, length: 0, falta: true } : null);
  if (!monto) return null;
  const base = montoDe(texto) || monto.falta ? texto : titulo;
  const kind = ingreso && !/\b(compraste|pagaste|enviaste|transferiste|retiraste)\b/.test(f) ? 'ingreso' : 'gasto';
  const destino = destinoDe(todo);
  const tarjeta = CREDITO_RE.test(f) && !/\bpago (de|a) (tu )?tarjeta\b/.test(f) ? 'credito' : DEBITO_RE.test(f) ? 'debito' : '';
  return {
    kind,
    amount: monto.amount,
    currency: monto.currency,
    sinMonto: !!monto.falta,
    comercio: comercioDe(base, montoDe(base)) || (base === titulo ? comercioDe(texto, null) : ''),
    fuente: fuenteDe(app, destino.frase ? todo.replace(destino.frase, ' ') : todo),
    destino: destino.id,
    tarjeta,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : '',
    seguro: ingreso || gasto,
  };
}

// Un texto pegado o un archivo de la macro → lista de avisos { fecha, app, titulo, texto }.
// Formato de la macro: "AAAA-MM-DD HH:MM[:SS]|App|Título|Texto" (una línea por aviso).
// Si la macro no puso salto de línea, los avisos vienen pegados: se parte antes de cada "fecha|".
// Una línea que no empieza por fecha se suma al aviso anterior. Sin formato, todo es un solo aviso.
const LINEA_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?\s*\|/;
const PEGADOS_RE = /\s+(?=\d{4}-\d{1,2}-\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?\s*\|)/g;
export function partirLote(texto) {
  const lineas = String(texto || '').replace(/^﻿/, '').replace(PEGADOS_RE, '\n').split(/\r\n|[\r\n\u0085\u2028\u2029]/);
  if (!lineas.some((l) => LINEA_RE.test(l))) {
    const t = lineas.join('\n').trim();
    return t ? [{ fecha: '', app: '', titulo: '', texto: t }] : [];
  }
  const out = [];
  for (const l of lineas) {
    const m = LINEA_RE.exec(l);
    if (m) {
      const partes = l.split('|');
      const fecha = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      out.push({ fecha, hora: m[4] ? `${m[4].padStart(2, '0')}:${m[5]}` : '', app: (partes[1] || '').trim(), titulo: (partes[2] || '').trim(), texto: partes.slice(3).join('|').trim().replace(/…$/, '') });
    } else if (out.length && l.trim()) {
      out[out.length - 1].texto += ' ' + l.trim();
    } else if (l.trim()) {
      out.push({ fecha: '', hora: '', app: '', titulo: '', texto: l.trim() });
    }
  }
  return out.filter((a) => a.texto || a.titulo);
}

// Id estable del aviso: el mismo aviso pegado dos veces no se repite.
// Un aviso guardado cuyo texto son en realidad varias líneas de la macro (leído mal antes de 0.15.2).
export function mezclado(r) {
  const partes = partirLote(r.texto || '');
  return partes.length > 1 || (partes.length === 1 && !!partes[0].fecha) ? partes : null;
}

export function idAviso(a) {
  const s = [a.fecha, a.hora || '', fold(a.app), fold(a.titulo), fold(a.texto)].join('|');
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = (Math.imul(h2, 31) + c) >>> 0;
  }
  return 'b-' + h1.toString(36) + h2.toString(36);
}

// Cuenta sugerida: la que lleva el nombre del banco, del tipo que dice el aviso y en su moneda.
export function sugerirCuenta(lectura, accounts) {
  const vivas = accounts.filter((a) => !a.archived);
  const f = FUENTES.find((x) => x.id === lectura.fuente);
  let best = null;
  let bestScore = 0;
  for (const a of vivas) {
    const n = fold(a.name);
    let s = 0;
    if (f && f.claves.some((c) => palabra(n, c))) s += 4;
    if (a.currency === lectura.currency) s += 1; else s -= 3;
    if (lectura.tarjeta === 'credito' && a.type === 'credito') s += 2;
    if (lectura.tarjeta === 'debito' && a.type !== 'credito') s += 2;
    if (!lectura.tarjeta && a.type === 'credito') s -= 1;
    if (a.type === 'inversion') s -= 2;
    if (a.type === 'ahorro' && !/cajita|ahorro|bolsillo/.test(fold(lectura.comercio))) s -= 1;
    if (s > bestScore) { best = a; bestScore = s; }
  }
  return bestScore >= 4 ? best : null;
}

// Categoría sugerida: tus reglas por comercio (las mismas que aprende el importador).
export function sugerirCategoria(lectura, rules, cats) {
  if (!lectura.comercio) return '';
  const r = ruleFor(lectura.comercio, rules) || ruleFor(merchantKey(lectura.comercio), rules);
  if (!r) return '';
  const c = cats.find((x) => x.id === r.categoryId);
  return c && c.kind === lectura.kind ? c.id : '';
}
export const patronDe = (comercio) => merchantKey(comercio);

// ¿El comercio es una de tus cuentas? ("Enviaste $50.000 a Nequi" desde Nu) → posible transferencia.
export function cuentaPropiaEn(lectura, accounts, desdeId) {
  if (lectura.kind === 'gasto' && lectura.destino) {
    const d = sugerirCuenta({ ...lectura, fuente: lectura.destino, tarjeta: 'debito', comercio: '' }, accounts.filter((a) => a.id !== desdeId));
    if (d) return d;
  }
  const c = fold(lectura.comercio);
  if (!c) return null;
  for (const a of accounts) {
    if (a.archived || a.id === desdeId) continue;
    const n = fold(a.name);
    const f = FUENTES.find((x) => x.claves.some((k) => palabra(n, k)));
    if (palabra(c, n) || (f && f.claves.some((k) => palabra(c, k)))) return a;
  }
  return null;
}

const dia = (s) => Date.parse(s + 'T00:00:00Z') / 864e5;

// Empareja un gasto y un ingreso del mismo monto, en cuentas distintas, a ±1 día: es una
// transferencia entre tus cuentas que llegó como dos avisos. Devuelve [[idGasto, idIngreso], ...].
export function emparejar(items) {
  const usados = new Set();
  const pares = [];
  const gastos = items.filter((x) => x.kind === 'gasto' && x.accountId);
  const ingresos = items.filter((x) => x.kind === 'ingreso' && x.accountId);
  for (const g of gastos) {
    if (!g.amount) continue;
    const i = ingresos.find((x) => !usados.has(x.id) && x.accountId !== g.accountId && x.amount === g.amount && x.currency === g.currency
      && Math.abs(dia(x.fecha) - dia(g.fecha)) <= 1);
    if (i) { usados.add(i.id); usados.add(g.id); pares.push([g.id, i.id]); }
  }
  return pares;
}

// Avisos ya revisados (aceptados o descartados) que se pueden limpiar: más de 30 días.
export function limpiables(registros, ahora = Date.now()) {
  return registros.filter((r) => r.col === 'bandeja' && !r.deleted && r.estado !== 'pendiente' && ahora - (r.revisado || r.recibido || 0) > 30 * 864e5);
}
