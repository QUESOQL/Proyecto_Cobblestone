/*
 * Hoy: lo que el administrador tiene que resolver ahora. Todo sale de los hechos de los
 * últimos 7 días (para comparar con el mismo día de la semana anterior) y de vivo_admin().
 */

import { aMinutos, abiertoEl, cuposDe, diasEntre, esEntrada, llego, ocupa, percentiles, sumarDias, zonasDeBloque, type AccesoH, type Hechos, type Resultado, type Vivo } from "./hechos";

/** Minutos de gracia después del inicio del bloque antes de contar a alguien como "sin llegada". */
export const GRACIA_MIN = 20;
/** Un terminal sin latido por más de esto se considera fuera de línea. */
export const LATIDO_MAX_MS = 2 * 60_000;
export const META_LATENCIA_S = 7;

export type TipoIncidencia = Exclude<Resultado, "aprobado">;

export const INCIDENCIAS: Record<TipoIncidencia, { titulo: string; tono: "accent" | "negative" | "warning" }> = {
  excepcion: { titulo: "Ingreso por excepción", tono: "accent" },
  sin_reserva: { titulo: "Sin reserva", tono: "negative" },
  no_enrolado: { titulo: "Sin credencial", tono: "warning" },
  sin_capacitacion: { titulo: "Sin capacitación", tono: "negative" },
  atrasado: { titulo: "Con retraso", tono: "negative" },
};
const ORDEN_INCIDENCIAS: TipoIncidencia[] = ["excepcion", "sin_reserva", "sin_capacitacion", "atrasado", "no_enrolado"];

export interface Celda {
  bloque: string;
  reservados: number;
  capacidad: number;
  llegaron: number;
  momento: "pasado" | "actual" | "futuro";
  cerrado: boolean;
}

export interface DatosHoy {
  dia: string;
  minuto: number;
  demo: boolean;
  hallazgos: string[];
  dentro: { n: number; aforo: number; conSalida: number | null };
  distintas: { hoy: number; semanaPasada: number; diaSemanaPasada: string };
  bloqueActual: { id: string; inicio: string; fin: string; libres: number; capacidad: number } | null;
  /** El Hub está abierto ahora (hay un bloque en curso y ese día abre a esa hora). */
  hubAbierto: boolean;
  bloques: { id: string; inicio: string; fin: string }[];
  grilla: { zona: string; nombre: string; celdas: Celda[]; espacios: { nombre: string; celdas: Celda[] }[] }[];
  sinLlegada: { persona: string; nombre: string; tono: number; espacio: string; bloque: string }[];
  /** Reservas del bloque en curso que todavía están dentro de los minutos de gracia. */
  porLlegar: number;
  incidencias: { tipo: TipoIncidencia; titulo: string; tono: "accent" | "negative" | "warning"; filas: { nombre: string; tono: number; minuto: number; metodo: string }[] }[];
  actividades: { id: string; titulo: string; lugar: string; inicio: number; fin: number; inscritos: number; capacidad: number; espera: number; llegaron: number }[];
  sesiones: { id: string; tipo: string; inicio: string; lugar: string; inscritos: number; marcados: number; porAprobar: number }[];
  puerta: {
    terminales: { nombre: string; enLinea: boolean; turno: string | null; hace: number | null }[];
    enCola: number;
    latencia: { mediana: number | null; p90: number | null; n: number };
    accesosHoy: number;
  };
  maquinas: {
    noDisponibles: { nombre: string; estado: string; reservas: number }[];
    linea: { id: string; nombre: string; estado: string; usos: { inicio: number; horas: number; entro: boolean }[] }[];
  };
}

const nombreDe = (v: Vivo, id: string) => v.fichas.get(id) ?? { nombre: "Persona", tono: 210 };

/** Quiénes están dentro: su última marca del día es una entrada aprobada o por excepción. */
export function personasDentro(accesos: AccesoH[], dia: string, hasta: number): string[] {
  const ultima = new Map<string, AccesoH>();
  for (const a of accesos) {
    if (a.dia !== dia || a.minuto > hasta) continue;
    if (a.sentido === "entrada" && !esEntrada(a)) continue;
    const prev = ultima.get(a.persona);
    if (!prev || a.minuto >= prev.minuto) ultima.set(a.persona, a);
  }
  return [...ultima.values()].filter((a) => a.sentido === "entrada").map((a) => a.persona);
}

/** Personas distintas que entraron un día hasta un minuto. */
export const distintasHasta = (accesos: AccesoH[], dia: string, hasta: number) =>
  new Set(accesos.filter((a) => a.dia === dia && a.minuto <= hasta && esEntrada(a)).map((a) => a.persona)).size;

function grilla(h: Hechos, dia: string, minuto: number) {
  const momento = (b: { inicio: string; fin: string }): Celda["momento"] =>
    minuto >= aMinutos(b.fin) ? "pasado" : minuto >= aMinutos(b.inicio) ? "actual" : "futuro";
  const celda = (unidades: Hechos["unidades"], b: Hechos["bloques"][number]): Celda => {
    const ids = new Set(unidades.map((u) => u.id));
    const rs = h.reservas.filter((r) => r.dia === dia && r.bloque === b.id && ids.has(r.unidad) && ocupa(r));
    return {
      bloque: b.id,
      reservados: rs.length,
      capacidad: unidades.reduce((a, u) => a + cuposDe(u), 0),
      llegaron: rs.filter(llego).length,
      momento: momento(b),
      cerrado: !abiertoEl(dia, b.inicio),
    };
  };
  return zonasDeBloque(h).map((z) => {
    const unidades = h.unidades.filter((u) => u.zona === z.id);
    return {
      zona: z.id,
      nombre: z.nombre,
      celdas: h.bloques.map((b) => celda(unidades, b)),
      espacios: unidades.map((u) => ({ nombre: u.nombre, celdas: h.bloques.map((b) => celda([u], b)) })),
    };
  });
}

export function calcularHoy(h: Hechos, v: Vivo): DatosHoy {
  const { dia, minuto } = h.reloj;
  const semanaPasada = sumarDias(dia, -7);
  const bloque = h.bloques.find((b) => minuto >= aMinutos(b.inicio) && minuto < aMinutos(b.fin)) ?? null;
  const g = grilla(h, dia, minuto);

  // Personas dentro y qué tan confiable es (entradas de los últimos 7 días con salida registrada).
  const dentro = personasDentro(h.accesos, dia, minuto);
  const pasadas = h.accesos.filter((a) => a.dia < dia && a.dia >= semanaPasada);
  const entradas = pasadas.filter(esEntrada).length;
  const salidas = pasadas.filter((a) => a.sentido === "salida").length;
  const aforo = h.unidades.reduce((a, u) => a + u.capacidad, 0);

  // Bloque en curso: cupos libres y quiénes no llegaron.
  const libres = bloque ? g.reduce((a, z) => a + z.espacios.reduce((b, e) => {
    const c = e.celdas.find((x) => x.bloque === bloque.id)!;
    return b + Math.max(0, c.capacidad - c.reservados);
  }, 0), 0) : 0;
  const capacidadBloque = bloque ? g.reduce((a, z) => a + z.celdas.find((c) => c.bloque === bloque.id)!.capacidad, 0) : 0;
  const delBloque = bloque ? h.reservas.filter((r) => r.dia === dia && r.bloque === bloque.id && r.estado === "confirmada" && r.entrada == null) : [];
  const vencidoGracia = bloque ? minuto - aMinutos(bloque.inicio) > GRACIA_MIN : false;
  const unidad = (id: string) => h.unidades.find((u) => u.id === id)?.nombre ?? id;
  const sinLlegada = vencidoGracia
    ? delBloque.map((r) => ({ persona: r.persona, ...nombreDe(v, r.persona), espacio: unidad(r.unidad), bloque: r.bloque })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    : [];

  // Incidencias de la puerta, agrupadas por tipo.
  const hoy = h.accesos.filter((a) => a.dia === dia && a.minuto <= minuto);
  const incidencias = ORDEN_INCIDENCIAS.map((tipo) => ({
    tipo,
    ...INCIDENCIAS[tipo],
    filas: hoy
      .filter((a) => a.resultado === tipo)
      .sort((a, b) => b.minuto - a.minuto)
      .map((a) => ({ ...nombreDe(v, a.persona), minuto: a.minuto, metodo: a.metodo })),
  })).filter((g) => g.filas.length > 0);

  // Actividades y sesiones de hoy.
  const actividades = h.actividades
    .filter((a) => a.dia === dia && a.estado === "programada")
    .sort((a, b) => a.inicio - b.inicio)
    .map((a) => {
      const ins = h.inscripciones.filter((i) => i.actividad === a.id);
      return {
        id: a.id,
        titulo: a.titulo,
        lugar: a.lugar,
        inicio: a.inicio,
        fin: a.fin,
        inscritos: ins.filter((i) => i.estado === "inscrita" || i.estado === "excepcional").length,
        capacidad: a.capacidad,
        espera: ins.filter((i) => i.estado === "espera").length,
        llegaron: ins.filter((i) => i.asistencia === "asistio").length,
      };
    });
  const sesiones = h.sesiones
    .filter((s) => s.dia === dia)
    .map((s) => {
      const cs = h.capacitados.filter((c) => c.sesion === s.id);
      return { id: s.id, tipo: s.tipo, inicio: s.inicio, lugar: s.lugar, inscritos: cs.length, marcados: cs.filter((c) => c.asistio).length, porAprobar: cs.filter((c) => c.asistio && !c.aprobada).length };
    });

  // La puerta.
  const conLatencia = hoy.filter((a) => a.latencia != null && !a.enCola).map((a) => a.latencia!);
  const terminales = v.terminales.map((t) => ({
    nombre: t.nombre,
    enLinea: t.ultimoLatido != null && v.generado - t.ultimoLatido < LATIDO_MAX_MS,
    turno: t.turno,
    hace: t.ultimoLatido == null ? null : Math.round((v.generado - t.ultimoLatido) / 60_000),
  }));

  // Máquinas no disponibles con reservas en las próximas 48 h, y la línea de hoy.
  const proximas = (m: string) => h.usos.filter((u) => u.maquina === m && u.estado === "confirmada" && diasEntre(dia, u.dia) >= 0 && diasEntre(dia, u.dia) <= 2).length;
  const noDisponibles = h.maquinas.filter((m) => m.estado !== "disponible").map((m) => ({ nombre: m.nombre, estado: m.estado, reservas: proximas(m.id) }));
  const linea = h.maquinas.map((m) => ({
    id: m.id,
    nombre: m.nombre,
    estado: m.estado,
    usos: h.usos.filter((u) => u.maquina === m.id && u.dia === dia && u.estado !== "cancelada").map((u) => ({ inicio: u.inicio, horas: u.horas, entro: u.entro })),
  }));

  const llenos = g.flatMap((z) => z.celdas.filter((c) => c.momento !== "pasado" && c.reservados >= c.capacidad && c.capacidad > 0).map((c) => ({ zona: z.nombre, bloque: c.bloque })));
  const nIncidencias = incidencias.reduce((a, g) => a + g.filas.length, 0);
  const hallazgos: string[] = [];
  if (llenos.length) {
    const primero = llenos[0];
    const b = h.bloques.find((x) => x.id === primero.bloque)!;
    hallazgos.push(`${primero.zona} lleno a las ${b.inicio}${llenos.length > 1 ? ` y ${llenos.length - 1} ${llenos.length === 2 ? "bloque más" : "bloques más"}` : ""}`);
  }
  if (nIncidencias) hallazgos.push(`${nIncidencias} ${nIncidencias === 1 ? "incidencia" : "incidencias"} por revisar`);
  else if (terminales.some((t) => !t.enLinea)) hallazgos.push("Un terminal no responde");

  return {
    dia,
    minuto,
    demo: h.reloj.demo,
    hallazgos,
    dentro: { n: dentro.length, aforo, conSalida: entradas ? salidas / entradas : null },
    distintas: { hoy: distintasHasta(h.accesos, dia, minuto), semanaPasada: distintasHasta(h.accesos, semanaPasada, minuto), diaSemanaPasada: semanaPasada },
    bloqueActual: bloque ? { ...bloque, libres, capacidad: capacidadBloque } : null,
    hubAbierto: !!bloque && abiertoEl(dia, bloque.inicio),
    bloques: h.bloques,
    grilla: g,
    sinLlegada,
    porLlegar: vencidoGracia ? 0 : delBloque.length,
    incidencias,
    actividades,
    sesiones,
    puerta: { terminales, enCola: hoy.filter((a) => a.enCola).length, latencia: { ...percentiles(conLatencia), n: conLatencia.length }, accesosHoy: hoy.length },
    maquinas: { noDisponibles, linea },
  };
}
