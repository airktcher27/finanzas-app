import { openStore } from './comun/store.js';
import { createGithub } from './comun/github.js';
import { runSync, exportEncrypted, importEncrypted, CAP_GZ } from './comun/sync.js';
import { decryptJson, deriveKey } from './comun/crypto.js';
import { decodeBytes, parseCSV, guessMapping, buildRows, markDuplicates, merchantKey, ruleFor } from './importer.js';
import { trashGroups, purgeable, restorePlan, versionSummary, TRASH_DAYS } from './trash.js';
import { SyncError } from './comun/errors.js';
import { parseAmount, formatMoney, toInput, dec, CURRENCIES, setMoneyHidden, moneyHidden } from './money.js';
import {
  live, accountBalances, filterMovs, monthTotals, netSummary, todayStr, monthOf, shiftMonth,
  debtFlows, debtRemaining, debtIsDone, debtTotals, debtsByPerson, personKey, searchMovs, listTotals, monthEnd, interestMovs, activeInstallments, installmentPlan, hasCuotas, addDays, cardCycle,
  categoryTotals, lastMonths, monthSeries, netWorthPoints, budgetState,
  savingsMonth, savingsYear, goalTargets, yearNeeded,
} from './ledger.js';
import { normSymbol, parseQty, computePositions, firstOversold, valuePositions, invFlows } from './invest.js';
import { fetchPrices, fetchTrm, fetchSeries, fetchLseQuotes } from './prices.js';
import { rankedBars, groupedColumns, lineChart, columnsTarget, tableView, hideTip, multiLine } from './charts.js';
import { BENCHMARKS, benchName, actualResult, benchmarkResult, sampleDates, historyLines, allocation, contributionPlan, OTHER, closeOn } from './portfolio.js';
import { PROXIES, REGION_DEFAULTS, TARGET_PRESETS, FEE_DEFAULT, copRows, nextPurchase, exposure, feesByYear, estimatePrice, premium, taxYear, UVT, lsePrice } from './plan.js';
import { SIM_ETFS, PARTIAL, VARIANTS, histRows, mix, variantReturns, yearFlows, yearCompare, project } from './simulador.js';
import { DEFAULT_CATEGORIES, SUGGESTED_ACCOUNTS, ACCOUNT_TYPES } from './defaults.js';
import { renderProfesion } from './vista-profesion.js';
import { abrirBandeja, agregarAvisos, resultadoTexto, limpiezaBandeja, tarjetaResumen, pendientes } from './vista-bandeja.js';
import { partirLote } from './bandeja.js';

const VERSION = '0.19.1 (precios de Londres)';
const PX_KEY = 'finanzas.twelve';
const AV_KEY = 'finanzas.alphavantage';
const CFG_KEY = 'finanzas.cfg';
const $ = (s) => document.querySelector(s);

let store;
let deviceId;
let syncing = false;
let syncTimer = null;
const ui = { tab: 'resumen', month: monthOf(todayStr()), filterAccount: '', data: null, rMonth: monthOf(todayStr()), rCur: 'COP', debtPerson: '', q: '', fKind: '', fCat: '', period: 'mes', from: '', to: '', showFilters: false, selecting: false, sel: new Set(), searchFocus: false, pxMsg: '', pxBusy: false, lastPxTry: 0, fxMsg: '', fxBusy: false, lastFxTry: 0 };

// ---------- Ayudantes de DOM ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const opt = (value, label, selected) => h('option', { value, selected: !!selected }, label);

function openSheet(content) {
  const dlg = $('#sheet');
  $('#sheet-body').replaceChildren(content);
  if (!dlg.open) dlg.showModal();
}
function closeSheet() {
  const dlg = $('#sheet');
  if (dlg.open) dlg.close();
}

// ---------- Configuración (solo en este dispositivo) ----------
function loadCfg() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch { return {}; }
}
function saveCfg(c) { localStorage.setItem(CFG_KEY, JSON.stringify(c)); }
function isConfigured() {
  const c = loadCfg();
  return !!(c.owner && c.repo && c.token);
}

// ---------- Estado ----------
// El texto entra como aviso (movimiento.js); con check: true, un check que se dibuja (sincronizado).
const CHECK = '<svg class="check-ok" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path class="mv-trazo" pathLength="1" d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function setStatus(text, kind = '', { check = false } = {}) {
  const el = $('#status');
  el.className = 'status ' + kind;
  const aviso = h('span', { class: 'mv-aviso', text });
  if (check) aviso.insertAdjacentHTML('afterbegin', CHECK);
  el.replaceChildren(aviso);
}

function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'hace unos segundos';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const hh = Math.round(m / 60);
  if (hh < 24) return `hace ${hh} h`;
  return `hace ${Math.round(hh / 24)} d`;
}

async function showIdleStatus() {
  if (!isConfigured()) {
    setStatus('Sin configurar: ve a Ajustes para activar la sincronización.', 'warn');
    return;
  }
  const last = await store.getMeta('lastSync');
  setStatus(last ? `Última sincronización ${timeAgo(last)}.` : 'Aún no has sincronizado.', last ? 'ok' : 'warn');
}

function errorMessage(e) {
  switch (e.code) {
    case 'WRONG_KEY': return 'Contraseña incorrecta.';
    case 'BAD_TOKEN': return 'El token es inválido o venció. Crea uno nuevo en GitHub.';
    case 'REPO_NOT_FOUND':
    case 'FORBIDDEN':
    case 'HTTP':
    case 'CONFLICT':
    case 'BAD_FILE': return e.message;
    default:
      if (e instanceof TypeError) return 'Sin conexión. Los cambios quedan guardados y se sincronizarán después.';
      return 'Error: ' + (e.message || e);
  }
}

// ---------- Diálogo de contraseña ----------
function askPassphrase({ isNew, title, text }) {
  return new Promise((resolve) => {
    const dlg = $('#pass-dialog');
    const p1 = $('#pass-1');
    const p2 = $('#pass-2');
    const err = $('#pass-error');
    $('#pass-title').textContent = title || (isNew ? 'Crea una contraseña de cifrado' : 'Contraseña de cifrado');
    $('#pass-text').textContent =
      text ||
      (isNew
        ? 'Cifra tus datos antes de subirlos. Si la pierdes, no se pueden recuperar. Usa la misma en todos tus dispositivos.'
        : 'Es la contraseña con la que se cifraron los datos.');
    $('#pass-2-wrap').hidden = !isNew;
    p2.required = !!isNew;
    p1.value = '';
    p2.value = '';
    err.hidden = true;

    const form = $('#pass-form');
    const cancel = $('#pass-cancel');
    const cleanup = () => {
      form.removeEventListener('submit', onSubmit);
      cancel.removeEventListener('click', onCancel);
      dlg.removeEventListener('cancel', onCancel);
    };
    const onSubmit = (ev) => {
      ev.preventDefault();
      if (isNew && p1.value !== p2.value) {
        err.textContent = 'Las contraseñas no coinciden.';
        err.hidden = false;
        return;
      }
      if (isNew && p1.value.length < 8) {
        err.textContent = 'Usa al menos 8 caracteres.';
        err.hidden = false;
        return;
      }
      const v = p1.value;
      cleanup();
      dlg.close();
      resolve(v);
    };
    const onCancel = (ev) => {
      if (ev) ev.preventDefault();
      cleanup();
      dlg.close();
      resolve(null);
    };
    form.addEventListener('submit', onSubmit);
    cancel.addEventListener('click', onCancel);
    dlg.addEventListener('cancel', onCancel);
    dlg.showModal();
    p1.focus();
  });
}

// ---------- Datos ----------
async function saveRecords(list) {
  const t = Date.now();
  for (const r of list) {
    r.updatedAt = t;
    r.dev = deviceId;
  }
  await store.putRecords(list);
  await conVida(render);
  scheduleSync();
}
const saveRecord = (r) => saveRecords([r]);

// Categorías iniciales con id fijo y updatedAt 0: cualquier edición real las supera
// y dos dispositivos no las duplican.
// Cada dispositivo deja constancia de su versión y de que entiende el formato comprimido.
async function registerDevice() {
  const all = await store.getAllRecords();
  const me = all.find((r) => r.col === 'dispositivos' && r.id === deviceId);
  if (me && me.version === VERSION && Date.now() - (me.seenAt || 0) < 7 * 864e5) return;
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const rec = { col: 'dispositivos', id: deviceId, caps: [CAP_GZ], version: VERSION, name: `${os} · ${br}`, seenAt: Date.now(), deleted: false };
  rec.updatedAt = Date.now();
  rec.dev = deviceId;
  await store.putRecords([rec]);
}

// Quita los datos de lo que lleva más de 30 días en la papelera (o de todo, al vaciarla).
async function purgeTrash(everything) {
  const list = purgeable(await store.getAllRecords(), Date.now(), everything);
  if (!list.length) return;
  if (everything) await saveRecords(list);
  else await store.putRecords(list);
}

async function seedDefaults() {
  if ((await store.getMeta('seededCats')) === 3) return;
  const all = await store.getAllRecords();
  const have = new Set(all.filter((r) => r.col === 'categorias').map((r) => r.id));
  const recs = DEFAULT_CATEGORIES.filter((c) => !have.has(c.id)).map((c, i) => ({
    col: 'categorias', id: c.id, name: c.name, kind: c.kind, archived: false, deleted: false, order: i, updatedAt: 0, dev: '',
  }));
  await store.putRecords(recs);
  await store.setMeta('seededCats', 3);
}

async function loadData() {
  const all = await store.getAllRecords();
  const accounts = live(all, 'cuentas').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const cats = live(all, 'categorias').sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'es'));
  const realMovs = live(all, 'movs');
  const liveAccById = new Map(live(all, 'cuentas').map((a) => [a.id, a]));
  const movs = [...realMovs, ...interestMovs(realMovs, liveAccById, todayStr())];
  const debts = live(all, 'deudas').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const debtIds = new Set(debts.map((x) => x.id));
  const abonos = live(all, 'abonos').filter((a) => debtIds.has(a.debtId));
  const ops = live(all, 'inv');
  const trash = trashGroups(all);
  const allAccounts = new Map(all.filter((r) => r.col === 'cuentas').map((r) => [r.id, r]));
  const compactRec = all.find((r) => r.col === 'config' && r.id === 'compactacion' && !r.deleted) || null;
  const prices = new Map(live(all, 'precios').map((r) => [r.symbol, r]));
  const flows = [...debtFlows(debts, abonos), ...invFlows(ops)];
  const fx = prices.get('USDCOP') || null;
  const infl = live(all, 'config').find((r) => r.id === 'inflacion') || null;
  const inv = valuePositions(computePositions(ops), prices, {
    fxNow: fx ? fx.price : 0, annual: infl && infl.annual !== null && infl.annual !== undefined ? infl.annual : null, today: todayStr(),
  });
  const budgets = live(all, 'presupuestos');
  const benchCfg = live(all, 'config').find((r) => r.id === 'benchmarks') || null;
  const allocCfg = live(all, 'config').find((r) => r.id === 'asignacion') || null;
  const simCfg = live(all, 'config').find((r) => r.id === 'simulador') || null;
  const planCfg = live(all, 'config').find((r) => r.id === 'plan') || null;
  const rules = live(all, 'reglas');
  const importProfiles = new Map(live(all, 'config').filter((r) => r.id.startsWith('import-')).map((r) => [r.id.slice(7), r]));
  const goals = live(all, 'metas');
  const profesion = all.filter((r) => r.col === 'profesion' && !r.deleted);
  const bandeja = all.filter((r) => r.col === 'bandeja');
  const cycles = new Map();
  for (const a of accounts) {
    if (a.type !== 'credito' || a.archived) continue;
    const c = cardCycle(a, movs, flows, todayStr());
    if (c) cycles.set(a.id, c);
  }
  return {
    accounts,
    cats,
    movs,
    realMovs,
    installments: activeInstallments(realMovs, liveAccById, todayStr()),
    debts,
    abonos,
    flows,
    ops,
    prices,
    trash,
    allAccounts,
    compactRec,
    fx,
    infl,
    inv,
    budgets,
    benchCfg,
    allocCfg,
    simCfg,
    planCfg,
    rules,
    importProfiles,
    goals,
    profesion,
    bandeja,
    cycles,
    debtTot: debtTotals(debts, abonos),
    balances: accountBalances(accounts, movs, flows),
    accById: new Map(accounts.map((a) => [a.id, a])),
    catById: new Map(cats.map((c) => [c.id, c])),
  };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return cap(new Date(y, mo - 1, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }));
};
const dayLabel = (ds) => {
  const [y, mo, d] = ds.split('-').map(Number);
  return cap(new Date(y, mo - 1, d).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }));
};

// ---------- Vista (preferencias de este dispositivo) ----------
const VIEW_KEY = 'finanzas.view';
const TOGGLE_TABS = [['movs', 'Movimientos'], ['inv', 'Inversiones'], ['deudas', 'Deudas'], ['reportes', 'Reportes'], ['pro', 'Profesión']];
const INV_SECTIONS = [['inv-bench', 'Comparar con un índice'], ['inv-alloc', 'Asignación y próxima compra'], ['inv-exp', 'Exposición por región'], ['inv-renta', 'Para la declaración de renta'], ['inv-sim', 'Tu año frente a la historia'], ['inv-proj', 'Proyección con aportes']];
const TOGGLE_SECTIONS = [['savings', 'Meta de ahorro'], ['cuotas', 'Compras a cuotas'], ['due', 'Vencimientos']];
function getView() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(VIEW_KEY)); } catch { /* sin almacenamiento */ }
  return { hiddenTabs: [], hiddenSections: [], hiddenCurrencies: [], ...(v || {}) };
}
// Apariencia: estilo del sistema de diseño "Apps de Mateo" (Sereno, Daylight, Panel; colores en temas.css)
// y modo (auto/claro/oscuro/negro). El estilo elegido aquí se comparte con tus otras apps en este dispositivo.
const ESTILOS = {
  sereno: { name: 'Sereno', muestra: ['#f2ede3', '#33452f', '#dce3d0', '#fbf8f2'], letra: 'Fraunces, Georgia, serif', peso: 400,
    fuentes: 'family=Fraunces:opsz,wght@9..144,400;9..144,500&family=Manrope:wght@400;500;600;700' },
  daylight: { name: 'Daylight', muestra: ['#f7f5f0', '#7c84d6', '#f7de7e', '#1d2252'], letra: 'Outfit, system-ui, sans-serif', peso: 500,
    fuentes: 'family=Outfit:wght@300;400;500;600' },
  panel: { name: 'Panel', muestra: ['#161714', '#ee6b2f', '#d6d9c2', '#2e2f29'], letra: "'Space Grotesk', system-ui, sans-serif", peso: 600,
    fuentes: 'family=Space+Grotesk:wght@400;500;600;700&family=DotGothic16' },
  gatitos: { name: 'Gatitos', muestra: ['#fbf7f0', '#1e1b33', '#f9c393', '#ffffff'], letra: 'Fredoka, Nunito, sans-serif', peso: 600,
    fuentes: 'family=Fredoka:wght@400;500;600;700&family=Nunito:wght@400;600;700;800' },
  tinta: { name: 'Tinta', muestra: ['#ffffff', '#111111', '#e4e3de', '#111111'], letra: 'Montserrat, Nunito, sans-serif', peso: 800,
    fuentes: 'family=Montserrat:wght@500;600;700;800&family=Nunito:wght@400;600;700;800' },
  // Sobrio viene de la base común (js/apariencia.js); su fuente va dentro de la app, sin Google Fonts.
  sobrio: (() => {
    const e = (window.Apariencia && window.Apariencia.ESTILO_SOBRIO) || { nombre: 'Sobrio', muestra: ['#edf4fd', '#12161b', '#d4e6ff', '#ffffff'], letra: "'Plus Jakarta Sans', system-ui, sans-serif", peso: 700 };
    return { name: e.nombre, muestra: e.muestra, letra: e.letra, peso: e.peso, fuentes: null };
  })(),
};
function estiloActual(v = getView()) {
  let compartido = null;
  try { compartido = localStorage.getItem('apps:estilo'); } catch { /* sin almacenamiento */ }
  const e = v.estilo || compartido;
  return ESTILOS[e] ? e : 'sereno';
}
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
// 'black' (Negro) es el oscuro con fondo negro puro para pantallas OLED.
const isDark = (v) => v.theme === 'dark' || v.theme === 'black' || (v.theme !== 'light' && darkMQ.matches);
function applyTheme() {
  const v = getView();
  const root = document.documentElement;
  const estilo = estiloActual(v);
  root.dataset.estilo = estilo;
  root.dataset.modo = v.theme === 'black' ? 'negro' : isDark(v) ? 'oscuro' : 'claro';
  const link = document.getElementById('fuentes-estilo');
  const fuentes = ESTILOS[estilo].fuentes;
  if (link && fuentes) {
    const href = `https://fonts.googleapis.com/css2?${fuentes}&display=swap`;
    if (link.href !== href) link.href = href;
  } else if (link) link.removeAttribute('href');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#f2ede3';
}
darkMQ.addEventListener('change', () => { applyTheme(); if (ui.tab === 'reportes') render(); });
// Tono o movimiento cambiados (aquí o en otra app): el color de la barra del sistema sigue al tema.
document.addEventListener('apariencia:cambio', () => { applyTheme(); if (ui.tab === 'reportes') render(); });

// ---------- Movimiento (base común: js/movimiento.js) ----------
const Mov = () => window.Movimiento || null;
const completo = () => !!Mov() && Mov().nivel() === 'completo';
const cambiarTema = (e, cambio) => (Mov() ? Mov().cambiarTema(e, cambio) : cambio());
const SALIDA = 'cubic-bezier(.2,.8,.2,1)';

// Cifras que cuentan al llegar a ellas. Nunca con los montos ocultos. `clave` permite contar
// desde el valor anterior cuando la cifra cambia al guardar. texto: el que se muestra (con signo, si lo lleva).
function cuenta(minor, cur, clave, texto = formatMoney(minor, cur)) {
  if (moneyHidden() || !Number.isFinite(minor)) return {};
  const d = dec(cur);
  const valor = Math.abs(minor) / 10 ** d;
  const num = new Intl.NumberFormat('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d }).format(valor);
  if (!texto.endsWith(num)) return {};
  return { 'data-mv-cuenta': String(valor), 'data-mv-prefijo': texto.slice(0, -num.length), 'data-mv-decimales': String(d), 'data-cifra': clave || null };
}
const enPantalla = (el) => { const r = el.getBoundingClientRect(); return (r.width || r.height) && r.bottom > 0 && r.top < window.innerHeight; };

// Al llegar a una pestaña: sus cifras cuentan y sus barras se llenan (solo lo que está a la vista).
function alLlegar() {
  if (!completo()) return;
  const sec = $(`#tab-${ui.tab}`);
  if (!sec) return;
  for (const el of sec.querySelectorAll('[data-mv-cuenta]')) if (enPantalla(el)) Mov().contar(el, el.dataset.mvCuenta);
  for (const el of sec.querySelectorAll('.mv-llena')) if (enPantalla(el)) el.animate([{ scale: '0 1' }, { scale: '1 1' }], { duration: 860, easing: SALIDA });
}

// Listas vivas: al guardar, las filas que se movieron se deslizan a su lugar, las nuevas aparecen
// y las cifras que cambiaron cuentan desde el valor anterior. Las filas llevan data-mv-id.
async function conVida(cambio) {
  const main = document.querySelector('main');
  if (!completo() || !main) return cambio();
  const antes = new Map();
  for (const el of main.querySelectorAll('[data-mv-id]')) {
    const r = el.getBoundingClientRect();
    if ((r.width || r.height) && !antes.has(el.dataset.mvId)) antes.set(el.dataset.mvId, r);
  }
  const cifras = new Map();
  for (const el of main.querySelectorAll('[data-cifra][data-mv-cuenta]')) cifras.set(el.dataset.cifra, { v: Number(el.dataset.mvCuenta), pre: el.dataset.mvPrefijo });
  const tab = ui.tab;
  await cambio();
  if (ui.tab !== tab || !completo()) return;
  const alto = window.innerHeight;
  const vistos = new Set();
  const nuevos = [];
  let comunes = 0;
  for (const el of main.querySelectorAll('[data-mv-id]')) {
    const id = el.dataset.mvId;
    if (vistos.has(id)) continue;
    vistos.add(id);
    const r1 = el.getBoundingClientRect();
    const r0 = antes.get(id);
    if (r0) comunes++;
    if (!(r1.width || r1.height) || r1.bottom < -100 || r1.top > alto + 100) continue;
    if (!r0) { nuevos.push(el); continue; }
    const dx = r0.left - r1.left;
    const dy = r0.top - r1.top;
    if (dx || dy) el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 320, easing: SALIDA });
  }
  // Si nada coincide es otra lista (otra pestaña o mes): no se anima como si todo fuera nuevo.
  if (comunes) for (const el of nuevos) el.animate([{ opacity: 0, scale: '0.98' }, { opacity: 1, scale: '1' }], { duration: 320, easing: SALIDA });
  for (const el of main.querySelectorAll('[data-cifra][data-mv-cuenta]')) {
    const v0 = cifras.get(el.dataset.cifra);
    const v1 = Number(el.dataset.mvCuenta);
    if (v0 && v0.pre === el.dataset.mvPrefijo && v0.v !== v1 && enPantalla(el)) Mov().contar(el, v1, { desde: v0.v });
  }
}

// Entrada escalonada solo al abrir la app (los repintados de esos primeros instantes la reinician sin saltos).
let primerResumen = 0;
function entra(i) {
  const t = performance.now();
  if (!primerResumen) primerResumen = t;
  return t - primerResumen < 400 ? { class: 'mv-entra', style: `--i:${i}` } : {};
}
const conClase = (props, extra) => (extra.class ? { ...props, ...extra, class: `${props.class} ${extra.class}`, style: [props.style, extra.style].filter(Boolean).join(';') } : props);


const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
function setPrivacy(on) {
  setMoneyHidden(on);
  const b = $('#btn-privacy');
  b.innerHTML = on ? EYE_OFF : EYE;
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Mostrar montos' : 'Ocultar montos');
  b.title = on ? 'Mostrar montos' : 'Ocultar montos';
  document.documentElement.classList.toggle('privado', on);
  hideTip();
  return render();
}

function setView(patch) {
  const v = { ...getView(), ...patch };
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(v)); } catch { /* sin almacenamiento */ }
  applyTheme();
  return render();
}
const toggleIn = (list, key, on) => (on ? list.filter((x) => x !== key) : [...new Set([...list, key])]);

function renderViewPrefs() {
  const root = $('#view-prefs');
  if (!root) return;
  const v = getView();
  const box = (label, on, onchange) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => onchange(e.target.checked) }), label);
  const seg = (opts, cur, onpick) => h('div', { class: 'seg', role: 'group', style: `grid-template-columns:repeat(${opts.length},1fr)` },
    opts.map(([k, label]) => h('button', { type: 'button', class: k === cur ? 'on' : '', 'aria-pressed': String(k === cur), text: label, onclick: (e) => onpick(k, e) })));
  const estilo = estiloActual(v);
  const tonos = h('div', { id: 'opciones-tono' });
  const movimiento = h('div', { id: 'opciones-movimiento' });
  if (window.Apariencia) {
    window.Apariencia.pintarTonos(tonos);
    window.Apariencia.pintarMovimiento(movimiento);
  }
  root.replaceChildren(...[
    h('div', { class: 'section-title', text: 'Estilo' }),
    h('div', { class: 'estilos-opciones' }, Object.entries(ESTILOS).map(([k, e]) =>
      h('button', { type: 'button', class: 'estilo-opcion', 'aria-pressed': String(k === estilo), onclick: (e) => {
        try { localStorage.setItem('apps:estilo', k); } catch { /* sin almacenamiento */ }
        cambiarTema(e, () => setView({ estilo: k }));
      } },
        h('span', { class: 'mini', style: `background:${e.muestra[0]}`, 'aria-hidden': 'true' },
          h('i', { style: `background:${e.muestra[1]}` }), h('i', { style: `background:${e.muestra[2]}` }), h('i', { style: `background:${e.muestra[3]}` })),
        h('span', { class: 'nombre-estilo', style: `font-family:${e.letra};font-weight:${e.peso}`, text: e.name })))),
    h('div', { class: 'section-title', text: 'Modo' }),
    seg([['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro'], ['black', 'Negro']], v.theme || 'auto', (k, e) => cambiarTema(e, () => setView({ theme: k }))),
    estilo === 'sobrio' && window.Apariencia && [h('div', { class: 'section-title', text: 'Tono' }), tonos],
    window.Apariencia && [h('div', { class: 'section-title', text: 'Movimiento' }), movimiento,
      h('p', { class: 'ap-ayuda', text: 'Suave deja solo fundidos. Apagado quita todo el movimiento en todas tus apps de este equipo.' })],
    h('div', { class: 'section-title', text: 'Privacidad' }),
    box('Abrir la app con los montos ocultos', !!v.privacyStart, (on) => setView({ privacyStart: on })),
    h('div', { class: 'section-title', text: 'Pestañas' }),
    TOGGLE_TABS.map(([k, label]) => box(label, !v.hiddenTabs.includes(k), (on) => setView({ hiddenTabs: toggleIn(v.hiddenTabs, k, on) }))),
    h('div', { class: 'section-title', text: 'Resumen' }),
    TOGGLE_SECTIONS.map(([k, label]) => box(label, !v.hiddenSections.includes(k), (on) => setView({ hiddenSections: toggleIn(v.hiddenSections, k, on) }))),
    h('div', { class: 'section-title', text: 'Inversiones' }),
    INV_SECTIONS.map(([k, label]) => box(label, !v.hiddenSections.includes(k), (on) => setView({ hiddenSections: toggleIn(v.hiddenSections, k, on) }))),
    Object.entries(CURRENCIES).map(([k, c]) => box(`Total en ${c.label}`, !v.hiddenCurrencies.includes(k), (on) => setView({ hiddenCurrencies: toggleIn(v.hiddenCurrencies, k, on) }))),
  ].flat());
}

// ---------- Vistas ----------
async function render() {
  ui.data = await loadData();
  const view = getView();
  if (view.hiddenTabs.includes(ui.tab)) ui.tab = 'resumen';
  document.querySelectorAll('.tabs button').forEach((b) => { b.hidden = view.hiddenTabs.includes(b.dataset.tab); });
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  for (const t of ['resumen', 'movs', 'inv', 'deudas', 'reportes', 'pro', 'ajustes']) $(`#tab-${t}`).hidden = ui.tab !== t;
  $('#btn-settings').classList.toggle('active', ui.tab === 'ajustes');
  $('#fab').hidden = ui.tab === 'ajustes';
  $('#fab').setAttribute('aria-label', ui.tab === 'deudas' ? 'Añadir deuda' : ui.tab === 'inv' ? 'Añadir operación' : 'Añadir movimiento');
  hideTip();
  if (ui.tab === 'resumen') renderResumen(ui.data);
  else if (ui.tab === 'movs') renderMovs(ui.data);
  else if (ui.tab === 'inv') renderInv(ui.data);
  else if (ui.tab === 'deudas') renderDeudas(ui.data);
  else if (ui.tab === 'reportes') renderReportes(ui.data);
  else if (ui.tab === 'pro') {
    renderProfesion($('#pro-body'), {
      h, d: ui.data, all: ui.data.profesion, saveRecord, openMovForm, openSheet, closeSheet, formatMoney,
      todayStr, monthOf, shiftMonth, monthLabel, collapsible,
    });
  }
  else { renderCategories(ui.data); renderRules(ui.data); renderViewPrefs(); renderHistoryBox(); }
}

const ORDEN_TABS = ['resumen', 'movs', 'inv', 'deudas', 'reportes', 'pro', 'ajustes'];
async function showTab(name) {
  const cambio = () => { ui.tab = name; return render(); };
  if (Mov() && name !== ui.tab) {
    const atras = ORDEN_TABS.indexOf(name) < ORDEN_TABS.indexOf(ui.tab);
    await Mov().transicion(cambio, { direccion: atras ? 'atras' : 'adelante' });
    alLlegar();
  } else await cambio();
  // Al entrar a Inversiones, si hay clave, actualiza precios (máx. una vez cada 10 min).
  if (name === 'inv') {
    if (Date.now() - ui.lastFxTry > 600000) await refreshFx(false);
    if (getPxKey() && Date.now() - ui.lastPxTry > 600000) await refreshPrices(false);
  }
}

function accountRow(a, d) {
  const bal = d.balances.get(a.id) || 0;
  let sub = ACCOUNT_TYPES[a.type] || a.type;
  let amt;
  let cls = '';
  if (a.type === 'credito') {
    if (a.creditLimit) sub += ` · Disponible ${formatMoney(a.creditLimit + bal, a.currency)}`;
    if (bal < 0) { amt = `Debes ${formatMoney(-bal, a.currency)}`; cls = 'neg'; }
    else if (bal > 0) { amt = `A favor ${formatMoney(bal, a.currency)}`; cls = 'pos'; }
    else amt = 'Sin deuda';
  } else {
    amt = formatMoney(bal, a.currency);
    if (bal < 0) cls = 'neg';
  }
  const c = d.cycles.get(a.id);
  const sub2 = c
    ? `Pago ${shortDate(c.due)}: ${c.toPay > 0 ? formatMoney(c.toPay, a.currency) + (c.estimate ? ' (aprox.)' : '') : 'nada por pagar'} · Corte ${shortDate(c.nextCut)}`
    : null;
  return h('button', { type: 'button', class: 'item mv-aparece' + (a.archived ? ' archived' : ''), 'data-mv-id': 'cuenta-' + a.id, onclick: () => openAccountForm(a) },
    h('div', { class: 'main' },
      h('div', { class: 'title', text: a.name }),
      h('div', { class: 'sub', text: sub }),
      sub2 && h('div', { class: 'sub', text: sub2 })),
    h('div', { class: 'amt ' + cls, text: amt }));
}

// Pago próximo de una tarjeta: al tocarlo abre una transferencia hacia la tarjeta con el monto puesto.
function cardDueRow(a, c) {
  return h('button', { type: 'button', class: 'item',
    onclick: () => openMovForm(null, { kind: 'transferencia', toAccountId: a.id, amount: toInput(c.toPay, a.currency) }) },
    h('div', { class: 'main' },
      h('div', { class: 'title', text: a.name }),
      h('div', { class: 'sub', text: `Pago de tarjeta · ${c.cutPassed ? 'cortó' : 'corta'} el ${shortDate(c.cut)}${c.estimate ? ' (monto aprox.)' : ''}` })),
    h('div', { class: 'amt neg' }, formatMoney(c.toPay, a.currency), h('small', { text: 'Vence ' + shortDate(c.due) })));
}

// Sección plegable del Resumen; recuerda abierta/cerrada en este dispositivo.
const COLL_KEY = 'finanzas.collapsed';
function loadCollapsed() { try { return JSON.parse(localStorage.getItem(COLL_KEY)) || {}; } catch { return {}; } }
function collapsible(key, title, note) {
  const body = h('div', { class: 'coll-body' });
  const el = h('details', { class: 'coll', 'data-key': key },
    h('summary', {}, h('span', { text: title }), note && h('span', { class: 'coll-note', text: note })), body);
  el.open = !loadCollapsed()[key];
  el.addEventListener('toggle', () => {
    const c = loadCollapsed();
    if (el.open) delete c[key]; else c[key] = true;
    try { localStorage.setItem(COLL_KEY, JSON.stringify(c)); } catch { /* sin almacenamiento */ }
  });
  return { el, body };
}

// Compras a cuotas con algo pendiente, agrupadas por moneda.
function renderInstallments(root, d) {
  const list = d.installments;
  if (!list.length) return;
  const box = collapsible('cuotas', 'Compras a cuotas', String(list.length));
  root.append(box.el);
  const byCur = {};
  for (const it of list) {
    const t = (byCur[it.acc.currency] ||= { left: 0, next: 0 });
    t.left += it.remainingTotal;
    t.next += it.next.cuota;
  }
  box.body.append(h('p', { class: 'hint', style: 'margin:0 0 8px' }, Object.entries(byCur).map(([cur, t]) =>
    `Te faltan ${formatMoney(t.left, cur)} en cuotas; en el próximo extracto llegan ${formatMoney(t.next, cur)}.`).join(' ')));
  box.body.append(h('div', { class: 'list' }, list.map((it) => {
    const cat = d.catById.get(it.mov.categoryId);
    const name = it.mov.note || (cat ? cat.name : 'Compra');
    const cur = it.acc.currency;
    return h('button', { type: 'button', class: 'item', onclick: () => openMovForm(it.mov) },
      h('div', { class: 'main' },
        h('div', { class: 'title', text: name }),
        h('div', { class: 'sub', text: `${it.acc.name} · cuota ${it.billedCount + 1} de ${it.plan.n} el ${shortDate(it.next.cut)}: ${formatMoney(it.next.cuota, cur)}` })),
      h('div', { class: 'amt' }, formatMoney(it.remainingTotal, cur), h('small', { text: 'por pagar' })));
  })));
}

// Decoración de la tarjeta destacada: cada estilo muestra la suya (ver style.css).
function decorado() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'decorado');
  svg.setAttribute('viewBox', '0 0 220 150');
  svg.setAttribute('aria-hidden', 'true');
  const puntos = Array.from({ length: 21 }, (_, i) => `<circle cx="${70 + (i % 7) * 22}" cy="${22 + Math.floor(i / 7) * 20}" r="3"/>`).join('');
  svg.innerHTML = `<g class="deco-sereno" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M40 150C80 105 125 70 205 22"/><path d="M98 98c-22-6-36-24-35-50 25 4 39 22 35 50z"/><path d="M132 72c-3-22 7-43 32-50 4 25-9 43-32 50z"/><path d="M126 106c18-14 43-14 58 4-18 14-43 14-58-4z"/></g>`
    + `<g class="deco-daylight"><circle cx="160" cy="46" r="24"/><path d="M40 150l56-58 36 30 42-50 66 78z"/><path d="M96 150l64-50 34 22 46-26v54z"/></g>`
    + `<g class="deco-panel">${puntos}</g>`;
  return svg;
}

// Cuánto del presupuesto del mes llevas en una moneda (o null si no tienes presupuestos), igual que en Reportes.
function monthBudgetPct(d, cur) {
  const buds = d.budgets.filter((b) => b.currency === cur && d.catById.has(b.categoryId));
  if (!buds.length) return null;
  const ct = categoryTotals(d.movs, d.accById, monthOf(todayStr()), cur, 'gasto');
  const total = buds.reduce((x, b) => x + b.amount, 0);
  const gastado = buds.reduce((x, b) => x + (ct.get(b.categoryId) || 0), 0);
  return total > 0 ? budgetState(gastado, total) : null;
}

function renderResumen(d) {
  const root = $('#resumen-body');
  root.replaceChildren();
  if (!d.accounts.length) {
    root.append(h('div', { class: 'empty' },
      h('p', { text: 'Aún no tienes cuentas. Puedes crear las sugeridas (Nequi, Nubank, Rappi y Hapi) con saldo en cero y luego ajustar cada una.' }),
      h('button', { class: 'btn primary', type: 'button', onclick: createSuggested, text: 'Crear cuentas sugeridas' }),
      h('button', { class: 'btn', type: 'button', onclick: () => openAccountForm(), text: 'Crear una cuenta propia' })));
    return;
  }
  const net = netSummary(d.accounts, d.balances, d.debtTot, d.inv.totals);
  const totals = monthTotals(d.movs, d.accById, monthOf(todayStr()));
  const view = getView();
  const visibles = Object.keys(net).filter((c) => !view.hiddenCurrencies.includes(c));
  const hiddenCur = Object.keys(net).filter((c) => view.hiddenCurrencies.includes(c));
  const principal = visibles.includes('COP') ? 'COP' : visibles[0];
  const curLabel = (cur) => (CURRENCIES[cur] ? CURRENCIES[cur].label : cur);
  const ocultar = (cur) => visibles.length > 1 && h('button', { class: 'link-btn', type: 'button', text: 'Ocultar', 'aria-label': `Ocultar el total en ${cur}`,
    onclick: () => setView({ hiddenCurrencies: [...new Set([...view.hiddenCurrencies, cur])] }) });

  // Arriba: el neto en la tarjeta destacada, las acciones rápidas y cuatro cifras del mes.
  if (principal) {
    const n = net[principal];
    const t = totals[principal] || { ingresos: 0, gastos: 0 };
    root.append(h('div', conClase({ class: 'destacada' }, entra(0)),
      decorado(),
      h('div', { class: 'destacada-texto' },
        h('div', { class: 'row between' },
          h('span', { class: 'etiqueta-destacada', text: `Neto · ${curLabel(principal)}` }), ocultar(principal)),
        h('span', { class: 'destacada-cifra', text: formatMoney(n.net, principal), ...cuenta(n.net, principal, 'neto-' + principal) }),
        h('span', { class: 'destacada-detalle', text: [
          `Disponible ${formatMoney(n.assets, principal)}`,
          n.inv ? `Inversiones ${formatMoney(n.inv, principal)}` : null,
          n.toMe ? `Te deben ${formatMoney(n.toMe, principal)}` : null,
          n.iOwe ? `Debes ${formatMoney(n.iOwe, principal)}` : null,
        ].filter(Boolean).join(' · ') }))));

    const goal = savingsGoals(d)[0];
    const acciones = [
      { nombre: 'Gasto', icono: '<path d="M12 5v14M5 12h14"/>', accion: () => openMovForm(null, { kind: 'gasto' }) },
      { nombre: 'Ingreso', icono: '<path d="M12 19V5M6 11l6-6 6 6"/>', accion: () => openMovForm(null, { kind: 'ingreso' }) },
      { nombre: 'Transferir', icono: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>', accion: () => openMovForm(null, { kind: 'transferencia' }) },
      goal
        ? { nombre: 'Aportar', icono: '<path d="M5 11h14v9H5zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-6-1s4 1 6 1c2 0 6 1 6-1s-4-3-6 1"/>', accion: () => openMovForm(null, { kind: 'transferencia', toAccountId: goal.accountId, amount: '' }) }
        : { nombre: 'Cuenta', icono: '<path d="M3 7h18v12H3zM3 11h18M7 15h3"/>', accion: () => openAccountForm() },
    ];
    root.append(h('nav', conClase({ class: 'acciones-rapidas', 'aria-label': 'Acciones rápidas' }, entra(1)), acciones.map((a) => {
      const b = h('button', { type: 'button', class: 'accion-rapida', onclick: a.accion },
        h('span', { class: 'accion-icono' }), h('span', { class: 'accion-nombre', text: a.nombre }));
      b.firstChild.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${a.icono}</svg>`;
      return b;
    })));
    tarjetaResumen(root, bandejaCtx());

    const pres = monthBudgetPct(d, principal);
    let iMini = 2;
    const mini = (etiqueta, cifra, detalle, extra, conteo) => h('div', conClase({ class: 'mini-app' }, entra(iMini++)),
      h('span', { class: 'mini-etiqueta', text: etiqueta }),
      h('span', { class: 'mini-cifra', text: cifra, ...(conteo || {}) }),
      extra || null,
      detalle && h('span', { class: 'mini-detalle', text: detalle }));
    const tarjetasCuenta = d.accounts.filter((a) => !a.archived && a.type === 'credito' && a.currency === principal);
    const proxPago = tarjetasCuenta.map((a) => ({ a, c: d.cycles.get(a.id) })).filter((x) => x.c && x.c.toPay > 0)
      .sort((x, y) => (x.c.due < y.c.due ? -1 : 1))[0];
    root.append(h('div', { class: 'resumen-apps' },
      mini('Gastos del mes', formatMoney(t.gastos, principal), pres ? `${Math.round(pres.pct * 100)} % del presupuesto` : null,
        pres && h('span', { class: 'pista' }, h('span', { class: 'relleno mv-llena' + (pres.pct > 1 ? ' mal' : pres.pct >= 0.8 ? ' cuidado' : ''), style: `width:${Math.min(1, pres.pct) * 100}%` })),
        cuenta(t.gastos, principal, 'gastos-' + principal)),
      mini('Ingresos del mes', formatMoney(t.ingresos, principal), null, null, cuenta(t.ingresos, principal, 'ingresos-' + principal)),
      mini('Tarjetas', n.cards ? formatMoney(-n.cards, principal) : 'Sin deuda', proxPago ? `Pago ${proxPago.a.name} ${shortDate(proxPago.c.due)}` : (tarjetasCuenta.length ? 'Nada por pagar' : null),
        null, n.cards ? cuenta(-n.cards, principal, 'tarjetas-' + principal) : null),
      mini('Disponible', formatMoney(n.assets, principal), `${d.accounts.filter((a) => !a.archived && a.type !== 'credito' && a.currency === principal).length} cuentas`,
        null, cuenta(n.assets, principal, 'disponible-' + principal))));
  }

  // Las demás monedas (p. ej. dólares) en su tarjeta de siempre.
  const cards = h('div', { class: 'cards' });
  for (const cur of visibles) {
    if (cur === principal) continue;
    const n = net[cur];
    const t = totals[cur] || { ingresos: 0, gastos: 0 };
    cards.append(h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('div', { class: 'cur', text: `Neto · ${curLabel(cur)}` }), ocultar(cur)),
      h('div', { class: 'big', text: formatMoney(n.net, cur), ...cuenta(n.net, cur, 'neto-' + cur) }),
      h('div', { class: 'line' }, h('span', { text: 'Disponible' }), h('span', { text: formatMoney(n.assets, cur) })),
      n.cards !== 0 && h('div', { class: 'line' }, h('span', { text: 'Tarjetas' }), h('span', { text: formatMoney(n.cards, cur) })),
      n.inv && h('div', { class: 'line' }, h('span', { text: 'Inversiones' }), h('span', { text: formatMoney(n.inv, cur) })),
      n.toMe !== 0 && h('div', { class: 'line' }, h('span', { text: 'Te deben' }), h('span', { text: formatMoney(n.toMe, cur) })),
      n.iOwe !== 0 && h('div', { class: 'line' }, h('span', { text: 'Debes (préstamos)' }), h('span', { text: formatMoney(-n.iOwe, cur) })),
      h('div', { class: 'line' }, h('span', { text: 'Ingresos este mes' }), h('span', { text: formatMoney(t.ingresos, cur) })),
      h('div', { class: 'line' }, h('span', { text: 'Gastos este mes' }), h('span', { text: formatMoney(t.gastos, cur) }))));
  }
  if (cards.children.length) root.append(cards);
  if (hiddenCur.length) {
    root.append(h('div', { class: 'row wrap', style: 'margin:-4px 0 10px' }, hiddenCur.map((cur) =>
      h('button', { class: 'btn', type: 'button', text: `Mostrar total en ${curLabel(cur)}`,
        onclick: () => setView({ hiddenCurrencies: view.hiddenCurrencies.filter((x) => x !== cur) }) }))));
  }

  if (!view.hiddenSections.includes('savings')) renderSavings(root, d);
  if (!view.hiddenSections.includes('cuotas')) renderInstallments(root, d);

  const limit = addDays(todayStr(), 7);
  const soon = [];
  for (const x of d.debts) {
    if (!debtIsDone(x, d.abonos) && x.dueDate && x.dueDate <= limit) soon.push({ date: x.dueDate, el: debtRow(x, d) });
  }
  for (const a of d.accounts) {
    const c = d.cycles.get(a.id);
    if (c && c.toPay > 0 && c.due <= limit) soon.push({ date: c.due, el: cardDueRow(a, c) });
  }
  if (soon.length && !view.hiddenSections.includes('due')) {
    soon.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    root.append(h('div', { class: 'section-title', text: 'Vencimientos' }), h('div', { class: 'list' }, soon.map((s) => s.el)));
  }

  const active = d.accounts.filter((a) => !a.archived);
  const archived = d.accounts.filter((a) => a.archived);
  const accBox = collapsible('accounts', 'Cuentas', `${active.length}`);
  accBox.body.append(h('div', { class: 'list' }, active.map((a) => accountRow(a, d))));
  root.append(accBox.el);
  if (archived.length) {
    root.append(h('div', { class: 'section-title', text: 'Archivadas' }), h('div', { class: 'list' }, archived.map((a) => accountRow(a, d))));
  }
  root.append(h('div', { class: 'row wrap', style: 'margin-top:14px' },
    h('button', { class: 'btn', type: 'button', onclick: () => openAccountForm(), text: '＋ Nueva cuenta' })));
}

// ---------- Meta de ahorro (cajita) ----------
const sumBy = (arr, f) => arr.reduce((t, x) => t + f(x), 0);

const goalName = (g, acc) => (g.name && g.name.trim()) || acc.name;

function savingsGoals(d) {
  return d.goals.filter((g) => d.accById.has(g.accountId) && !d.accById.get(g.accountId).archived);
}

function renderSavings(root, d) {
  const goals = savingsGoals(d);
  const box = collapsible('savings', 'Meta de ahorro');
  root.append(box.el);
  if (!goals.length) {
    box.body.append(h('div', { class: 'chart-card' },
      h('p', { class: 'hint', text: 'Define cuánto quieres ahorrar al mes y al año en tu cajita, y sigue cuánto aportas cada mes.' }),
      h('button', { class: 'btn primary', type: 'button', text: 'Definir meta de ahorro', onclick: () => openGoalForm() })));
    return;
  }
  const today = todayStr();
  const month = monthOf(today);
  const year = Number(today.slice(0, 4));
  for (const g of goals) {
    const acc = d.accById.get(g.accountId);
    const cur = acc.currency;
    const { monthly, annual } = goalTargets(g);
    const m = savingsMonth(acc.id, d.movs, month);
    const saved = sumBy(savingsYear(acc.id, d.movs, year), (x) => x.aportes);
    const monthPct = monthly > 0 ? Math.max(0, m.aportes) / monthly : 0;
    const yearPct = annual > 0 ? Math.max(0, saved) / annual : 0;
    const monthDone = m.aportes >= monthly;
    const yearDone = saved >= annual;
    const need = yearNeeded(annual, saved, today, monthDone);
    const behind = !yearDone && (need.left === 0 || need.perMonth > monthly);
    const meter = (pct, label, state, aria) => h('div', { class: 'meter ' + state, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct * 100)), 'aria-label': aria },
      h('div', { class: 'mv-llena', style: `width:${Math.min(pct, 1) * 100}%` }));
    box.body.append(h('div', { class: 'chart-card sav' },
      h('div', { class: 'row between' },
        h('div', {}, h('h3', { text: goalName(g, acc) }), g.name && g.name.trim() && g.name.trim() !== acc.name && h('div', { class: 'sub', text: acc.name })),
        h('strong', { text: formatMoney(d.balances.get(acc.id) || 0, cur) })),
      h('div', { class: 'bud' },
        h('div', { class: 'row' }, h('span', { text: 'Este mes' }), h('span', { text: `${formatMoney(m.aportes, cur)} / ${formatMoney(monthly, cur)}` })),
        meter(monthPct, '', 'ok', `Meta del mes: ${Math.round(monthPct * 100)}%`),
        h('div', { class: 'state', text: monthDone ? '✓ Meta del mes cumplida' : `Te faltan ${formatMoney(monthly - m.aportes, cur)}` })),
      h('div', { class: 'bud' },
        h('div', { class: 'row' }, h('span', { text: `Este año (${year})` }), h('span', { text: `${formatMoney(saved, cur)} / ${formatMoney(annual, cur)}` })),
        meter(yearPct, '', behind ? 'warn' : 'ok', `Meta del año: ${Math.round(yearPct * 100)}%`),
        h('div', { class: 'state', text: yearDone ? '✓ Meta del año cumplida'
          : need.left === 0 ? `⚠ Faltaron ${formatMoney(need.missing, cur)} para la meta del año`
          : behind ? `⚠ Para llegar necesitas ahorrar ${formatMoney(need.perMonth, cur)} al mes (tu meta mensual es ${formatMoney(monthly, cur)})`
          : `✓ Vas bien: con ${formatMoney(need.perMonth, cur)} al mes llegas a la meta` })),
      m.rendimientos > 0 && h('p', { class: 'hint', style: 'margin:6px 0 0', text: `Rendimientos este mes: ${formatMoney(m.rendimientos, cur)} (no cuentan como aporte)` }),
      h('div', { class: 'row wrap', style: 'margin-top:10px' },
        h('button', { class: 'btn primary', type: 'button', text: '＋ Aportar', onclick: () => openMovForm(null, { kind: 'transferencia', toAccountId: acc.id, amount: '' }) }),
        h('button', { class: 'btn', type: 'button', text: 'Editar meta', onclick: () => openGoalForm(g) }))));
  }
  box.body.append(h('div', { class: 'row wrap', style: 'margin:-4px 0 12px' },
    h('button', { class: 'btn', type: 'button', text: '＋ Otra meta de ahorro', onclick: () => openGoalForm() })));
}

function openGoalForm(existing) {
  const d = ui.data;
  if (!d) return;
  const used = new Set(d.goals.map((g) => g.accountId));
  const accs = d.accounts.filter((a) => a.type === 'ahorro' && !a.archived && (!used.has(a.id) || (existing && existing.accountId === a.id)));
  if (!accs.length) {
    const none = d.accounts.some((a) => a.type === 'ahorro' && !a.archived);
    openSheet(h('div', { class: 'form' },
      h('h3', { text: 'Meta de ahorro' }),
      h('p', { class: 'hint', text: none
        ? 'Todas tus cuentas de ahorro ya tienen una meta. Crea otra cuenta de ahorro si quieres una meta más.'
        : 'Primero crea la cuenta de ahorro donde guardas ese dinero (por ejemplo, tu cajita de Nu). Después le defines la meta.' }),
      h('div', { class: 'row end wrap' },
        h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
        h('button', { class: 'btn primary', type: 'button', text: 'Crear cuenta de ahorro', onclick: () => openAccountForm(null, { type: 'ahorro', name: 'Nubank cajita' }) }))));
    return;
  }
  const curOf = (id) => (d.accById.get(id) ? d.accById.get(id).currency : 'COP');
  const s = existing
    ? {
        accountId: existing.accountId,
        name: existing.name || '',
        monthly: existing.monthly ? toInput(existing.monthly, curOf(existing.accountId)) : '',
        annual: existing.annual ? toInput(existing.annual, curOf(existing.accountId)) : '',
      }
    : { accountId: accs[0].id, name: '', monthly: '', annual: '' };
  const body = h('div');
  const err = h('p', { class: 'error', hidden: true });
  const read = () => {
    const f = body.querySelector('form');
    if (!f) return;
    for (const k of ['accountId', 'name', 'monthly', 'annual']) if (f.elements[k]) s[k] = f.elements[k].value;
  };
  const rebuild = () => { read(); build(); };

  async function submit(ev) {
    ev.preventDefault();
    read();
    const cur = curOf(s.accountId);
    const monthly = s.monthly.trim() ? parseAmount(s.monthly, cur) : 0;
    const annual = s.annual.trim() ? parseAmount(s.annual, cur) : 0;
    if (s.monthly.trim() && !monthly) { err.textContent = 'Revisa la meta mensual.'; err.hidden = false; return; }
    if (s.annual.trim() && !annual) { err.textContent = 'Revisa la meta anual.'; err.hidden = false; return; }
    if (!(monthly > 0) && !(annual > 0)) { err.textContent = 'Pon al menos una meta: mensual o anual.'; err.hidden = false; return; }
    closeSheet();
    await saveRecord({
      ...(existing || {}),
      col: 'metas',
      id: `meta-${s.accountId}`,
      accountId: s.accountId,
      name: s.name.trim().slice(0, 40),
      monthly: monthly || 0,
      annual: annual || 0,
      deleted: false,
      createdAt: existing ? existing.createdAt : Date.now(),
    });
  }

  function build() {
    err.hidden = true;
    const cur = curOf(s.accountId);
    body.replaceChildren(h('form', { class: 'form', onsubmit: submit },
      h('h3', { text: existing ? 'Editar meta de ahorro' : 'Meta de ahorro' }),
      h('label', {}, 'Cuenta de ahorro',
        h('select', { name: 'accountId', disabled: !!existing, onchange: rebuild },
          accs.map((a) => opt(a.id, `${a.name} (${a.currency})`, a.id === s.accountId)))),
      h('label', {}, 'Nombre de la meta (opcional)',
        h('input', { type: 'text', name: 'name', maxlength: '40', autocomplete: 'off', placeholder: 'Ej: Fondo de emergencia', value: s.name })),
      h('label', {}, `Meta mensual (${cur})`,
        h('input', { class: 'money', type: 'text', name: 'monthly', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: s.monthly })),
      h('label', {}, `Meta anual (${cur}, opcional)`,
        h('input', { type: 'text', name: 'annual', inputmode: 'decimal', placeholder: 'Si la dejas vacía, será 12 veces la mensual', autocomplete: 'off', value: s.annual })),
      h('p', { class: 'hint', text: 'Cuenta como aporte lo que transfieres a esta cuenta cada mes. Si retiras plata de ella, el aporte baja. Los rendimientos (intereses) no cuentan como aporte.' }),
      err,
      h('div', { class: 'row between wrap' },
        existing ? h('button', { class: 'btn danger', type: 'button', text: 'Quitar meta', onclick: async () => {
          if (!confirm('¿Quitar esta meta? La cuenta y sus movimientos no se tocan.')) return;
          closeSheet();
          await saveRecord({ ...existing, deleted: true });
        } }) : h('span'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
          h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' })))));
  }

  build();
  openSheet(body);
}

function movRow(m, d) {
  if (m.kind === 'inv') {
    const acc = d.accById.get(m.accountId);
    return h('button', { type: 'button', class: 'item mv-aparece', 'data-mv-id': m.id && 'mov-' + m.id, onclick: () => openPositionDetail(m.symbol) },
      h('div', { class: 'main' },
        h('div', { class: 'title', text: m.label }),
        h('div', { class: 'sub', text: ['Inversión', acc ? acc.name : null].filter(Boolean).join(' · ') })),
      h('div', { class: 'amt ' + (m.effect >= 0 ? 'pos' : 'neg'), text: (m.effect >= 0 ? '+' : '−') + formatMoney(Math.abs(m.effect), acc ? acc.currency : 'USD') }));
  }
  if (m.kind === 'deuda' || m.kind === 'abono') {
    const acc = d.accById.get(m.accountId);
    const cls = m.effect >= 0 ? 'pos' : 'neg';
    return h('button', { type: 'button', class: 'item mv-aparece', 'data-mv-id': m.id && 'mov-' + m.id, onclick: () => openDebtDetail(m.debtId) },
      h('div', { class: 'main' },
        h('div', { class: 'title', text: m.label }),
        h('div', { class: 'sub', text: [m.kind === 'deuda' ? 'Préstamo' : 'Abono', acc ? acc.name : null].filter(Boolean).join(' · ') })),
      h('div', { class: 'amt ' + cls, text: (m.effect >= 0 ? '+' : '−') + formatMoney(Math.abs(m.effect), acc ? acc.currency : 'COP') }));
  }
  const from = d.accById.get(m.accountId);
  const to = d.accById.get(m.toAccountId);
  const cat = d.catById.get(m.categoryId);
  const fromCur = from ? from.currency : 'COP';
  const toCur = to ? to.currency : 'COP';
  let title;
  let sub;
  let amt;
  let small = '';
  let cls = '';
  if (m.kind === 'transferencia') {
    title = `${from ? from.name : '?'} → ${to ? to.name : '?'}`;
    sub = m.note || 'Transferencia';
    const f = ui.filterAccount;
    if (f && f === m.toAccountId && f !== m.accountId) { amt = '+' + formatMoney(m.toAmount ?? m.amount, toCur); cls = 'pos'; }
    else if (f && f === m.accountId) { amt = '−' + formatMoney(m.amount, fromCur); cls = 'neg'; }
    else {
      amt = formatMoney(m.amount, fromCur);
      if (fromCur !== toCur) small = `recibe ${formatMoney(m.toAmount ?? m.amount, toCur)}`;
    }
  } else {
    title = cat ? cat.name : 'Sin categoría';
    sub = [m.note, hasCuotas(m) ? `${m.cuotas.n} cuotas` : null, from ? from.name : null].filter(Boolean).join(' · ');
    amt = (m.kind === 'ingreso' ? '+' : '−') + formatMoney(m.amount, fromCur);
    cls = m.kind === 'ingreso' ? 'pos' : 'neg';
  }
  const open = m.virtual ? () => { const p = d.realMovs.find((x) => x.id === m.parentId); if (p) openMovForm(p); } : () => openMovForm(m);
  return h('button', { type: 'button', class: 'item mv-aparece', 'data-mv-id': m.id && 'mov-' + m.id, onclick: open },
    h('div', { class: 'main' }, h('div', { class: 'title', text: title }), h('div', { class: 'sub', text: sub })),
    h('div', { class: 'amt ' + cls }, amt, small && h('small', { text: small })));
}

// ---------- Movimientos: búsqueda, filtros y selección ----------
const filtersActive = () => !!(ui.q.trim() || ui.fKind || ui.fCat || ui.filterAccount || ui.period !== 'mes');
let searchTimer = null;

function renderMovs(d) {
  const root = $('#movs-body');
  const ae = document.activeElement;
  const hadFocus = !!(ae && ae.classList && ae.classList.contains('search') && root.contains(ae));
  const caret = hadFocus ? ae.selectionStart : 0;
  root.replaceChildren();

  // Búsqueda
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Buscar: nota, categoría, cuenta o monto', 'aria-label': 'Buscar movimientos', value: ui.q,
    oninput: (e) => { ui.q = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(render, 250); } });
  const nFilters = [ui.fKind, ui.fCat, ui.filterAccount, ui.period !== 'mes'].filter(Boolean).length;
  root.append(h('div', { class: 'searchbar' }, search,
    h('button', { class: 'btn' + (ui.showFilters ? ' active' : ''), type: 'button', 'aria-expanded': String(!!ui.showFilters),
      text: nFilters ? `Filtros (${nFilters})` : 'Filtros', onclick: () => { ui.showFilters = !ui.showFilters; render(); } })));
  if (hadFocus) queueMicrotask(() => { search.focus(); search.setSelectionRange(caret, caret); });

  // Panel de filtros
  if (ui.showFilters) {
    const seg = (opts, cur, onpick) => h('div', { class: 'seg', style: `grid-template-columns:repeat(${opts.length},1fr)` },
      opts.map(([k, label]) => h('button', { type: 'button', class: k === cur ? 'on' : '', text: label, onclick: () => onpick(k) })));
    const cats = d.cats.filter((c) => !ui.fKind || c.kind === ui.fKind);
    root.append(h('div', { class: 'card filters-panel' },
      h('div', { class: 'section-title', text: 'Tipo' }),
      seg([['', 'Todos'], ['gasto', 'Gastos'], ['ingreso', 'Ingresos'], ['transferencia', 'Transf.']], ui.fKind, (k) => { ui.fKind = k; if (k === 'transferencia') ui.fCat = ''; render(); }),
      ui.fKind !== 'transferencia' && h('label', {}, 'Categoría',
        h('select', { onchange: (e) => { ui.fCat = e.target.value; render(); } },
          opt('', 'Todas', !ui.fCat), opt('-', 'Sin categoría', ui.fCat === '-'),
          cats.map((c) => opt(c.id, c.name + (c.archived ? ' (archivada)' : ''), ui.fCat === c.id)))),
      h('label', {}, 'Cuenta',
        h('select', { 'aria-label': 'Filtrar por cuenta', onchange: (e) => { ui.filterAccount = e.target.value; render(); } },
          opt('', 'Todas las cuentas', !ui.filterAccount),
          d.accounts.map((a) => opt(a.id, a.name + (a.archived ? ' (archivada)' : ''), ui.filterAccount === a.id)))),
      h('div', { class: 'section-title', text: 'Periodo' }),
      seg([['mes', 'Un mes'], ['todo', 'Todo'], ['rango', 'Fechas']], ui.period, (k) => { ui.period = k; render(); }),
      ui.period === 'rango' && h('div', { class: 'row wrap', style: 'gap:8px' },
        h('label', { style: 'flex:1' }, 'Desde', h('input', { type: 'date', value: ui.from, onchange: (e) => { ui.from = e.target.value; render(); } })),
        h('label', { style: 'flex:1' }, 'Hasta', h('input', { type: 'date', value: ui.to, onchange: (e) => { ui.to = e.target.value; render(); } }))),
      filtersActive() && h('button', { class: 'link-btn', type: 'button', text: 'Quitar búsqueda y filtros', onclick: () => {
        Object.assign(ui, { q: '', fKind: '', fCat: '', filterAccount: '', period: 'mes', from: '', to: '' });
        render();
      } })));
  }

  if (ui.period === 'mes') {
    root.append(h('div', { class: 'monthbar' },
      h('button', { class: 'btn', type: 'button', 'aria-label': 'Mes anterior', text: '◀', onclick: () => { ui.month = shiftMonth(ui.month, -1); render(); } }),
      h('strong', { text: monthLabel(ui.month) }),
      h('button', { class: 'btn', type: 'button', 'aria-label': 'Mes siguiente', text: '▶', onclick: () => { ui.month = shiftMonth(ui.month, 1); render(); } })));
  }

  const from = ui.period === 'mes' ? ui.month + '-01' : ui.period === 'rango' ? ui.from : '';
  const to = ui.period === 'mes' ? monthEnd(ui.month) : ui.period === 'rango' ? ui.to : '';
  const list = searchMovs([...d.movs, ...d.flows], { q: ui.q, kind: ui.fKind, categoryId: ui.fCat, accountId: ui.filterAccount, from, to },
    { catById: d.catById, accById: d.accById, dec });

  const tot = listTotals(list, d.accById);
  const parts = Object.entries(tot).map(([cur, t]) => `${cur}: ingresos ${formatMoney(t.ingresos, cur)} · gastos ${formatMoney(t.gastos, cur)}`);
  const searching = filtersActive();
  root.append(h('p', { class: 'totals' },
    searching ? `${list.length} resultado(s)${parts.length ? ' · ' : ''}` : '',
    parts.join('   |   ') || (searching ? '' : 'Sin ingresos ni gastos este mes.')));

  const selectableShown = list.some((m) => !m.virtual && ['gasto', 'ingreso', 'transferencia'].includes(m.kind));
  if (!ui.selecting) {
    root.append(h('div', { class: 'row between', style: 'margin:-4px 0 4px' },
      h('span', { class: 'row', style: 'gap:12px' },
        h('button', { class: 'link-btn', type: 'button', text: '⇪ Importar extracto', onclick: () => openImport() }),
        h('button', { class: 'link-btn', type: 'button', text: pendientes(d).length ? `Avisos del banco (${pendientes(d).length})` : 'Avisos del banco', onclick: () => abrirBandeja(bandejaCtx()) })),
      selectableShown ? h('button', { class: 'link-btn', type: 'button', text: 'Seleccionar varios', onclick: () => { ui.selecting = true; ui.sel = new Set(); render(); } }) : h('span')));
  }
  if (!list.length) {
    root.append(h('div', { class: 'empty' },
      h('p', { text: searching ? 'No hay movimientos con esa búsqueda o filtros.' : 'No hay movimientos en este mes.' }),
      searching
        ? h('button', { class: 'btn', type: 'button', text: 'Quitar búsqueda y filtros', onclick: () => { Object.assign(ui, { q: '', fKind: '', fCat: '', filterAccount: '', period: 'mes', from: '', to: '' }); render(); } })
        : h('button', { class: 'btn primary', type: 'button', onclick: () => openMovForm(), text: '＋ Añadir movimiento' })));
    return;
  }

  // Selección para cambiar categoría o eliminar varios a la vez
  const selectable = (m) => !m.virtual && ['gasto', 'ingreso', 'transferencia'].includes(m.kind);
  if (ui.selecting) {
    const shown = list.filter(selectable);
    const all = shown.length && shown.every((m) => ui.sel.has(m.id));
    root.append(h('div', { class: 'row between', style: 'margin:-4px 0 4px' },
      h('button', { class: 'link-btn', type: 'button', text: all ? 'Quitar todos' : `Seleccionar los ${shown.length}`, onclick: () => {
        ui.sel = all ? new Set() : new Set(shown.map((m) => m.id));
        render();
      } }),
      h('span', { class: 'hint', text: `${ui.sel.size} seleccionado(s)` })));
  }

  let lastDate = null;
  let ul = null;
  for (const m of list) {
    if (m.date !== lastDate) {
      root.append(h('div', { class: 'day mv-fijo', text: dayLabel(m.date) }));
      ul = h('div', { class: 'list' });
      root.append(ul);
      lastDate = m.date;
    }
    const row = movRow(m, d);
    if (ui.selecting && selectable(m)) {
      const on = ui.sel.has(m.id);
      row.setAttribute('tabindex', '-1');
      ul.append(h('div', { class: 'selrow' + (on ? ' on' : ''), role: 'checkbox', 'aria-checked': String(on), tabindex: '0',
        onclick: () => { if (on) ui.sel.delete(m.id); else ui.sel.add(m.id); render(); },
        onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.currentTarget.click(); } } },
        h('span', { class: 'tick', 'aria-hidden': 'true', text: on ? '✓' : '' }), row));
    } else ul.append(row);
  }

  if (ui.selecting) {
    const picked = d.realMovs.filter((m) => ui.sel.has(m.id));
    const catSel = h('select', { 'aria-label': 'Nueva categoría' }, opt('', 'Cambiar categoría a…', true),
      h('optgroup', { label: 'Gastos' }, d.cats.filter((c) => c.kind === 'gasto' && !c.archived).map((c) => opt(c.id, c.name))),
      h('optgroup', { label: 'Ingresos' }, d.cats.filter((c) => c.kind === 'ingreso' && !c.archived).map((c) => opt(c.id, c.name))));
    root.append(h('div', { class: 'selbar' },
      catSel,
      h('button', { class: 'btn primary', type: 'button', text: 'Aplicar', disabled: !picked.length, onclick: async () => {
        const cat = d.catById.get(catSel.value);
        if (!cat) return setStatus('Elige una categoría.', 'warn');
        const ok = picked.filter((m) => m.kind === cat.kind);
        const skipped = picked.length - ok.length;
        if (!ok.length) return setStatus(`Ninguno de los seleccionados es un ${cat.kind}.`, 'warn');
        ui.selecting = false;
        await saveRecords(ok.map((m) => ({ ...m, categoryId: cat.id })));
        setStatus(`${ok.length} movimiento(s) pasaron a «${cat.name}»${skipped ? `; ${skipped} no, porque no son ${cat.kind === 'gasto' ? 'gastos' : 'ingresos'}` : ''}.`, 'ok');
      } }),
      h('button', { class: 'btn danger', type: 'button', text: 'Eliminar', disabled: !picked.length, onclick: async () => {
        if (!confirm(`¿Eliminar ${picked.length} movimiento(s)? Podrás recuperarlos desde la Papelera durante ${TRASH_DAYS} días.`)) return;
        const trash = 'del-' + crypto.randomUUID().slice(0, 8);
        ui.selecting = false;
        await saveRecords(picked.map((m) => ({ ...m, deleted: true, trash })));
        setStatus(`${picked.length} movimiento(s) eliminados.`, 'ok');
      } }),
      h('button', { class: 'btn', type: 'button', text: 'Listo', onclick: () => { ui.selecting = false; render(); } })));
  }
}





// ---------- Comparar con un índice ----------
// Historial de cierres guardado en este dispositivo (no se sincroniza): { on: fecha, start, data: { SÍMBOLO: serie } }.
const pctTxt1 = (p) => (p === null || p === undefined ? '—' : `${p > 0 ? '+' : p < 0 ? '−' : ''}${(Math.abs(p) * 100).toFixed(1).replace('.', ',')}%`);
const MAX_BENCH = 3;
const BENCH_COLORS = ['var(--s2)', 'var(--s3)', 'var(--s4)'];
let seriesCache = null;
async function getSeriesCache() {
  if (!seriesCache) seriesCache = (await store.getMeta('series')) || { on: '', start: '', data: {} };
  return seriesCache;
}

function benchSymbols(d) {
  return (d.benchCfg && Array.isArray(d.benchCfg.symbols) ? d.benchCfg.symbols : ['VOO', 'QQQ']).slice(0, MAX_BENCH);
}

async function setBenchSymbols(list) {
  await saveRecord({ col: 'config', id: 'benchmarks', symbols: list, deleted: false });
}

function renderBenchmark(root, d) {
  const box = collapsible('inv-bench', 'Comparar con un índice');
  root.append(box.el);
  const sel = benchSymbols(d);
  const usdOps = d.ops.filter((o) => o.currency === 'USD');
  const chips = h('div', { class: 'chips' }, BENCHMARKS.map((b) => {
    const on = sel.includes(b.symbol);
    return h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), title: b.hint, onclick: () => {
      if (on) return setBenchSymbols(sel.filter((x) => x !== b.symbol));
      if (sel.length >= MAX_BENCH) { ui.benchMsg = `Puedes comparar con hasta ${MAX_BENCH} a la vez; quita uno primero.`; return render(); }
      return setBenchSymbols([...sel, b.symbol]);
    } }, h('strong', { text: b.symbol }), ` ${b.name}`);
  }), sel.filter((x) => !BENCHMARKS.some((b) => b.symbol === x)).map((x) =>
    h('button', { type: 'button', class: 'chip on', 'aria-pressed': 'true', onclick: () => setBenchSymbols(sel.filter((y) => y !== x)) }, h('strong', { text: x }), ' ✕')),
  h('button', { type: 'button', class: 'chip', text: '＋ Otro', onclick: () => {
    const v = normSymbol(prompt('Símbolo de un ETF o acción de EE. UU. (por ejemplo SPY o SCHD):') || '');
    if (!v) return;
    if (sel.includes(v)) return;
    if (sel.length >= MAX_BENCH) { ui.benchMsg = `Puedes comparar con hasta ${MAX_BENCH} a la vez; quita uno primero.`; return render(); }
    setBenchSymbols([...sel, v]);
  } }));
  box.body.append(h('p', { class: 'hint', style: 'margin:0 0 8px', text: '¿Te habría ido mejor poniendo cada compra en un índice? Elige con cuáles comparar (cada índice se sigue con su ETF).' }), chips);
  if (ui.benchMsg) { box.body.append(h('p', { class: 'warn-text', text: ui.benchMsg })); ui.benchMsg = ''; }
  const out = h('div', { class: 'bench-out' });
  box.body.append(out);
  if (!usdOps.some((o) => o.kind === 'compra')) { out.append(h('p', { class: 'hint', text: 'Registra tus compras en dólares para comparar.' })); return; }
  if (!sel.length) { out.append(h('p', { class: 'hint', text: 'Elige al menos un índice.' })); return; }
  if (!getPxKey()) {
    out.append(h('p', { class: 'hint', text: 'Para comparar hace falta el historial de precios, que se trae con tu clave de Twelve Data (Ajustes → Precios de inversiones).' }));
    return;
  }
  out.append(h('p', { class: 'hint', text: 'Cargando historial de precios…' }));
  fillBenchmark(out, d, sel).catch((e) => { out.replaceChildren(h('p', { class: 'error', text: e.message || String(e) })); });
}

async function fillBenchmark(out, d, sel, force = false) {
  const usdOps = d.ops.filter((o) => o.currency === 'USD');
  // Una semana antes de la primera compra: si fue en fin de semana o festivo, se usa el cierre anterior.
  const start = addDays(usdOps.map((o) => o.date).sort()[0], -7);
  const held = [...new Set(usdOps.filter((o) => o.kind !== 'dividendo').map((o) => o.symbol))];
  const need = [...new Set([...sel, ...held])];
  const today = todayStr();
  const cache = await getSeriesCache();
  const fresh = (sym) => cache.on === today && cache.start <= start && cache.data[sym];
  const missing = need.filter((x) => !fresh(x));
  let problems = [];
  if (missing.length && (force || ui.seriesTried !== today + need.join())) {
    ui.seriesTried = today + need.join();
    // Si cambió el rango o el día, se piden todos (1 crédito por símbolo, máx. 8 por consulta).
    const ask = cache.on === today && cache.start <= start ? missing : need;
    const r = await fetchSeries(ask, start, getPxKey());
    if (r.fatal) problems.push(r.fatal);
    for (const [k, v] of Object.entries(r.errors)) problems.push(`${k}: ${v}.`);
    if (r.skipped.length) problems.push(`Por el límite gratis no se consultaron: ${r.skipped.join(', ')}.`);
    if (Object.keys(r.series).length) {
      if (!(cache.on === today && cache.start <= start)) { cache.data = {}; cache.on = today; cache.start = start; }
      Object.assign(cache.data, r.series);
      await store.setMeta('series', cache);
    }
  }
  if (!out.isConnected) return;
  const hist = cache.data;
  const usdTotal = d.inv.totals.USD ? d.inv.totals.USD.value : 0;
  const mine = actualResult(usdOps, usdTotal);
  const res = sel.map((sym) => ({ sym, r: hist[sym] ? benchmarkResult(usdOps, hist[sym], today) : null }));
  const row = (label, r, main) => h('tr', { class: main ? 'main' : '' },
    h('td', { text: label }),
    h('td', { class: 'num', text: r ? formatMoney(r.value, 'USD') : '—' }),
    h('td', { class: 'num ' + (r ? toneOf(r.gain) : ''), text: r ? `${signedMoney(r.gain, 'USD')}` : '—' }),
    h('td', { class: 'num ' + (r ? toneOf(r.gain) : ''), text: r ? pctTxt1(r.pct) : '—' }));
  const nodes = [];
  const first = res.find((x) => x.r);
  if (first) {
    const diff = mine.gain - first.r.gain;
    nodes.push(h('p', { class: 'bench-verdict ' + toneOf(diff) },
      diff >= 0 ? `Vas ${formatMoney(diff, 'USD')} por encima de ${first.sym} (${benchName(first.sym)}).` : `Vas ${formatMoney(-diff, 'USD')} por debajo de ${first.sym} (${benchName(first.sym)}): con ese índice tendrías más.`));
  }
  nodes.push(h('table', { class: 'tbl bench-tbl' },
    h('thead', {}, h('tr', {}, h('th', { text: '' }), h('th', { class: 'num', text: 'Valor hoy' }), h('th', { class: 'num', text: 'Ganancia' }), h('th', { class: 'num', text: '%' }))),
    h('tbody', {}, row('Tu portafolio', mine, true), res.map((x) => row(`Con ${x.sym}`, x.r)))));

  // Gráfica de valor en el tiempo
  const okBench = sel.filter((x) => hist[x]);
  if (okBench.length && held.every((x) => hist[x])) {
    const dates = sampleDates(addDays(start, 7), today);
    const lines = historyLines(usdOps, hist, okBench, dates);
    const pt = (p, i, arr) => ({ ...p, full: fmtDayFull(p.date),
      label: i === arr.length - 1 ? 'Hoy' : i === 0 || p.date.slice(0, 7) !== arr[i - 1].date.slice(0, 7) ? benchMonth(p.date) : '' });
    const series = [
      { name: 'Tu portafolio', short: 'Tú', color: 'var(--s1)', main: true, points: lines.mine.map(pt) },
      ...okBench.map((sym, i) => ({ name: `Con ${sym} (${benchName(sym)})`, short: sym, color: BENCH_COLORS[i], points: lines.bench[sym].map(pt) })),
    ];
    if (series[0].points.some((p) => p.value !== null)) {
      const card = h('div', { class: 'chart-card bench-chart' },
        h('h3', { text: 'Valor en el tiempo' }),
        h('div', { class: 'legend' }, series.map((sr) => h('span', {}, h('i', { style: `background:${sr.color}` }), sr.name))));
      nodes.push(card);
      requestAnimationFrame(() => {
        if (!card.isConnected) return;
        card.append(multiLine(card.clientWidth - 28, series, 'USD', 'Valor de tu portafolio frente a los índices'),
          tableView(['Fecha', ...series.map((sr) => sr.short)], series[0].points.map((p, i) => [p.full, ...series.map((sr) => (sr.points[i].value === null ? '—' : formatMoney(sr.points[i].value, 'USD')))])));
      });
    }
  } else if (okBench.length) {
    problems.push('Falta el historial de alguna de tus acciones para dibujar la gráfica.');
  }
  const noData = sel.filter((x) => !hist[x] && !problems.some((p) => p.startsWith(x + ':')));
  if (noData.length) problems.push(`Sin historial de precios para ${noData.join(', ')}.`);
  if (problems.length) nodes.push(h('p', { class: 'hint', text: problems.join(' ') }));
  nodes.push(h('p', { class: 'hint', style: 'margin-top:8px' },
    'Simula que cada compra y venta la hubieras hecho en el índice el mismo día y por el mismo monto. Tus dividendos cuentan; los del índice no. Precios de cierre, una vez al día. ',
    h('button', { class: 'link-btn', type: 'button', text: 'Volver a consultar', onclick: () => { out.replaceChildren(h('p', { class: 'hint', text: 'Consultando…' })); fillBenchmark(out, ui.data, sel, true); } })));
  out.replaceChildren(...nodes);
}
const benchMonth = (ds) => { const [y, m] = ds.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('es-CO', { month: 'short' }).replace('.', '') + (m === 1 ? ` ${String(y).slice(2)}` : ''); };
const fmtDayFull = (ds) => { const [y, m, dd] = ds.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }); };

// ---------- Asignación objetivo, próxima compra y rebalanceo (todo en pesos) ----------
const planCfgOf = (d) => ({ accountId: '', fee: { ...FEE_DEFAULT }, range: { min: 40, max: 60 }, regions: {}, ...(d.planCfg || {}) });
async function savePlan(d, patch) {
  const c = planCfgOf(d);
  await saveRecord({ col: 'config', id: 'plan', accountId: c.accountId, fee: c.fee, range: c.range, regions: c.regions, ...patch, deleted: false });
}
// Precio en pesos por unidad de cada símbolo: el de tu posición, o uno guardado para un ETF que aún no tienes.
function unitPricesCop(d, rows, symbols) {
  const out = {};
  for (const r of rows) if (r.unit > 0) out[r.symbol] = r.unit;
  for (const sym of symbols) {
    if (out[sym]) continue;
    const px = d.prices.get(sym);
    if (!px || !(px.price > 0)) continue;
    const cur = px.currency || (PROXIES[sym] ? 'COP' : 'USD');
    if (cur === 'COP') out[sym] = Math.round(px.price);
    else if (d.fx && d.fx.price > 0) out[sym] = Math.round((px.price / 100) * d.fx.price);
  }
  return out;
}
// Lo que aportas al mes (para estimar cuándo te alcanza): meta de ahorro de esa cuenta o la etapa actual de la proyección.
function monthlyFor(d, accountId) {
  const g = d.goals.find((x) => x.accountId === accountId);
  if (g) { const t = goalTargets(g); if (t.monthly > 0) return t.monthly; }
  const p = projCfg(d);
  const y = Number(todayStr().slice(0, 4));
  let m = 0;
  for (const ph of [...p.phases].sort((a, b) => a.from - b.from)) if (y >= ph.from) m = ph.monthly || 0;
  return m || (p.phases[0] ? p.phases[0].monthly : 0);
}

function renderAllocation(root, d) {
  const box = collapsible('inv-alloc', 'Asignación y próxima compra');
  root.append(box.el);
  const fxNow = d.fx ? d.fx.price : 0;
  const { rows, missing } = copRows(d.inv.rows, fxNow);
  const targets = d.allocCfg && Array.isArray(d.allocCfg.targets) ? d.allocCfg.targets.filter((t) => t.pct > 0) : [];
  if (missing.length) box.body.append(h('p', { class: 'hint', text: `Sin el dólar de hoy no se cuentan ${missing.join(', ')}. Escribe la TRM en «Dólar e inflación».` }));
  if (!targets.length) {
    box.body.append(h('p', { class: 'hint', text: 'Define qué porcentaje quieres de cada ETF (por ejemplo ISAC 75 %, EIMI 15 %, IJPA 10 %). Todo se compara en pesos, también lo que tienes en dólares. La app te dice qué tan lejos estás y qué comprar en la próxima compra, sin vender nada.' }),
      h('button', { class: 'btn primary', type: 'button', text: 'Definir objetivos', onclick: () => openAllocForm(rows, targets) }));
    return;
  }
  const al = allocation(rows, targets);
  const label = (b) => (b.symbol === OTHER ? `Otras${b.members && b.members.length ? ` (${b.members.join(', ')})` : ''}` : b.symbol);
  box.body.append(h('div', { class: 'alloc' }, al.list.map((b) => {
    const off = Math.abs(b.diff) >= 5;
    return h('div', { class: 'alloc-row' },
      h('div', { class: 'alloc-head' },
        h('strong', { text: label(b) }),
        h('span', { class: 'hint', text: `${b.actual.toFixed(0)} % de ${b.target.toFixed(0)} %` })),
      h('div', { class: 'alloc-track', role: 'img', 'aria-label': `${label(b)}: ${b.actual.toFixed(0)} % actual, objetivo ${b.target.toFixed(0)} %` },
        h('div', { class: 'alloc-fill mv-llena', style: `width:${Math.min(100, b.actual).toFixed(1)}%` }),
        h('div', { class: 'alloc-target', style: `left:${Math.min(100, b.target).toFixed(1)}%` })),
      h('div', { class: 'alloc-note ' + (off ? 'warn' : ''), text: al.total <= 0 ? 'todavía sin invertir' : Math.abs(b.diff) < 1 ? '✓ en el objetivo'
        : b.diff < 0 ? `${off ? '⚠ ' : ''}faltan ${(-b.diff).toFixed(0)} puntos (${formatMoney(b.gapValue, 'COP')})`
        : `${off ? '⚠ ' : ''}sobran ${b.diff.toFixed(0)} puntos (${formatMoney(-b.gapValue, 'COP')})` }));
  })), h('p', { class: 'hint', style: 'margin:6px 0 10px', text: 'La barra es lo que tienes hoy (en pesos, lo de dólares con la TRM de hoy); la línea vertical, tu objetivo.' }));

  // Próxima compra
  const c = planCfgOf(d);
  const acc = c.accountId ? d.accById.get(c.accountId) : null;
  const saved = acc ? Math.max(0, d.balances.get(acc.id) || 0) : null;
  const prices = unitPricesCop(d, rows, targets.map((t) => t.symbol));
  const card = h('div', { class: 'chart-card plan-card' }, h('h3', { text: 'Próxima compra' }));
  box.body.append(card);
  if (acc && acc.currency === 'COP') {
    const goal = c.fee.minBuy;
    const share = goal > 0 ? Math.min(1, saved / goal) : 0;
    const monthly = monthlyFor(d, acc.id);
    const left = Math.max(0, goal - saved);
    const when = left <= 0 ? 'Ya te alcanza para comprar.' : monthly > 0 ? `Te faltan ${formatMoney(left, 'COP')}: unas ${Math.max(1, Math.ceil((left / monthly) * 4.35))} semanas con ${formatMoney(monthly, 'COP')} al mes.` : `Te faltan ${formatMoney(left, 'COP')}.`;
    card.append(h('div', { class: 'line' }, h('span', { text: `Ahorrado en ${acc.name}` }), h('strong', { text: `${formatMoney(saved, 'COP')} de ${formatMoney(goal, 'COP')}` })),
      h('div', { class: 'alloc-track', role: 'img', 'aria-label': `${Math.round(share * 100)} % del mínimo para comprar` }, h('div', { class: 'alloc-fill', style: `width:${(share * 100).toFixed(1)}%` })),
      h('p', { class: 'hint', style: 'margin:4px 0 10px', text: when }));
  }
  const result = h('div');
  const cashIn = h('input', { type: 'text', inputmode: 'decimal', class: 'money', placeholder: 'Ej: 1.200.000', value: ui.planCash || (saved ? toInput(saved, 'COP') : ''), 'aria-label': 'Plata disponible para la compra, en pesos' });
  const calc = () => {
    ui.planCash = cashIn.value;
    const cash = parseAmount(cashIn.value, 'COP') || 0;
    result.replaceChildren();
    if (!cash) return;
    const np = nextPurchase({ rows, targets, prices, cash, fee: c.fee });
    if (!np) return;
    if (np.warn === 'sin-precio') {
      result.append(h('p', { class: 'warn-text', text: `Falta el precio de ${np.symbol} en pesos. Escríbelo para calcular cuántas unidades alcanzan.` }),
        h('button', { class: 'btn', type: 'button', text: `Escribir precio de ${np.symbol}`, onclick: () => openUnitPriceForm(np.symbol) }));
      return;
    }
    if (np.warn === 'no-alcanza') {
      result.append(h('p', { class: 'warn-text', text: `Toca comprar ${np.symbol}, pero no alcanza para una unidad: necesitas unos ${formatMoney(np.need, 'COP')} con la comisión.` }));
      return;
    }
    result.append(
      h('button', { type: 'button', class: 'item', onclick: () => openInvForm(null, { symbol: np.symbol, kind: 'compra', currency: 'COP', qty: String(np.units), price: toInput(np.price, 'COP'), fee: toInput(np.fee, 'COP'), total: toInput(np.total, 'COP'), accountId: acc ? acc.id : '' }) },
        h('div', { class: 'main' }, h('div', { class: 'title', text: `Compra ${np.units} ${np.symbol}` }),
          h('div', { class: 'sub', text: `A unos ${formatMoney(np.price, 'COP')} · comisión ${formatMoney(np.fee, 'COP')} (${pctTxt1(np.pctFee).replace('+', '')}) · te sobran ${formatMoney(np.leftover, 'COP')}` }),
          h('div', { class: 'sub', text: 'Toca para registrarla cuando la hagas' })),
        h('div', { class: 'amt', text: formatMoney(np.total, 'COP') })),
      np.warn === 'pequena' ? h('p', { class: 'warn-text', text: `Es una compra pequeña: la comisión pesa ${pctTxt1(np.pctFee).replace('+', '')}. Con ${formatMoney(c.fee.minBuy, 'COP')} o más baja a ${pctTxt1(c.fee.fixed / c.fee.minBuy).replace('+', '')} o menos.` }) : '',
      h('p', { class: 'hint', style: 'margin:6px 0 0', text: 'Revisa en trii que el precio no esté por encima del valor del fondo y compra con orden límite.' }));
  };
  cashIn.addEventListener('input', calc);
  card.append(h('label', {}, '¿Cuánto tienes para esta compra? (pesos)', cashIn), result);
  calc();
  const fy = feesByYear(d.ops)[todayStr().slice(0, 4)] || {};
  const fc = fy.COP;
  card.append(h('div', { class: 'line', style: 'margin-top:10px' }, h('span', { text: `Comisiones ${todayStr().slice(0, 4)} (${fc ? fc.trades : 0} operaciones en pesos)` }),
    h('span', { text: fc ? `${formatMoney(fc.fees, 'COP')}${fc.bought > 0 ? ` · ${pctTxt1(fc.fees / fc.bought).replace('+', '')} de lo comprado` : ''}` : formatMoney(0, 'COP') })),
  fy.USD && fy.USD.fees > 0 ? h('div', { class: 'line' }, h('span', { text: 'Comisiones en dólares' }), h('span', { text: formatMoney(fy.USD.fees, 'USD') })) : '');
  box.body.append(h('div', { class: 'row wrap', style: 'margin-top:10px' },
    h('button', { class: 'btn', type: 'button', text: 'Editar objetivos', onclick: () => openAllocForm(rows, targets) }),
    h('button', { class: 'btn', type: 'button', text: 'Revisar prima', onclick: () => openPremiumForm(d, targets.map((t) => t.symbol), prices) }),
    h('button', { class: 'btn', type: 'button', text: 'Ahorro y comisión', onclick: () => openPlanForm(d) })));
}

function openUnitPriceForm(symbol) {
  const err = h('p', { class: 'error', hidden: true });
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const m = parseAmount(ev.target.elements.px.value, 'COP');
    if (!m) { err.textContent = 'Escribe un precio mayor que cero.'; err.hidden = false; return; }
    closeSheet();
    await saveRecord({ col: 'precios', id: 'px-' + symbol, symbol, price: m, currency: 'COP', asOf: Date.now(), source: 'manual', anchorPrice: m, anchorDate: todayStr(), deleted: false });
  } },
    h('h3', { text: `Precio de ${symbol} en pesos` }),
    h('p', { class: 'hint', text: 'El precio por unidad que ves hoy en trii. Desde ahí la app lo estima cada día si tienes la clave de Twelve Data.' }),
    h('label', {}, 'Precio por unidad', h('input', { type: 'text', name: 'px', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 392.000' })),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

function openPremiumForm(d, symbols, prices) {
  const out = h('p', { class: 'premium-out', 'aria-live': 'polite' });
  const fx = d.fx ? d.fx.price : 0;
  const sym = h('select', { name: 'sym' }, [...new Set([...symbols, ...Object.keys(PROXIES)])].map((s) => opt(s, s)));
  const pin = h('input', { type: 'text', name: 'p', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 395.000' });
  const nav = h('input', { type: 'text', name: 'nav', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 111,36' });
  const fxIn = h('input', { type: 'text', name: 'fx', inputmode: 'decimal', autocomplete: 'off', value: fx ? String(fx).replace('.', ',') : '' });
  const upd = () => {
    const p = parseAmount(pin.value, 'COP');
    const n = parseQty(nav.value);
    const f = parseQty(fxIn.value);
    const pr = premium(p, n, f);
    if (pr === null) { out.textContent = 'Escribe el precio de trii, el NAV y la TRM.'; out.className = 'premium-out hint'; return; }
    const fair = Math.round(n * f);
    out.className = 'premium-out ' + (pr > 0.01 ? 'neg' : pr < -0.01 ? 'pos' : '');
    out.textContent = `Valor del fondo en pesos: ${formatMoney(fair, 'COP')}. ${pr > 0.01 ? `trii está ${pctTxt1(pr).replace('+', '')} por encima: espera o pon una orden límite más baja.` : pr < -0.01 ? `trii está ${pctTxt1(-pr).replace('+', '')} por debajo: buen precio.` : 'Precio justo (diferencia menor de 1 %).'}`;
  };
  const fillNav = () => { const r = d.prices.get(sym.value); if (r && r.source === 'lse' && r.navUsd > 0) nav.value = String(r.navUsd).replace('.', ','); };
  sym.addEventListener('change', () => { const v = prices[sym.value]; if (v && !pin.value) pin.value = toInput(v, 'COP'); fillNav(); upd(); });
  fillNav();
  for (const i of [pin, nav, fxIn]) i.addEventListener('input', upd);
  if (prices[sym.value]) pin.value = toInput(prices[sym.value], 'COP');
  upd();
  openSheet(h('div', { class: 'form' },
    h('h3', { text: 'Revisar prima' }),
    h('p', { class: 'hint', text: 'Compara el precio en trii con el valor real del fondo. El NAV (en USD) está en la ficha del ETF en ishares.com, arriba a la derecha («NAV a …»). Con la clave de Alpha Vantage se llena solo con el precio en Londres.' }),
    h('label', {}, 'ETF', sym),
    h('label', {}, 'Precio en trii (pesos)', pin),
    h('label', {}, 'NAV del fondo (USD)', nav),
    h('label', {}, 'TRM de hoy', fxIn),
    out,
    h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }))));
}

function openPlanForm(d) {
  const c = planCfgOf(d);
  const err = h('p', { class: 'error', hidden: true });
  const accs = d.accounts.filter((a) => a.currency === 'COP' && !a.archived && a.type !== 'credito');
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    const fee = { fixed: parseAmount(f.fixed.value, 'COP'), upTo: parseAmount(f.upTo.value, 'COP'), pct: parseQty(f.pct.value), minBuy: parseAmount(f.minBuy.value, 'COP') };
    if (Object.values(fee).some((v) => v === null || v < 0) || fee.pct > 10) { err.textContent = 'Revisa los valores de la comisión.'; err.hidden = false; return; }
    closeSheet();
    await savePlan(d, { accountId: f.acc.value, fee });
  } },
    h('h3', { text: 'Ahorro y comisión' }),
    h('label', {}, 'Cuenta donde ahorras para la próxima compra',
      h('select', { name: 'acc' }, opt('', 'Ninguna', !c.accountId), accs.map((a) => opt(a.id, a.name, a.id === c.accountId)))),
    h('p', { class: 'hint', text: 'Por ejemplo una cajita de Nu solo para esto. La app te muestra cuánto llevas y cuánto falta.' }),
    h('div', { class: 'section-title', text: 'Comisión de tu plataforma (trii)' }),
    h('div', { class: 'sim-hist-in' },
      h('label', {}, 'Fija por operación', h('input', { type: 'text', name: 'fixed', inputmode: 'decimal', value: toInput(c.fee.fixed, 'COP') })),
      h('label', {}, 'Hasta (monto)', h('input', { type: 'text', name: 'upTo', inputmode: 'decimal', value: toInput(c.fee.upTo, 'COP') })),
      h('label', {}, 'Encima de eso (%)', h('input', { type: 'text', name: 'pct', inputmode: 'decimal', value: String(c.fee.pct).replace('.', ',') })),
      h('label', {}, 'Compra mínima', h('input', { type: 'text', name: 'minBuy', inputmode: 'decimal', value: toInput(c.fee.minBuy, 'COP') }))),
    h('p', { class: 'hint', text: 'Tarifa de trii a dic. 2026: $12.500 + IVA ($14.875) hasta $5.000.000 y 0,25 % + IVA (0,2975 %) encima. La compra mínima es la que deja la comisión en 1,25 % o menos.' }),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

// ---------- Exposición por región ----------
function renderExposure(root, d) {
  const box = collapsible('inv-exp', 'Exposición por región');
  root.append(box.el);
  const c = planCfgOf(d);
  const { rows } = copRows(d.inv.rows, d.fx ? d.fx.price : 0);
  if (!rows.length) { box.body.append(h('p', { class: 'hint', text: 'Cuando tengas posiciones abiertas verás cuánto tienes en EE. UU., otros desarrollados y emergentes.' })); return; }
  const ex = exposure(rows, c.regions);
  const segs = [['us', 'EE. UU.', 'var(--s1)'], ['dev', 'Otros desarrollados', 'var(--s2)'], ['em', 'Emergentes', 'var(--s3)'], ['unknown', 'Sin clasificar', 'var(--grid)']].filter(([k]) => ex.pct[k] > 0.05);
  const us = ex.pct.us;
  const inRange = us >= c.range.min && us <= c.range.max;
  box.body.append(
    h('p', { class: 'bench-verdict ' + (inRange ? 'pos' : 'neg'), text: `${us.toFixed(0)} % en EE. UU.: ${inRange ? 'dentro' : us > c.range.max ? 'por encima' : 'por debajo'} de tu rango de ${c.range.min}–${c.range.max} %.` }),
    h('div', { class: 'exp-bar', role: 'img', 'aria-label': segs.map(([k, l]) => `${l} ${ex.pct[k].toFixed(0)} %`).join(', ') },
      segs.map(([k, , col]) => h('i', { style: `width:${ex.pct[k].toFixed(2)}%;background:${col}` }))),
    h('div', { class: 'legend' }, segs.map(([k, l, col]) => h('span', {}, h('i', { style: `background:${col}` }), `${l} ${ex.pct[k].toFixed(0)} %`))),
    ex.unknownSymbols.length > 0 ? h('p', { class: 'hint', text: `Sin región: ${ex.unknownSymbols.join(', ')}. Clasifícalos en «Editar regiones».` }) : '',
    h('p', { class: 'hint', text: 'Suma todo lo que tienes en pesos (lo de dólares con la TRM de hoy). Los repartos son aproximados: ISAC según iShares (dic. 2026), una acción cuenta en el país de la empresa.' }),
    h('button', { class: 'btn', type: 'button', text: 'Editar regiones y rango', onclick: () => openRegionsForm(d, rows.map((r) => r.symbol)) }));
}

function openRegionsForm(d, symbols) {
  const c = planCfgOf(d);
  const err = h('p', { class: 'error', hidden: true });
  const map = { ...REGION_DEFAULTS, ...c.regions };
  const syms = [...new Set(symbols)].sort();
  const num = (v) => { const x = parseQty(v); return x === null ? 0 : x; };
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    const min = num(f.min.value);
    const max = num(f.max.value);
    if (!(min >= 0 && max <= 100 && min <= max)) { err.textContent = 'El rango debe ir de 0 a 100 y el mínimo no puede pasar el máximo.'; err.hidden = false; return; }
    const regions = { ...c.regions };
    for (const s of syms) {
      const w = { us: num(f['us-' + s].value), dev: num(f['dev-' + s].value), em: num(f['em-' + s].value) };
      const sum = w.us + w.dev + w.em;
      if (sum > 0 && Math.abs(sum - 100) > 1) { err.textContent = `Los tres % de ${s} deben sumar 100.`; err.hidden = false; return; }
      const def = REGION_DEFAULTS[s];
      if (sum === 0) delete regions[s];
      else if (!def || def.us !== w.us || def.dev !== w.dev || def.em !== w.em) regions[s] = w;
      else delete regions[s];
    }
    closeSheet();
    await savePlan(d, { range: { min, max }, regions });
  } },
    h('h3', { text: 'Regiones' }),
    h('div', { class: 'section-title', text: 'Tu rango en EE. UU. (%)' }),
    h('div', { class: 'sim-hist-in' },
      h('label', {}, 'Mínimo', h('input', { type: 'text', name: 'min', inputmode: 'decimal', value: String(c.range.min) })),
      h('label', {}, 'Máximo', h('input', { type: 'text', name: 'max', inputmode: 'decimal', value: String(c.range.max) }))),
    h('div', { class: 'section-title', text: 'Reparto de cada posición (%)' }),
    syms.map((s) => {
      const w = map[s] || { us: '', dev: '', em: '' };
      const f = (k, l) => h('label', {}, l, h('input', { type: 'text', name: `${k}-${s}`, inputmode: 'decimal', value: w[k] === '' ? '' : String(w[k]).replace('.', ',') }));
      return h('div', {}, h('strong', { text: s }), h('div', { class: 'sim-hist-in' }, f('us', 'EE. UU.'), f('dev', 'Otros des.'), f('em', 'Emergentes')));
    }),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

// ---------- Para la declaración de renta ----------
function renderTax(root, d) {
  const box = collapsible('inv-renta', 'Para la declaración de renta');
  root.append(box.el);
  const years = [...new Set(d.ops.map((o) => Number(o.date.slice(0, 4))))].sort((a, b) => b - a);
  if (!years.length) return;
  const nowY = Number(todayStr().slice(0, 4));
  const year = years.includes(ui.taxYear) ? ui.taxYear : (years.find((y) => y < nowY) || years[0]);
  const rows = taxYear(d.ops, year);
  box.body.append(h('label', { class: 'sim-sel' }, 'Año gravable',
    h('select', { onchange: (e) => { ui.taxYear = Number(e.target.value); render(); } }, years.map((y) => opt(String(y), String(y), y === year)))));
  const money = (v, cur) => (v === null || v === undefined ? '—' : formatMoney(v, cur));
  box.body.append(h('div', { class: 'sim-scroll' }, h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, ['Símbolo', 'Tenías al 31 dic', 'Costo fiscal (pesos)', 'Compras', 'Ventas', 'Ganancia realizada', 'Dividendos', 'Trato'].map((t, i) => h('th', { class: i ? 'num' : '', text: t })))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('td', { text: r.symbol }),
      h('td', { class: 'num', text: r.qty > 0 ? `${fmtQty(r.qty)} un.` : '0' }),
      h('td', { class: 'num', text: r.qty > 0 ? money(r.costCop, 'COP') : '—' }),
      h('td', { class: 'num', text: r.bought ? money(r.bought, r.currency) : '—' }),
      h('td', { class: 'num', text: r.sold ? money(r.sold, r.currency) : '—' }),
      h('td', { class: 'num', text: r.realized ? signedMoney(r.realized, r.currency) : '—' }),
      h('td', { class: 'num', text: r.dividends ? money(r.dividends, r.currency) : '—' }),
      h('td', { class: 'num', text: r.exempt ? 'MGC: venta exenta*' : 'Exterior: gravada' })))))));
  const fy = feesByYear(d.ops)[String(year)] || {};
  const totCost = rows.reduce((a, r) => a + (r.qty > 0 && r.costCop ? r.costCop : 0), 0);
  const sim = simCfgOf(d).years || {};
  const close = sim[year] && sim[year].v1 ? Number(sim[year].v1) : (year === nowY ? invValueCop(d) : null);
  const uvt = UVT[year + 1];
  const limit = uvt ? 2000 * uvt : null;
  const line = (a, b) => h('div', { class: 'line' }, h('span', { text: a }), h('span', { text: b }));
  box.body.append(h('div', { class: 'sim-lines', style: 'margin-top:10px' },
    line('Costo fiscal total al 31 dic', formatMoney(totCost, 'COP')),
    line(`Valor al 31 dic ${year}`, close ? formatMoney(close, 'COP') + (sim[year] && sim[year].v1 ? '' : ' (hoy)') : 'guárdalo en «Tu año frente a la historia»'),
    line('Comisiones del año', [fy.COP && formatMoney(fy.COP.fees, 'COP'), fy.USD && formatMoney(fy.USD.fees, 'USD')].filter(Boolean).join(' + ') || formatMoney(0, 'COP'))),
  limit && close !== null ? h('p', { class: close > limit ? 'warn-text' : 'hint', style: 'margin-top:8px',
    text: `Activos en el exterior al 1 de enero de ${year + 1}: ${formatMoney(close, 'COP')} frente a 2.000 UVT (${formatMoney(limit, 'COP')} con la UVT de ${year + 1}${year + 1 === 2027 ? ', valor del proyecto de la DIAN' : ''}). ${close > limit ? 'Lo pasas: revisa con un contador si debes presentar la declaración de activos en el exterior.' : 'Estás por debajo.'}` }) : '',
  h('p', { class: 'hint', style: 'margin-top:8px', text: '* Según el manual de EY (2024), la ganancia al vender ETF irlandeses del MGC no es renta ni ganancia ocasional (art. 36-1), si no pasas del 3 % del fondo. Lo comprado en dólares en el exterior paga ganancia ocasional (15 %) si lo tuviste 2 años o más; si no, renta. Igual se declara todo en el patrimonio, y los ETF del MGC también cuentan como activos en el exterior. Es una guía, no asesoría tributaria.' }));
}

// ---------- Precios estimados de ETF del MGC ----------
const isoDay = (ms) => { const t = new Date(ms); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
async function refreshEstimates(manual) {
  const d = ui.data;
  const key = getPxKey();
  const avKey = getAvKey();
  if (!d || !(key || avKey) || !(d.fx && d.fx.price > 0)) return { recs: [], problems: [] };
  const problems = [];
  const want = [];
  const mgc = d.inv.rows.filter((x) => x.open && x.currency === 'COP' && PROXIES[x.symbol]);
  for (const r of mgc) {
    const rec = d.prices.get(r.symbol);
    let anchor = rec && rec.anchorPrice > 0 ? { price: rec.anchorPrice, date: rec.anchorDate }
      : rec && rec.source === 'manual' && rec.price > 0 ? { price: rec.price, date: isoDay(rec.asOf) } : null;
    const lastOp = d.ops.filter((o) => o.symbol === r.symbol && o.price > 0 && o.kind !== 'dividendo').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (lastOp && (!anchor || lastOp.date > anchor.date)) anchor = { price: lastOp.price, date: lastOp.date };
    if (anchor && anchor.date) want.push({ symbol: r.symbol, proxy: PROXIES[r.symbol], anchor });
  }
  const today = todayStr();
  const est = {};
  if (key && want.length) await estimateWithProxies(want, key, today, est, problems);
  const recs = [];
  const lseSyms = new Set();
  if (avKey && mgc.length) {
    let lse = (await store.getMeta('lseCache')) || { on: '', tried: '', data: {} };
    const syms = mgc.map((r) => r.symbol);
    const need = manual ? syms : syms.filter((s) => !(lse.on === today && lse.data[s]));
    if (need.length && (manual || lse.tried !== today)) {
      const r = await fetchLseQuotes(need, avKey);
      if (r.fatal) problems.push(r.fatal);
      for (const [k, v] of Object.entries(r.errors)) problems.push(`${k} en Londres: ${v}.`);
      lse = { on: today, tried: today, data: { ...(lse.on === today ? lse.data : {}), ...r.quotes } };
      await store.setMeta('lseCache', lse);
    }
    for (const s of syms) {
      const q = lse.on === today ? lse.data[s] : null;
      if (!q) continue;
      const lp = lsePrice({ usd: q.usd, fx: d.fx.price, estimate: est[s] && est[s].price });
      if (!lp) continue;
      if (lp.suspicious) { problems.push(`${s}: el precio de Londres (US$ ${q.usd}) está muy lejos de lo esperado; se dejó la estimación.`); continue; }
      const w = want.find((x) => x.symbol === s);
      recs.push({ col: 'precios', id: 'px-' + s, symbol: s, price: lp.price, currency: 'COP', asOf: Date.now(), source: 'lse', navUsd: q.usd, lseDay: q.day, fx: d.fx.price,
        ...(w ? { anchorPrice: w.anchor.price, anchorDate: w.anchor.date } : {}), deleted: false });
      lseSyms.add(s);
    }
  }
  for (const [s, r] of Object.entries(est)) if (!lseSyms.has(s)) recs.push(r);
  if (manual && !recs.length && !problems.length) problems.push('No hay ETF del MGC con precio de referencia para estimar.');
  return { recs, problems };
}

// Estimación con el ETF de EE. UU. que sigue el mismo índice (Twelve Data) y la TRM. Llena `out` por símbolo.
async function estimateWithProxies(want, key, today, out, problems) {
  const d = ui.data;
  const start = addDays(want.map((w) => w.anchor.date).sort()[0], -7);
  let cache = (await store.getMeta('proxySeries')) || { on: '', start: '', data: {} };
  const proxies = [...new Set(want.map((w) => w.proxy))];
  if (!(cache.on === today && cache.start <= start && proxies.every((p) => cache.data[p]))) {
    const r = await fetchSeries(proxies, start, key);
    if (r.fatal) problems.push(r.fatal);
    for (const [k, v] of Object.entries(r.errors)) problems.push(`${k}: ${v}.`);
    if (Object.keys(r.series).length) { cache = { on: today, start, data: { ...(cache.on === today ? cache.data : {}), ...r.series } }; await store.setMeta('proxySeries', cache); }
  }
  const trm = (await store.getMeta('trmCache')) || {};
  for (const w of want) {
    const s = cache.data[w.proxy];
    if (!s) continue;
    if (!trm[w.anchor.date]) { const t = await fetchTrm(w.anchor.date); if (t.rate) trm[w.anchor.date] = t.rate; else { problems.push(`TRM del ${w.anchor.date}: ${t.error}`); continue; } }
    const price = estimatePrice({ anchorPrice: w.anchor.price, proxyAt: closeOn(s, w.anchor.date), proxyNow: s[s.length - 1][1], fxAt: trm[w.anchor.date], fxNow: d.fx.price });
    if (price) out[w.symbol] = ({ col: 'precios', id: 'px-' + w.symbol, symbol: w.symbol, price, currency: 'COP', asOf: Date.now(), source: 'estimado', proxy: w.proxy, anchorPrice: w.anchor.price, anchorDate: w.anchor.date, deleted: false });
  }
  await store.setMeta('trmCache', trm);
}

function openAllocForm(rows, targets) {
  const syms = [...new Set([...targets.map((t) => t.symbol), ...rows.map((r) => r.symbol)])];
  const state = syms.map((sym) => ({ symbol: sym, pct: (targets.find((t) => t.symbol === sym) || {}).pct || '' }));
  const err = h('p', { class: 'error', hidden: true });
  const sumEl = h('p', { class: 'hint' });
  const list = h('div', { class: 'list' });
  const total = () => state.reduce((a, x) => a + (Number(String(x.pct).replace(',', '.')) || 0), 0);
  const upd = () => {
    const t = total();
    sumEl.textContent = t > 100 ? `Suman ${t} %: no puede pasar de 100.` : `Suman ${t} %.${t < 100 ? ` El ${100 - t} % que sobra queda para «Otras» (lo que no tiene objetivo).` : ''}`;
    sumEl.className = t > 100 ? 'error' : 'hint';
  };
  const draw = () => {
    list.replaceChildren(...state.map((x) => h('div', { class: 'item alloc-edit' },
      h('div', { class: 'main' }, h('div', { class: 'title', text: x.symbol })),
      h('label', { class: 'pct' }, h('input', { type: 'text', inputmode: 'decimal', value: String(x.pct), 'aria-label': `Porcentaje objetivo de ${x.symbol}`, oninput: (e) => { x.pct = e.target.value; upd(); } }), ' %'))));
    upd();
  };
  draw();
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const t = total();
    if (t > 100) { err.textContent = 'Los porcentajes no pueden sumar más de 100.'; err.hidden = false; return; }
    const clean = state.map((x) => ({ symbol: x.symbol, pct: Math.round((Number(String(x.pct).replace(',', '.')) || 0) * 10) / 10 })).filter((x) => x.pct > 0);
    closeSheet();
    await saveRecord({ col: 'config', id: 'asignacion', targets: clean, deleted: false });
  } },
    h('h3', { text: 'Objetivo de asignación' }),
    h('p', { class: 'hint', text: 'Qué porcentaje de todo tu portafolio (en pesos, lo de dólares con la TRM de hoy) quieres en cada uno. Deja en blanco lo que no quieras fijar.' }),
    h('div', { class: 'chips' }, Object.values(TARGET_PRESETS).map((pr) => h('button', { type: 'button', class: 'chip', text: pr.name, onclick: () => {
      for (const x of state) x.pct = '';
      for (const t of pr.targets) { const e = state.find((x) => x.symbol === t.symbol); if (e) e.pct = String(t.pct); else state.push({ symbol: t.symbol, pct: String(t.pct) }); }
      draw();
    } }))),
    list,
    h('button', { class: 'btn', type: 'button', text: '＋ Agregar símbolo', onclick: () => {
      const v = normSymbol(prompt('Símbolo (por ejemplo ISAC):') || '');
      if (v && !state.some((x) => x.symbol === v)) { state.push({ symbol: v, pct: '' }); draw(); }
    } }),
    sumEl, err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

// ---------- Simulador: tu año frente a la historia y proyección ----------
const simCfgOf = (d) => ({ variant: 'p', extra: {}, years: {}, proj: null, ...(d.simCfg || {}) });
async function saveSim(d, patch) {
  const c = simCfgOf(d);
  await saveRecord({ col: 'config', id: 'simulador', variant: c.variant, extra: c.extra, years: c.years, proj: c.proj, year: c.year, ...patch, deleted: false });
}
// Valor de hoy de todas tus inversiones en pesos (lo de dólares con la TRM de hoy). null si falta la TRM.
function invValueCop(d) {
  const t = d.inv.totals;
  let v = t.COP ? t.COP.value : 0;
  if (t.USD && t.USD.value) { if (!(d.fx && d.fx.price > 0)) return null; v += (t.USD.value / 100) * d.fx.price; }
  return Math.round(v);
}
// Datos del año: lo guardado, o lo que se puede deducir (cierre del año anterior, valor y TRM de hoy).
function simYearData(d, year) {
  const c = simCfgOf(d);
  const saved = (c.years || {})[year] || {};
  const prev = (c.years || {})[year - 1] || {};
  const thisYear = year === Number(todayStr().slice(0, 4));
  const pick = (a, b) => (a !== undefined && a !== null && a !== '' ? Number(a) : b);
  const auto = { v1: thisYear ? invValueCop(d) : null, t1: thisYear && d.fx ? d.fx.price : null };
  return {
    v0: pick(saved.v0, pick(prev.v1, null)),
    t0: pick(saved.t0, pick(prev.t1, null)),
    v1: pick(saved.v1, auto.v1),
    t1: pick(saved.t1, auto.t1),
    cut: saved.cut || (thisYear ? todayStr() : `${year}-12-31`),
    autoV1: saved.v1 === undefined || saved.v1 === null || saved.v1 === '',
    saved,
  };
}

function renderSimYear(root, d) {
  const box = collapsible('inv-sim', 'Tu año frente a la historia');
  root.append(box.el);
  const c = simCfgOf(d);
  const nowY = Number(todayStr().slice(0, 4));
  const years = [...new Set([nowY, ...d.ops.map((o) => Number(o.date.slice(0, 4))), ...Object.keys(c.years || {}).map(Number)])].sort((a, b) => b - a);
  const year = years.includes(c.year) ? c.year : nowY;
  const yd = simYearData(d, year);
  const rets = variantReturns(c.extra, c.variant);
  const flows = yearFlows(d.ops, year, yd.cut, yd.t0 || 0, yd.t1 || 0);
  const v0 = yd.v0 || 0;
  const res = yd.v1 > 0 ? yearCompare({ year, cut: yd.cut, v0, v1: yd.v1, t0: yd.t0 || 0, t1: yd.t1 || 0, flows, rets }) : null;

  const sel = (label, value, options, onchange) => h('label', { class: 'sim-sel' }, label,
    h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([k, l]) => opt(k, l, String(k) === String(value)))));
  box.body.append(h('div', { class: 'sim-controls' },
    sel('Año', year, years.map((y) => [y, String(y)]), (v) => saveSim(d, { year: Number(v) })),
    sel('Portafolio', c.variant, Object.entries(VARIANTS).map(([k, v]) => [k, v.name]), (v) => saveSim(d, { variant: v }))));

  if (!res || res.me === null) {
    box.body.append(h('p', { class: 'hint', text: yd.v1 > 0
      ? 'Falta el valor al 1 de enero o la TRM de alguna compra en pesos para calcular. Revisa los datos del año.'
      : 'Escribe el valor de tus inversiones en la fecha de corte (o el dólar de hoy, si tienes posiciones en dólares) para comparar tu año con los años pasados.' }));
  } else {
    const cutTxt = fmtDayFull(yd.cut);
    box.body.append(
      h('div', { class: 'sim-big ' + toneOf(res.me) }, h('span', { text: pctTxt1(res.me) }), h('small', { text: res.ru !== null ? ' en dólares' : ' en pesos' })),
      h('p', { class: 'sim-sub', text: `Del 1 de enero al ${cutTxt}. Le ganaste a ${res.beat} de ${res.rows.length} años históricos en el mismo periodo; el año típico habría dado ${pctTxt1(res.median)}.${res.ru === null ? ' Escribe las TRM para separar el efecto del dólar.' : ''}` }));
    const lo = Math.min(res.lo, res.me);
    const hi = Math.max(res.hi, res.me);
    const pos = (v) => `${(((v - lo) / (hi - lo || 1)) * 92 + 4).toFixed(1)}%`;
    box.body.append(h('div', { class: 'sim-bar', role: 'img', 'aria-label': `Tu rendimiento ${pctTxt1(res.me)} entre los años históricos, de ${pctTxt1(res.lo)} a ${pctTxt1(res.hi)}` },
      res.rows.map((x) => h('i', { style: `left:${pos(x.p)}`, title: `${x.y}: ${pctTxt1(x.p)}` })),
      h('b', { style: `left:${pos(res.me)}` })),
    h('div', { class: 'sim-ends' }, h('span', { text: `Peor año ${pctTxt1(res.lo)}` }), h('span', { text: `Mejor año ${pctTxt1(res.hi)}` })));
    const line = (a, b, cls) => h('div', { class: 'line' }, h('span', { text: a }), h('span', { class: cls || '', text: b }));
    box.body.append(h('div', { class: 'sim-lines' },
      line('Rendimiento en pesos', pctTxt1(res.rc), toneOf(res.rc)),
      line('Rendimiento en dólares', pctTxt1(res.ru), toneOf(res.ru)),
      res.fxEffect !== null && line('Efecto del dólar', pctTxt1(res.fxEffect), toneOf(res.fxEffect)),
      line(`Compras netas del año (${flows.length})`, formatMoney(Math.round(res.net), 'COP')),
      line('Ganancia en pesos', signedMoney(Math.round(yd.v1 - v0 - res.net), 'COP'), toneOf(yd.v1 - v0 - res.net))));
    if (res.rows.some((x) => x.value !== null)) {
      box.body.append(tableView(['Como en', 'Periodo', 'Tendrías', 'Diferencia'],
        [...res.rows].sort((a, b) => b.p - a.p).map((x) => [String(x.y), pctTxt1(x.p), x.value === null ? '—' : formatMoney(x.value, 'COP'), x.value === null ? '—' : signedMoney(yd.v1 - x.value, 'COP')]),
        'Si este año hubiera sido como…'));
    }
  }
  box.body.append(h('div', { class: 'list', style: 'margin-top:10px' },
    h('button', { type: 'button', class: 'item', onclick: () => openSimYearForm(d, year) },
      h('div', { class: 'main' }, h('div', { class: 'title', text: `Datos de ${year}` }),
        h('div', { class: 'sub', text: `1 ene: ${yd.v0 !== null ? formatMoney(yd.v0, 'COP') : 'sin dato'} · corte: ${yd.v1 ? formatMoney(yd.v1, 'COP') : 'sin dato'}${yd.autoV1 && yd.v1 ? ' (hoy)' : ''}` })),
      h('div', { class: 'amt', text: 'Editar' })),
    h('button', { type: 'button', class: 'item', onclick: () => openSimHistForm(d) },
      h('div', { class: 'main' }, h('div', { class: 'title', text: 'Rendimientos históricos' }),
        h('div', { class: 'sub', text: `${rets.length} años (${rets[0].y}–${rets[rets.length - 1].y}) · agrega cada enero el año que terminó` })),
      h('div', { class: 'amt', text: 'Ver' }))),
    h('p', { class: 'hint', style: 'margin-top:8px', text: 'Las compras y ventas salen de tus operaciones del año. Compara en dólares para que el dólar no confunda; los años históricos son el rendimiento en dólares de cada ETF (iShares). Al cerrar el año, guarda el valor del 31 de diciembre: será el punto de partida del siguiente.' }));
}

function openSimYearForm(d, year) {
  const yd = simYearData(d, year);
  const err = h('p', { class: 'error', hidden: true });
  const money = (v) => (v === null || v === undefined ? '' : toInput(v, 'COP'));
  const rate = (v) => (v ? String(v).replace('.', ',') : '');
  const field = (label, name, value, ph) => h('label', {}, label, h('input', { type: 'text', name, inputmode: 'decimal', autocomplete: 'off', placeholder: ph || '', value }));
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    const amt = (x) => (x.trim() ? parseAmount(x, 'COP') : null);
    const trm = (x) => (x.trim() ? parseQty(x) : null);
    const rec = { v0: amt(f.v0.value), t0: trm(f.t0.value), v1: amt(f.v1.value), t1: trm(f.t1.value), cut: f.cut.value || null };
    if ([rec.t0, rec.t1].some((x) => x !== null && (x < 500 || x > 20000))) { err.textContent = 'La TRM debe ser el valor del dólar en pesos, por ejemplo 3.517,40.'; err.hidden = false; return; }
    if (rec.cut && !rec.cut.startsWith(String(year))) { err.textContent = `La fecha de corte debe ser de ${year}.`; err.hidden = false; return; }
    const c = simCfgOf(d);
    closeSheet();
    await saveSim(d, { years: { ...c.years, [year]: rec } });
  } },
    h('h3', { text: `Datos de ${year}` }),
    h('p', { class: 'hint', text: 'Valores en pesos de todas tus inversiones, como los ves en tus apps. Si dejas el valor de corte vacío se usa el de hoy (solo en el año en curso).' }),
    field('Valor al 1 de enero', 'v0', money(yd.saved.v0 ?? yd.v0), 'Ej: 3.600.000'),
    field('TRM al 1 de enero', 't0', rate(yd.saved.t0 ?? yd.t0), 'Ej: 3.757,20'),
    field('Valor en la fecha de corte', 'v1', money(yd.saved.v1), yd.v1 ? `Hoy: ${toInput(yd.v1, 'COP')}` : 'Ej: 4.200.000'),
    field('TRM en la fecha de corte', 't1', rate(yd.saved.t1), yd.t1 ? `Hoy: ${String(yd.t1).replace('.', ',')}` : 'Ej: 3.517,40'),
    h('label', {}, 'Fecha de corte', h('input', { type: 'date', name: 'cut', value: yd.saved.cut || '' })),
    h('button', { class: 'btn', type: 'button', text: 'Usar valor y TRM de hoy como cierre', disabled: !yd.v1, onclick: (e) => {
      const f = e.target.form.elements;
      if (yd.v1) f.v1.value = toInput(yd.v1, 'COP');
      if (yd.t1) f.t1.value = rate(yd.t1);
      f.cut.value = todayStr().startsWith(String(year)) ? todayStr() : `${year}-12-31`;
    } }),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

function openSimHistForm(d) {
  const c = simCfgOf(d);
  const rows = histRows(c.extra);
  const err = h('p', { class: 'error', hidden: true });
  const fmt = (v) => `${String(v).replace('.', ',')}%`;
  const w = (VARIANTS[c.variant] || VARIANTS.p).w;
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    const y = Math.round(Number(f.y.value));
    const vals = SIM_ETFS.map((s) => parseFloat(String(f[s].value).replace(',', '.')));
    if (!(y >= 1990 && y <= 2100) || vals.some((v) => !Number.isFinite(v) || v < -95 || v > 500)) { err.textContent = 'Escribe el año y el rendimiento de los cuatro ETF en %, por ejemplo 22,4 o -18,2.'; err.hidden = false; return; }
    closeSheet();
    await saveSim(d, { extra: { ...c.extra, [y]: vals } });
  } },
    h('h3', { text: 'Rendimientos históricos' }),
    h('p', { class: 'hint', text: 'Rendimiento total anual en dólares (valor del fondo). El dato está en la ficha de cada ETF en ishares.com, en «Rentabilidad por año natural». Los años parciales no entran en las cuentas.' }),
    h('div', { class: 'sim-scroll' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Año' }), SIM_ETFS.map((s) => h('th', { class: 'num', text: s })), h('th', { class: 'num', text: 'Tuyo' }))),
      h('tbody', {},
        rows.map((x) => h('tr', {}, h('td', { text: `${x.y}${x.mine ? ' ✎' : ''}` }), x.r.map((v) => h('td', { class: 'num', text: fmt(v) })), h('td', { class: 'num', text: pctTxt1(mix(x.r, w)) }))),
        Object.entries(PARTIAL).filter(([y]) => !rows.some((x) => x.y === Number(y))).map(([y, r]) =>
          h('tr', { class: 'muted' }, h('td', { text: `${y} (parcial)` }), r.map((v) => h('td', { class: 'num', text: fmt(v) })), h('td', { class: 'num', text: pctTxt1(mix(r, w)) })))))),
    h('div', { class: 'section-title', text: 'Agregar o corregir un año' }),
    h('div', { class: 'sim-hist-in' },
      h('label', {}, 'Año', h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', name: 'y', step: '1', value: String(Number(todayStr().slice(0, 4)) - (todayStr().slice(5, 7) === '12' ? 0 : 1)) })),
      SIM_ETFS.map((s) => h('label', {}, `${s} %`, h('input', { type: 'text', name: s, inputmode: 'decimal', autocomplete: 'off' })))),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar año' }))));
}

const PROJ_DEFAULT = { start: null, from: null, years: 30, phases: [{ from: 2027, monthly: 300000 }, { from: 2028, monthly: 600000 }, { from: 2029, monthly: 1250000 }] };
function projCfg(d) {
  const c = simCfgOf(d);
  const p = { ...PROJ_DEFAULT, ...(c.proj || {}) };
  const nowY = Number(todayStr().slice(0, 4));
  return { ...p, from: p.from || nowY + 1, start: p.start === null || p.start === undefined ? (invValueCop(d) || 0) : p.start, startAuto: p.start === null || p.start === undefined };
}

function renderProjection(root, d) {
  const box = collapsible('inv-proj', 'Proyección con aportes');
  root.append(box.el);
  const c = simCfgOf(d);
  const p = projCfg(d);
  const rets = variantReturns(c.extra, c.variant);
  const pr = project({ start: p.start, fromYear: p.from, years: p.years, phases: p.phases, rets });
  const L = pr.years.length - 1;
  const yE = pr.years[L];
  box.body.append(h('p', { class: 'hint', text: `Portafolio: ${(VARIANTS[c.variant] || VARIANTS.p).name}. Simula 3.000 futuros tomando cada año el rendimiento de uno de los ${rets.length} años históricos.` }));
  const card = (label, v, cls) => h('div', { class: 'sim-fig ' + (cls || '') }, h('small', { text: label }), h('strong', { text: formatMoney(v, 'COP') }));
  box.body.append(h('div', { class: 'sim-figs' },
    card('Aportado en total', pr.paid[L]),
    card(`Pesimista en ${yE}`, pr.lo[L]),
    card(`Medio en ${yE}`, pr.md[L], 'main'),
    card(`Optimista en ${yE}`, pr.hi[L])));
  const pts = (arr) => arr.map((v, i) => ({ date: `${pr.years[i]}-12-31`, value: v, full: String(pr.years[i]), label: i === 0 || i === L || pr.years[i] % 5 === 0 ? String(pr.years[i]) : '' }));
  const series = [
    { name: 'Medio', short: 'Medio', color: 'var(--s1)', main: true, points: pts(pr.md) },
    { name: 'Optimista (10 % mejor)', short: 'Optim.', color: 'var(--s2)', points: pts(pr.hi) },
    { name: 'Pesimista (10 % peor)', short: 'Pesim.', color: 'var(--s3)', points: pts(pr.lo) },
    { name: 'Aportado', short: 'Aport.', color: 'var(--muted)', points: pts(pr.paid) },
  ];
  const chart = h('div', { class: 'chart-card' }, h('h3', { text: 'Valor proyectado' }),
    h('div', { class: 'legend' }, series.map((sr) => h('span', {}, h('i', { style: `background:${sr.color}` }), sr.name))));
  box.body.append(chart);
  if (pr.years.length > 1) {
    requestAnimationFrame(() => {
      if (!chart.isConnected) return;
      chart.append(multiLine(chart.clientWidth - 28, series, 'COP', 'Proyección del valor del portafolio'),
        tableView(['Año', 'Aportado', 'Pesimista', 'Medio', 'Optimista'], pr.years.map((y, i) => [String(y), formatMoney(pr.paid[i], 'COP'), formatMoney(pr.lo[i], 'COP'), formatMoney(pr.md[i], 'COP'), formatMoney(pr.hi[i], 'COP')])));
    });
  }
  const phTxt = [...p.phases].sort((a, b) => a.from - b.from).map((x) => `${formatMoney(x.monthly, 'COP')}/mes desde ${x.from}`).join(' · ');
  box.body.append(h('div', { class: 'list', style: 'margin-top:10px' },
    h('button', { type: 'button', class: 'item', onclick: () => openProjForm(d) },
      h('div', { class: 'main' }, h('div', { class: 'title', text: 'Supuestos' }),
        h('div', { class: 'sub', text: `Desde ${p.from} · ${p.years} años · inicia con ${formatMoney(p.start, 'COP')}${p.startAuto ? ' (hoy)' : ''}` }),
        h('div', { class: 'sub', text: phTxt })),
      h('div', { class: 'amt', text: 'Editar' }))),
    h('p', { class: 'hint', style: 'margin-top:8px', text: 'En pesos de hoy sin descontar inflación, sin cambios del dólar ni comisiones. Con solo diez años de historia es una guía, no una predicción.' }));
}

function openProjForm(d) {
  const c = simCfgOf(d);
  const p = projCfg(d);
  const err = h('p', { class: 'error', hidden: true });
  const ph = [...p.phases].sort((a, b) => a.from - b.from);
  while (ph.length < 3) ph.push({ from: '', monthly: '' });
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    const from = Math.round(Number(f.from.value));
    const years = Math.round(Number(f.years.value));
    const startRaw = f.start.value.trim();
    const start = startRaw ? parseAmount(startRaw, 'COP') : null;
    const phases = ph.map((_, i) => ({ from: Math.round(Number(f['pf' + i].value)), monthly: f['pm' + i].value.trim() ? parseAmount(f['pm' + i].value, 'COP') : null }))
      .filter((x) => x.from && x.monthly !== null);
    if (!(from >= 2000 && from <= 2100) || !(years >= 1 && years <= 50)) { err.textContent = 'Revisa el año de inicio y los años a proyectar (1 a 50).'; err.hidden = false; return; }
    if (!phases.length) { err.textContent = 'Escribe al menos un aporte mensual con su año de inicio.'; err.hidden = false; return; }
    closeSheet();
    await saveSim(d, { proj: { start, from, years, phases } });
  } },
    h('h3', { text: 'Supuestos de la proyección' }),
    h('label', {}, 'Valor inicial (vacío = lo que tienes hoy)', h('input', { type: 'text', name: 'start', inputmode: 'decimal', autocomplete: 'off', value: p.startAuto ? '' : toInput(p.start, 'COP'), placeholder: toInput(invValueCop(d) || 0, 'COP') })),
    h('div', { class: 'sim-hist-in' },
      h('label', {}, 'Año de inicio', h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', name: 'from', step: '1', value: String(p.from) })),
      h('label', {}, 'Años a proyectar', h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', name: 'years', step: '1', value: String(p.years) }))),
    h('div', { class: 'section-title', text: 'Aporte mensual por etapa' }),
    ph.map((x, i) => h('div', { class: 'sim-hist-in' },
      h('label', {}, 'Desde el año', h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', name: 'pf' + i, step: '1', value: x.from ? String(x.from) : '' })),
      h('label', {}, 'Aporte al mes', h('input', { type: 'text', name: 'pm' + i, inputmode: 'decimal', autocomplete: 'off', value: x.monthly !== '' && x.monthly !== null ? toInput(x.monthly, 'COP') : '' })))),
    h('p', { class: 'hint', text: `Portafolio: ${(VARIANTS[c.variant] || VARIANTS.p).name} (se cambia en «Tu año frente a la historia»).` }),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

// ---------- Importar extractos ----------
let xlsxLoading = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  xlsxLoading ||= new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = './vendor/xlsx.full.min.js';
    sc.onload = () => res(window.XLSX);
    sc.onerror = () => { xlsxLoading = null; rej(new Error('No se pudo cargar el lector de Excel (¿sin conexión la primera vez?).')); };
    document.head.append(sc);
  });
  return xlsxLoading;
}

async function readStatement(file) {
  const buf = await file.arrayBuffer();
  if (/\.(xlsx|xls|xlsm|ods)$/i.test(file.name)) {
    const XLSX = await loadXlsx();
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
    let best = [];
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' })
        .map((r) => r.map((c) => (typeof c === 'string' ? c.trim() : c)))
        .filter((r) => r.some((c) => c !== ''));
      if (rows.length > best.length) best = rows;
    }
    return best;
  }
  return parseCSV(decodeBytes(buf));
}

const colLetter = (i) => String.fromCharCode(65 + (i % 26));
const headSig = (rows, i) => (rows[i] || []).map((c) => String(c).toLowerCase().trim()).join('|');

function openImport(preset = {}) {
  const d = ui.data;
  const accs = d.accounts.filter((a) => !a.archived);
  if (!accs.length) { setStatus('Primero crea una cuenta.', 'warn'); return; }
  const st = { accountId: preset.accountId || (accs.some((a) => a.id === ui.filterAccount) ? ui.filterAccount : accs[0].id) };
  const err = h('p', { class: 'error', hidden: true });
  const fileIn = h('input', { type: 'file', accept: '.csv,.txt,.xlsx,.xls,.xlsm,.ods,text/csv', 'aria-label': 'Archivo del extracto' });
  const accSel = h('select', { name: 'accountId', onchange: (e) => { st.accountId = e.target.value; } }, accs.map((a) => opt(a.id, `${a.name} (${a.currency})`, a.id === st.accountId)));
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files && fileIn.files[0];
    if (!f) return;
    err.hidden = true;
    try {
      const rows = await readStatement(f);
      if (rows.length < 2) throw new Error('El archivo no tiene filas para importar.');
      st.rows = rows;
      st.fileName = f.name;
      const prof = d.importProfiles.get(st.accountId);
      const useProf = !!(prof && prof.map && headSig(rows, prof.map.headerRow) === prof.sig);
      st.map = useProf ? { ...prof.map } : guessMapping(rows);
      st.fromProfile = useProf;
      importMapping(st);
    } catch (e) {
      err.textContent = e.message || String(e);
      err.hidden = false;
    }
  });
  openSheet(h('div', { class: 'form' },
    h('h3', { text: 'Importar extracto' }),
    h('p', { class: 'hint', text: 'Descarga los movimientos desde la app o la página de tu banco en CSV o Excel (.xlsx o .xls). El archivo se lee solo en este dispositivo: no se sube a ningún lado.' }),
    h('label', {}, 'Cuenta a la que pertenece el extracto', accSel),
    h('label', {}, 'Archivo', fileIn),
    err,
    h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }))));
}

function importMapping(st) {
  const d = ui.data;
  const acc = d.accById.get(st.accountId);
  const cur = acc.currency;
  const rows = st.rows;
  const m = st.map;
  const head = rows[m.headerRow] || [];
  const width = Math.max(...rows.slice(m.headerRow, m.headerRow + 10).map((r) => r.length));
  const colOpts = (cur0, allowNone) => [
    allowNone && opt('-1', '(ninguna)', cur0 < 0),
    ...Array.from({ length: width }, (_, i) => opt(String(i), `${colLetter(i)} · ${String(head[i] ?? '').slice(0, 28) || 'sin título'}`, i === cur0)),
  ];
  const set = (k, v) => { m[k] = v; importMapping(st); };
  const seg = (opts, curv, onpick) => h('div', { class: 'seg', style: `grid-template-columns:repeat(${opts.length},1fr)` },
    opts.map(([k, label]) => h('button', { type: 'button', class: k === curv ? 'on' : '', text: label, onclick: () => onpick(k) })));
  const preview = buildRows(rows, m, cur).slice(0, 4);
  const table = h('div', { class: 'imp-table' }, h('table', {},
    h('tbody', {}, rows.slice(m.headerRow, m.headerRow + 5).map((r, ri) => h('tr', { class: ri === 0 ? 'head' : '' },
      Array.from({ length: width }, (_, i) => h(ri === 0 ? 'th' : 'td', { text: String(r[i] ?? '').slice(0, 24) })))))));
  openSheet(h('div', { class: 'form' },
    h('h3', { text: `Columnas de ${st.fileName}` }),
    h('p', { class: 'hint', text: st.fromProfile ? `Usé las mismas columnas de la última vez para ${acc.name}. Revisa que la vista previa esté bien.` : 'Adiviné las columnas; corrige lo que haga falta mirando la vista previa de abajo.' }),
    table,
    h('label', {}, 'Fila con los títulos',
      h('select', { onchange: (e) => { st.map = { ...guessMapping(rows, Number(e.target.value)) }; importMapping(st); } },
        rows.slice(0, 15).map((r, i) => opt(String(i), `Fila ${i + 1}: ${r.filter((c) => c !== '').join(' · ').slice(0, 40)}`, i === m.headerRow)))),
    h('label', {}, 'Fecha', h('select', { onchange: (e) => set('date', Number(e.target.value)) }, colOpts(m.date))),
    h('label', {}, 'Formato de fecha', h('select', { onchange: (e) => set('dateOrder', e.target.value) },
      opt('dmy', 'Día/mes/año (31/12/2026)', m.dateOrder === 'dmy'), opt('mdy', 'Mes/día/año (12/31/2026)', m.dateOrder === 'mdy'))),
    h('label', {}, 'Descripción', h('select', { onchange: (e) => set('desc', Number(e.target.value)) }, colOpts(m.desc, true))),
    h('div', { class: 'section-title', text: 'Montos' }),
    seg([['single', 'Una columna'], ['split', 'Cargos y abonos']], m.mode, (k) => set('mode', k)),
    m.mode === 'single'
      ? [h('label', {}, 'Columna del monto', h('select', { onchange: (e) => set('amount', Number(e.target.value)) }, colOpts(m.amount))),
         h('div', { class: 'section-title', text: 'Los gastos aparecen como' }),
         seg([['neg', 'Negativos (−)'], ['pos', 'Positivos']], m.sign, (k) => set('sign', k))]
      : [h('label', {}, 'Columna de cargos (gastos)', h('select', { onchange: (e) => set('debit', Number(e.target.value)) }, colOpts(m.debit))),
         h('label', {}, 'Columna de abonos (ingresos)', h('select', { onchange: (e) => set('credit', Number(e.target.value)) }, colOpts(m.credit)))],
    h('div', { class: 'section-title', text: 'Así se va a leer' }),
    preview.length
      ? h('div', { class: 'list' }, preview.map((r) => h('div', { class: 'item' },
          h('div', { class: 'main' }, h('div', { class: 'title', text: r.desc || '(sin descripción)' }), h('div', { class: 'sub', text: shortDate(r.date) })),
          h('div', { class: 'amt ' + (r.kind === 'gasto' ? 'neg' : 'pos'), text: (r.kind === 'gasto' ? '−' : '+') + formatMoney(r.amount, cur) }))))
      : h('p', { class: 'error', text: 'Con estas columnas no se reconoce ninguna fila: revisa la fecha y el monto.' }),
    h('div', { class: 'row between wrap' },
      h('button', { class: 'btn', type: 'button', text: '‹ Otro archivo', onclick: () => openImport({ accountId: st.accountId }) }),
      h('button', { class: 'btn primary', type: 'button', text: 'Continuar', disabled: !preview.length, onclick: () => importReview(st) }))));
}

function importReview(st) {
  const d = ui.data;
  const acc = d.accById.get(st.accountId);
  const cur = acc.currency;
  const built = markDuplicates(buildRows(st.rows, st.map, cur), d.realMovs, acc.id);
  const catOk = (id, kind) => { const c = d.catById.get(id); return c && c.kind === kind && !c.archived; };
  st.items = built.map((r, i) => {
    const rule = ruleFor(r.desc, d.rules);
    return { ...r, i, key: merchantKey(r.desc), include: !r.duplicate && !r.maybeTransfer, categoryId: rule && catOk(rule.categoryId, r.kind) ? rule.categoryId : '', manual: false };
  });
  const dups = st.items.filter((r) => r.duplicate).length;
  const transf = st.items.filter((r) => r.maybeTransfer && !r.duplicate).length;
  const dates = st.items.map((r) => r.date).sort();
  const countEl = h('strong');
  const goBtn = h('button', { class: 'btn primary', type: 'button' });
  const refresh = () => {
    const n = st.items.filter((r) => r.include).length;
    countEl.textContent = `${n} de ${st.items.length} seleccionados`;
    goBtn.textContent = `Importar ${n}`;
    goBtn.disabled = !n;
  };
  const catSelect = (r) => h('select', { 'data-key': r.key, 'data-kind': r.kind, 'aria-label': 'Categoría', onchange: (e) => {
    r.categoryId = e.target.value;
    r.manual = true;
    // El mismo comercio en otras filas toma la misma categoría (si no la cambiaste a mano).
    if (r.key) for (const o of st.items) if (o !== r && !o.manual && o.key === r.key && o.kind === r.kind) {
      o.categoryId = r.categoryId;
      const sel = list.querySelector(`select[data-row="${o.i}"]`);
      if (sel) sel.value = o.categoryId;
    }
  } }, opt('', 'Sin categoría', !r.categoryId), d.cats.filter((c) => c.kind === r.kind && !c.archived).map((c) => opt(c.id, c.name, c.id === r.categoryId)));
  const rowEl = (r) => {
    const sel = catSelect(r);
    sel.setAttribute('data-row', String(r.i));
    const box = h('input', { type: 'checkbox', checked: r.include, 'aria-label': `Importar ${r.desc}`, onchange: (e) => { r.include = e.target.checked; refresh(); } });
    const kindSel = h('select', { 'aria-label': 'Tipo', onchange: (e) => {
      r.kind = e.target.value;
      r.categoryId = '';
      r.manual = false;
      const fresh = rowEl(r);
      wrap.replaceWith(fresh);
    } }, opt('gasto', 'Gasto', r.kind === 'gasto'), opt('ingreso', 'Ingreso', r.kind === 'ingreso'));
    const wrap = h('div', { class: 'imp-row' + (r.duplicate ? ' dup' : '') },
      h('label', { class: 'imp-check' }, box),
      h('div', { class: 'imp-main' },
        h('div', { class: 'row between' },
          h('span', { class: 'title', text: r.desc || '(sin descripción)' }),
          h('span', { class: 'amt ' + (r.kind === 'gasto' ? 'neg' : 'pos'), text: (r.kind === 'gasto' ? '−' : '+') + formatMoney(r.amount, cur) })),
        h('div', { class: 'sub' }, shortDate(r.date),
          r.duplicate && h('span', { class: 'tag', text: 'Ya registrado' }),
          r.maybeTransfer && h('span', { class: 'tag', text: '¿Pago o transferencia?' })),
        h('div', { class: 'imp-sel' }, kindSel, sel)));
    return wrap;
  };
  const list = h('div', { class: 'imp-list' }, st.items.map(rowEl));
  refresh();
  goBtn.onclick = () => doImport(st);
  openSheet(h('div', { class: 'form' },
    h('h3', { text: `Revisar ${st.items.length} movimientos` }),
    h('p', { class: 'hint', text: `${acc.name} · del ${shortDate(dates[0])} al ${shortDate(dates.at(-1))}.` +
      (dups ? ` ${dups} ya estaban registrados y quedaron sin marcar.` : '') +
      (transf ? ` ${transf} parecen pagos o transferencias entre tus cuentas: quedaron sin marcar para que no se dupliquen (márcalos si de verdad son gastos o ingresos).` : '') +
      ' La categoría que elijas para un comercio se aplica a sus otras filas y se recuerda para la próxima vez.' }),
    list,
    h('div', { class: 'selbar' }, countEl, h('span', { style: 'flex:1' }),
      h('button', { class: 'btn', type: 'button', text: '‹ Columnas', onclick: () => importMapping(st) }), goBtn)));
}

async function doImport(st) {
  const d = ui.data;
  const acc = d.accById.get(st.accountId);
  const importId = 'imp-' + crypto.randomUUID().slice(0, 8);
  const now = Date.now();
  const chosen = st.items.filter((r) => r.include);
  const recs = chosen.map((r, k) => ({
    col: 'movs', id: crypto.randomUUID(), kind: r.kind, date: r.date, accountId: acc.id, amount: r.amount,
    categoryId: r.categoryId, note: r.desc.slice(0, 120), createdAt: now + k, deleted: false, importId,
  }));
  // Reglas aprendidas: cada comercio al que le pusiste categoría a mano.
  const rules = new Map();
  for (const r of st.items) if (r.manual && r.categoryId && r.key && r.key.length >= 3) rules.set(r.key, r.categoryId);
  const ruleRecs = [...rules].map(([pattern, categoryId]) => ({ col: 'reglas', id: 'r-' + pattern.replace(/\s+/g, '-').slice(0, 60), pattern, categoryId, deleted: false }));
  const prof = { col: 'config', id: 'import-' + acc.id, map: st.map, sig: headSig(st.rows, st.map.headerRow), deleted: false };
  closeSheet();
  await saveRecords([...recs, ...ruleRecs, prof]);
  const dates = chosen.map((r) => r.date).sort();
  openSheet(h('div', { class: 'form' },
    h('h3', { text: 'Importación lista' }),
    h('p', { text: `Se agregaron ${recs.length} movimientos a ${acc.name}${ruleRecs.length ? ` y se guardaron ${ruleRecs.length} regla(s) de categoría` : ''}.` }),
    h('div', { class: 'row between wrap' },
      h('button', { class: 'btn danger', type: 'button', text: 'Deshacer importación', onclick: async () => {
        const mine = (await store.getAllRecords()).filter((r) => r.col === 'movs' && r.importId === importId && !r.deleted);
        closeSheet();
        await saveRecords(mine.map((r) => ({ ...r, deleted: true, trash: importId })));
        setStatus(`Importación deshecha: ${mine.length} movimientos quitados (quedan en la Papelera).`, 'ok');
      } }),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', text: 'Ver en Movimientos', onclick: () => {
          closeSheet();
          Object.assign(ui, { q: '', fKind: '', fCat: '', filterAccount: acc.id, period: 'rango', from: dates[0] || '', to: dates.at(-1) || '', showFilters: true });
          showTab('movs');
        } }),
        h('button', { class: 'btn primary', type: 'button', text: 'Cerrar', onclick: closeSheet })))));
}

function renderRules(d) {
  const root = $('#rules-box');
  if (!root) return;
  if (!d.rules.length) { root.replaceChildren(h('p', { class: 'hint', text: 'Aún no hay reglas. Se crean solas cuando eliges la categoría de un comercio al importar un extracto.' })); return; }
  root.replaceChildren(h('div', { class: 'list' }, [...d.rules].sort((a, b) => a.pattern.localeCompare(b.pattern)).map((r) => {
    const c = d.catById.get(r.categoryId);
    return h('div', { class: 'item' },
      h('div', { class: 'main' }, h('div', { class: 'title', text: `«${r.pattern}»` }), h('div', { class: 'sub', text: `→ ${c ? c.name : 'categoría eliminada'}` })),
      h('button', { class: 'btn', type: 'button', text: 'Quitar', onclick: () => saveRecord({ ...r, deleted: true }) }));
  })));
}

// ---------- Papelera ----------
function trashLabel(r, d) {
  const acc = d.allAccounts.get(r.accountId);
  const cur = r.currency || (acc ? acc.currency : 'COP');
  if (r.col === 'cuentas') return `Cuenta «${r.name}»`;
  if (r.col === 'deudas') return `${r.dir === 'debo' ? 'Le debes a' : 'Te debe'} ${r.person}: ${formatMoney(r.amount, r.currency)}`;
  if (r.col === 'metas') { const a = d.allAccounts.get(r.accountId); return `Meta de ahorro «${(r.name && r.name.trim()) || (a ? a.name : 'cajita')}»`; }
  if (r.col === 'inv') return `${r.kind === 'compra' ? 'Compra' : r.kind === 'venta' ? 'Venta' : 'Dividendo'} ${r.symbol} · ${formatMoney(r.amount, cur)}`;
  const kind = r.kind === 'gasto' ? 'Gasto' : r.kind === 'ingreso' ? 'Ingreso' : 'Transferencia';
  const cat = r.categoryId && d.catById.get(r.categoryId);
  return `${kind} ${formatMoney(r.amount, cur)}${r.note ? ' · ' + r.note : cat ? ' · ' + cat.name : ''} · ${shortDate(r.date)}`;
}

async function restoreTrash(g) {
  const all = await store.getAllRecords();
  const relink = g.main.col === 'cuentas'
    ? all.filter((r) => !r.deleted && r.trash === g.key && r.prevAccountId === g.main.id && !r.accountId).map((r) => ({ ...r, accountId: r.prevAccountId, prevAccountId: undefined, trash: undefined }))
    : [];
  await saveRecords([...g.items.map((r) => ({ ...r, deleted: false, trash: undefined })), ...relink]);
}

function openTrash() {
  const d = ui.data;
  const list = d.trash;
  openSheet(h('div', { class: 'form' },
    h('h3', { text: 'Papelera' }),
    h('p', { class: 'hint', text: `Lo que eliminas se puede recuperar durante ${TRASH_DAYS} días; después se borra del todo.` }),
    list.length
      ? h('div', { class: 'list' }, list.map((g) => {
          const extra = g.items.length - 1;
          return h('div', { class: 'item' },
            h('div', { class: 'main' },
              h('div', { class: 'title', text: trashLabel(g.main, d) }),
              h('div', { class: 'sub', text: `Eliminado ${timeAgo(g.deletedAt)}${extra > 0 ? ` · junto con ${extra} registro(s) más` : ''}` })),
            h('button', { class: 'btn', type: 'button', text: 'Recuperar', onclick: async () => { await restoreTrash(g); openTrash(); } }));
        }))
      : h('p', { class: 'hint', text: 'La papelera está vacía.' }),
    h('div', { class: 'row between wrap' },
      list.length ? h('button', { class: 'btn danger', type: 'button', text: 'Vaciar papelera', onclick: async () => {
        if (!confirm('¿Borrar del todo lo que hay en la papelera? No se podrá recuperar (salvo restaurando una versión anterior).')) return;
        await purgeTrash(true);
        openTrash();
      } }) : h('span'),
      h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }))));
}

// ---------- Versiones anteriores ----------
const fmtStamp = (iso) => new Intl.DateTimeFormat('es-CO', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

async function openVersions() {
  if (!isConfigured()) { setStatus('Configura primero la sincronización.', 'warn'); return; }
  const gh = makeGh();
  const box = h('div', { class: 'list' });
  const more = h('button', { class: 'btn', type: 'button', text: 'Ver más antiguas', hidden: true });
  const msg = h('p', { class: 'hint', text: 'Cargando versiones…' });
  let page = 1;
  async function load() {
    more.disabled = true;
    try {
      const list = await gh.listVersions(page);
      msg.textContent = page === 1 && !list.length ? 'Todavía no hay versiones guardadas.' : 'Cada sincronización guarda una versión. Se conservan todas las de los últimos 2 días y una por día hasta 90 días.';
      for (const v of list) {
        box.append(h('button', { type: 'button', class: 'item', onclick: () => openVersion(gh, v) },
          h('div', { class: 'main' }, h('div', { class: 'title', text: fmtStamp(v.date) }), h('div', { class: 'sub', text: timeAgo(Date.parse(v.date)) })),
          h('div', { class: 'amt', text: 'Ver ›' })));
      }
      more.hidden = list.length < 100;
      page += 1;
    } catch (e) {
      msg.textContent = errorMessage(e);
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = load;
  openSheet(h('div', { class: 'form' }, h('h3', { text: 'Versiones anteriores' }), msg, box, more,
    h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }))));
  load();
}

async function keyFor(file) {
  const cached = await store.getMeta('syncKey');
  if (cached && cached.salt === file.salt && cached.iter === file.iter) return cached.key;
  const p = await askPassphrase({ isNew: false });
  if (!p) throw new SyncError('CANCELLED');
  return deriveKey(p, file.salt, file.iter);
}

async function openVersion(gh, v) {
  const body = h('div', { class: 'form' }, h('h3', { text: fmtStamp(v.date) }), h('p', { class: 'hint', text: 'Descargando y descifrando…' }));
  openSheet(body);
  let records;
  try {
    const got = await gh.get(v.sha);
    const file = JSON.parse(got.text);
    records = (await decryptJson(await keyFor(file), file)).records || [];
  } catch (e) {
    if (e.code === 'CANCELLED') return openVersions();
    body.replaceChildren(h('h3', { text: fmtStamp(v.date) }), h('p', { class: 'error', text: errorMessage(e) }),
      h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', text: 'Volver', onclick: openVersions })));
    return;
  }
  const then = versionSummary(records);
  const now = versionSummary(await store.getAllRecords());
  const row = (label, k) => h('div', { class: 'line' }, h('span', { text: label }),
    h('span', { text: `${then[k]}${then[k] !== now[k] ? `  (hoy ${now[k]})` : ''}` }));
  body.replaceChildren(
    h('h3', { text: fmtStamp(v.date) }),
    h('div', { class: 'card' },
      row('Movimientos', 'movs'), row('Cuentas', 'cuentas'), row('Deudas', 'deudas'), row('Operaciones de inversión', 'inv'), row('Metas de ahorro', 'metas')),
    h('p', { class: 'hint', text: 'Restaurar deja tus datos exactamente como estaban en esta versión, en todos tus dispositivos. Lo de hoy no se pierde: queda como otra versión en esta misma lista, por si quieres volver.' }),
    h('div', { class: 'row between wrap' },
      h('button', { class: 'btn', type: 'button', text: '‹ Volver', onclick: openVersions }),
      h('button', { class: 'btn primary', type: 'button', text: 'Restaurar esta versión', onclick: async () => {
        if (!confirm(`¿Dejar tus datos como estaban el ${fmtStamp(v.date)}?`)) return;
        closeSheet();
        await doSync(false); // primero se guarda lo de hoy como versión
        await saveRecords(restorePlan(await store.getAllRecords(), records));
        setStatus(`Datos restaurados a la versión del ${fmtStamp(v.date)}.`, 'ok');
      } })));
}

function renderHistoryBox() {
  const root = $('#history-box');
  if (!root) return;
  const d = ui.data;
  const c = d.compactRec;
  const size = h('span', { class: 'hint', text: '' });
  const note = h('strong', { text: ui.histMsg || '' });
  root.replaceChildren(
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn', type: 'button', text: `Papelera (${d.trash.length})`, onclick: openTrash }),
      h('button', { class: 'btn', type: 'button', text: 'Versiones anteriores', onclick: openVersions })),
    h('p', { class: 'hint', style: 'margin-top:10px' },
      c ? `Última limpieza del historial ${timeAgo(c.at)} (${c.before} → ${c.after} versiones). ` : 'El historial se limpia solo cada 30 días. ',
      note,
      size,
      isConfigured() && h('button', { class: 'link-btn', type: 'button', text: 'Limpiar ahora', onclick: async (ev) => {
        ev.target.disabled = true;
        note.textContent = 'Limpiando… ';
        try {
          const r = await maybeCompact(makeGh(), true);
          ui.histMsg = r && r.raced ? 'Otro dispositivo estaba subiendo cambios; intenta de nuevo. '
            : r && r.changed ? `Listo: ${r.before} → ${r.after} versiones. ` : 'No había versiones viejas que limpiar. ';
        } catch (e) {
          ui.histMsg = errorMessage(e) + ' ';
        }
        await render();
        setTimeout(() => { ui.histMsg = ''; }, 0);
      } })));
  if (isConfigured()) {
    makeGh().repoSizeKB().then((kb) => {
      if (size.textContent) return;
      size.textContent = `Tamaño del repositorio de datos: ${kb < 1024 ? kb + ' KB' : (kb / 1024).toFixed(1).replace('.', ',') + ' MB'}. `;
    }).catch(() => {});
  }
}

// ---------- Inversiones ----------
const getPxKey = () => { try { return localStorage.getItem(PX_KEY) || ''; } catch { return ''; } };
const getAvKey = () => { try { return localStorage.getItem(AV_KEY) || ''; } catch { return ''; } };
const fmtQty = (q) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: 8 }).format(q);
const signedMoney = (v, cur) => (v > 0 ? '+' : v < 0 ? '−' : '') + formatMoney(Math.abs(v), cur);
const pctTxt = (p) => (p === null || p === undefined ? '' : `${p > 0 ? '+' : p < 0 ? '−' : ''}${(Math.abs(p) * 100).toFixed(1).replace('.', ',')}%`);
const gainText = (u, pct, cur) => `${u > 0 ? '▲ ' : u < 0 ? '▼ ' : ''}${signedMoney(u, cur)}${pct === null || pct === undefined ? '' : ` (${pctTxt(pct)})`}`;
const toneOf = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
// Precio por acción escrito como "200.99" o "200,9912": hasta 4 decimales (parseAmount solo admite 2).
const parsePrice = (text, cur) => {
  const q = parseQty(text);
  return q ? Math.round(q * 10 ** dec(cur)) : null;
};


const fmtRate = (r) => `$ ${new Intl.NumberFormat('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(r)}`;
const pctPlain = (x) => `${(x * 100).toFixed(1).replace('.', ',')}%`;
// TRM escrita a mano: "3.950,50", "3950.5", "3.950" (un punto + 3 dígitos = miles).
function parseRate(text) {
  const t = String(text || '').trim().replace(/[^\d.,]/g, '');
  if (!/\d/.test(t)) return null;
  let v;
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) v = Number(t.replace(/[.,]/g, ''));
  else {
    const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
    v = last < 0 ? Number(t) : Number(`${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}`);
  }
  return Number.isFinite(v) && v > 0 ? v : null;
}

// Ganancia en pesos y real (descontando inflación). c: { valueCop, costCop, adj|null }
function copBlock(c, { fxAvg, onInfl } = {}) {
  const gain = c.valueCop - c.costCop;
  const pct = c.costCop > 0 ? gain / c.costCop : null;
  const cop = (v) => formatMoney(Math.round(v), 'COP');
  const line = (a, b, cls) => h('div', { class: 'line' }, h('span', { text: a }), h('span', { class: cls || '', text: b }));
  const out = [
    h('div', { class: 'cop-title', text: 'En pesos' }),
    fxAvg && line('Dólar promedio de tus compras', fmtRate(fxAvg)),
    line('Valor hoy', cop(c.valueCop)),
    line('Lo que pagaste', cop(c.costCop)),
    line('Ganancia en pesos', `${gain > 0 ? '▲ ' : gain < 0 ? '▼ ' : ''}${signedMoney(Math.round(gain), 'COP')}${pct === null ? '' : ` (${pctTxt(pct)})`}`, toneOf(gain)),
  ];
  if (c.adj === null) {
    out.push(h('button', { class: 'btn', type: 'button', style: 'margin-top:6px', text: 'Definir inflación para ver la ganancia real', onclick: onInfl }));
  } else {
    const real = c.valueCop - c.adj;
    const realPct = c.adj > 0 ? real / c.adj : null;
    out.push(
      line('Inflación del periodo (aprox.)', c.costCop > 0 ? pctPlain(c.adj / c.costCop - 1) : '—'),
      line('Ganancia real (sin inflación)', `${real > 0 ? '▲ ' : real < 0 ? '▼ ' : ''}${signedMoney(Math.round(real), 'COP')}${realPct === null ? '' : ` (${pctTxt(realPct)})`}`, toneOf(real)),
      h('p', { class: 'hint cop-verdict', style: 'margin:6px 0 0', text: real > 0 ? '✓ Estás ganando poder adquisitivo: tu plata crece más que la inflación.' : '⚠ Por ahora no le ganas a la inflación: en pesos reales vas en pérdida.' }));
  }
  return out;
}

async function refreshFx(manual) {
  const d = ui.data;
  if (!d || ui.fxBusy || !d.inv.rows.some((r) => r.currency === 'USD')) return;
  ui.lastFxTry = Date.now();
  ui.fxBusy = true;
  const r = await fetchTrm(todayStr());
  ui.fxBusy = false;
  if (r.rate) {
    ui.fxMsg = '';
    const cur = d.fx;
    const fresh = cur && cur.source === 'api' && cur.price === r.rate && Date.now() - cur.asOf < 6 * 3600e3;
    if (!fresh) { await saveRecord({ col: 'precios', id: 'fx-USDCOP', symbol: 'USDCOP', price: r.rate, asOf: Date.now(), source: 'api', deleted: false }); return; }
  } else ui.fxMsg = r.error;
  if (ui.tab === 'inv') await render();
}

// Busca la TRM de cada compra en USD que no la tiene (una consulta por fecha distinta).
async function fillMissingFx() {
  const d = ui.data;
  const todo = d.ops.filter((o) => o.kind === 'compra' && o.currency === 'USD' && !(o.fx > 0));
  if (!todo.length || ui.fxBusy) return;
  ui.fxBusy = true;
  ui.fxMsg = `Buscando la TRM de ${todo.length} compra(s)…`;
  await render();
  const byDate = new Map();
  const recs = [];
  let failed = '';
  for (const o of todo) {
    if (!byDate.has(o.date)) byDate.set(o.date, await fetchTrm(o.date));
    const r = byDate.get(o.date);
    if (r.rate) recs.push({ ...o, fx: r.rate });
    else { failed = r.error; if (/conexi|bloque/.test(r.error)) break; }
  }
  ui.fxBusy = false;
  ui.fxMsg = failed ? `${recs.length ? `Completadas ${recs.length}. ` : ''}${failed}` : '';
  if (recs.length) await saveRecords(recs);
  else await render();
}

function openFxForm() {
  const d = ui.data;
  const err = h('p', { class: 'error', hidden: true });
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const v = parseRate(ev.target.elements.fx.value);
    if (!v) { err.textContent = 'Escribe cuántos pesos vale un dólar hoy.'; err.hidden = false; return; }
    closeSheet();
    await saveRecord({ col: 'precios', id: 'fx-USDCOP', symbol: 'USDCOP', price: v, asOf: Date.now(), source: 'manual', deleted: false });
  } },
    h('h3', { text: 'Dólar de hoy' }),
    h('p', { class: 'hint', text: 'Normalmente se trae solo (TRM oficial). Escríbelo si no hay conexión o quieres usar otra tasa.' }),
    h('label', {}, 'Pesos por dólar',
      h('input', { type: 'text', name: 'fx', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 3.950,50', value: d.fx ? String(d.fx.price) : '' })),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

function openInflForm() {
  const d = ui.data;
  const err = h('p', { class: 'error', hidden: true });
  const cur = d.infl && d.infl.annual !== null && d.infl.annual !== undefined ? String((d.infl.annual * 100).toFixed(2)).replace(/\.?0+$/, '').replace('.', ',') : '';
  openSheet(h('form', { class: 'form', onsubmit: async (ev) => {
    ev.preventDefault();
    const raw = ev.target.elements.pct.value.trim();
    const v = raw ? parseQty(raw) : null;
    if (raw && (v === null || v < 0 || v > 200)) { err.textContent = 'Escribe un porcentaje, por ejemplo 5,2.'; err.hidden = false; return; }
    closeSheet();
    await saveRecord({ col: 'config', id: 'inflacion', annual: raw ? v / 100 : null, deleted: false });
  } },
    h('h3', { text: 'Inflación anual' }),
    h('p', { class: 'hint', text: 'Usa la inflación anual de Colombia (IPC) que publica el DANE; la app la aplica a cada compra según los días que lleva. Es una aproximación: la inflación real cambia mes a mes.' }),
    h('label', {}, 'Inflación anual (%)',
      h('input', { type: 'text', name: 'pct', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 5,2', value: cur })),
    err,
    h('div', { class: 'row end' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

function fxInflCard(d) {
  const ago = d.fx ? timeAgo(d.fx.asOf) : '';
  return h('div', { class: 'chart-card' },
    h('h3', { text: 'Dólar e inflación' }),
    h('div', { class: 'list' },
      h('button', { type: 'button', class: 'item', onclick: openFxForm },
        h('div', { class: 'main' }, h('div', { class: 'title', text: 'Dólar hoy (TRM)' }),
          h('div', { class: 'sub', text: d.fx ? `${d.fx.source === 'api' ? 'Oficial' : 'Escrito a mano'} · ${ago} · toca para corregir` : 'Sin dato · toca para escribirlo' })),
        h('div', { class: 'amt', text: d.fx ? fmtRate(d.fx.price) : '—' })),
      h('button', { type: 'button', class: 'item', onclick: openInflForm },
        h('div', { class: 'main' }, h('div', { class: 'title', text: 'Inflación anual (aprox.)' }),
          h('div', { class: 'sub', text: 'Se descuenta de tus ganancias en pesos' })),
        h('div', { class: 'amt', text: d.infl && d.infl.annual !== null && d.infl.annual !== undefined ? pctPlain(d.infl.annual) : 'Definir' }))),
    ui.fxMsg && h('p', { class: 'hint', style: 'margin:8px 0 0', text: ui.fxMsg }));
}

function positionRow(r) {
  const cur = r.currency;
  const pxr = ui.data && ui.data.prices.get(r.symbol);
  const price = r.hasPrice ? ` · Precio ${pxr && (pxr.source === 'estimado' || pxr.source === 'lse') ? '≈ ' : ''}${formatMoney(Math.round(r.price), cur)}` : ' · sin precio (a costo)';
  return h('button', { type: 'button', class: 'item mv-aparece', 'data-mv-id': 'pos-' + r.symbol, onclick: () => openPositionDetail(r.symbol) },
    h('div', { class: 'main' },
      h('div', { class: 'title', text: r.symbol }),
      h('div', { class: 'sub', text: `${fmtQty(r.qty)} acc. · costo prom. ${formatMoney(Math.round(r.avgCost), cur)}` }),
      h('div', { class: 'sub', text: price.replace(/^ · /, '') })),
    h('div', { class: 'amt' }, formatMoney(r.value, cur),
      h('small', { class: toneOf(r.unrealized), text: r.hasPrice ? gainText(r.unrealized, r.pct, cur) : 'sin precio' })));
}

function renderInv(d) {
  const root = $('#inv-body');
  root.replaceChildren();
  if (!d.ops.length) {
    root.append(h('div', { class: 'empty' },
      h('p', { text: 'Aquí llevas tus acciones y ETF: cuánto tienes, a qué costo promedio y cuánto ganas o pierdes.' }),
      h('p', { class: 'hint', text: 'Si ya tienes acciones, regístralas como una compra (con la fecha aproximada) y deja la cuenta en "No afecta ninguna cuenta", para no mover tu saldo.' }),
      h('button', { class: 'btn primary', type: 'button', onclick: () => openInvForm(), text: '＋ Registrar operación' })));
    return;
  }
  const { rows, totals } = d.inv;
  const open = rows.filter((r) => r.open);
  const closed = rows.filter((r) => !r.open);
  const latest = Math.max(0, ...open.filter((r) => r.hasPrice).map((r) => r.priceAt || 0));
  root.append(h('div', { class: 'pxbar' },
    h('p', { class: 'hint', text: ui.pxMsg || (latest ? `Precios de ${timeAgo(latest)}.` : 'Sin precios todavía: se valora al costo.') }),
    h('button', { class: 'btn', type: 'button', text: '⟳ Actualizar precios', disabled: ui.pxBusy, onclick: async () => { await refreshFx(true); await refreshPrices(true); } })));

  const cards = h('div', { class: 'cards' });
  for (const [cur, t] of Object.entries(totals)) {
    const pct = t.cost > 0 ? t.unrealized / t.cost : null;
    cards.append(h('div', { class: 'card' },
      h('div', { class: 'cur', text: `Inversiones · ${CURRENCIES[cur] ? CURRENCIES[cur].label : cur}` }),
      h('div', { class: 'big', text: formatMoney(t.value, cur), ...cuenta(t.value, cur, 'inversiones-' + cur) }),
      h('div', { class: 'line' }, h('span', { text: 'Costo' }), h('span', { text: formatMoney(t.cost, cur) })),
      h('div', { class: 'line' }, h('span', { text: 'Ganancia sin vender' }), h('span', { class: toneOf(t.unrealized), text: gainText(t.unrealized, pct, cur) })),
      t.realized !== 0 && h('div', { class: 'line' }, h('span', { text: 'Ganancia realizada' }), h('span', { class: toneOf(t.realized), text: signedMoney(t.realized, cur) })),
      t.dividends !== 0 && h('div', { class: 'line' }, h('span', { text: 'Dividendos' }), h('span', { text: formatMoney(t.dividends, cur) })),
      t.missing > 0 && h('p', { class: 'hint', style: 'margin:6px 0 0', text: `${t.missing} posición(es) sin precio: se cuentan al costo.` }),
      cur === 'USD' && t.cop && copBlock({ valueCop: t.cop.valueCop, costCop: t.cop.costCop, adj: t.cop.hasAdj ? t.cop.adj : null }, { onInfl: openInflForm }),
      cur === 'USD' && t.copMissing > 0 && h('div', {},
        h('p', { class: 'hint', style: 'margin:8px 0 4px', text: `Faltan el dólar de ${t.copMissing} compra(s) para calcular tu ganancia en pesos.` }),
        h('button', { class: 'btn', type: 'button', text: 'Buscar TRM faltantes', disabled: ui.fxBusy, onclick: fillMissingFx })),
      cur === 'USD' && !d.fx && h('p', { class: 'hint', style: 'margin:8px 0 0', text: 'Sin el dólar de hoy no se puede calcular en pesos. Usa "Actualizar precios" o escríbelo abajo.' })));
  }
  root.append(cards);
  if (totals.USD) root.append(fxInflCard(d));

  if (open.length) root.append(h('div', { class: 'section-title', text: 'Posiciones' }), h('div', { class: 'list' }, open.map(positionRow)));

  for (const cur of Object.keys(totals)) {
    const list = open.filter((r) => r.currency === cur);
    const total = list.reduce((a, r) => a + r.value, 0);
    if (list.length < 2 || total <= 0) continue;
    root.append(h('div', { class: 'chart-card' }, h('h3', { text: `Distribución · ${cur}` }),
      h('p', { class: 'hint', text: 'Cuánto pesa cada posición en tu portafolio' }),
      rankedBars(list.map((r) => ({ label: r.symbol, value: r.value, share: r.value / total })), cur, 'del portafolio')));
  }

  const hiddenSec = getView().hiddenSections;
  if (totals.USD && !hiddenSec.includes('inv-bench')) renderBenchmark(root, d);
  if (!hiddenSec.includes('inv-alloc')) renderAllocation(root, d);
  if (!hiddenSec.includes('inv-exp')) renderExposure(root, d);
  if (!hiddenSec.includes('inv-sim')) renderSimYear(root, d);
  if (!hiddenSec.includes('inv-proj')) renderProjection(root, d);
  if (!hiddenSec.includes('inv-renta')) renderTax(root, d);

  if (closed.length) {
    root.append(h('div', { class: 'section-title', text: 'Cerradas' }), h('div', { class: 'list' }, closed.map((r) =>
      h('button', { type: 'button', class: 'item done', onclick: () => openPositionDetail(r.symbol) },
        h('div', { class: 'main' }, h('div', { class: 'title', text: r.symbol }), h('div', { class: 'sub', text: 'Vendida por completo' })),
        h('div', { class: 'amt ' + toneOf(r.realized), text: signedMoney(r.realized, r.currency) })))));
  }
  root.append(h('div', { class: 'row wrap', style: 'margin-top:14px' },
    h('button', { class: 'btn', type: 'button', onclick: () => openInvForm(), text: '＋ Nueva operación' })));
}

async function refreshPrices(manual) {
  const d = ui.data;
  if (!d || ui.pxBusy) return;
  const syms = d.inv.rows.filter((r) => r.open && r.currency === 'USD').map((r) => r.symbol);
  const key = getPxKey();
  const est = d.inv.rows.some((r) => r.open && r.currency === 'COP' && PROXIES[r.symbol]);
  if (!syms.length && !est) {
    if (manual) { ui.pxMsg = 'No hay posiciones para actualizar.'; await render(); }
    return;
  }
  if (!key && !getAvKey()) {
    if (manual) {
      openSheet(h('div', { class: 'form' },
        h('h3', { text: 'Precios automáticos' }),
        h('p', { class: 'hint', text: 'Para traer precios solos necesitas una clave gratis de Twelve Data (acciones de EE. UU.) o de Alpha Vantage (ETF irlandeses en Londres); se guardan en Ajustes. Mientras tanto puedes escribir el precio a mano: toca una posición y usa "Precio actual".' }),
        h('div', { class: 'row end wrap' },
          h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }),
          h('button', { class: 'btn primary', type: 'button', text: 'Ir a Ajustes', onclick: () => { closeSheet(); showTab('ajustes'); } }))));
    }
    return;
  }
  ui.lastPxTry = Date.now();
  ui.pxBusy = true;
  ui.pxMsg = 'Consultando precios…';
  if (ui.tab === 'inv') await render();
  const res = syms.length && key ? await fetchPrices(syms, key) : { prices: {}, errors: {}, skipped: [], fatal: null };
  const now = Date.now();
  const recs = Object.entries(res.prices).map(([symbol, price]) => ({ col: 'precios', id: 'px-' + symbol, symbol, price, currency: 'USD', asOf: now, source: 'api', deleted: false }));
  const problems = [];
  // ETF del MGC: precio en Londres × TRM (Alpha Vantage) o estimado con su índice de referencia en EE. UU.
  try { const e = await refreshEstimates(manual); recs.push(...e.recs); problems.push(...e.problems); } catch (e) { problems.push('No se pudieron estimar los precios en pesos.'); }
  ui.pxBusy = false;
  if (res.fatal) problems.push(res.fatal);
  for (const [s2, e] of Object.entries(res.errors)) problems.push(`${s2}: ${e}.`);
  if (res.skipped && res.skipped.length) problems.push(`Por el límite gratis no se consultaron: ${res.skipped.join(', ')}.`);
  ui.pxMsg = problems.length ? `${recs.length ? `Actualizados ${recs.length}. ` : ''}${problems.join(' ')}` : '';
  if (recs.length) await saveRecords(recs);
  else await render();
}

function openPositionDetail(symbol) {
  const d = ui.data;
  const r = d && d.inv.rows.find((x) => x.symbol === symbol);
  if (!r) { closeSheet(); return; }
  const cur = r.currency;
  const px = d.prices.get(symbol);
  const ops = d.ops.filter((o) => o.symbol === symbol)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));
  const line = (a, b, cls) => h('div', { class: 'line' }, h('span', { text: a }), h('span', { class: cls || '', text: b }));
  const err = h('p', { class: 'error', hidden: true });
  async function savePrice(ev) {
    ev.preventDefault();
    const m = parsePrice(ev.target.elements.px.value, cur);
    if (!m) { err.textContent = 'Escribe un precio mayor que cero.'; err.hidden = false; return; }
    await saveRecord({ col: 'precios', id: 'px-' + symbol, symbol, price: m, currency: cur, asOf: Date.now(), source: 'manual', anchorPrice: m, anchorDate: todayStr(), deleted: false });
    openPositionDetail(symbol);
  }
  openSheet(h('div', { class: 'form' },
    h('h3', { text: symbol }),
    h('div', { class: 'card' },
      r.open && line('Acciones', fmtQty(r.qty)),
      r.open && line('Costo total', formatMoney(r.cost, cur)),
      r.open && line('Costo promedio', formatMoney(Math.round(r.avgCost), cur)),
      r.open && line('Valor actual', formatMoney(r.value, cur) + (r.hasPrice ? '' : ' (a costo)')),
      r.open && r.hasPrice && line('Ganancia sin vender', gainText(r.unrealized, r.pct, cur), toneOf(r.unrealized)),
      line('Ganancia realizada', signedMoney(r.realized, cur), toneOf(r.realized)),
      r.dividends > 0 && line('Dividendos', formatMoney(r.dividends, cur))),
    r.open && r.cop && !r.cop.missing && h('div', { class: 'card' }, copBlock({ valueCop: r.cop.valueCop, costCop: r.cop.costCop, adj: r.cop.adj }, { fxAvg: r.cop.fxAvg, onInfl: openInflForm })),
    r.open && r.cop && r.cop.missing > 0 && h('p', { class: 'hint', text: `Faltan el dólar de ${r.cop.missing} compra(s) de esta posición. Ábrelas abajo y pon la TRM, o usa "Buscar TRM faltantes" en la pestaña.` }),
    h('form', { class: 'form', onsubmit: savePrice },
      h('label', {}, `Precio actual por acción (${cur})`,
        h('input', { type: 'text', name: 'px', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 200,99', value: px ? toInput(Math.round(px.price), cur) : '' })),
      px && h('p', { class: 'hint', style: 'margin:0', text: `${px.source === 'api' ? 'Traído automáticamente' : px.source === 'estimado' ? `Estimado con ${px.proxy} y la TRM desde tu precio del ${px.anchorDate}` : px.source === 'lse' ? `Valor del fondo: ${symbol} en Londres a US$ ${String(px.navUsd).replace('.', ',')}${px.lseDay ? ` (cierre del ${px.lseDay})` : ''} × TRM ${formatMoney(Math.round(px.fx || 0), 'COP')}; en trii puede variar un poco. Actualizado` : 'Escrito a mano'} ${timeAgo(px.asOf)}.` }),
      err,
      h('button', { class: 'btn', type: 'submit', text: 'Guardar precio' })),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', type: 'button', text: 'Comprar', onclick: () => openInvForm(null, { symbol, kind: 'compra' }) }),
      r.open && h('button', { class: 'btn', type: 'button', text: 'Vender', onclick: () => openInvForm(null, { symbol, kind: 'venta' }) }),
      h('button', { class: 'btn', type: 'button', text: 'Dividendo', onclick: () => openInvForm(null, { symbol, kind: 'dividendo' }) })),
    h('div', { class: 'section-title', text: 'Operaciones' }),
    h('div', { class: 'list' }, ops.map((o) =>
      h('button', { type: 'button', class: 'item', onclick: () => openInvForm(o) },
        h('div', { class: 'main' },
          h('div', { class: 'title', text: `${o.kind === 'compra' ? 'Compra' : o.kind === 'venta' ? 'Venta' : 'Dividendo'}${o.kind === 'dividendo' ? '' : ' · ' + fmtQty(o.qty) + ' acc.'}` }),
          h('div', { class: 'sub', text: [shortDate(o.date), o.price ? `a ${formatMoney(o.price, cur)}` : null, o.note].filter(Boolean).join(' · ') })),
        h('div', { class: 'amt ' + (o.kind === 'compra' ? 'neg' : 'pos'), text: (o.kind === 'compra' ? '−' : '+') + formatMoney(o.amount, cur) })))),
    h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }))));
}

async function openInvForm(existing, preset = {}) {
  const d = ui.data;
  if (!d) return;
  const lastAcc = await store.getMeta('lastInvAccount');
  const lastCur = await store.getMeta('lastInvCurrency');
  const symbols = [...new Set(d.ops.map((o) => o.symbol))].sort();
  const base = existing
    ? {
        kind: existing.kind, symbol: existing.symbol, date: existing.date, currency: existing.currency,
        qty: existing.kind === 'dividendo' ? '' : fmtQty(existing.qty).replace(/\./g, '').replace(',', '.'),
        price: existing.price ? toInput(existing.price, existing.currency) : '',
        fee: existing.fee ? toInput(existing.fee, existing.currency) : '',
        fx: existing.fx ? String(existing.fx) : '', total: toInput(existing.amount, existing.currency), accountId: existing.accountId || '', note: existing.note || '',
        touched: true,
      }
    : {
        kind: preset.kind || 'compra', symbol: preset.symbol || '', date: todayStr(), currency: preset.currency || lastCur || 'USD', qty: preset.qty || '', price: preset.price || '', fee: preset.fee || '',
        total: preset.total || '', fx: '', fxHint: '', fxTouched: false, accountId: '', note: '', touched: !!preset.total,
      };
  const s = base;
  if (!existing && !preset.symbol && lastAcc) s.accountId = lastAcc;
  if (!existing && preset.accountId) s.accountId = preset.accountId;
  const body = h('div');
  const err = h('p', { class: 'error', hidden: true });
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  const lockedCur = () => {
    const r = d.inv.rows.find((x) => x.symbol === normSymbol(s.symbol));
    return r ? r.currency : null;
  };
  const read = () => {
    const f = body.querySelector('form');
    if (!f) return;
    for (const k of ['kind', 'symbol', 'date', 'currency', 'qty', 'price', 'fee', 'fx', 'total', 'accountId', 'note']) if (f.elements[k]) s[k] = f.elements[k].value;
  };
  const rebuild = () => { read(); const l = lockedCur(); if (l) s.currency = l; build(); };

  function autoTotal(f) {
    if (s.touched) return;
    const cur = f.elements.currency.value;
    const q = parseQty(f.elements.qty.value);
    const px = parsePrice(f.elements.price.value, cur);
    if (!q || !px) return;
    const fee = f.elements.fee.value.trim() ? parseAmount(f.elements.fee.value, cur) || 0 : 0;
    const gross = Math.round(q * px);
    f.elements.total.value = toInput(f.elements.kind.value === 'compra' ? gross + fee : Math.max(0, gross - fee), cur);
  }

  async function submit(ev) {
    ev.preventDefault();
    read();
    const symbol = normSymbol(s.symbol);
    const cur = s.currency;
    const kind = s.kind;
    if (!symbol) return fail('Escribe el símbolo (por ejemplo VOO).');
    if (!s.date) return fail('Elige la fecha.');
    const locked = lockedCur();
    if (locked && locked !== cur) return fail(`${symbol} ya está registrado en ${locked}.`);
    let qty = 0;
    let price = null;
    let fee = 0;
    if (kind !== 'dividendo') {
      qty = parseQty(s.qty);
      if (!qty || qty <= 0) return fail('Escribe la cantidad de acciones (admite fracciones, como 0,0153).');
      if (s.price.trim()) price = parsePrice(s.price, cur);
      if (s.price.trim() && !price) return fail('Revisa el precio por acción.');
      if (s.fee.trim()) { fee = parseAmount(s.fee, cur); if (fee === null || fee < 0) return fail('Revisa la comisión.'); }
    }
    let fx = null;
    if (kind === 'compra' && cur === 'USD' && s.fx.trim()) {
      fx = parseRate(s.fx);
      if (!fx) return fail('Revisa la TRM (pesos por dólar), por ejemplo 3.950,50.');
    }
    let amount = s.total.trim() ? parseAmount(s.total, cur) : null;
    if (!amount && price && qty) {
      const gross = Math.round(qty * price);
      amount = kind === 'compra' ? gross + fee : Math.max(0, gross - fee);
    }
    if (!amount || amount <= 0) return fail(kind === 'dividendo' ? 'Escribe el monto recibido.' : 'Escribe el precio por acción o el total.');
    if (kind !== 'dividendo' && !price) price = Math.round(amount / qty);
    const rec = {
      ...(existing || {}), col: 'inv', id: existing ? existing.id : crypto.randomUUID(),
      symbol, kind, date: s.date, qty, amount, price, fee, fx, currency: cur, accountId: s.accountId,
      note: s.note.trim(), deleted: false, createdAt: existing ? existing.createdAt : Date.now(),
    };
    const rest = d.ops.filter((o) => !existing || o.id !== existing.id);
    const short = firstOversold([...rest, rec]);
    if (short) return fail(`Con esto venderías más acciones de ${short} de las que tenías en esa fecha. Revisa la cantidad o la fecha.`);
    if (s.accountId) await store.setMeta('lastInvAccount', s.accountId);
    if (s.currency) await store.setMeta('lastInvCurrency', s.currency);
    closeSheet();
    await saveRecord(rec);
  }

  function build() {
    err.hidden = true;
    const cur = s.currency;
    const div = s.kind === 'dividendo';
    const accs = d.accounts.filter((a) => a.currency === cur && (!a.archived || a.id === s.accountId));
    if (s.accountId && !accs.some((a) => a.id === s.accountId)) s.accountId = '';
    const locked = lockedCur();
    const form = h('form', { class: 'form', onsubmit: submit, oninput: (e) => {
      if (e.target.name === 'total') { s.touched = e.target.value.trim() !== ''; return; }
      if (e.target.name === 'fx') { s.fxTouched = e.target.value.trim() !== ''; return; }
      if (['qty', 'price', 'fee'].includes(e.target.name)) autoTotal(form);
    } },
      h('h3', { text: existing ? 'Editar operación' : 'Nueva operación' }),
      h('label', {}, 'Tipo',
        h('select', { name: 'kind', onchange: rebuild },
          opt('compra', 'Compra', s.kind === 'compra'), opt('venta', 'Venta', s.kind === 'venta'), opt('dividendo', 'Dividendo', s.kind === 'dividendo'))),
      h('label', {}, 'Símbolo',
        h('input', { type: 'text', name: 'symbol', list: 'inv-symbols', autocapitalize: 'characters', spellcheck: 'false', autocomplete: 'off', placeholder: 'VOO, VXUS, NVDA…', value: s.symbol, onchange: rebuild }),
        h('datalist', { id: 'inv-symbols' }, symbols.map((x) => h('option', { value: x })))),
      h('label', {}, 'Fecha', h('input', { type: 'date', name: 'date', value: s.date, required: true, onchange: () => { read(); if (!s.fxTouched) { s.fx = ''; lookupFx(); } } })),
      h('label', {}, 'Moneda',
        h('select', { name: 'currency', disabled: !!locked, onchange: rebuild },
          Object.keys(CURRENCIES).map((c) => opt(c, c, c === cur)))),
      cur === 'USD' && s.kind === 'compra' && h('label', {}, 'Dólar ese día (TRM, pesos por dólar)',
        h('input', { type: 'text', name: 'fx', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 3.950,50', value: s.fx })),
      cur === 'USD' && s.kind === 'compra' && h('p', { class: 'hint', id: 'fx-hint', style: 'margin:0', text: s.fxHint || 'Opcional: sirve para calcular tu ganancia en pesos y descontar la inflación.' }),
      !div && h('label', {}, 'Cantidad de acciones',
        h('input', { type: 'text', name: 'qty', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 0,0153', value: s.qty })),
      !div && h('label', {}, `Precio por acción (${cur})`,
        h('input', { type: 'text', name: 'price', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 200,99', value: s.price })),
      !div && h('label', {}, `Comisión (${cur}, opcional)`,
        h('input', { type: 'text', name: 'fee', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', value: s.fee })),
      h('label', {}, div ? `Monto recibido (${cur})` : s.kind === 'compra' ? `Total pagado (${cur})` : `Total recibido (${cur})`,
        h('input', { class: 'money', type: 'text', name: 'total', inputmode: 'decimal', autocomplete: 'off', value: s.total })),
      !div && h('p', { class: 'hint', style: 'margin:0', text: 'El total se calcula solo con cantidad y precio; si tu bróker te dio otro total exacto, escríbelo y se usa ese.' }),
      h('label', {}, s.kind === 'compra' ? 'Cuenta de donde sale el dinero' : 'Cuenta donde entra el dinero',
        h('select', { name: 'accountId' },
          opt('', 'No afecta ninguna cuenta (ya la tenía)', !s.accountId),
          accs.map((a) => opt(a.id, a.name, a.id === s.accountId)))),
      h('label', {}, 'Nota (opcional)', h('input', { type: 'text', name: 'note', autocomplete: 'off', value: s.note })),
      err,
      h('div', { class: 'row between wrap' },
        existing ? h('button', { class: 'btn danger', type: 'button', text: 'Eliminar', onclick: async () => {
          if (!confirm('¿Eliminar esta operación?')) return;
          const short = firstOversold(d.ops.filter((o) => o.id !== existing.id));
          if (short) return fail(`No se puede: hay ventas posteriores de ${short} que dependen de esta compra.`);
          closeSheet();
          await saveRecord({ ...existing, deleted: true });
        } }) : h('span'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
          h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
    body.replaceChildren(form);
    if (cur === 'USD' && s.kind === 'compra' && !s.fx && !s.fxTouched && s.date) queueMicrotask(lookupFx);
  }

  let fxSeq = 0;
  async function lookupFx() {
    const f = body.querySelector('form');
    if (!f || !f.elements.fx) return;
    const my = ++fxSeq;
    const hint = f.querySelector('#fx-hint');
    if (hint) hint.textContent = 'Buscando la TRM oficial de esa fecha…';
    const r = await fetchTrm(f.elements.date.value);
    if (my !== fxSeq) return;
    const f2 = body.querySelector('form');
    if (!f2 || !f2.elements.fx) return;
    s.fxHint = r.rate ? 'TRM oficial de esa fecha (datos.gov.co). Puedes corregirla.' : r.error;
    if (r.rate && !s.fxTouched) { f2.elements.fx.value = String(r.rate); s.fx = String(r.rate); }
    const h2 = f2.querySelector('#fx-hint');
    if (h2) h2.textContent = s.fxHint;
  }
  const l0 = lockedCur();
  if (l0) s.currency = l0;
  build();
  openSheet(body);
}

// ---------- Reportes ----------
const shortMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('es-CO', { month: 'short' }).replace('.', '');
};

function statTile(label, value, delta, conteo) {
  return h('div', { class: 'tile' },
    h('div', { class: 'lbl', text: label }),
    h('div', { class: 'val', text: value, ...(conteo || {}) }),
    delta && h('div', { class: 'delta ' + (delta.tone || ''), text: delta.text }));
}

// Variación contra el mes anterior. goodWhenUp: subir es bueno (ingresos) o malo (gastos).
function deltaVs(curr, prev, goodWhenUp, prevMonth) {
  if (!prev) return { text: `Sin datos en ${shortMonth(prevMonth)}` };
  const pct = Math.round(((curr - prev) / prev) * 100);
  if (pct === 0) return { text: `= igual que ${shortMonth(prevMonth)}` };
  const up = pct > 0;
  return { text: `${up ? '▲' : '▼'} ${Math.abs(pct)}% vs ${shortMonth(prevMonth)}`, tone: up === goodWhenUp ? 'good' : 'bad' };
}

function renderReportes(d) {
  const root = $('#reportes-body');
  root.replaceChildren();
  const hasData = d.movs.length > 0 || d.debts.length > 0 || d.accounts.length > 0;
  if (!hasData) {
    root.append(h('div', { class: 'empty' }, h('p', { text: 'Cuando registres movimientos aquí verás tus gráficos y presupuestos.' })));
    return;
  }
  const currencies = [...new Set(d.accounts.map((a) => a.currency))];
  if (!currencies.includes(ui.rCur)) ui.rCur = currencies[0] || 'COP';
  const cur = ui.rCur;
  const month = ui.rMonth;
  const thisMonth = monthOf(todayStr());
  const prevMonth = shiftMonth(month, -1);
  const width = root.clientWidth || 360;
  const inner = Math.max(width - 30, 240); // el gráfico vive dentro de una tarjeta con padding

  // --- Filtros (una sola fila, arriba) ---
  root.append(h('div', { class: 'filters' },
    h('div', { class: 'monthbar' },
      h('button', { class: 'btn', type: 'button', 'aria-label': 'Mes anterior', text: '◀', onclick: () => { ui.rMonth = shiftMonth(ui.rMonth, -1); render(); } }),
      h('strong', { text: monthLabel(month) }),
      h('button', { class: 'btn', type: 'button', 'aria-label': 'Mes siguiente', text: '▶', disabled: month >= thisMonth, onclick: () => { ui.rMonth = shiftMonth(ui.rMonth, 1); render(); } })),
    currencies.length > 1 && h('select', { 'aria-label': 'Moneda', onchange: (e) => { ui.rCur = e.target.value; render(); } },
      currencies.map((c) => opt(c, c, c === cur)))));

  // --- Tarjetas de cifras ---
  const tot = monthTotals(d.movs, d.accById, month)[cur] || { ingresos: 0, gastos: 0 };
  const prev = monthTotals(d.movs, d.accById, prevMonth)[cur] || { ingresos: 0, gastos: 0 };
  const bal = tot.ingresos - tot.gastos;
  root.append(h('div', { class: 'tiles' },
    statTile('Ingresos', formatMoney(tot.ingresos, cur), deltaVs(tot.ingresos, prev.ingresos, true, prevMonth), cuenta(tot.ingresos, cur, 'r-ingresos')),
    statTile('Gastos', formatMoney(tot.gastos, cur), deltaVs(tot.gastos, prev.gastos, false, prevMonth), cuenta(tot.gastos, cur, 'r-gastos')),
    statTile('Balance', (bal > 0 ? '+' : bal < 0 ? '−' : '') + formatMoney(Math.abs(bal), cur), { text: bal >= 0 ? 'Ahorraste este mes' : 'Gastaste más de lo que entró', tone: bal >= 0 ? 'good' : 'bad' },
      cuenta(bal, cur, 'r-balance', (bal > 0 ? '+' : bal < 0 ? '−' : '') + formatMoney(Math.abs(bal), cur)))));

  // --- Gastos por categoría ---
  const ct = categoryTotals(d.movs, d.accById, month, cur, 'gasto');
  const catName = (id) => (!id ? 'Sin categoría' : d.catById.get(id) ? d.catById.get(id).name : 'Categoría eliminada');
  const entries = [...ct.entries()].map(([id, v]) => ({ id, label: catName(id), value: v })).sort((a, b) => b.value - a.value);
  const total = entries.reduce((x, e) => x + e.value, 0);
  const catCard = h('div', { class: 'chart-card' }, h('h3', { text: 'Gastos por categoría' }));
  if (!entries.length) {
    catCard.append(h('p', { class: 'hint', text: `No hay gastos en ${monthLabel(month)}.` }));
  } else {
    let shown = entries;
    if (entries.length > 8) {
      const rest = entries.slice(7);
      shown = [...entries.slice(0, 7), { id: '__otras', label: `Otras (${rest.length})`, value: rest.reduce((x, e) => x + e.value, 0) }];
    }
    const items = shown.map((e) => ({ label: e.label, value: e.value, share: e.value / total }));
    catCard.append(h('p', { class: 'hint', text: `Total ${formatMoney(total, cur)}` }), rankedBars(items, cur),
      tableView(['Categoría', 'Monto', '%'], entries.map((e) => [e.label, formatMoney(e.value, cur), `${Math.round((e.value / total) * 100)}%`])));
  }
  root.append(catCard);

  // --- Presupuesto ---
  const budMap = new Map(d.budgets.filter((b) => b.currency === cur).map((b) => [b.categoryId, b]));
  const budCard = h('div', { class: 'chart-card' }, h('h3', { text: 'Presupuesto del mes' }));
  const rows = [...budMap.values()]
    .filter((b) => d.catById.has(b.categoryId))
    .map((b) => ({ b, name: catName(b.categoryId), spent: ct.get(b.categoryId) || 0 }))
    .map((r) => ({ ...r, st: budgetState(r.spent, r.b.amount) }))
    .sort((a, b) => b.st.pct - a.st.pct);
  if (!rows.length) {
    budCard.append(h('p', { class: 'hint', text: `Define cuánto quieres gastar al mes por categoría (en ${cur}) y verás cuánto llevas.` }));
  } else {
    const spentSum = rows.reduce((x, r) => x + r.spent, 0);
    const budSum = rows.reduce((x, r) => x + r.b.amount, 0);
    const all = budgetState(spentSum, budSum);
    budCard.append(h('p', { class: 'hint', text: `Llevas ${formatMoney(spentSum, cur)} de ${formatMoney(budSum, cur)} presupuestados (${Math.round(all.pct * 100)}%).` }));
    for (const r of rows) {
      const { st } = r;
      const msg = st.state === 'over' ? `✕ Excedido por ${formatMoney(-st.left, cur)}`
        : st.state === 'warn' ? `⚠ Cerca del límite · te quedan ${formatMoney(st.left, cur)}`
        : `✓ Te quedan ${formatMoney(st.left, cur)}`;
      budCard.append(h('div', { class: 'bud' },
        h('div', { class: 'row' }, h('span', { text: r.name }), h('span', { text: `${formatMoney(r.spent, cur)} / ${formatMoney(r.b.amount, cur)}` })),
        h('div', { class: 'meter ' + st.state, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.min(Math.round(st.pct * 100), 999)), 'aria-label': `${r.name}: ${Math.round(st.pct * 100)}% del presupuesto` },
          h('div', { class: 'mv-llena', style: `width:${Math.min(st.pct, 1) * 100}%` })),
        h('div', { class: 'state ' + st.state, text: msg })));
    }
  }
  budCard.append(h('div', { class: 'row wrap', style: 'margin-top:8px' },
    h('button', { class: 'btn', type: 'button', text: rows.length ? 'Editar presupuestos' : 'Definir presupuestos', onclick: () => openBudgetForm(cur) })));
  root.append(budCard);

  // --- Ingresos y gastos, últimos 6 meses ---
  const months = lastMonths(month, 6);
  const ser = monthSeries(d.movs, d.accById, months, cur);
  const serCard = h('div', { class: 'chart-card' }, h('h3', { text: 'Ingresos y gastos' }), h('p', { class: 'hint', text: 'Últimos 6 meses' }));
  if (ser.every((x) => x.ingresos === 0 && x.gastos === 0)) {
    serCard.append(h('p', { class: 'hint', text: 'Todavía no hay ingresos ni gastos en estos meses.' }));
  } else {
    const series = [{ name: 'Ingresos', color: 'var(--s1)' }, { name: 'Gastos', color: 'var(--s2)' }];
    serCard.append(
      h('div', { class: 'legend' }, series.map((x) => h('span', {}, h('i', { style: `background:${x.color}` }), x.name))),
      groupedColumns(inner, ser.map((x) => ({ label: shortMonth(x.month), full: monthLabel(x.month), values: [x.ingresos, x.gastos] })), cur, series),
      tableView(['Mes', 'Ingresos', 'Gastos'], ser.map((x) => [monthLabel(x.month), formatMoney(x.ingresos, cur), formatMoney(x.gastos, cur)])));
  }
  root.append(serCard);

  // --- Ahorro por mes (una tarjeta por meta, en la moneda elegida) ---
  const year = Number(month.slice(0, 4));
  for (const g of savingsGoals(d)) {
    const acc = d.accById.get(g.accountId);
    if (acc.currency !== cur) continue;
    const { monthly, annual } = goalTargets(g);
    const yr = savingsYear(acc.id, d.movs, year);
    const savedYear = sumBy(yr, (x) => x.aportes);
    const card = h('div', { class: 'chart-card' },
      h('h3', { text: `Ahorro por mes · ${goalName(g, acc)}` }),
      h('p', { class: 'hint', text: `${year}: llevas ${formatMoney(savedYear, cur)} de ${formatMoney(annual, cur)} · meta mensual ${formatMoney(monthly, cur)}` }));
    if (yr.every((x) => x.aportes === 0 && x.rendimientos === 0)) {
      card.append(h('p', { class: 'hint', text: `Todavía no hay aportes en ${year}. Usa "＋ Aportar" en el Resumen para registrar el primero.` }));
    } else {
      card.append(
        columnsTarget(inner, yr.map((x) => ({ label: shortMonth(x.month).slice(0, 3), full: monthLabel(x.month), value: x.aportes, extra: x.rendimientos })), cur, monthly, 'Aportes', 'var(--s1)'),
        tableView(['Mes', 'Aportes', 'Meta', 'Rendimientos'], yr.map((x) => [monthLabel(x.month), formatMoney(x.aportes, cur), formatMoney(monthly, cur), formatMoney(x.rendimientos, cur)])));
    }
    root.append(card);
  }

  // --- Patrimonio neto ---
  const pts = netWorthPoints(d.accounts, d.movs, d.flows, d.debts, d.abonos, cur, todayStr(), 6, d.ops);
  const nwCard = h('div', { class: 'chart-card' }, h('h3', { text: 'Patrimonio neto' }),
    h('p', { class: 'hint', text: 'Cuentas + lo que te deben − tarjetas y deudas' + (d.ops.length ? ' + inversiones (a costo)' : '') + ', al cierre de cada mes' }));
  if (pts.length < 2) {
    nwCard.append(h('p', { class: 'hint', text: pts.length ? `Hoy: ${formatMoney(pts[0].value, cur)}. La línea aparece cuando haya al menos dos fechas con datos.` : 'Aún no hay datos para esta moneda.' }));
  } else {
    const fullDate = (p) => (p.today ? 'Hoy · ' : '') + shortDate(p.date);
    const points = pts.map((p) => ({
      date: p.date,
      label: p.today ? 'Hoy' : p.first ? shortDate(p.date) : shortMonth(p.month),
      full: p.today || p.first ? fullDate(p) : `Fin de ${monthLabel(p.month)}`,
      value: p.value,
    }));
    nwCard.append(lineChart(inner, points, cur, 'Patrimonio neto', 'var(--s1)'),
      tableView(['Fecha', 'Patrimonio'], points.map((p) => [p.full, formatMoney(p.value, cur)])));
  }
  root.append(nwCard);
}

function openBudgetForm(cur) {
  const d = ui.data;
  if (!d) return;
  const existing = new Map(d.budgets.filter((b) => b.currency === cur).map((b) => [b.categoryId, b]));
  const cats = d.cats.filter((c) => c.kind === 'gasto' && (!c.archived || existing.has(c.id)));
  const err = h('p', { class: 'error', hidden: true });

  async function submit(ev) {
    ev.preventDefault();
    const f = ev.target;
    const recs = [];
    for (const c of cats) {
      const raw = f.elements['b-' + c.id].value.trim();
      const prev = existing.get(c.id);
      if (!raw) {
        if (prev) recs.push({ ...prev, deleted: true });
        continue;
      }
      const amount = parseAmount(raw, cur);
      if (!amount || amount <= 0) {
        err.textContent = `Revisa el monto de "${c.name}".`;
        err.hidden = false;
        return;
      }
      if (prev && prev.amount === amount) continue;
      recs.push({
        ...(prev || {}),
        col: 'presupuestos',
        id: `bud-${c.id}-${cur}`,
        categoryId: c.id,
        currency: cur,
        amount,
        deleted: false,
      });
    }
    closeSheet();
    if (recs.length) await saveRecords(recs);
  }

  openSheet(h('form', { class: 'form', onsubmit: submit },
    h('h3', { text: `Presupuesto mensual (${cur})` }),
    h('p', { class: 'hint', text: 'Cuánto quieres gastar como máximo cada mes en cada categoría. Déjalo vacío si no quieres presupuesto en esa categoría.' }),
    cats.map((c) => h('label', {}, c.name,
      h('input', { type: 'text', name: 'b-' + c.id, inputmode: 'decimal', placeholder: 'Sin presupuesto', autocomplete: 'off', value: existing.has(c.id) ? toInput(existing.get(c.id).amount, cur) : '' }))),
    err,
    h('div', { class: 'row end wrap' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

// Lo que la bandeja «Por revisar» necesita de la app.
function bandejaCtx() {
  return {
    h, d: ui.data, datos: () => ui.data, openSheet, closeSheet, saveRecords, formatMoney, toInput, openMovForm, todayStr, shortDate,
  };
}

// Llegadas desde fuera: compartir a Finanzas (?texto=…) y los atajos del ícono (?accion=gasto, ?ver=bandeja).
async function atenderEnlace() {
  const q = new URLSearchParams(location.search);
  if (![...q.keys()].length) return;
  history.replaceState(null, '', location.pathname);
  const compartido = [q.get('titulo'), q.get('texto'), q.get('enlace')].filter(Boolean).join('\n').trim();
  if (compartido) {
    const res = await agregarAvisos(bandejaCtx(), partirLote(compartido), 'compartido');
    abrirBandeja(bandejaCtx(), resultadoTexto(res));
  } else if (q.get('accion') === 'gasto') openMovForm(null, { kind: 'gasto' });
  else if (q.get('ver') === 'bandeja') abrirBandeja(bandejaCtx());
}

const shortDate = (ds) => {
  const [y, mo, d] = ds.split('-').map(Number);
  return new Date(y, mo - 1, d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
};

function debtRow(x, d) {
  const rem = debtRemaining(x, d.abonos);
  const done = debtIsDone(x, d.abonos);
  const overdue = !done && x.dueDate && x.dueDate < todayStr();
  const sub = [`de ${formatMoney(x.amount, x.currency)}`, shortDate(x.date), x.note].filter(Boolean).join(' · ');
  let amt;
  let cls = '';
  if (done) amt = 'Saldada';
  else {
    amt = formatMoney(rem, x.currency);
    cls = x.dir === 'debo' ? 'neg' : 'pos';
  }
  return h('button', { type: 'button', class: 'item mv-aparece' + (done ? ' done' : ''), 'data-mv-id': 'deuda-' + x.id, onclick: () => openDebtDetail(x.id) },
    h('div', { class: 'main' },
      h('div', { class: 'title', text: x.person }),
      h('div', { class: 'sub', text: (x.dir === 'debo' ? 'Le debes · ' : 'Te debe · ') + sub })),
    h('div', { class: 'amt ' + cls }, amt,
      !done && x.dueDate && h('small', { class: overdue ? 'late' : '', text: (overdue ? 'Vencida ' : 'Vence ') + shortDate(x.dueDate) })));
}

// Tarjeta con lo pendiente de una persona (por moneda). Al tocarla filtra las listas de abajo.
function personCard(p) {
  const on = ui.debtPerson === p.key;
  return h('button', { type: 'button', class: 'card person' + (on ? ' sel' : ''), 'aria-pressed': String(on),
    onclick: () => { ui.debtPerson = on ? '' : p.key; render(); } },
    h('div', { class: 'cur', text: p.person }),
    Object.entries(p.byCur).map(([cur, c]) => h('div', { class: 'pc' },
      h('div', { class: 'pc-main ' + (c.net > 0 ? 'pos' : c.net < 0 ? 'neg' : ''),
        text: (c.net > 0 ? 'Te debe ' : c.net < 0 ? 'Le debes ' : 'A mano ') + (c.net === 0 ? '' : formatMoney(Math.abs(c.net), cur)) }),
      c.toMe > 0 && c.iOwe > 0 && h('div', { class: 'sub', text: `Te debe ${formatMoney(c.toMe, cur)} · le debes ${formatMoney(c.iOwe, cur)}` }))));
}

function renderDeudas(d) {
  const root = $('#deudas-body');
  root.replaceChildren();
  if (!d.debts.length) {
    root.append(h('div', { class: 'empty' },
      h('p', { text: 'Aquí llevas lo que te deben y lo que debes a personas o entidades (las tarjetas de crédito ya están en Cuentas).' }),
      h('button', { class: 'btn primary', type: 'button', onclick: () => openDebtForm(), text: '＋ Añadir deuda' })));
    return;
  }
  const parts = Object.entries(d.debtTot).map(([cur, t]) => `${cur}: te deben ${formatMoney(t.toMe, cur)} · debes ${formatMoney(t.iOwe, cur)}`);
  root.append(h('p', { class: 'totals', text: parts.join('   |   ') || 'No tienes deudas pendientes.' }));

  const people = debtsByPerson(d.debts, d.abonos);
  if (ui.debtPerson && !people.some((p) => p.key === ui.debtPerson)) ui.debtPerson = '';
  if (people.length) {
    const box = collapsible('debt-people', 'Por persona', String(people.length));
    box.body.append(h('div', { class: 'cards people' }, people.map(personCard)));
    root.append(box.el);
  }
  const sel = ui.debtPerson;
  if (sel) {
    const p = people.find((q) => q.key === sel);
    root.append(h('p', { class: 'hint' }, `Mostrando solo a ${p.person}. `,
      h('button', { class: 'link-btn', type: 'button', text: 'Quitar filtro', onclick: () => { ui.debtPerson = ''; render(); } })));
  }
  const mine = (x) => !sel || personKey(x.person) === sel;
  const open = d.debts.filter((x) => !debtIsDone(x, d.abonos) && mine(x));
  const done = d.debts.filter((x) => debtIsDone(x, d.abonos) && mine(x));
  const byDue = (a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : (a.dueDate || '9999') > (b.dueDate || '9999') ? 1 : (b.createdAt || 0) - (a.createdAt || 0);
  for (const [dir, label] of [['me-deben', 'Me deben'], ['debo', 'Debo']]) {
    const list = open.filter((x) => x.dir === dir).sort(byDue);
    root.append(h('div', { class: 'section-title', text: label }),
      list.length ? h('div', { class: 'list' }, list.map((x) => debtRow(x, d))) : h('p', { class: 'hint', text: 'Nada pendiente.' }));
  }
  if (done.length) {
    root.append(h('details', {}, h('summary', { text: `Saldadas (${done.length})` }), h('div', { class: 'list' }, done.map((x) => debtRow(x, d)))));
  }
}

function renderCategories(d) {
  const root = $('#cat-list');
  root.replaceChildren();
  for (const [kind, label] of [['gasto', 'De gasto'], ['ingreso', 'De ingreso']]) {
    const items = d.cats.filter((c) => c.kind === kind);
    root.append(h('div', { class: 'section-title', text: label }),
      h('div', { class: 'list' }, items.map((c) =>
        h('button', { type: 'button', class: 'item' + (c.archived ? ' archived' : ''), onclick: () => openCatForm(c) },
          h('div', { class: 'title', text: c.name + (c.archived ? ' (archivada)' : '') })))));
  }
}

// ---------- Formularios ----------
async function createSuggested() {
  const t = Date.now();
  const recs = SUGGESTED_ACCOUNTS.map((a, i) => ({
    col: 'cuentas', id: crypto.randomUUID(), name: a.name, type: a.type, currency: a.currency,
    openingBalance: 0, creditLimit: null, archived: false, deleted: false, createdAt: t + i,
  }));
  await saveRecords(recs);
  setStatus('Cuentas creadas con saldo en cero. Toca cada una para poner su saldo inicial (o la deuda, en las tarjetas).', 'ok');
}

// alGuardar(rec): se llama tras guardar un movimiento nuevo (la bandeja lo usa para marcar el aviso como anotado).
async function openMovForm(existing, preset, alGuardar) {
  const d = ui.data;
  if (!d) return;
  const usable = d.accounts.filter((a) => !a.archived || (existing && (existing.accountId === a.id || existing.toAccountId === a.id)));
  if (!usable.length) {
    closeSheet();
    await showTab('resumen');
    setStatus('Primero crea una cuenta.', 'warn');
    return;
  }
  const curOf = (id) => (d.accById.get(id) ? d.accById.get(id).currency : 'COP');
  const last = await store.getMeta('lastAccount');
  const s = existing
    ? {
        kind: existing.kind,
        accountId: existing.accountId,
        toAccountId: existing.toAccountId || '',
        categoryId: existing.categoryId || '',
        date: existing.date,
        note: existing.note || '',
        amount: toInput(existing.amount, curOf(existing.accountId)),
        toAmount: existing.kind === 'transferencia' ? toInput(existing.toAmount ?? existing.amount, curOf(existing.toAccountId)) : '',
        cuotasN: existing.cuotas ? String(existing.cuotas.n) : '1',
        cuotasRate: existing.cuotas && existing.cuotas.rate ? String(+(existing.cuotas.rate * 100).toFixed(4)).replace('.', ',') : '',
      }
    : {
        kind: 'gasto',
        accountId: usable.some((a) => a.id === last) ? last : usable[0].id,
        toAccountId: '',
        categoryId: '',
        date: todayStr(),
        note: '',
        amount: '',
        toAmount: '',
        cuotasN: '1',
        cuotasRate: '',
      };
  if (!existing && preset) {
    Object.assign(s, preset);
    if (s.accountId === s.toAccountId) {
      // Como origen del pago, una cuenta que no sea la tarjeta (de la misma moneda si se puede).
      const toCur = curOf(s.toAccountId);
      const from = usable.find((a) => a.id !== s.toAccountId && a.type !== 'credito' && a.currency === toCur)
        || usable.find((a) => a.id !== s.toAccountId);
      if (from) s.accountId = from.id;
    }
  }

  const body = h('div');
  const err = h('p', { class: 'error', hidden: true });
  const read = () => {
    const f = body.querySelector('form');
    if (!f) return;
    for (const k of ['amount', 'toAmount', 'accountId', 'toAccountId', 'categoryId', 'date', 'note', 'cuotasN', 'cuotasRate']) {
      if (f.elements[k]) s[k] = f.elements[k].value;
    }
  };
  const rebuild = () => { read(); build(); };
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };

  async function submit(ev) {
    ev.preventDefault();
    read();
    const cur = curOf(s.accountId);
    const amount = parseAmount(s.amount, cur);
    if (!amount || amount <= 0) return fail('Ingresa un monto mayor que cero.');
    if (!s.date) return fail('Elige una fecha.');
    const rec = {
      ...(existing || {}),
      col: 'movs',
      id: existing ? existing.id : crypto.randomUUID(),
      kind: s.kind,
      date: s.date,
      accountId: s.accountId,
      amount,
      note: s.note.trim(),
      createdAt: existing ? existing.createdAt : Date.now(),
      deleted: false,
    };
    if (s.kind === 'transferencia') {
      if (!s.toAccountId || s.toAccountId === s.accountId) return fail('Elige una cuenta de destino distinta.');
      const toCur = curOf(s.toAccountId);
      let toAmount = amount;
      if (toCur !== cur) {
        toAmount = parseAmount(s.toAmount, toCur);
        if (!toAmount || toAmount <= 0) return fail(`Ingresa el monto que recibe la cuenta destino (${toCur}).`);
      }
      rec.toAccountId = s.toAccountId;
      rec.toAmount = toAmount;
      rec.categoryId = '';
    } else {
      rec.categoryId = s.categoryId;
      delete rec.toAccountId;
      delete rec.toAmount;
    }
    const isCard = d.accById.get(s.accountId) && d.accById.get(s.accountId).type === 'credito';
    const n = Number(s.cuotasN) || 1;
    if (s.kind === 'gasto' && isCard && n > 1) {
      const pct = s.cuotasRate.trim() ? parseQty(s.cuotasRate) : 0;
      if (pct === null || pct < 0 || pct > 10) return fail('El interés mensual debe estar entre 0 y 10 % (por ejemplo 1,89).');
      rec.cuotas = { n, rate: pct / 100 };
    } else delete rec.cuotas;
    await store.setMeta('lastAccount', s.accountId);
    closeSheet();
    await saveRecord(rec);
    if (alGuardar) await alGuardar(rec);
  }

  function build() {
    err.hidden = true;
    const cur = curOf(s.accountId);
    const isTransfer = s.kind === 'transferencia';
    const fields = [];

    fields.push(h('div', { class: 'seg' }, [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']].map(([k, label]) =>
      h('button', { type: 'button', class: s.kind === k ? 'on' : '', text: label, onclick: () => {
        read();
        if (s.kind !== k) { s.kind = k; s.categoryId = ''; }
        build();
      } }))));

    fields.push(h('label', {}, `Monto (${cur})`,
      h('input', { class: 'money', type: 'text', name: 'amount', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: s.amount })));

    fields.push(h('label', {}, isTransfer ? 'Desde' : 'Cuenta',
      h('select', { name: 'accountId', onchange: rebuild },
        usable.map((a) => opt(a.id, `${a.name} (${a.currency})`, a.id === s.accountId)))));

    if (isTransfer) {
      if (s.toAccountId === s.accountId) s.toAccountId = '';
      fields.push(h('label', {}, 'Hacia',
        h('select', { name: 'toAccountId', onchange: rebuild },
          opt('', 'Elige la cuenta destino', !s.toAccountId),
          usable.filter((a) => a.id !== s.accountId).map((a) => opt(a.id, `${a.name} (${a.currency})`, a.id === s.toAccountId)))));
      if (s.toAccountId && curOf(s.toAccountId) !== cur) {
        fields.push(h('label', {}, `Monto que recibe (${curOf(s.toAccountId)})`,
          h('input', { type: 'text', name: 'toAmount', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: s.toAmount })));
      }
    } else {
      const cats = d.cats.filter((c) => c.kind === s.kind && (!c.archived || c.id === s.categoryId));
      fields.push(h('label', {}, 'Categoría',
        h('select', { name: 'categoryId' },
          opt('', 'Sin categoría', !s.categoryId),
          cats.map((c) => opt(c.id, c.name, c.id === s.categoryId)))));
    }

    const acc = d.accById.get(s.accountId);
    if (s.kind === 'gasto' && acc && acc.type === 'credito') {
      const hint = h('p', { class: 'hint', style: 'margin:0' });
      const showPlan = () => {
        const f = body.querySelector('form');
        const n = Number(f ? f.elements.cuotasN.value : s.cuotasN) || 1;
        const rateWrap = body.querySelector('#rate-wrap');
        if (rateWrap) rateWrap.hidden = n <= 1;
        if (n <= 1) { hint.textContent = acc.cutDay ? `Una sola cuota: llega completa en el próximo corte (día ${acc.cutDay}).` : ''; return; }
        const amount = parseAmount(f ? f.elements.amount.value : s.amount, cur);
        const pct = parseQty(f ? f.elements.cuotasRate.value : s.cuotasRate) || 0;
        if (!amount) { hint.textContent = `${n} cuotas${acc.cutDay ? `, una en cada corte (día ${acc.cutDay})` : ', una por mes'}.`; return; }
        const plan = installmentPlan({ amount, date: (f ? f.elements.date.value : s.date) || todayStr(), cuotas: { n, rate: pct / 100 } }, acc);
        hint.textContent = `${n} cuotas de ${formatMoney(plan.cuota, cur)}${pct ? ' (aprox.)' : ''} · primera el ${shortDate(plan.rows[0].cut)} · total ${formatMoney(plan.total, cur)}${plan.total > amount ? ` (${formatMoney(plan.total - amount, cur)} de intereses)` : ''}.`;
      };
      const ns = [1, 2, 3, 4, 5, 6, 9, 12, 18, 24, 36, 48];
      if (!ns.includes(Number(s.cuotasN))) ns.push(Number(s.cuotasN));
      fields.push(h('label', {}, 'Cuotas',
        h('select', { name: 'cuotasN', onchange: showPlan }, ns.sort((a, b) => a - b).map((n) => opt(String(n), n === 1 ? '1 (sin diferir)' : `${n} cuotas`, String(n) === String(s.cuotasN))))));
      fields.push(h('label', { id: 'rate-wrap' }, 'Interés mensual (%) — déjalo vacío si es sin interés',
        h('input', { type: 'text', name: 'cuotasRate', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej: 1,89', value: s.cuotasRate, oninput: showPlan })));
      fields.push(hint);
      queueMicrotask(() => {
        const f = body.querySelector('form');
        if (f) { f.elements.amount.addEventListener('input', showPlan); f.elements.date.addEventListener('change', showPlan); }
        showPlan();
      });
    }

    fields.push(h('label', {}, 'Fecha', h('input', { type: 'date', name: 'date', value: s.date, required: true })));
    fields.push(h('label', {}, 'Nota (opcional)', h('input', { type: 'text', name: 'note', autocomplete: 'off', value: s.note })));

    const buttons = h('div', { class: 'row end wrap' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      existing && h('button', { class: 'btn danger', type: 'button', text: 'Eliminar', onclick: async () => {
        if (!confirm('¿Eliminar este movimiento?')) return;
        closeSheet();
        await saveRecord({ ...existing, deleted: true });
      } }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }));

    body.replaceChildren(h('form', { class: 'form', onsubmit: submit },
      h('h3', { text: existing ? 'Editar movimiento' : 'Nuevo movimiento' }), fields, err, buttons));
  }

  build();
  openSheet(body);
  if (!existing) {
    const inp = body.querySelector('[name=amount]');
    if (inp) inp.focus();
  }
}

// ---------- Deudas: formularios ----------
function openDebtForm(existing) {
  const d = ui.data;
  if (!d) return;
  const hasAbonos = !!existing && d.abonos.some((a) => a.debtId === existing.id);
  const s = existing
    ? {
        dir: existing.dir, person: existing.person, currency: existing.currency,
        amount: toInput(existing.amount, existing.currency), date: existing.date,
        dueDate: existing.dueDate || '', accountId: existing.accountId || '', note: existing.note || '',
      }
    : { dir: 'me-deben', person: '', currency: 'COP', amount: '', date: todayStr(), dueDate: '', accountId: '', note: '' };

  const body = h('div');
  const err = h('p', { class: 'error', hidden: true });
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  const read = () => {
    const f = body.querySelector('form');
    if (!f) return;
    for (const k of ['person', 'currency', 'amount', 'date', 'dueDate', 'accountId', 'note']) if (f.elements[k]) s[k] = f.elements[k].value;
  };
  const rebuild = () => { read(); build(); };

  async function submit(ev) {
    ev.preventDefault();
    read();
    const person = s.person.trim();
    if (!person) return fail('Escribe con quién es la deuda.');
    const amount = parseAmount(s.amount, s.currency);
    if (!amount || amount <= 0) return fail('Ingresa un monto mayor que cero.');
    if (!s.date) return fail('Elige la fecha.');
    if (s.dueDate && s.dueDate < s.date) return fail('El vencimiento no puede ser anterior a la fecha de la deuda.');
    if (existing) {
      const paid = existing.amount - debtRemaining(existing, d.abonos);
      if (amount < paid) return fail(`El monto no puede ser menor a lo ya abonado (${formatMoney(paid, s.currency)}).`);
    }
    closeSheet();
    await saveRecord({
      ...(existing || {}),
      col: 'deudas',
      id: existing ? existing.id : crypto.randomUUID(),
      dir: s.dir,
      person,
      currency: s.currency,
      amount,
      date: s.date,
      dueDate: s.dueDate || '',
      accountId: s.accountId || '',
      note: s.note.trim(),
      closed: existing ? !!existing.closed : false,
      deleted: false,
      createdAt: existing ? existing.createdAt : Date.now(),
    });
    if (existing) openDebtDetail(existing.id);
  }

  function build() {
    err.hidden = true;
    const persons = [...new Set(d.debts.map((x) => x.person))].sort((a, b) => a.localeCompare(b, 'es'));
    const accs = d.accounts.filter((a) => a.currency === s.currency && (!a.archived || a.id === s.accountId));
    if (s.accountId && !accs.some((a) => a.id === s.accountId)) s.accountId = '';
    const owe = s.dir === 'debo';
    const fields = [
      h('div', { class: 'seg', style: 'grid-template-columns:1fr 1fr' }, [['me-deben', 'Me deben'], ['debo', 'Debo']].map(([k, label]) =>
        h('button', { type: 'button', class: s.dir === k ? 'on' : '', text: label, disabled: hasAbonos && s.dir !== k, onclick: () => { read(); s.dir = k; build(); } }))),
      h('label', {}, owe ? 'A quién le debes' : 'Quién te debe',
        h('input', { type: 'text', name: 'person', list: 'persons', autocomplete: 'off', value: s.person, required: true }),
        h('datalist', { id: 'persons' }, persons.map((p) => h('option', { value: p })))),
      h('label', {}, hasAbonos ? 'Moneda (no se puede cambiar: ya tiene abonos)' : 'Moneda',
        h('select', { name: 'currency', disabled: hasAbonos, onchange: rebuild },
          Object.entries(CURRENCIES).map(([k, c]) => opt(k, c.label, k === s.currency)))),
      h('label', {}, `Monto total (${s.currency})`,
        h('input', { class: 'money', type: 'text', name: 'amount', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: s.amount })),
      h('label', {}, 'Fecha', h('input', { type: 'date', name: 'date', value: s.date, required: true })),
      h('label', {}, 'Vence (opcional)', h('input', { type: 'date', name: 'dueDate', value: s.dueDate })),
      h('label', {}, owe ? 'Cuenta donde entró el dinero (opcional)' : 'Cuenta de donde salió el dinero (opcional)',
        h('select', { name: 'accountId' },
          opt('', 'No afecta ninguna cuenta', !s.accountId),
          accs.map((a) => opt(a.id, a.name, a.id === s.accountId)))),
      h('label', {}, 'Nota (opcional)', h('input', { type: 'text', name: 'note', autocomplete: 'off', value: s.note })),
    ];
    const buttons = h('div', { class: 'row end wrap' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: () => (existing ? openDebtDetail(existing.id) : closeSheet()) }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }));
    body.replaceChildren(h('form', { class: 'form', onsubmit: submit },
      h('h3', { text: existing ? 'Editar deuda' : 'Nueva deuda' }), fields, err, buttons));
  }

  build();
  openSheet(body);
}

function openDebtDetail(id) {
  const d = ui.data;
  const x = d && d.debts.find((y) => y.id === id);
  if (!x) { closeSheet(); return; }
  const rem = debtRemaining(x, d.abonos);
  const done = debtIsDone(x, d.abonos);
  const paid = x.amount - rem;
  const mine = d.abonos.filter((a) => a.debtId === x.id).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));
  const acc = x.accountId ? d.accById.get(x.accountId) : null;
  const kv = (k, v) => h('div', { class: 'kv' }, h('span', { text: k }), h('strong', { text: v }));

  const status = x.closed && rem > 0 ? 'Saldada (cerrada a mano)' : done ? 'Saldada' : 'Pendiente';
  const content = h('div', { class: 'form' },
    h('h3', { text: `${x.dir === 'debo' ? 'Le debes a' : 'Te debe'} ${x.person}` }),
    h('div', {},
      kv('Estado', status),
      kv('Monto total', formatMoney(x.amount, x.currency)),
      kv(x.dir === 'debo' ? 'Has pagado' : 'Te han pagado', formatMoney(paid, x.currency)),
      kv('Falta', formatMoney(Math.max(rem, 0), x.currency)),
      kv('Fecha', shortDate(x.date)),
      x.dueDate && kv('Vence', shortDate(x.dueDate)),
      acc && kv(x.dir === 'debo' ? 'Entró a' : 'Salió de', acc.name),
      x.note && kv('Nota', x.note)),
    mine.length > 0 && h('div', {},
      h('div', { class: 'section-title', text: 'Abonos' }),
      h('div', { class: 'list' }, mine.map((a) => {
        const aa = a.accountId ? d.accById.get(a.accountId) : null;
        return h('button', { type: 'button', class: 'item', onclick: () => openAbonoForm(x.id, a) },
          h('div', { class: 'main' },
            h('div', { class: 'title', text: shortDate(a.date) }),
            h('div', { class: 'sub', text: [a.note, aa ? aa.name : null].filter(Boolean).join(' · ') || 'Sin cuenta asociada' })),
          h('div', { class: 'amt', text: formatMoney(a.amount, x.currency) }));
      }))),
    h('div', { class: 'row wrap' },
      !done && h('button', { class: 'btn primary', type: 'button', text: x.dir === 'debo' ? 'Registrar pago' : 'Registrar abono', onclick: () => openAbonoForm(x.id) }),
      h('button', { class: 'btn', type: 'button', text: 'Editar', onclick: () => openDebtForm(x) }),
      done && x.closed
        ? h('button', { class: 'btn', type: 'button', text: 'Reabrir', onclick: async () => { await saveRecord({ ...x, closed: false, closedAt: '' }); openDebtDetail(x.id); } })
        : !done && h('button', { class: 'btn', type: 'button', text: 'Marcar saldada', onclick: async () => {
            if (!confirm('¿Marcar como saldada? Lo que falta deja de contar como pendiente.')) return;
            await saveRecord({ ...x, closed: true, closedAt: todayStr() });
            openDebtDetail(x.id);
          } })),
    h('div', { class: 'row between wrap' },
      h('button', { class: 'btn danger', type: 'button', text: 'Eliminar', onclick: async () => {
        if (!confirm('¿Eliminar esta deuda? También se borran sus abonos y su efecto en los saldos de tus cuentas.')) return;
        closeSheet();
        await saveRecord({ ...x, deleted: true });
      } }),
      h('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet })));
  openSheet(content);
}

async function openAbonoForm(debtId, existing) {
  const d = ui.data;
  const x = d && d.debts.find((y) => y.id === debtId);
  if (!x) return;
  const rem = debtRemaining(x, d.abonos) + (existing ? existing.amount : 0);
  const accs = d.accounts.filter((a) => a.currency === x.currency && (!a.archived || (existing && a.id === existing.accountId)));
  const last = await store.getMeta('lastAccount');
  const s = existing
    ? { amount: toInput(existing.amount, x.currency), date: existing.date, accountId: existing.accountId || '', note: existing.note || '' }
    : { amount: toInput(rem, x.currency), date: todayStr(), accountId: accs.some((a) => a.id === last) ? last : '', note: '' };
  const err = h('p', { class: 'error', hidden: true });
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };

  async function submit(ev) {
    ev.preventDefault();
    const f = ev.target;
    const amount = parseAmount(f.elements.amount.value, x.currency);
    if (!amount || amount <= 0) return fail('Ingresa un monto mayor que cero.');
    if (amount > rem) return fail(`Eso supera lo que falta (${formatMoney(rem, x.currency)}).`);
    if (!f.elements.date.value) return fail('Elige la fecha.');
    const accountId = f.elements.accountId.value;
    if (accountId) await store.setMeta('lastAccount', accountId);
    closeSheet();
    await saveRecord({
      ...(existing || {}),
      col: 'abonos',
      id: existing ? existing.id : crypto.randomUUID(),
      debtId: x.id,
      amount,
      date: f.elements.date.value,
      accountId,
      note: f.elements.note.value.trim(),
      deleted: false,
      createdAt: existing ? existing.createdAt : Date.now(),
    });
    openDebtDetail(x.id);
  }

  const owe = x.dir === 'debo';
  openSheet(h('form', { class: 'form', onsubmit: submit },
    h('h3', { text: `${existing ? 'Editar' : 'Nuevo'} ${owe ? 'pago' : 'abono'} · ${x.person}` }),
    h('p', { class: 'hint', text: `Falta ${formatMoney(rem, x.currency)}` }),
    h('label', {}, `Monto (${x.currency})`,
      h('input', { class: 'money', type: 'text', name: 'amount', inputmode: 'decimal', autocomplete: 'off', value: s.amount })),
    h('label', {}, 'Fecha', h('input', { type: 'date', name: 'date', value: s.date, required: true })),
    h('label', {}, owe ? 'Cuenta de donde sale el pago (opcional)' : 'Cuenta donde entra el abono (opcional)',
      h('select', { name: 'accountId' },
        opt('', 'No afecta ninguna cuenta', !s.accountId),
        accs.map((a) => opt(a.id, a.name, a.id === s.accountId)))),
    h('label', {}, 'Nota (opcional)', h('input', { type: 'text', name: 'note', autocomplete: 'off', value: s.note })),
    err,
    h('div', { class: 'row end wrap' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: () => openDebtDetail(x.id) }),
      existing && h('button', { class: 'btn danger', type: 'button', text: 'Eliminar', onclick: async () => {
        if (!confirm('¿Eliminar este abono?')) return;
        closeSheet();
        await saveRecord({ ...existing, deleted: true });
        openDebtDetail(x.id);
      } }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
  if (!existing) {
    const inp = $('#sheet [name=amount]');
    if (inp) { inp.focus(); inp.select(); }
  }
}

// Elimina una cuenta. Sus movimientos (y transferencias que la tocan) se eliminan con ella;
// deudas, abonos y operaciones de inversión se conservan sin cuenta asociada.
async function deleteAccount(acc) {
  const d = ui.data;
  const movs = d.realMovs.filter((m) => m.accountId === acc.id || m.toAccountId === acc.id);
  const debts = d.debts.filter((x) => x.accountId === acc.id);
  const abonos = d.abonos.filter((x) => x.accountId === acc.id);
  const ops = d.ops.filter((x) => x.accountId === acc.id);
  const goals = d.goals.filter((g) => g.accountId === acc.id);
  const lines = [`¿Eliminar la cuenta "${acc.name}"?`];
  if (movs.length) lines.push(`\nSe eliminarán también sus ${movs.length} movimiento(s), incluidas las transferencias que la tocan. Los totales y reportes cambiarán.`);
  if (debts.length + abonos.length + ops.length) lines.push(`\nLas deudas, abonos y operaciones de inversión que usaban esta cuenta se conservan, pero quedan sin cuenta asociada.`);
  if (goals.length) lines.push('\nTambién se elimina su meta de ahorro.');
  lines.push(`\nPodrás recuperarla desde Ajustes → Papelera durante ${TRASH_DAYS} días.`);
  if (!confirm(lines.join(''))) return;
  closeSheet();
  if (ui.filterAccount === acc.id) ui.filterAccount = '';
  const trash = 'del-' + crypto.randomUUID().slice(0, 8);
  const unlink = (x) => ({ ...x, accountId: '', prevAccountId: acc.id, trash });
  await saveRecords([
    { ...acc, deleted: true, trash },
    ...movs.map((m) => ({ ...m, deleted: true, trash })),
    ...goals.map((g) => ({ ...g, deleted: true, trash })),
    ...debts.map(unlink),
    ...abonos.map(unlink),
    ...ops.map(unlink),
  ]);
}

function openAccountForm(existing, preset) {
  const d = ui.data;
  if (!d) return;
  const hasMovs = !!existing && d.movs.some((m) => m.accountId === existing.id || m.toAccountId === existing.id);
  const s = existing
    ? {
        name: existing.name,
        type: existing.type,
        currency: existing.currency,
        opening: toInput(existing.type === 'credito' ? -(existing.openingBalance || 0) : existing.openingBalance || 0, existing.currency),
        limit: existing.creditLimit ? toInput(existing.creditLimit, existing.currency) : '',
        cutDay: existing.cutDay ? String(existing.cutDay) : '',
        payDay: existing.payDay ? String(existing.payDay) : '',
        archived: !!existing.archived,
      }
    : { name: '', type: 'debito', currency: 'COP', opening: '', limit: '', cutDay: '', payDay: '', archived: false, ...(preset || {}) };

  const body = h('div');
  const err = h('p', { class: 'error', hidden: true });
  const read = () => {
    const f = body.querySelector('form');
    if (!f) return;
    for (const k of ['name', 'type', 'currency', 'opening', 'limit', 'cutDay', 'payDay']) if (f.elements[k]) s[k] = f.elements[k].value;
    if (f.elements.archived) s.archived = f.elements.archived.checked;
  };
  const rebuild = () => { read(); build(); };

  async function submit(ev) {
    ev.preventDefault();
    read();
    const name = s.name.trim();
    if (!name) { err.textContent = 'Ponle un nombre a la cuenta.'; err.hidden = false; return; }
    const credit = s.type === 'credito';
    const parsed = parseAmount(s.opening, s.currency, { signed: !credit }) ?? 0;
    const openingBalance = credit ? -Math.abs(parsed) : parsed;
    const creditLimit = credit && s.limit.trim() ? parseAmount(s.limit, s.currency) : null;
    let cutDay = null;
    let payDay = null;
    if (credit && (s.cutDay.trim() || s.payDay.trim())) {
      cutDay = Number(s.cutDay);
      payDay = Number(s.payDay);
      const okDay = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
      if (!okDay(cutDay) || !okDay(payDay)) {
        err.textContent = 'Para el corte y el pago pon ambos días, entre 1 y 31 (o deja los dos vacíos).';
        err.hidden = false;
        return;
      }
    }
    closeSheet();
    await saveRecord({
      ...(existing || {}),
      col: 'cuentas',
      id: existing ? existing.id : crypto.randomUUID(),
      name,
      type: s.type,
      currency: s.currency,
      openingBalance,
      creditLimit,
      cutDay,
      payDay,
      archived: !!s.archived,
      deleted: false,
      createdAt: existing ? existing.createdAt : Date.now(),
    });
  }

  function build() {
    err.hidden = true;
    const credit = s.type === 'credito';
    const fields = [
      h('label', {}, 'Nombre', h('input', { type: 'text', name: 'name', autocomplete: 'off', value: s.name, required: true })),
      h('label', {}, 'Tipo',
        h('select', { name: 'type', onchange: rebuild },
          Object.entries(ACCOUNT_TYPES).map(([k, label]) => opt(k, label, k === s.type)))),
      h('label', {}, hasMovs ? 'Moneda (no se puede cambiar: ya tiene movimientos)' : 'Moneda',
        h('select', { name: 'currency', disabled: hasMovs, onchange: rebuild },
          Object.entries(CURRENCIES).map(([k, c]) => opt(k, c.label, k === s.currency)))),
      h('label', {}, credit ? 'Deuda actual (lo que debes hoy)' : 'Saldo inicial',
        h('input', { type: 'text', name: 'opening', inputmode: 'decimal', placeholder: '0', autocomplete: 'off', value: s.opening })),
      credit && h('label', {}, 'Cupo total (opcional)',
        h('input', { type: 'text', name: 'limit', inputmode: 'decimal', placeholder: 'Para ver cuánto te queda disponible', autocomplete: 'off', value: s.limit })),
      credit && h('div', { class: 'row' },
        h('label', { style: 'flex:1' }, 'Día de corte',
          h('input', { type: 'text', name: 'cutDay', inputmode: 'numeric', maxlength: '2', placeholder: 'Ej. 24', autocomplete: 'off', value: s.cutDay })),
        h('label', { style: 'flex:1' }, 'Día límite de pago',
          h('input', { type: 'text', name: 'payDay', inputmode: 'numeric', maxlength: '2', placeholder: 'Ej. 14', autocomplete: 'off', value: s.payDay }))),
      existing && h('label', { class: 'check' },
        h('input', { type: 'checkbox', name: 'archived', checked: s.archived }), 'Archivada (la oculta del resumen y de los formularios)'),
    ];
    const buttons = h('div', { class: 'row between wrap' },
      existing ? h('button', { class: 'btn danger', type: 'button', text: 'Eliminar cuenta', onclick: () => deleteAccount(existing) }) : h('span'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
        h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' })));
    body.replaceChildren(h('form', { class: 'form', onsubmit: submit },
      h('h3', { text: existing ? 'Editar cuenta' : 'Nueva cuenta' }), fields, err, buttons));
  }

  build();
  openSheet(body);
}

function openCatForm(existing) {
  const d = ui.data;
  if (!d) return;
  const s = existing
    ? { name: existing.name, kind: existing.kind, archived: !!existing.archived }
    : { name: '', kind: 'gasto', archived: false };
  const err = h('p', { class: 'error', hidden: true });

  async function submit(ev) {
    ev.preventDefault();
    const f = ev.target;
    const name = f.elements.name.value.trim();
    if (!name) { err.textContent = 'Ponle un nombre a la categoría.'; err.hidden = false; return; }
    closeSheet();
    await saveRecord({
      ...(existing || {}),
      col: 'categorias',
      id: existing ? existing.id : crypto.randomUUID(),
      name,
      kind: f.elements.kind.value,
      archived: f.elements.archived ? f.elements.archived.checked : false,
      deleted: false,
      order: existing && existing.order !== undefined ? existing.order : 1000 + d.cats.length,
    });
  }

  openSheet(h('form', { class: 'form', onsubmit: submit },
    h('h3', { text: existing ? 'Editar categoría' : 'Nueva categoría' }),
    h('label', {}, 'Nombre', h('input', { type: 'text', name: 'name', autocomplete: 'off', value: s.name, required: true })),
    h('label', {}, 'Tipo',
      h('select', { name: 'kind', disabled: !!existing },
        opt('gasto', 'Gasto', s.kind === 'gasto'), opt('ingreso', 'Ingreso', s.kind === 'ingreso'))),
    existing && h('label', { class: 'check' },
      h('input', { type: 'checkbox', name: 'archived', checked: s.archived }), 'Archivada'),
    err,
    h('div', { class: 'row end wrap' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' }))));
}

// ---------- Sincronización ----------
function makeGh() {
  const cfg = loadCfg();
  return createGithub({ owner: cfg.owner, repo: cfg.repo, branch: cfg.branch || 'main', path: cfg.path || 'datos.enc.json', token: cfg.token });
}

// Limpieza automática del historial del repositorio de datos: como máximo cada 30 días.
const COMPACT_EVERY = 30 * 864e5;
let compacting = false;
async function maybeCompact(gh, force = false) {
  const d = ui.data;
  if (compacting || !d) return null;
  const last = d.compactRec ? d.compactRec.at : 0;
  if (!force && Date.now() - last < COMPACT_EVERY) return null;
  compacting = true;
  try {
    const r = await gh.compact({ now: Date.now() });
    if (r.raced) return r; // otro dispositivo subió algo: se intenta en la próxima sincronización
    await saveRecord({ col: 'config', id: 'compactacion', at: Date.now(), before: r.before, after: r.after, deleted: false });
    return r;
  } catch (e) {
    if (force) throw e;
    return null;
  } finally {
    compacting = false;
    repetirSiQuedoPendiente();
  }
}

// Si piden sincronizar mientras ya hay una sincronización o una limpieza en curso, no se descarta:
// se repite apenas termine (así un cambio hecho justo en ese momento no espera a la próxima vez).
let syncAgain = null; // null, o { interactive }
function repetirSiQuedoPendiente() {
  if (!syncAgain || syncing || compacting) return;
  const { interactive } = syncAgain;
  syncAgain = null;
  setTimeout(() => doSync(interactive), 500);
}

async function doSync(interactive) {
  if (syncing || compacting) {
    syncAgain = { interactive: !!interactive || !!syncAgain?.interactive };
    return;
  }
  if (!isConfigured()) {
    if (interactive) {
      await showTab('ajustes');
      setStatus('Configura primero la sincronización.', 'warn');
    }
    return;
  }
  syncing = true;
  $('#btn-sync').disabled = true;
  setStatus('Sincronizando…');
  try {
    const gh = makeGh();
    const getPassphrase = async ({ isNew }) => {
      if (!interactive) throw new SyncError('NEEDS_PASSPHRASE');
      const p = await askPassphrase({ isNew });
      if (!p) throw new SyncError('CANCELLED');
      return p;
    };
    const res = await runSync({ store, gh, getPassphrase });
    await render();
    setStatus(`Sincronizado: ${res.pulled} cambio(s) recibido(s)${res.pushed ? ', cambios subidos' : ''}.`, 'ok', { check: true });
    maybeCompact(gh);
  } catch (e) {
    if (e.code === 'NEEDS_PASSPHRASE') setStatus('Toca "Sincronizar" para ingresar la contraseña en este dispositivo.', 'warn');
    else if (e.code === 'CANCELLED') await showIdleStatus();
    else setStatus(errorMessage(e), 'err');
  } finally {
    syncing = false;
    $('#btn-sync').disabled = false;
    repetirSiQuedoPendiente();
  }
}

function scheduleSync() {
  if (!isConfigured()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => doSync(false), 4000);
}

// ---------- Ajustes ----------
function fillCfgForm() {
  const c = loadCfg();
  $('#cfg-owner').value = c.owner || '';
  $('#cfg-repo').value = c.repo || '';
  $('#cfg-branch').value = c.branch || '';
  $('#cfg-path').value = c.path || '';
  $('#cfg-token').value = c.token || '';
  fillPxState();
  $('#device-info').textContent = `ID del dispositivo: ${deviceId} · Versión ${VERSION}`;
}

function fillPxState() {
  $('#px-key').placeholder = getPxKey() ? 'Clave guardada en este dispositivo (escribe otra para cambiarla)' : 'Pega aquí tu clave';
  $('#av-key').placeholder = getAvKey() ? 'Clave guardada en este dispositivo (escribe otra para cambiarla)' : 'Pega aquí tu clave';
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindUi() {
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  // Alto de la cabecera fija, para que los títulos de día queden pegados justo debajo.
  const cabecera = $('header.top');
  const medirCabecera = () => document.documentElement.style.setProperty('--alto-cabecera', `${cabecera.offsetHeight}px`);
  if ('ResizeObserver' in window) new ResizeObserver(medirCabecera).observe(cabecera);
  medirCabecera();
  $('#btn-sync').addEventListener('click', () => doSync(true));
  $('#fab').addEventListener('click', () => (ui.tab === 'deudas' ? openDebtForm() : ui.tab === 'inv' ? openInvForm() : openMovForm()));
  $('#btn-privacy').addEventListener('click', () => setPrivacy(!moneyHidden()));
  $('#btn-settings').addEventListener('click', () => showTab(ui.tab === 'ajustes' ? 'resumen' : 'ajustes'));
  $('#px-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const k = $('#px-key').value.trim();
    try { if (k) localStorage.setItem(PX_KEY, k); else localStorage.removeItem(PX_KEY); } catch { /* sin almacenamiento */ }
    $('#px-key').value = '';
    fillPxState();
  });
  $('#px-clear').addEventListener('click', () => {
    try { localStorage.removeItem(PX_KEY); } catch { /* sin almacenamiento */ }
    fillPxState();
  });
  $('#av-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const k = $('#av-key').value.trim();
    try { if (k) localStorage.setItem(AV_KEY, k); else localStorage.removeItem(AV_KEY); } catch { /* sin almacenamiento */ }
    $('#av-key').value = '';
    try { await store.setMeta('lseCache', null); } catch { /* sin caché */ }
    fillPxState();
  });
  $('#av-clear').addEventListener('click', async () => {
    try { localStorage.removeItem(AV_KEY); } catch { /* sin almacenamiento */ }
    try { await store.setMeta('lseCache', null); } catch { /* sin caché */ }
    fillPxState();
  });
  $('#btn-add-cat').addEventListener('click', () => openCatForm());

  $('#cfg-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const prev = loadCfg();
    const next = {
      owner: $('#cfg-owner').value.trim(),
      repo: $('#cfg-repo').value.trim(),
      branch: $('#cfg-branch').value.trim() || 'main',
      path: $('#cfg-path').value.trim() || 'datos.enc.json',
      token: $('#cfg-token').value.trim(),
    };
    // Si cambia el destino, la clave guardada ya no aplica.
    if (prev.owner !== next.owner || prev.repo !== next.repo || prev.path !== next.path) await store.delMeta('syncKey');
    saveCfg(next);
    await showTab('resumen');
    await doSync(true);
  });

  $('#btn-forget-key').addEventListener('click', async () => {
    await store.delMeta('syncKey');
    setStatus('Contraseña olvidada en este dispositivo: se pedirá en la próxima sincronización.', 'warn');
  });

  $('#btn-export').addEventListener('click', async () => {
    const pass = await askPassphrase({
      isNew: true,
      title: 'Contraseña del respaldo',
      text: 'Cifra el archivo de respaldo. Puedes usar la misma contraseña de sincronización.',
    });
    if (!pass) return;
    try {
      const text = await exportEncrypted(store, pass);
      download(`finanzas-respaldo-${todayStr()}.json`, text);
      setStatus('Respaldo exportado.', 'ok');
    } catch (e) {
      setStatus(errorMessage(e), 'err');
    }
  });

  $('#btn-import').addEventListener('click', () => $('#file-import').click());
  $('#file-import').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    const pass = await askPassphrase({ isNew: false, title: 'Contraseña del respaldo', text: 'Ingresa la contraseña con la que se cifró este archivo.' });
    if (!pass) return;
    try {
      const n = await importEncrypted(store, await file.text(), pass);
      await render();
      setStatus(`Respaldo importado: ${n} registro(s) nuevos o más recientes.`, 'ok');
      scheduleSync();
    } catch (e) {
      setStatus(errorMessage(e), 'err');
    }
  });

  // Al girar el celular o cambiar el tamaño, los gráficos se redibujan al ancho nuevo.
  let resizeTimer = null;
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    if (ui.tab !== 'reportes' || window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(render, 150);
  });

  window.addEventListener('online', () => doSync(false));
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !isConfigured()) return;
    const last = (await store.getMeta('lastSync')) || 0;
    if (Date.now() - last > 2 * 60 * 1000) doSync(false);
  });
}

// ---------- Inicio ----------
async function init() {
  store = await openStore();
  deviceId = await store.getMeta('deviceId');
  if (!deviceId) {
    deviceId = crypto.randomUUID().slice(0, 8);
    await store.setMeta('deviceId', deviceId);
  }
  applyTheme();
  await seedDefaults();
  await registerDevice();
  await purgeTrash(false);
  const viejos = limpiezaBandeja(await store.getAllRecords());
  if (viejos.length) await store.putRecords(viejos.map((r) => ({ ...r, updatedAt: Date.now(), dev: deviceId })));
  bindUi();
  setMoneyHidden(!!getView().privacyStart);
  setPrivacy(!!getView().privacyStart);
  fillCfgForm();
  await render();
  await showIdleStatus();
  await atenderEnlace().catch((e) => setStatus('No se pudo abrir el aviso: ' + (e.message || e), 'err'));
  if (isConfigured()) doSync(false);
  else await showTab('ajustes');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init().catch((e) => setStatus('No se pudo iniciar: ' + (e.message || e), 'err'));
