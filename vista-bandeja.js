// Bandeja «Por revisar»: los avisos de tus bancos (compartidos, pegados o del archivo de la macro)
// esperan aquí hasta que los anotas como movimiento o los descartas. Usa los estilos del importador.
import {
  leerAviso, partirLote, idAviso, mezclado, sugerirCuenta, sugerirCategoria, patronDe, cuentaPropiaEn, emparejar, esSecreto, limpiables, FUENTES,
} from './bandeja.js';
import { markDuplicates } from './importer.js';

const nombreFuente = (id) => (FUENTES.find((f) => f.id === id) || {}).nombre || '';
export const pendientes = (d) => d.bandeja.filter((r) => !r.deleted && r.estado === 'pendiente');

// Elecciones hechas en la bandeja (cuenta, categoría, tipo) mientras está abierta en este dispositivo.
const elecciones = new Map();

// Guarda avisos nuevos. Devuelve cuántos entraron y por qué se saltó el resto.
export async function agregarAvisos(ctx, lista, origen) {
  let avisos = lista;
  const { d, saveRecords, todayStr } = ctx;
  const ya = new Set(d.bandeja.map((r) => r.id));
  const nuevosIds = new Set();
  const res = { nuevos: 0, repetidos: 0, sinMonto: 0, secretos: 0, repartidos: 0 };
  const recs = [];
  // Avisos que quedaron pegados en uno solo (macro sin salto de línea): se reemplazan por los separados.
  for (const r of d.bandeja) {
    if (r.deleted || r.estado !== 'pendiente') continue;
    const partes = mezclado(r);
    if (!partes) continue;
    recs.push({ ...r, estado: 'descartado', revisado: Date.now(), movId: '', origen: (r.origen || '') + ' repartido' });
    avisos = [...partes, ...avisos];
    res.repartidos++;
  }
  for (const a of avisos) {
    if (esSecreto([a.titulo, a.texto].join(' '))) { res.secretos++; continue; }
    if (!leerAviso(a)) { res.sinMonto++; continue; }
    const id = idAviso(a);
    if (ya.has(id)) { if (!nuevosIds.has(id)) res.repetidos++; continue; }
    ya.add(id);
    nuevosIds.add(id);
    recs.push({
      col: 'bandeja', id, fecha: a.fecha || todayStr(), hora: a.hora || '', app: (a.app || '').slice(0, 60),
      titulo: (a.titulo || '').slice(0, 200), texto: (a.texto || '').slice(0, 1000), estado: 'pendiente', recibido: Date.now(), origen, deleted: false,
    });
  }
  res.nuevos = recs.filter((r) => r.estado === 'pendiente').length;
  if (recs.length) await saveRecords(recs);
  return res;
}

export function resultadoTexto(res) {
  const partes = [];
  partes.push(res.nuevos === 1 ? '1 aviso nuevo en la bandeja' : `${res.nuevos} avisos nuevos en la bandeja`);
  if (res.repetidos) partes.push(`${res.repetidos} ya estaba${res.repetidos === 1 ? '' : 'n'}`);
  if (res.sinMonto) partes.push(`${res.sinMonto} sin monto (no son movimientos)`);
  if (res.repartidos) partes.push(res.repartidos === 1 ? 'separé 1 aviso que venía con otros pegados' : `separé ${res.repartidos} avisos que venían con otros pegados`);
  if (res.secretos) partes.push(`${res.secretos} con código o clave: no se guardó${res.secretos === 1 ? '' : 'ron'}`);
  return partes.join(' · ') + '.';
}

// Revisados hace más de 30 días: se borra su texto y queda solo la marca para no repetirlos.
export function limpiezaBandeja(registros) {
  return limpiables(registros).map((r) => ({ ...r, deleted: true, texto: '', titulo: '', app: '' }));
}

// Tarjeta del Resumen (solo si hay pendientes).
export function tarjetaResumen(root, ctx) {
  const n = pendientes(ctx.d).length;
  if (!n) return;
  root.append(h(ctx)('div', { class: 'list', style: 'margin:0 0 12px' },
    h(ctx)('button', { type: 'button', class: 'item', onclick: () => abrirBandeja(ctx) },
      h(ctx)('div', { class: 'main' },
        h(ctx)('div', { class: 'title', text: 'Por revisar' }),
        h(ctx)('div', { class: 'sub', text: n === 1 ? '1 aviso de tus bancos espera que lo anotes' : `${n} avisos de tus bancos esperan que los anotes` })),
      h(ctx)('div', { class: 'amt', text: String(n) }))));
}
const h = (ctx) => ctx.h;

// Cada pendiente con lo que se le sugiere.
function preparar(ctx) {
  const { d } = ctx;
  const items = pendientes(d).map((r) => {
    const lec = leerAviso(r) || { kind: 'gasto', amount: 0, currency: 'COP', comercio: '', fuente: '', tarjeta: '' };
    const e = elecciones.get(r.id) || {};
    const kind = e.kind || lec.kind;
    const sug = sugerirCuenta(lec, d.accounts);
    const accountId = e.accountId !== undefined ? e.accountId : sug ? sug.id : '';
    const catSug = sugerirCategoria({ ...lec, kind }, d.rules, d.cats);
    const categoryId = e.categoryId !== undefined ? e.categoryId : catSug;
    const acc = d.accById.get(accountId);
    const fecha = lec.fecha || r.fecha;
    const duplicado = acc && lec.amount ? markDuplicates([{ date: fecha, amount: lec.amount, kind }], d.realMovs, acc.id)[0].duplicate : false;
    const propia = kind === 'gasto' && acc ? cuentaPropiaEn(lec, d.accounts, acc.id) : null;
    return { r, id: r.id, lec, kind, amount: lec.amount, currency: lec.currency, accountId, acc, categoryId, catSug, manual: e.categoryId !== undefined && e.categoryId !== catSug, fecha, duplicado, propia };
  });
  // Un ingreso sin cuenta (p. ej. pegado sin decir de qué app) que coincide con un envío a una de tus
  // cuentas («Le enviaste … en su cuenta de Nequi»): es la otra mitad de la transferencia.
  for (const it of items) {
    if (it.kind !== 'ingreso' || it.accountId || (elecciones.get(it.id) || {}).accountId !== undefined) continue;
    if (!it.amount) continue;
    const g = items.find((x) => x.kind === 'gasto' && x.propia && x.amount === it.amount && x.currency === it.currency
      && x.propia.currency === it.currency && Math.abs(Date.parse(x.fecha) - Date.parse(it.fecha)) <= 864e5);
    if (!g) continue;
    it.accountId = g.propia.id;
    it.acc = g.propia;
    it.duplicado = markDuplicates([{ date: it.fecha, amount: it.amount, kind: 'ingreso' }], d.realMovs, it.acc.id)[0].duplicate;
  }
  items.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.r.recibido || 0) - (a.r.recibido || 0)));
  const pares = emparejar(items);
  return { items, pares };
}

const listo = (it) => it.acc && it.amount > 0 && it.acc.currency === it.currency;

function movDe(it) {
  return {
    col: 'movs', id: crypto.randomUUID(), kind: it.kind, date: it.fecha, accountId: it.acc.id, amount: it.amount,
    categoryId: it.categoryId || '', note: (it.lec.comercio || nombreFuente(it.lec.fuente) || '').slice(0, 120), createdAt: Date.now(), deleted: false, bandejaId: it.id,
  };
}
const hecho = (it, movId, estado = 'hecho') => ({ ...it.r, estado, movId: movId || '', revisado: Date.now() });

// Regla aprendida: si elegiste a mano la categoría de un comercio, se recuerda (igual que al importar).
function reglaDe(it) {
  const pattern = patronDe(it.lec.comercio);
  if (!it.manual || !it.categoryId || !pattern || pattern.length < 3) return null;
  return { col: 'reglas', id: 'r-' + pattern.replace(/\s+/g, '-').slice(0, 60), pattern, categoryId: it.categoryId, deleted: false };
}

export function abrirBandeja(ctx, mensaje = '') {
  const { d, openSheet, closeSheet, saveRecords, formatMoney, openMovForm, toInput } = ctx;
  const H = ctx.h;
  const opt = (value, label, selected) => H('option', { value, selected: !!selected }, label);
  const { items, pares } = preparar(ctx);
  const enPar = new Map();
  for (const [g, i] of pares) { enPar.set(g, i); enPar.set(i, g); }
  const porId = new Map(items.map((x) => [x.id, x]));
  const reabrir = (m) => abrirBandeja({ ...ctx, d: ctx.datos() }, m);
  const guardar = async (recs, m) => { await saveRecords(recs.filter(Boolean)); reabrir(m); };
  const usables = d.accounts.filter((a) => !a.archived);

  const anotar = (it) => {
    const mov = movDe(it);
    return guardar([mov, hecho(it, mov.id), reglaDe(it)], `Anotado: ${formatMoney(it.amount, it.currency)} en ${it.acc.name}.`);
  };
  const editar = (it) => {
    closeSheet();
    openMovForm(null, {
      kind: it.kind, accountId: it.acc ? it.acc.id : (usables[0] || {}).id, categoryId: it.categoryId || '', date: it.fecha,
      note: it.lec.comercio || '', amount: it.amount ? toInput(it.amount, it.acc ? it.acc.currency : it.currency) : '',
      ...(it.propia ? { kind: 'transferencia', toAccountId: it.propia.id, categoryId: '' } : {}),
    }, async (mov) => { await saveRecords([hecho(it, mov.id)]); });
  };
  const transferir = (g, i) => {
    const mov = {
      col: 'movs', id: crypto.randomUUID(), kind: 'transferencia', date: g.fecha, accountId: g.acc.id, toAccountId: i.acc.id, amount: g.amount,
      toAmount: i.amount, categoryId: '', note: 'Entre tus cuentas', createdAt: Date.now(), deleted: false, bandejaId: g.id,
    };
    return guardar([mov, hecho(g, mov.id), hecho(i, mov.id)], `Anotada la transferencia de ${g.acc.name} a ${i.acc.name}.`);
  };
  const descartar = (...its) => guardar(its.map((it) => hecho(it, '', 'descartado')), its.length > 1 ? 'Descartados.' : 'Descartado.');

  const fila = (it) => {
    const signo = it.kind === 'ingreso' ? '+' : '−';
    const titulo = it.lec.comercio || nombreFuente(it.lec.fuente) || 'Aviso';
    const otraMoneda = it.acc && it.acc.currency !== it.currency;
    const cambiar = (patch) => { elecciones.set(it.id, { ...(elecciones.get(it.id) || {}), ...patch }); reabrir(); };
    const kindSel = H('select', { 'aria-label': 'Tipo', onchange: (e) => cambiar({ kind: e.target.value, categoryId: undefined }) },
      opt('gasto', 'Gasto', it.kind === 'gasto'), opt('ingreso', 'Ingreso', it.kind === 'ingreso'));
    const accSel = H('select', { 'aria-label': 'Cuenta', onchange: (e) => cambiar({ accountId: e.target.value }) },
      opt('', 'Elige la cuenta', !it.accountId), usables.map((a) => opt(a.id, `${a.name} (${a.currency})`, a.id === it.accountId)));
    const catSel = H('select', { 'aria-label': 'Categoría', onchange: (e) => cambiar({ categoryId: e.target.value }) },
      opt('', 'Sin categoría', !it.categoryId), d.cats.filter((c) => c.kind === it.kind && !c.archived).map((c) => opt(c.id, c.name, c.id === it.categoryId)));
    return H('div', { class: 'imp-row' + (it.duplicado ? ' dup' : '') },
      H('div', { class: 'imp-main' },
        H('div', { class: 'row between' },
          H('span', { class: 'title', text: titulo }),
          H('span', { class: 'amt ' + (it.kind === 'gasto' ? 'neg' : 'pos'), text: it.amount ? signo + formatMoney(it.amount, it.currency) : 'Sin monto' })),
        H('div', { class: 'sub' }, ctx.shortDate(it.fecha), it.r.hora || null,
          it.lec.fuente && H('span', { class: 'tag', text: nombreFuente(it.lec.fuente) }),
          it.duplicado && H('span', { class: 'tag', text: 'Parece ya registrado' }),
          it.propia && H('span', { class: 'tag', text: `¿Pasaste plata a ${it.propia.name}?` })),
        H('p', { class: 'hint', style: 'margin:0;overflow-wrap:anywhere', text: [it.r.titulo, it.r.texto].filter(Boolean).join(' · ').slice(0, 220) }),
        H('div', { class: 'imp-sel' }, H('span', { class: 'hint', text: 'Tipo' }), kindSel, H('span', { class: 'hint', text: 'Cuenta' }), accSel,
          H('span', { class: 'hint', text: 'Categoría' }), catSel),
        !it.amount && H('p', { class: 'warn-text', style: 'margin:0', text: 'No pude leer el monto en este aviso: usa Editar y escríbelo.' }),
        otraMoneda && H('p', { class: 'warn-text', style: 'margin:0', text: `El aviso está en ${it.currency} y la cuenta en ${it.acc.currency}: usa Editar.` }),
        H('div', { class: 'row wrap', style: 'gap:6px' },
          H('button', { class: 'btn primary', type: 'button', text: it.propia ? 'Anotar como gasto' : 'Anotar', disabled: !listo(it), onclick: () => anotar(it) }),
          H('button', { class: 'btn', type: 'button', text: it.propia ? 'Anotar como transferencia' : 'Editar', onclick: () => editar(it) }),
          H('button', { class: 'link-btn', type: 'button', text: 'Descartar', onclick: () => descartar(it) }))));
  };

  const filaPar = (g, i) => H('div', { class: 'imp-row' },
    H('div', { class: 'imp-main' },
      H('div', { class: 'row between' },
        H('span', { class: 'title', text: `De ${g.acc.name} a ${i.acc.name}` }),
        H('span', { class: 'amt', text: formatMoney(g.amount, g.currency) })),
      H('div', { class: 'sub' }, ctx.shortDate(g.fecha), H('span', { class: 'tag', text: 'Dos avisos iguales: parece una transferencia entre tus cuentas' })),
      H('div', { class: 'row wrap', style: 'gap:6px' },
        H('button', { class: 'btn primary', type: 'button', text: 'Anotar transferencia', disabled: g.acc.currency !== i.acc.currency, onclick: () => transferir(g, i) }),
        H('button', { class: 'btn', type: 'button', text: 'Son dos movimientos', onclick: () => { emparejadosNo.add(g.id); reabrir(); } }),
        H('button', { class: 'link-btn', type: 'button', text: 'Descartar los dos', onclick: () => descartar(g, i) }))));

  const vistos = new Set();
  const filas = [];
  for (const it of items) {
    if (vistos.has(it.id)) continue;
    const otro = !emparejadosNo.has(it.id) && enPar.has(it.id) ? porId.get(enPar.get(it.id)) : null;
    if (otro && !emparejadosNo.has(otro.id)) {
      const [g, i] = it.kind === 'gasto' ? [it, otro] : [otro, it];
      vistos.add(g.id); vistos.add(i.id);
      filas.push(filaPar(g, i));
    } else {
      vistos.add(it.id);
      filas.push(fila(it));
    }
  }

  const listos = items.filter((it) => listo(it) && !it.duplicado && !it.propia && !enPar.has(it.id));
  const archivo = H('input', { type: 'file', accept: '.txt,.log,.csv,text/plain', hidden: true, onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const res = await agregarAvisos(ctx, partirLote(await f.text()), 'archivo');
    reabrir(resultadoTexto(res));
  } });

  openSheet(H('div', { class: 'form' },
    H('h3', { text: items.length ? `Por revisar (${items.length})` : 'Por revisar' }),
    mensaje && H('p', { class: 'hint', style: 'margin:0', role: 'status', text: mensaje }),
    !items.length && H('p', { class: 'hint', text: 'No hay avisos pendientes. Comparte a Finanzas el aviso o comprobante de tu banco, pégalo aquí o carga el archivo de la macro del celular. Los códigos y claves nunca se guardan.' }),
    listos.length > 1 && H('button', { class: 'btn primary', type: 'button', text: `Anotar los ${listos.length} listos`, onclick: () => {
      const recs = [];
      for (const it of listos) { const mov = movDe(it); recs.push(mov, hecho(it, mov.id), reglaDe(it)); }
      return guardar(recs, `Anotados ${listos.length} movimientos.`);
    } }),
    listos.length > 1 && H('p', { class: 'hint', style: 'margin:0', text: 'Listos son los que ya tienen cuenta, no parecen repetidos ni son transferencias entre tus cuentas.' }),
    H('div', { class: 'imp-list' }, filas),
    H('div', { class: 'section-title', text: 'Agregar avisos' }),
    H('div', { class: 'row wrap', style: 'gap:6px' },
      H('button', { class: 'btn', type: 'button', text: 'Pegar avisos', onclick: () => abrirPegar(ctx) }),
      H('button', { class: 'btn', type: 'button', text: 'Cargar archivo de la macro', onclick: () => archivo.click() }), archivo),
    H('div', { class: 'row' }, H('span', { style: 'flex:1' }), H('button', { class: 'btn', type: 'button', text: 'Cerrar', onclick: closeSheet }))));
}
const emparejadosNo = new Set();

function abrirPegar(ctx) {
  const H = ctx.h;
  const area = H('textarea', { rows: 8, placeholder: 'Pega aquí uno o varios avisos. Ejemplo: Compraste $25.900 en TIENDA con tu tarjeta.', style: 'width:100%' });
  ctx.openSheet(H('div', { class: 'form' },
    H('h3', { text: 'Pegar avisos' }),
    H('p', { class: 'hint', style: 'margin:0', text: 'Un aviso, o las líneas del archivo de la macro (una por aviso). Los que no traen monto y los que traen un código o clave no se guardan.' }),
    area,
    H('div', { class: 'row', style: 'gap:6px' },
      H('button', { class: 'btn', type: 'button', text: '‹ Volver', onclick: () => abrirBandeja({ ...ctx, d: ctx.datos() }) }),
      H('span', { style: 'flex:1' }),
      H('button', { class: 'btn primary', type: 'button', text: 'Agregar', onclick: async () => {
        const res = await agregarAvisos({ ...ctx, d: ctx.datos() }, partirLote(area.value), 'pegado');
        abrirBandeja({ ...ctx, d: ctx.datos() }, resultadoTexto(res));
      } }))));
  queueMicrotask(() => area.focus());
}
