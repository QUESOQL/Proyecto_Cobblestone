/*
 * Cifras de un periodo (de `desde` a `hasta`, ambos incluidos), para Tendencias y Reporte.
 * Solo cuentan los días ya ocurridos: si `hasta` es hoy, se cuenta hasta la hora del reloj.
 */

import {
  aMinutos,
  abiertoEl,
  cuposDe,
  diaSemana,
  diasEntre,
  esEntrada,
  llego,
  lunesDe,
  ocupa,
  percentiles,
  sumarDias,
  zonasDeBloque,
  type Hechos,
  type Metodo,
  type Resultado,
} from "./hechos";

export interface Periodo {
  desde: string;
  hasta: string;
}

/** Bases de menos de esto se muestran como conteo ("3 de 12") y no como porcentaje. */
export const BASE_MINIMA = 20;

const enPeriodo = (dia: string, p: Periodo) => dia >= p.desde && dia <= p.hasta;

/** ¿El bloque ya terminó según el reloj de los hechos? */
function bloquePasado(h: Hechos, dia: string, bloque: string): boolean {
  if (dia < h.reloj.dia) return true;
  if (dia > h.reloj.dia) return false;
  const b = h.bloques.find((x) => x.id === bloque);
  return !!b && aMinutos(b.fin) <= h.reloj.minuto;
}

/** Días abiertos del periodo, solo los ya ocurridos. */
export function diasAbiertos(h: Hechos, p: Periodo): string[] {
  const out: string[] = [];
  for (let d = p.desde; d <= p.hasta && d <= h.reloj.dia; d = sumarDias(d, 1)) if (diaSemana(d) !== 0) out.push(d);
  return out;
}

/** Visitas: personas distintas y días-persona con al menos una entrada. */
export function visitas(h: Hechos, p: Periodo) {
  const dias = new Map<string, Set<string>>();
  for (const a of h.accesos) {
    if (!enPeriodo(a.dia, p) || !esEntrada(a)) continue;
    if (!dias.has(a.persona)) dias.set(a.persona, new Set());
    dias.get(a.persona)!.add(a.dia);
  }
  const diasPersona = [...dias.values()].reduce((a, s) => a + s.size, 0);
  return { personas: dias.size, diasPersona, porPersona: dias };
}

/** Primera entrada de cada persona en todos los hechos (para saber quién es nuevo). */
function primeraEntrada(h: Hechos): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of h.accesos) if (esEntrada(a) && (!out.has(a.persona) || a.dia < out.get(a.persona)!)) out.set(a.persona, a.dia);
  return out;
}

/**
 * Nueva = su primera visita registrada cae en el periodo y se registró después del inicio de
 * los hechos (así alguien que vuelve después de meses no cuenta como nuevo).
 */
export function nuevas(h: Hechos, p: Periodo): Set<string> {
  const alta = new Map(h.personas.map((x) => [x.id, x.alta]));
  const primera = primeraEntrada(h);
  return new Set([...primera].filter(([id, d]) => enPeriodo(d, p) && (alta.get(id) ?? "") >= h.desde).map(([id]) => id));
}

/** Personas distintas por semana (lunes a sábado), separadas en nuevas y recurrentes. */
export function usoSemanal(h: Hechos, p: Periodo) {
  const semanas: { lunes: string; nuevas: number; recurrentes: number }[] = [];
  for (let l = lunesDe(p.desde); l <= p.hasta; l = sumarDias(l, 7)) {
    const sem = { desde: l < p.desde ? p.desde : l, hasta: sumarDias(l, 6) > p.hasta ? p.hasta : sumarDias(l, 6) };
    const v = visitas(h, sem);
    const n = nuevas(h, sem);
    const nNuevas = [...v.porPersona.keys()].filter((id) => n.has(id)).length;
    semanas.push({ lunes: l, nuevas: nNuevas, recurrentes: v.personas - nNuevas });
  }
  return semanas;
}

/** Cuántos días vino cada persona en el periodo. */
export function frecuencia(h: Hechos, p: Periodo) {
  const tramos = [
    { label: "1 día", min: 1, max: 1 },
    { label: "2 a 3 días", min: 2, max: 3 },
    { label: "4 a 7 días", min: 4, max: 7 },
    { label: "8 días o más", min: 8, max: Infinity },
  ];
  const v = visitas(h, p);
  return tramos.map((t) => ({ label: t.label, value: [...v.porPersona.values()].filter((s) => s.size >= t.min && s.size <= t.max).length }));
}

/** Ocupación promedio por día de la semana (lunes a sábado) y bloque: reservado y real. */
export function mapaCalor(h: Hechos, p: Periodo) {
  const zonas = new Set(zonasDeBloque(h).map((z) => z.id));
  const unidades = h.unidades.filter((u) => zonas.has(u.zona));
  const ids = new Set(unidades.map((u) => u.id));
  const capacidad = unidades.reduce((a, u) => a + cuposDe(u), 0);
  const dias = diasAbiertos(h, p);
  const filas = [1, 2, 3, 4, 5, 6].map((wd) => {
    const delDia = dias.filter((d) => diaSemana(d) === wd);
    return {
      wd,
      celdas: h.bloques.map((b) => {
        const validos = delDia.filter((d) => abiertoEl(d, b.inicio) && bloquePasado(h, d, b.id));
        if (!validos.length || !capacidad) return { bloque: b.id, reservado: null, real: null, dias: 0 };
        const enDias = new Set(validos);
        let res = 0;
        let real = 0;
        for (const r of h.reservas) {
          if (r.bloque !== b.id || !ids.has(r.unidad) || !enDias.has(r.dia) || !ocupa(r)) continue;
          res++;
          if (llego(r)) real++;
        }
        return { bloque: b.id, reservado: res / (capacidad * validos.length), real: real / (capacidad * validos.length), dias: validos.length };
      }),
    };
  });
  return { filas, capacidad };
}

/** Reservas ya ocurridas del periodo (sin las canceladas). */
const ocurridas = (h: Hechos, p: Periodo) => h.reservas.filter((r) => enPeriodo(r.dia, p) && ocupa(r) && bloquePasado(h, r.dia, r.bloque));

/** Reservado frente a real, por zona. */
export function perdidaPorZona(h: Hechos, p: Periodo) {
  const rs = ocurridas(h, p);
  return zonasDeBloque(h).map((z) => {
    const ids = new Set(h.unidades.filter((u) => u.zona === z.id).map((u) => u.id));
    const delaZona = rs.filter((r) => ids.has(r.unidad));
    return { zona: z.nombre, reservadas: delaZona.length, llegaron: delaZona.filter(llego).length };
  });
}

/** No-show por segmento y por anticipación de la reserva. */
export function noShow(h: Hechos, p: Periodo) {
  const rs = ocurridas(h, p);
  const segmento = new Map(h.personas.map((x) => [x.id, x.segmento]));
  const agrupar = (clave: (r: (typeof rs)[number]) => string, orden?: string[]) => {
    const m = new Map<string, { n: number; faltas: number }>();
    for (const r of rs) {
      const k = clave(r);
      const g = m.get(k) ?? { n: 0, faltas: 0 };
      g.n++;
      if (r.estado === "no_show") g.faltas++;
      m.set(k, g);
    }
    const filas = [...m].map(([label, g]) => ({ label, ...g }));
    return orden ? orden.map((o) => filas.find((f) => f.label === o) ?? { label: o, n: 0, faltas: 0 }) : filas.sort((a, b) => b.n - a.n);
  };
  return {
    total: { n: rs.length, faltas: rs.filter((r) => r.estado === "no_show").length },
    porSegmento: agrupar((r) => segmento.get(r.persona) ?? "Sin perfil"),
    porAnticipacion: agrupar((r) => tramoAnticipacion(diasEntre(r.creada, r.dia)), TRAMOS_ANTICIPACION),
  };
}

export const TRAMOS_ANTICIPACION = ["El mismo día", "1 día antes", "2 a 7 días antes", "Más de 7 días antes"];
const tramoAnticipacion = (d: number) => TRAMOS_ANTICIPACION[d <= 0 ? 0 : d === 1 ? 1 : d <= 7 ? 2 : 3];

/** Con cuánta anticipación se reserva. */
export function anticipacion(h: Hechos, p: Periodo) {
  const rs = h.reservas.filter((r) => enPeriodo(r.dia, p) && ocupa(r));
  return TRAMOS_ANTICIPACION.map((label) => ({ label, value: rs.filter((r) => tramoAnticipacion(diasEntre(r.creada, r.dia)) === label).length }));
}

/** Ocupación real por espacio (llegadas sobre cupos abiertos) y permanencia mediana por zona. */
export function espacios(h: Hechos, p: Periodo) {
  const dias = diasAbiertos(h, p);
  const rs = ocurridas(h, p);
  const porUnidad = h.unidades
    .filter((u) => u.zona !== "charlas")
    .map((u) => {
      const abiertos = dias.reduce((a, d) => a + h.bloques.filter((b) => abiertoEl(d, b.inicio) && bloquePasado(h, d, b.id)).length, 0);
      const cupos = abiertos * cuposDe(u);
      const llegaron = rs.filter((r) => r.unidad === u.id && llego(r)).length;
      return { id: u.id, nombre: u.nombre, zona: u.zona, llegaron, cupos, ocupacion: cupos ? llegaron / cupos : 0 };
    })
    .sort((a, b) => b.ocupacion - a.ocupacion);
  const permanencia = zonasDeBloque(h).map((z) => {
    const ids = new Set(h.unidades.filter((u) => u.zona === z.id).map((u) => u.id));
    const ms = rs.filter((r) => ids.has(r.unidad) && r.entrada != null && r.salida != null && r.salida > r.entrada).map((r) => r.salida! - r.entrada!);
    return { zona: z.nombre, ...percentiles(ms), n: ms.length };
  });
  return { porUnidad, permanencia };
}

/** Segmento y motivo de quienes vinieron (personas distintas). */
export function quienes(h: Hechos, p: Periodo) {
  const v = visitas(h, p);
  const per = new Map(h.personas.map((x) => [x.id, x]));
  const contar = (f: (id: string) => string) => {
    const m = new Map<string, number>();
    for (const id of v.porPersona.keys()) m.set(f(id), (m.get(f(id)) ?? 0) + 1);
    return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  };
  return {
    total: v.personas,
    segmento: contar((id) => per.get(id)?.segmento ?? "Sin perfil"),
    motivo: contar((id) => per.get(id)?.motivo ?? "Sin declarar"),
    pais: contar((id) => per.get(id)?.pais ?? "CL"),
  };
}

/** Lab881 y cowork textil: horas reservadas frente a usadas, y cancelaciones por retraso. */
export function maquinas(h: Hechos, p: Periodo) {
  const us = h.usos.filter((u) => enPeriodo(u.dia, p) && u.dia < h.reloj.dia);
  return h.maquinas
    .map((m) => {
      const delaMaquina = us.filter((u) => u.maquina === m.id);
      const reservadas = delaMaquina.filter((u) => u.estado !== "cancelada" || u.motivo === "atraso").reduce((a, u) => a + u.horas, 0);
      const usadas = delaMaquina.filter((u) => u.entro).reduce((a, u) => a + u.horas, 0);
      return { id: m.id, nombre: m.nombre, tipo: m.tipo, reservadas, usadas, retrasos: delaMaquina.filter((u) => u.motivo === "atraso").length };
    })
    .sort((a, b) => b.reservadas - a.reservadas);
}

export const METODOS: { id: Metodo; label: string }[] = [
  { id: "qr", label: "QR" },
  { id: "nfc", label: "Tarjeta" },
  { id: "rut", label: "RUT en el mesón" },
];

export const RESULTADOS: { id: Resultado; label: string }[] = [
  { id: "aprobado", label: "Aprobado" },
  { id: "excepcion", label: "Por excepción" },
  { id: "sin_reserva", label: "Sin reserva" },
  { id: "no_enrolado", label: "Sin credencial" },
  { id: "sin_capacitacion", label: "Sin capacitación" },
  { id: "atrasado", label: "Con retraso" },
];

/** La puerta: métodos, resultados, latencia frente a la meta y accesos sin internet. */
export function puerta(h: Hechos, p: Periodo) {
  const as = h.accesos.filter((a) => enPeriodo(a.dia, p));
  const entradas = as.filter((a) => a.sentido === "entrada");
  const lat = (xs: typeof as) => {
    const l = xs.filter((a) => a.latencia != null && !a.enCola).map((a) => a.latencia!);
    return { ...percentiles(l), n: l.length, sobreMeta: l.filter((x) => x > 7).length };
  };
  const terminales = [...new Set(as.map((a) => a.terminal ?? "Sin terminal"))].sort().map((t) => {
    const delT = as.filter((a) => (a.terminal ?? "Sin terminal") === t);
    const entradasT = delT.filter((a) => a.sentido === "entrada");
    return { terminal: t, accesos: delT.length, enCola: delT.filter((a) => a.enCola).length, excepciones: entradasT.filter((a) => a.resultado === "excepcion").length, entradas: entradasT.length };
  });
  return {
    metodo: METODOS.map((m) => ({ label: m.label, value: entradas.filter((a) => a.metodo === m.id && esEntrada(a)).length })),
    resultados: RESULTADOS.map((r) => ({ label: r.label, value: entradas.filter((a) => a.resultado === r.id).length })),
    latencia: { total: lat(as), porMetodo: METODOS.map((m) => ({ label: m.label, ...lat(as.filter((a) => a.metodo === m.id)) })) },
    terminales,
    entradas: entradas.length,
  };
}

/** Actividades del periodo: asistencia real y conversión de la lista de espera. */
export function actividades(h: Hechos, p: Periodo) {
  const acts = h.actividades.filter((a) => enPeriodo(a.dia, p) && a.estado === "programada" && a.dia <= h.reloj.dia);
  const ids = new Set(acts.map((a) => a.id));
  const ins = h.inscripciones.filter((i) => ids.has(i.actividad));
  const conCupo = ins.filter((i) => i.estado === "inscrita" || i.estado === "excepcional");
  const asistieron = ins.filter((i) => i.asistencia === "asistio");
  const porTipo = [...new Set(acts.map((a) => a.tipo))].map((tipo) => {
    const idsT = new Set(acts.filter((a) => a.tipo === tipo).map((a) => a.id));
    const iT = ins.filter((i) => idsT.has(i.actividad));
    return {
      tipo,
      actividades: idsT.size,
      conCupo: iT.filter((i) => i.estado === "inscrita" || i.estado === "excepcional").length,
      asistieron: iT.filter((i) => i.asistencia === "asistio").length,
    };
  });
  const espera = ins.filter((i) => i.estado === "espera" || i.subio);
  return {
    actividades: acts.length,
    conCupo: conCupo.length,
    asistencias: asistieron.length,
    asistentesUnicos: new Set(asistieron.map((i) => i.persona)).size,
    porTipo,
    espera: { total: espera.length, subieron: espera.filter((i) => i.subio).length, asistieron: espera.filter((i) => i.subio && i.asistencia === "asistio").length },
  };
}

/** Capacitaciones: demanda por tipo y habilitaciones nuevas. */
export function capacitaciones(h: Hechos, p: Periodo) {
  const ses = h.sesiones.filter((s) => enPeriodo(s.dia, p));
  return [...new Set(ses.map((s) => s.tipo))].map((tipo) => {
    const idsT = new Set(ses.filter((s) => s.tipo === tipo).map((s) => s.id));
    const cs = h.capacitados.filter((c) => idsT.has(c.sesion));
    return {
      tipo,
      sesiones: idsT.size,
      cupos: ses.filter((s) => s.tipo === tipo).reduce((a, s) => a + s.capacidad, 0),
      inscritos: cs.length,
      aprobados: cs.filter((c) => c.aprobada && c.aprobadaDia != null && enPeriodo(c.aprobadaDia, p)).length,
    };
  });
}

/** Por día abierto ya ocurrido: reservas tomadas, reservas con llegada y personas distintas que entraron. */
export function serieDiaria(h: Hechos, p: Periodo) {
  const dias = diasAbiertos(h, p);
  const reservas = new Map<string, { reservas: number; llegaron: number }>();
  for (const r of h.reservas) {
    if (!enPeriodo(r.dia, p) || !ocupa(r) || !bloquePasado(h, r.dia, r.bloque)) continue;
    const d = reservas.get(r.dia) ?? { reservas: 0, llegaron: 0 };
    d.reservas++;
    if (llego(r)) d.llegaron++;
    reservas.set(r.dia, d);
  }
  const personas = new Map<string, Set<string>>();
  for (const a of h.accesos) {
    if (!enPeriodo(a.dia, p) || !esEntrada(a)) continue;
    if (!personas.has(a.dia)) personas.set(a.dia, new Set());
    personas.get(a.dia)!.add(a.persona);
  }
  return dias.map((dia) => ({ dia, ...(reservas.get(dia) ?? { reservas: 0, llegaron: 0 }), personas: personas.get(dia)?.size ?? 0 }));
}
