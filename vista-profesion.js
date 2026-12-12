// Pestaña «Profesión»: ruta del egresado y calculadora de honorarios, conectada con tus movimientos.
// Los datos se guardan como registros de la colección 'profesion' y se sincronizan como todo lo demás.
import {
  rutaConFechas, calcular, conTarifa, tablaSesiones, cobradoEnMes, aportes,
  FUENTES, CONSULTA, OFICIAL, CALC_INICIAL, NOTA_SSO,
} from './profesion.js';

export const CAT_HONORARIOS = 'cat-i-honorarios';
export const CAT_PILA = 'cat-g-pila';
const COL = 'profesion';

const fechaCorta = (f) => {
  if (!f) return '';
  const [y, m, d] = f.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
};
const num = (v, def = 0) => {
  const n = Number(String(v ?? '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : def;
};
const pct = (v) => String(v).replace('.', ',') + ' %';

// Lee de los registros: perfil, estado de cada paso y parámetros de la calculadora.
export function leerProfesion(all) {
  const recs = all.filter((r) => r.col === COL && !r.deleted);
  const perfil = recs.find((r) => r.id === 'perfil') || null;
  const calc = recs.find((r) => r.id === 'calc') || null;
  const estado = {};
  for (const r of recs) if (r.id.startsWith('paso-')) estado[r.id.slice(5)] = r;
  return { perfil, calc, estado };
}

function parametros(p) {
  const base = { ...OFICIAL, arlPct: OFICIAL.arlClase1Pct, ...CALC_INICIAL };
  if (!p.calc) return base;
  const { col, id, updatedAt, dev, deleted, ...guardado } = p.calc;
  return { ...base, ...guardado };
}

// Resumen corto para el Resumen o para Inicio.
export function siguientePaso(all, hoy) {
  const p = leerProfesion(all);
  const r = rutaConFechas(p.perfil || {}, p.estado, hoy);
  return { ...r, hayGrado: !!(p.perfil && p.perfil.grado) };
}

export function renderProfesion(root, ctx) {
  const { h, d, all, saveRecord, openMovForm, openSheet, closeSheet, formatMoney, todayStr, monthOf, shiftMonth, monthLabel, collapsible } = ctx;
  const p = leerProfesion(all);
  const perfil = { grado: '', clinica: false, consultorio: false, ...(p.perfil || {}) };
  const c = parametros(p);
  const hoy = todayStr();
  const money = (n) => formatMoney(Math.round(n || 0), 'COP');
  root.replaceChildren();

  const guardarPerfil = (patch) => saveRecord({ col: COL, id: 'perfil', grado: perfil.grado, clinica: perfil.clinica, consultorio: perfil.consultorio, ...patch, deleted: false });

  // ---------- Ruta del egresado ----------
  const ruta = rutaConFechas(perfil, p.estado, hoy);
  const sig = ruta.siguiente;
  root.append(h('div', { class: 'destacada' },
    h('div', { class: 'destacada-texto' },
      h('span', { class: 'etiqueta-destacada', text: 'Ruta del egresado' }),
      h('span', { class: 'destacada-cifra', text: `${ruta.hechos} de ${ruta.total}` }),
      h('span', { class: 'destacada-detalle', text: sig
        ? `Sigue: ${sig.titulo}${sig.fecha ? ` · ${fechaCorta(sig.fecha)}` : ''}${sig.atrasado ? ' (ya pasó la fecha)' : ''}`
        : 'Todos los pasos hechos.' }))));

  root.append(h('div', { class: 'card', style: 'margin-bottom:12px' },
    h('div', { class: 'form' },
      h('label', {}, 'Fecha de grado (o la que esperas)',
        h('input', { type: 'date', value: perfil.grado || '', onchange: (ev) => guardarPerfil({ grado: ev.target.value }) })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!perfil.clinica, onchange: (ev) => guardarPerfil({ clinica: ev.target.checked }) }),
        'Voy a trabajar en clínica o salud'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!perfil.consultorio, onchange: (ev) => guardarPerfil({ consultorio: ev.target.checked }) }),
        'Tendré consulta propia (consultorio)'),
      !perfil.grado && h('p', { class: 'hint', style: 'margin:0', text: 'Con la fecha de grado, cada paso recibe una fecha sugerida que puedes cambiar.' }))));

  root.append(h('div', { class: 'list' }, ruta.filas.map((f) => {
    const sub = f.hecho
      ? `Hecho${f.fechaHecho ? ` el ${fechaCorta(f.fechaHecho)}` : ''}`
      : f.fecha ? `${f.atrasado ? 'Pasó la fecha: ' : ''}${fechaCorta(f.fecha)}${f.fecha !== f.sugerida && f.sugerida ? ' (la cambiaste)' : ''}` : f.dias === null ? 'Cada año' : 'Sin fecha';
    return h('button', { type: 'button', class: 'item' + (f.hecho ? ' done' : ''), onclick: () => abrirPaso(f) },
      h('div', { class: 'main' },
        h('div', { class: 'title', text: f.titulo }),
        h('div', { class: 'sub' + (f.atrasado ? ' warn-text' : ''), text: sub }),
        f.nota && h('div', { class: 'sub', text: f.nota })),
      h('div', { class: 'amt', text: f.hecho ? '✓' : '○' }));
  })));
  root.append(h('p', { class: 'hint', style: 'margin-top:10px', text: NOTA_SSO }));

  function abrirPaso(f) {
    const prev = p.estado[f.id] || {};
    const guardar = (patch) => saveRecord({ col: COL, id: 'paso-' + f.id, hecho: !!prev.hecho, fechaHecho: prev.fechaHecho || null, fecha: prev.fecha || null, nota: prev.nota || '', ...patch, deleted: false });
    const form = h('form', { class: 'form', onsubmit: async (ev) => {
      ev.preventDefault();
      const el = ev.target.elements;
      const hecho = el.hecho.checked;
      closeSheet();
      await guardar({
        hecho,
        fechaHecho: hecho ? (prev.fechaHecho || hoy) : null,
        fecha: el.fecha.value && el.fecha.value !== f.sugerida ? el.fecha.value : null,
        nota: el.nota.value.trim(),
      });
    } },
    h('h3', { text: f.titulo }),
    h('p', { style: 'margin:0;line-height:1.5', text: f.texto }),
    h('div', {}, h('div', { class: 'section-title', style: 'margin-top:4px', text: `Fuentes (consultadas el ${fechaCorta(CONSULTA)})` }),
      f.fuentes.map((k) => h('div', {}, h('a', { href: FUENTES[k].url, target: '_blank', rel: 'noopener', text: FUENTES[k].nombre })))),
    f.dias !== null && h('label', {}, `Fecha${f.sugerida ? ` (sugerida: ${fechaCorta(f.sugerida)})` : ''}`,
      h('input', { type: 'date', name: 'fecha', value: f.fecha || '' })),
    f.dias === null && h('input', { type: 'hidden', name: 'fecha', value: '' }),
    h('label', {}, 'Nota (opcional)', h('input', { type: 'text', name: 'nota', autocomplete: 'off', value: f.nota })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'hecho', checked: f.hecho }), 'Hecho'),
    h('div', { class: 'row end wrap' },
      h('button', { class: 'btn', type: 'button', text: 'Cancelar', onclick: closeSheet }),
      h('button', { class: 'btn primary', type: 'submit', text: 'Guardar' })));
    openSheet(form);
  }

  // ---------- Calculadora de honorarios ----------
  root.append(h('div', { class: 'section-title', text: 'Calculadora de honorarios' }));
  const card = h('div', { class: 'chart-card' });
  root.append(card);
  const salida = h('div');
  let actual = { ...c };

  const CLAVES = ['netoDeseado', 'sesionesSemana', 'semanasAnio', 'inasistenciaPct', 'gastos', 'reservaPct', 'redondeo', 'costosModo', 'arl', 'cotizarSiempre',
    'smmlv', 'ibcPct', 'saludPct', 'pensionPct', 'arlPct', 'presuncionPct', 'tarifaPrueba'];
  const guardarCalc = () => {
    const limpio = {};
    for (const k of CLAVES) if (actual[k] !== undefined) limpio[k] = actual[k];
    saveRecord({ col: COL, id: 'calc', ...limpio, deleted: false });
  };
  const campo = (etiqueta, clave, { money: esDinero = false, ayuda } = {}) =>
    h('label', {}, etiqueta,
      h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: esDinero ? 'money' : null,
        value: esDinero ? Math.round(actual[clave] || 0).toLocaleString('es-CO') : String(actual[clave] ?? '').replace('.', ','),
        oninput: (ev) => { actual[clave] = num(ev.target.value, 0); pintar(); },
        onchange: guardarCalc }),
      ayuda && h('span', { class: 'hint', style: 'margin:0', text: ayuda }));

  card.append(h('h3', { text: '¿Cuánto cobrar por sesión?' }),
    h('p', { class: 'hint', text: 'Pon lo que quieres que te quede libre al mes. La cuenta suma tus gastos, la salud y la pensión de independiente y un colchón.' }),
    h('div', { class: 'form' },
      campo('Quiero que me queden al mes (COP)', 'netoDeseado', { money: true }),
      campo('Sesiones por semana', 'sesionesSemana'),
      campo('Semanas que trabajas al año', 'semanasAnio', { ayuda: 'Ej.: 46 = 52 menos vacaciones, festivos y enfermedad.' }),
      campo('Sesiones que se cancelan o no se pagan (%)', 'inasistenciaPct'),
      campo('Gastos del consultorio al mes (COP)', 'gastos', { money: true, ayuda: 'Arriendo o alquiler por horas, plataforma de videollamada, transporte, supervisión, software.' }),
      campo('Colchón para renta e imprevistos (%)', 'reservaPct'),
      h('label', {}, 'Costos que restas para la seguridad social',
        h('select', { onchange: (ev) => { actual.costosModo = ev.target.value; pintar(); guardarCalc(); } },
          h('option', { value: 'reales', selected: actual.costosModo === 'reales' }, 'Mis gastos reales (con soportes)'),
          h('option', { value: 'presuncion', selected: actual.costosModo === 'presuncion' }, `Presunción de la UGPP (${pct(actual.presuncionPct)})`),
          h('option', { value: 'ninguno', selected: actual.costosModo === 'ninguno' }, 'Ninguno'))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!actual.arl, onchange: (ev) => { actual.arl = ev.target.checked; pintar(); guardarCalc(); } }),
        `Pagar ARL clase I (${pct(actual.arlPct ?? OFICIAL.arlClase1Pct)})`)),
    salida);

  // Valores oficiales (editables).
  const av = h('details', {}, h('summary', { text: `Valores ${OFICIAL.anio} y porcentajes` }));
  const campoAv = (etq, clave) => h('label', {}, etq, h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off',
    value: String(actual[clave] ?? '').replace('.', ','), oninput: (ev) => { actual[clave] = num(ev.target.value, 0); pintar(); }, onchange: guardarCalc }));
  av.append(h('div', { class: 'form', style: 'margin-top:8px' },
    campoAv('Salario mínimo (SMMLV)', 'smmlv'),
    campoAv('Base de cotización (% del ingreso neto)', 'ibcPct'),
    campoAv('Salud (%)', 'saludPct'),
    campoAv('Pensión (%)', 'pensionPct'),
    campoAv('ARL clase I (%)', 'arlPct'),
    campoAv('Presunción de costos UGPP (%)', 'presuncionPct'),
    campoAv('Redondear la tarifa a (COP)', 'redondeo'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!actual.cotizarSiempre, onchange: (ev) => { actual.cotizarSiempre = ev.target.checked; pintar(); guardarCalc(); } }),
      'Cotizar aunque gane menos de 1 salario mínimo'),
    h('p', { class: 'hint', style: 'margin:0', text: `Consultados el ${fechaCorta(CONSULTA)}. Fondo de Solidaridad Pensional: 1 % desde 4 salarios mínimos de base y hasta 2 % desde 16 (Ley 797 de 2003). La reforma pensional (Ley 2381 de 2024) cambiaría estos porcentajes desde abril de 2027: revísalos entonces. La presunción de la UGPP es voluntaria y el ${pct(OFICIAL.presuncionPct)} es el de la sección de salud humana; confírmalo para tu actividad.` }),
    h('div', {}, ['smmlv', 'uvt', 'ugpp', 'presuncion', 'mesVencido'].map((k) => h('div', {}, h('a', { href: FUENTES[k].url, target: '_blank', rel: 'noopener', text: FUENTES[k].nombre })))),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn', type: 'button', text: 'Volver a los valores oficiales', onclick: () => {
      for (const k of ['smmlv', 'ibcPct', 'saludPct', 'pensionPct', 'presuncionPct']) actual[k] = OFICIAL[k];
      actual.arlPct = OFICIAL.arlClase1Pct;
      guardarCalc();
    } }))));
  card.append(av);

  function pintar() {
    const r = calcular(actual);
    salida.replaceChildren();
    if (!r.ok) {
      salida.append(h('p', { class: 'warn-text', style: 'margin-top:12px', text: 'Revisa las sesiones por semana y las semanas al año: con esos datos no hay sesiones que cobrar.' }));
      return;
    }
    const x = r.d;
    salida.append(
      h('div', { class: 'destacada', style: 'margin:16px 0 12px;min-height:0' },
        h('div', { class: 'destacada-texto' },
          h('span', { class: 'etiqueta-destacada', text: 'Cobra por sesión' }),
          h('span', { class: 'destacada-cifra', text: money(r.tarifa) }),
          h('span', { class: 'destacada-detalle', text: `${r.sesionesMes.toFixed(1).replace('.', ',')} sesiones cobradas al mes en promedio` }))),
      h('div', { class: 'tiles' },
        h('div', { class: 'tile' }, h('div', { class: 'lbl', text: 'Cobras al mes' }), h('div', { class: 'val', text: money(x.bruto) })),
        h('div', { class: 'tile' }, h('div', { class: 'lbl', text: 'Salud y pensión' }), h('div', { class: 'val', text: money(x.aportesTotal) })),
        h('div', { class: 'tile' }, h('div', { class: 'lbl', text: 'Te queda libre' }), h('div', { class: 'val', text: money(x.libre) }))),
      h('div', {},
        kv('Gastos del consultorio', money(x.gastos)),
        kv('Ingreso neto para la seguridad social', money(x.neto)),
        x.obligado || actual.cotizarSiempre
          ? kv(`Base de cotización (${pct(actual.ibcPct)}, mínimo 1 SMMLV)`, money(x.ibc))
          : kv('Seguridad social', 'No estás obligado (menos de 1 SMMLV neto)'),
        x.salud > 0 && kv(`Salud ${pct(actual.saludPct)}`, money(x.salud)),
        x.pension > 0 && kv(`Pensión ${pct(actual.pensionPct)}`, money(x.pension)),
        x.fsp > 0 && kv(`Fondo de Solidaridad ${pct(x.fspPct)}`, money(x.fsp)),
        x.arl > 0 && kv('ARL clase I', money(x.arl)),
        kv(`Colchón ${pct(actual.reservaPct)}`, money(x.reserva))),
      tablaComparar(),
      probarTarifa(),
      h('div', { class: 'row wrap', style: 'margin-top:12px' },
        h('button', { class: 'btn primary', type: 'button', text: '＋ Registrar un cobro', onclick: () => openMovForm(null, { kind: 'ingreso', categoryId: CAT_HONORARIOS, amount: String(r.tarifa), note: 'Sesión' }) })));
  }

  function kv(a, b) { return h('div', { class: 'kv' }, h('span', { text: a }), h('strong', { text: b })); }

  function tablaComparar() {
    const filas = tablaSesiones(actual);
    return h('div', { class: 'tbl-wrap' },
      h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Sesiones por semana' }), h('th', { class: 'num', text: 'Tarifa necesaria' }))),
        h('tbody', {}, filas.map((f) => h('tr', {}, h('td', { text: String(f.sesionesSemana) }), h('td', { class: 'num', text: f.tarifa ? money(f.tarifa) : '—' }))))));
  }

  function probarTarifa() {
    const out = h('div', { class: 'hint', style: 'margin:4px 0 0' });
    const inp = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej.: 80.000', value: actual.tarifaPrueba ? Math.round(actual.tarifaPrueba).toLocaleString('es-CO') : '' });
    const mostrar = () => {
      const t = num(inp.value, 0);
      actual.tarifaPrueba = t;
      if (!t) { out.textContent = ''; return; }
      const r = conTarifa(t, actual);
      out.textContent = `Cobrando ${money(t)} te quedarían ${money(r.d.libre)} libres al mes (aportes ${money(r.d.aportesTotal)}).`;
    };
    inp.addEventListener('input', mostrar);
    inp.addEventListener('change', guardarCalc);
    queueMicrotask(mostrar);
    return h('div', { style: 'margin-top:12px' }, h('label', {}, '¿Y si cobro…? (COP por sesión)', inp), out);
  }

  pintar();

  // ---------- Lo cobrado en Finanzas ----------
  const cop = new Set(d.accounts.filter((a) => a.currency === 'COP').map((a) => a.id));
  const movs = d.realMovs.filter((m) => cop.has(m.accountId));
  const mes = monthOf(hoy);
  const anterior = shiftMonth(mes, -1);
  const cobAnt = cobradoEnMes(movs, CAT_HONORARIOS, anterior);
  const cobEste = cobradoEnMes(movs, CAT_HONORARIOS, mes);
  const apAnt = aportes(cobAnt, Math.min(actual.gastos || 0, cobAnt), actual);
  const apEste = aportes(cobEste, Math.min(actual.gastos || 0, cobEste), actual);
  const box = collapsible('prof-cobrado', 'Lo cobrado y la PILA', cobAnt || cobEste ? money(cobEste) : '');
  box.body.append(h('p', { class: 'hint', text: 'Suma los ingresos en pesos con la categoría Honorarios. La PILA se paga mes vencido: lo de un mes se cotiza al siguiente.' }),
    h('div', { class: 'cards' },
      h('div', { class: 'card' },
        h('div', { class: 'cur', text: monthLabel(anterior) }),
        h('div', { class: 'big', text: money(cobAnt) }),
        h('div', { class: 'line' }, h('span', { text: 'PILA a pagar este mes' }), h('span', { text: apAnt.total ? money(apAnt.total) : 'Nada' })),
        apAnt.total > 0 && h('div', { class: 'row wrap', style: 'margin-top:10px' },
          h('button', { class: 'btn', type: 'button', text: 'Registrar pago de PILA', onclick: () => openMovForm(null, { kind: 'gasto', categoryId: CAT_PILA, amount: String(Math.round(apAnt.total)), note: `PILA de ${monthLabel(anterior).toLowerCase()}` }) }))),
      h('div', { class: 'card' },
        h('div', { class: 'cur', text: `${monthLabel(mes)} (va corriendo)` }),
        h('div', { class: 'big', text: money(cobEste) }),
        h('div', { class: 'line' }, h('span', { text: 'PILA estimada el mes que viene' }), h('span', { text: apEste.total ? money(apEste.total) : 'Nada' })))),
    h('p', { class: 'hint', text: 'La estimación usa los gastos y los porcentajes de la calculadora. El valor exacto lo calcula tu operador de PILA.' }));
  root.append(box.el);

  root.append(h('p', { class: 'hint', style: 'margin-top:18px', text: 'Esto es una guía con fuentes oficiales, no asesoría contable ni legal. Antes de decidir tarifas o tu régimen, confírmalo con un contador o con la entidad.' }));
}
