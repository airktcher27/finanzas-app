// Profesión: ruta del egresado (grado → tarjeta → RUT → aportes) y calculadora de honorarios.
// Lógica pura, sin DOM, para poder probarla con node (test-profesion.mjs).
// Es una guía, no asesoría contable ni legal. Los valores se consultaron el 12 dic 2026.

export const CONSULTA = '2026-12-12';

// ---------- Valores oficiales (editables en la app) ----------
export const OFICIAL = {
  anio: 2026,
  smmlv: 1750905, // Decreto 1469 de 2025 (y 0159 de 2026, transitorio, mismo valor)
  uvt: 52374, // Resolución DIAN 000238 de 2025
  ibcPct: 40, // % del ingreso neto mensual (UGPP, ABC Omiso 2026)
  saludPct: 12.5,
  pensionPct: 16,
  arlClase1Pct: 0.522,
  presuncionPct: 63.24, // Res. UGPP 532 de 2024, sección Q (salud humana); voluntaria
  topeIbcSmmlv: 25,
  tarjetaPlena: 613000, // Colpsic 2026
  tarjetaConvenio: 551700,
};

export const FUENTES = {
  colpsic: { nombre: 'Colpsic · Expedición de tarjeta profesional', url: 'https://www.colpsic.org.co/tarjeta-profesional/expedicion-de-tarjeta-profesional/' },
  rethus: { nombre: 'MinSalud · Entidades que inscriben en el ReTHUS', url: 'https://www2.minsalud.gov.co/sites/rid/Lists/BibliotecaDigital/RIDE/VS/TH/directorio-entidades-inscripcion-rethus.pdf' },
  reps: { nombre: 'Secretaría Distrital de Salud · Requisitos de inscripción (Res. 3100)', url: 'https://www.saludcapital.gov.co/DDS/Documentos_I/Requisitos_Inscripcion_3100.pdf' },
  res3100: { nombre: 'MinSalud · Resolución 3100 de 2019 (habilitación)', url: 'https://www.minsalud.gov.co/sites/rid/Lists/BibliotecaDigital/RIDE/DE/DIJ/Resolucion-3100-de-2019.pdf' },
  rut: { nombre: 'DIAN · Registro Único Tributario', url: 'https://www.dian.gov.co/impuestos/RUT/' },
  ugpp: { nombre: 'UGPP · ABC de independientes (2026)', url: 'https://www.ugpp.gov.co/wp-content/uploads/2026/01/ABC-Omiso-2026.pdf' },
  presuncion: { nombre: 'Resolución UGPP 532 de 2024 (presunción de costos)', url: 'https://normativa.colpensiones.gov.co/colpens/compilacion/docs/resolucion_ugpp_0532_2024.htm' },
  mesVencido: { nombre: 'Decreto 1273 de 2018 (pago mes vencido)', url: 'https://cancilleria.gov.co/normograma/compilacion/docs/decreto_1273_2018.htm' },
  smmlv: { nombre: 'Decreto 0159 de 2026 (salario mínimo 2026)', url: 'https://normograma.supersalud.gov.co/compilacion/docs/decreto_0159_2026.htm' },
  uvt: { nombre: 'Resolución DIAN 000238 de 2025 (UVT 2026)', url: 'https://normograma.dian.gov.co/dian/compilacion/docs/resolucion_dian_0238_2025.htm' },
  sso: { nombre: 'Resolución 774 de 2022 (Servicio Social Obligatorio)', url: 'https://jurinfo.jep.gov.co/Normograma/Compilacion/docs/resolucion_minsaludps_0774_2022.htm' },
};

const pesos = (n) => '$' + Math.round(n).toLocaleString('es-CO');

// ---------- Ruta del egresado ----------
// dias: días después del grado en que conviene hacerlo (fecha sugerida, la puedes cambiar).
// cuando: 'siempre' | 'clinica' (si vas a atender pacientes) | 'consultorio' (consulta propia).
export const PASOS = [
  {
    id: 'grado', dias: 0, cuando: 'siempre', titulo: 'Grado y documentos en PDF',
    texto: 'Guarda en PDF el diploma y el acta de grado, y una foto fondo blanco (300 × 400 px). Colpsic los pide así, y no deja empezar el trámite antes de la fecha de grado.',
    fuentes: ['colpsic'],
  },
  {
    id: 'tarjeta', dias: 3, cuando: 'siempre', titulo: 'Tarjeta profesional en Colpsic',
    texto: `Se pide en línea en la plataforma SARA de Colpsic: datos tal como salen en tus documentos, foto, cédula por ambos lados, acta y diploma, y el pago. En 2026 vale ${pesos(OFICIAL.tarjetaPlena)} (${pesos(OFICIAL.tarjetaConvenio)} con convenio de tu universidad si eres recién egresado; pregunta en la UNAL si lo tiene). Tarda unos 30 días hábiles y llega virtual al correo. Sin ella no puedes ejercer como psicólogo (Ley 1090 de 2006).`,
    fuentes: ['colpsic'],
  },
  {
    id: 'tarjeta-llega', dias: 45, cuando: 'siempre', titulo: 'Revisa que llegó la tarjeta',
    texto: 'Unos 30 días hábiles después del pago. Si a los 2 días hábiles del pago no aparece en el sistema, Colpsic pide escribir a tarjetas@colpsic.org.co con el comprobante y la cédula.',
    fuentes: ['colpsic'],
  },
  {
    id: 'rut', dias: 14, cuando: 'siempre', titulo: 'RUT en la DIAN',
    texto: 'Inscríbete como persona natural en el portal de la DIAN (o con cita). Te pide un código de actividad: para consulta psicológica se suele usar el 8692 (actividades de apoyo terapéutico); confírmalo en el buscador al hacerlo. Al terminar, habilita tu cuenta y la firma electrónica. Pregunta ahí mismo si debes facturar electrónicamente: depende de tus responsabilidades en el RUT.',
    fuentes: ['rut'],
  },
  {
    id: 'aportes', dias: 30, cuando: 'siempre', titulo: 'Afiliación como independiente (salud y pensión)',
    texto: `Si tu ingreso neto mensual como independiente llega a 1 salario mínimo (${pesos(OFICIAL.smmlv)} en 2026), debes cotizar: salud ${OFICIAL.saludPct} % y pensión ${OFICIAL.pensionPct} % sobre el ${OFICIAL.ibcPct} % de ese ingreso neto, nunca sobre menos de 1 salario mínimo. Se paga en la PILA (planilla I), mes vencido. ARL: obligatoria si tienes un contrato de prestación de servicios de más de 1 mes; si trabajas por tu cuenta es voluntaria. La calculadora de abajo hace la cuenta.`,
    fuentes: ['ugpp', 'mesVencido'],
  },
  {
    id: 'rethus', dias: 50, cuando: 'clinica', titulo: 'Registro en la Secretaría de Salud (ReTHUS)',
    texto: 'Si vas a trabajar en el área clínica o de la salud. Según el directorio del Ministerio de Salud, a los psicólogos los inscribe en el ReTHUS la Secretaría de Salud del departamento o, en Bogotá, la Secretaría Distrital de Salud. Hazlo con la tarjeta ya en la mano y pregunta en tu Secretaría qué piden hoy.',
    fuentes: ['rethus'],
  },
  {
    id: 'reps', dias: 60, cuando: 'consultorio', titulo: 'Inscripción como profesional independiente (REPS)',
    texto: 'Solo si vas a atender pacientes por tu cuenta (consultorio propio o alquilado), no si trabajas como empleado de una IPS. Se hace ante la Secretaría de Salud antes de abrir. En Bogotá piden: formulario de inscripción, autoevaluación de los estándares de habilitación, cédula, título, tarjeta profesional o ReTHUS, y el certificado de las instalaciones eléctricas del consultorio.',
    fuentes: ['reps', 'res3100'],
  },
  {
    id: 'primera-pila', dias: 75, cuando: 'siempre', titulo: 'Primer pago de la PILA',
    texto: 'Se paga mes vencido: lo que cobraste en un mes se cotiza al mes siguiente. La fecha exacta depende de los dos últimos dígitos de tu cédula; tu operador de PILA te la muestra. En Finanzas, registra lo cobrado con la categoría Honorarios y la pestaña Profesión te dice cuánto te toca.',
    fuentes: ['mesVencido', 'ugpp'],
  },
  {
    id: 'renta', dias: null, cuando: 'siempre', titulo: 'Declaración de renta (cada año)',
    texto: `Al año siguiente revisa si debes declarar: uno de los topes es tener ingresos brutos de 1.400 UVT o más en el año (con la UVT de 2026, ${pesos(1400 * OFICIAL.uvt)}). Hay otros topes (patrimonio, consumos con tarjeta, consignaciones). Guarda las planillas de PILA: sirven como soporte.`,
    fuentes: ['uvt'],
  },
];

// Servicio Social Obligatorio: hoy la norma lo pide a medicina, enfermería, bacteriología y odontología.
export const NOTA_SSO = 'El Servicio Social Obligatorio (Res. 774 de 2022) hoy aplica a medicina, enfermería, bacteriología y odontología, salvo que el Ministerio convoque otras profesiones. Psicología no está en la lista.';

export function sumarDias(fecha, n) {
  const [y, m, d] = fecha.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

// estado: { [id]: { hecho, fechaHecho, fecha, nota } } ; perfil: { grado, clinica, consultorio }
export function rutaConFechas(perfil = {}, estado = {}, hoy = new Date().toISOString().slice(0, 10)) {
  const aplica = (p) => p.cuando === 'siempre' || (p.cuando === 'clinica' && (perfil.clinica || perfil.consultorio)) || (p.cuando === 'consultorio' && perfil.consultorio);
  const filas = PASOS.filter(aplica).map((p) => {
    const e = estado[p.id] || {};
    const sugerida = perfil.grado && p.dias !== null ? sumarDias(perfil.grado, p.dias) : null;
    const fecha = e.fecha || sugerida;
    const hecho = !!e.hecho;
    const atrasado = !hecho && fecha && fecha < hoy;
    return { ...p, fecha, sugerida, hecho, fechaHecho: e.fechaHecho || null, nota: e.nota || '', atrasado };
  });
  filas.sort((a, b) => {
    if (a.fecha && b.fecha) return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0;
    if (a.fecha) return -1;
    if (b.fecha) return 1;
    return 0;
  });
  const pendientes = filas.filter((f) => !f.hecho);
  return { filas, hechos: filas.length - pendientes.length, total: filas.length, siguiente: pendientes[0] || null };
}

// ---------- Aportes de un independiente ----------
// Fondo de Solidaridad Pensional (Ley 797 de 2003, art. 8): 1 % desde 4 SMMLV de IBC;
// desde 16 SMMLV se suma 0,2 % por cada salario adicional, hasta 1 % más (2 % en total desde 20).
export function fspPct(ibc, smmlv) {
  const veces = ibc / smmlv;
  if (veces < 4) return 0;
  if (veces < 16) return 1;
  if (veces >= 20) return 2;
  return 1 + 0.2 * (Math.floor(veces) - 15);
}

// p: { smmlv, ibcPct, saludPct, pensionPct, arl (bool), arlPct, costosModo: 'reales'|'presuncion'|'ninguno',
//      presuncionPct, topeIbcSmmlv, cotizarSiempre (bool), fsp (bool) }
export function aportes(bruto, gastos, p) {
  const o = { ...OFICIAL, fsp: true, arl: false, arlPct: OFICIAL.arlClase1Pct, costosModo: 'reales', cotizarSiempre: false, ...p };
  const costos = o.costosModo === 'reales' ? Math.min(gastos, bruto) : o.costosModo === 'presuncion' ? bruto * (o.presuncionPct / 100) : 0;
  const neto = Math.max(0, bruto - costos);
  const obligado = neto >= o.smmlv;
  if (!obligado && !o.cotizarSiempre) {
    return { costos, neto, obligado, ibc: 0, salud: 0, pension: 0, fsp: 0, arl: 0, total: 0, fspPct: 0 };
  }
  const ibc = Math.min(Math.max(neto * (o.ibcPct / 100), o.smmlv), o.smmlv * o.topeIbcSmmlv);
  const fp = o.fsp ? fspPct(ibc, o.smmlv) : 0;
  const salud = ibc * (o.saludPct / 100);
  const pension = ibc * (o.pensionPct / 100);
  const fsp = ibc * (fp / 100);
  const arl = o.arl ? ibc * (o.arlPct / 100) : 0;
  return { costos, neto, obligado, ibc, salud, pension, fsp, arl, total: salud + pension + fsp + arl, fspPct: fp };
}

// ---------- Calculadora de honorarios ----------
// c: { netoDeseado, sesionesSemana, semanasAnio, inasistenciaPct, gastos, reservaPct, redondeo, ...parámetros de aportes }
export const CALC_INICIAL = {
  netoDeseado: 4000000,
  sesionesSemana: 20,
  semanasAnio: 46,
  inasistenciaPct: 10,
  gastos: 800000,
  reservaPct: 10,
  redondeo: 5000,
  costosModo: 'reales',
  arl: false,
  cotizarSiempre: false,
};

export function sesionesMes(c) {
  return Math.max(0, (c.sesionesSemana * c.semanasAnio) / 12 * (1 - (c.inasistenciaPct || 0) / 100));
}

// Lo que te queda en el mes con un ingreso bruto dado.
export function desglose(bruto, c) {
  const a = aportes(bruto, c.gastos || 0, c);
  const antesReserva = bruto - (c.gastos || 0) - a.total;
  const reserva = Math.max(0, antesReserva) * ((c.reservaPct || 0) / 100);
  return { bruto, gastos: c.gastos || 0, ...a, aportesTotal: a.total, reserva, libre: antesReserva - reserva };
}

// Ingreso bruto mensual necesario para que te quede netoDeseado (búsqueda binaria: libre crece con el bruto).
export function brutoNecesario(c) {
  let lo = 0;
  let hi = 1e10;
  if (desglose(hi, c).libre < c.netoDeseado) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (desglose(mid, c).libre >= c.netoDeseado) hi = mid; else lo = mid;
  }
  return hi;
}

export function redondearArriba(v, paso) {
  if (!paso) return Math.ceil(v);
  return Math.ceil(v / paso) * paso;
}

export function calcular(c0) {
  const c = { ...CALC_INICIAL, ...c0 };
  const sm = sesionesMes(c);
  const bruto = brutoNecesario(c);
  if (!bruto || !sm) return { ok: false, sesionesMes: sm };
  const tarifa = redondearArriba(bruto / sm, c.redondeo);
  const real = desglose(tarifa * sm, c); // con la tarifa ya redondeada
  return { ok: true, sesionesMes: sm, brutoExacto: bruto, tarifa, d: real, porHora: tarifa };
}

// Con una tarifa fija, cuánto te queda.
export function conTarifa(tarifa, c0) {
  const c = { ...CALC_INICIAL, ...c0 };
  const sm = sesionesMes(c);
  return { sesionesMes: sm, d: desglose(tarifa * sm, c) };
}

// Tabla para comparar: tarifa necesaria según cuántas sesiones a la semana.
export function tablaSesiones(c0, opciones = [10, 15, 20, 25, 30]) {
  return opciones.map((n) => {
    const r = calcular({ ...c0, sesionesSemana: n });
    return { sesionesSemana: n, tarifa: r.ok ? r.tarifa : null };
  });
}

// ---------- Lo cobrado en Finanzas ----------
// movs: movimientos de Finanzas; cat: id de la categoría de honorarios; mes: 'AAAA-MM'.
export function cobradoEnMes(movs, cat, mes) {
  return movs
    .filter((m) => !m.deleted && !m.virtual && m.kind === 'ingreso' && m.categoryId === cat && (m.date || '').startsWith(mes))
    .reduce((t, m) => t + (m.amount || 0), 0);
}
