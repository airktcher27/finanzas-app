// Precios de acciones/ETF con Twelve Data (plan gratis: 8 consultas por minuto, 800 al día).
// La clave vive solo en este dispositivo. Si la consulta falla (sin conexión, clave mala,
// el navegador bloquea la petición), la app sigue funcionando con precios escritos a mano.

export const MAX_PER_CALL = 8;

const toMinor = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100 * 1e4) / 1e4 : null; // centavos, con decimales
};

// Interpreta la respuesta de /price. Con un solo símbolo llega {"price":"200.99"};
// con varios, {"VOO":{"price":"200.99"},"VXUS":{...}}; los errores llegan como
// {"code":401,"message":"...","status":"error"} (arriba o por símbolo).
export function parsePrices(json, symbols) {
  const prices = {};
  const errors = {};
  let fatal = null;
  if (!json || typeof json !== 'object') return { prices, errors, fatal: 'Respuesta inesperada del servicio de precios.' };
  const msgOf = (j) => {
    if (j.code === 401 || j.code === 403) return 'La clave de Twelve Data no es válida.';
    if (j.code === 429) return 'Llegaste al límite gratuito de consultas; espera un minuto.';
    return j.message ? String(j.message) : 'Error del servicio de precios.';
  };
  if (json.status === 'error' && !symbols.some((s) => json[s])) return { prices, errors, fatal: msgOf(json) };
  if (symbols.length === 1 && 'price' in json) {
    const p = toMinor(json.price);
    if (p) prices[symbols[0]] = p; else errors[symbols[0]] = 'Sin precio';
    return { prices, errors, fatal };
  }
  for (const s of symbols) {
    const j = json[s];
    if (!j) { errors[s] = 'Sin respuesta'; continue; }
    if (j.status === 'error') { errors[s] = msgOf(j); continue; }
    const p = toMinor(j.price);
    if (p) prices[s] = p; else errors[s] = 'Sin precio';
  }
  return { prices, errors, fatal };
}

// Devuelve { prices, errors, skipped, fatal }. `fetchImpl` se inyecta en las pruebas.
export async function fetchPrices(symbols, apiKey, fetchImpl = fetch) {
  const list = [...new Set(symbols)].filter(Boolean);
  const batch = list.slice(0, MAX_PER_CALL);
  const skipped = list.slice(MAX_PER_CALL);
  if (!batch.length) return { prices: {}, errors: {}, skipped, fatal: null };
  const url = `https://api.twelvedata.com/price?symbol=${encodeURIComponent(batch.join(','))}&apikey=${encodeURIComponent(apiKey)}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal });
    let json = null;
    try { json = await res.json(); } catch { /* cuerpo no es JSON */ }
    if (!json) return { prices: {}, errors: {}, skipped, fatal: `El servicio de precios respondió ${res.status}.` };
    return { ...parsePrices(json, batch), skipped };
  } catch (e) {
    const timeout = e && e.name === 'AbortError';
    return {
      prices: {}, errors: {}, skipped, network: true,
      fatal: timeout
        ? 'El servicio de precios tardó demasiado.'
        : 'No se pudo consultar el precio (sin conexión o el navegador bloqueó la consulta). Puedes escribirlo a mano.',
    };
  } finally {
    clearTimeout(timer);
  }
}

// TRM oficial (Superfinanciera, datos abiertos de Colombia): pesos por dólar vigente en `date`
// (fin de semana y festivos usan la del último día hábil). Sin clave. Devuelve { rate } o { error }.
export async function fetchTrm(date, fetchImpl = fetch) {
  const q = new URLSearchParams({
    $where: `vigenciadesde<='${date}T23:59:59.000'`,
    $order: 'vigenciadesde DESC',
    $limit: '1',
  });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetchImpl(`https://www.datos.gov.co/resource/32sa-8pi3.json?${q}`, { signal: ctl.signal });
    const json = await res.json();
    const rate = Array.isArray(json) && json[0] ? Number(json[0].valor) : NaN;
    if (!(rate > 0)) return { error: 'No se encontró la TRM de esa fecha.' };
    return { rate };
  } catch (e) {
    return { error: e && e.name === 'AbortError' ? 'La consulta de la TRM tardó demasiado.' : 'No se pudo consultar la TRM (sin conexión o bloqueada). Escríbela a mano.' };
  } finally {
    clearTimeout(timer);
  }
}

// Historial diario de cierres (time_series): 1 crédito por símbolo. Devuelve
// { series: { SÍMBOLO: [[fecha, cierre en centavos], ...] (de la más vieja a la más nueva) }, errors, fatal }.
export function parseSeries(json, symbols) {
  const series = {};
  const errors = {};
  if (!json || typeof json !== 'object') return { series, errors, fatal: 'Respuesta inesperada del servicio de precios.' };
  const msgOf = (j) => (j.code === 401 || j.code === 403 ? 'La clave de Twelve Data no es válida.'
    : j.code === 429 ? 'Llegaste al límite gratuito de consultas; espera un minuto.' : j.message ? String(j.message) : 'Error del servicio de precios.');
  if (json.status === 'error' && !symbols.some((s) => json[s])) {
    // Con un solo símbolo, un error que no es de clave ni de límite es de ese símbolo.
    if (symbols.length === 1 && ![401, 403, 429].includes(json.code)) return { series, errors: { [symbols[0]]: msgOf(json) }, fatal: null };
    return { series, errors, fatal: msgOf(json) };
  }
  const one = (j) => (j.values || [])
    .map((v) => [String(v.datetime).slice(0, 10), Math.round(Number(v.close) * 100 * 1e4) / 1e4])
    .filter(([d, c]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && c > 0)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const get = (s) => (symbols.length === 1 && json.values ? json : json[s]);
  for (const s of symbols) {
    const j = get(s);
    if (!j) { errors[s] = 'Sin respuesta'; continue; }
    if (j.status === 'error') { errors[s] = msgOf(j); continue; }
    const arr = one(j);
    if (arr.length) series[s] = arr; else errors[s] = 'Sin datos';
  }
  return { series, errors, fatal: null };
}

export async function fetchSeries(symbols, startDate, apiKey, fetchImpl = fetch) {
  const list = [...new Set(symbols)].filter(Boolean);
  const batch = list.slice(0, MAX_PER_CALL);
  const skipped = list.slice(MAX_PER_CALL);
  if (!batch.length) return { series: {}, errors: {}, skipped, fatal: null };
  const q = new URLSearchParams({ symbol: batch.join(','), interval: '1day', start_date: startDate, outputsize: '5000', apikey: apiKey });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetchImpl(`https://api.twelvedata.com/time_series?${q}`, { signal: ctl.signal });
    let json = null;
    try { json = await res.json(); } catch { /* no es JSON */ }
    if (!json) return { series: {}, errors: {}, skipped, fatal: `El servicio de precios respondió ${res.status}.` };
    return { ...parseSeries(json, batch), skipped };
  } catch (e) {
    return { series: {}, errors: {}, skipped, network: true,
      fatal: e && e.name === 'AbortError' ? 'El servicio de precios tardó demasiado.' : 'No se pudo consultar el historial de precios (sin conexión o bloqueado).' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Alpha Vantage: ETF irlandeses en la Bolsa de Londres (plan gratis: 25 consultas al día) ----------
// Se pide GLOBAL_QUOTE de SIMBOLO.LON, una consulta por símbolo. Para las líneas en dólares (ISAC, EIMI,
// IJPA, CSPX) el precio llega en USD y es casi el valor del fondo (NAV).
export const LSE_SYMBOLS = { ISAC: 'ISAC.LON', EIMI: 'EIMI.LON', IJPA: 'IJPA.LON', CSPX: 'CSPX.LON' };

// Interpreta una respuesta de GLOBAL_QUOTE. Devuelve { usd, day } o { error } o { fatal }.
export function parseAvQuote(json) {
  if (!json || typeof json !== 'object') return { error: 'Respuesta inesperada' };
  const info = json.Information || json.Note;
  if (info) return /api key|apikey|invalid/i.test(info) && !/rate|per day|limit/i.test(info)
    ? { fatal: 'La clave de Alpha Vantage no es válida.' }
    : { fatal: 'Se acabaron las consultas gratis de Alpha Vantage por hoy (25 al día).' };
  if (json['Error Message']) return /apikey|api key/i.test(json['Error Message']) ? { fatal: 'La clave de Alpha Vantage no es válida.' } : { error: 'Símbolo no encontrado en Londres' };
  const q = json['Global Quote'];
  if (!q || !Object.keys(q).length) return { error: 'Símbolo no encontrado en Londres' };
  const usd = Number(q['05. price']);
  if (!(Number.isFinite(usd) && usd > 0)) return { error: 'Sin precio' };
  return { usd, day: String(q['07. latest trading day'] || '') };
}

// Devuelve { quotes: { ISAC: { usd, day } }, errors, fatal }. Consulta uno por uno y para al primer error grave.
export async function fetchLseQuotes(symbols, apiKey, fetchImpl = fetch) {
  const quotes = {};
  const errors = {};
  let fatal = null;
  for (const s of [...new Set(symbols)].filter((x) => LSE_SYMBOLS[x])) {
    const q = new URLSearchParams({ function: 'GLOBAL_QUOTE', symbol: LSE_SYMBOLS[s], apikey: apiKey });
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 15000) : null;
    try {
      const res = await fetchImpl(`https://www.alphavantage.co/query?${q}`, ctl ? { signal: ctl.signal } : {});
      const r = parseAvQuote(await res.json());
      if (r.fatal) { fatal = r.fatal; break; }
      if (r.error) errors[s] = r.error; else quotes[s] = r;
    } catch {
      fatal = 'No se pudo conectar con Alpha Vantage (sin internet o el navegador bloqueó la consulta).';
      break;
    } finally { if (t) clearTimeout(t); }
  }
  return { quotes, errors, fatal };
}
