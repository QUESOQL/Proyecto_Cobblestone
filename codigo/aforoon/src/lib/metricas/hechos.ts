/*
 * Los hechos del panel de administración: lo que pasó en un periodo, sin nombres. Vienen de
 * hechos_panel() (0019) en filas compactas, o de los datos de la demo (demo.ts) con la misma
 * forma. Las cifras de Hoy, Tendencias y Reporte se calculan solo desde aquí.
 */

export type Estado = "confirmada" | "completada" | "no_show" | "cancelada";
export type Metodo = "nfc" | "qr" | "rut";
export type Resultado = "aprobado" | "sin_reserva" | "no_enrolado" | "excepcion" | "sin_capacitacion" | "atrasado";

export interface PersonaH {
  id: string;
  segmento: string;
  motivo: string | null;
  origen: "app" | "recepcion";
  conCuenta: boolean;
  /** País del documento si no es chileno. */
  pais: string | null;
  alta: string;
  verificada: boolean;
}

export interface ReservaH {
  persona: string;
  unidad: string;
  dia: string;
  bloque: string;
  estado: Estado;
  entrada: number | null;
  salida: number | null;
  creada: string;
  metodo: Metodo | null;
}

export interface AccesoH {
  persona: string;
  dia: string;
  minuto: number;
  sentido: "entrada" | "salida";
  resultado: Resultado;
  metodo: Metodo;
  latencia: number | null;
  enCola: boolean;
  terminal: string | null;
  turno: string | null;
}

export interface Hechos {
  reloj: { dia: string; minuto: number; demo: boolean };
  desde: string;
  hasta: string;
  zonas: { id: string; nombre: string }[];
  unidades: { id: string; zona: string; nombre: string; capacidad: number; exclusiva: boolean }[];
  bloques: { id: string; inicio: string; fin: string }[];
  personas: PersonaH[];
  reservas: ReservaH[];
  accesos: AccesoH[];
  maquinas: { id: string; nombre: string; tipo: string; espacio: string; estado: string }[];
  usos: { persona: string; maquina: string; dia: string; inicio: number; horas: number; estado: string; motivo: string | null; entro: boolean }[];
  actividades: { id: string; titulo: string; tipo: string; lugar: string; dia: string; inicio: number; fin: number; capacidad: number; estado: string }[];
  inscripciones: { actividad: string; persona: string; estado: string; asistencia: string | null; subio: boolean }[];
  sesiones: { id: string; tipo: string; dia: string; inicio: string; fin: string; lugar: string; capacidad: number }[];
  capacitados: { sesion: string; persona: string; asistio: boolean; aprobada: boolean; aprobadaDia: string | null; vence: string | null }[];
  porVencer: { tipo: string; persona: string; vence: string }[];
}

/** Lo que llega aparte para Hoy: nombres de quienes tienen algo hoy y el estado de los terminales. */
export interface Vivo {
  generado: number;
  fichas: Map<string, { nombre: string; tono: number }>;
  terminales: { nombre: string; ultimoLatido: number | null; turno: string | null; ultimoAcceso: number | null }[];
}

type Fila = unknown[];
const lista = (x: unknown): Fila[] => (Array.isArray(x) ? (x as Fila[]) : []);
const txt = (x: unknown) => (x == null ? null : String(x));
const num = (x: unknown) => (x == null ? null : Number(x));

/** Las filas de hechos_panel() a objetos (el orden de cada fila está en la 0019). */
export function decodificar(d: Record<string, unknown>): Hechos {
  return {
    reloj: d.reloj as Hechos["reloj"],
    desde: String(d.desde),
    hasta: String(d.hasta),
    zonas: lista(d.zonas).map(([id, nombre]) => ({ id: String(id), nombre: String(nombre) })),
    unidades: lista(d.unidades).map(([id, zona, nombre, capacidad, exclusiva]) => ({
      id: String(id),
      zona: String(zona),
      nombre: String(nombre),
      capacidad: Number(capacidad),
      exclusiva: !!exclusiva,
    })),
    bloques: lista(d.bloques).map(([id, inicio, fin]) => ({ id: String(id), inicio: String(inicio), fin: String(fin) })),
    personas: lista(d.personas).map(([id, segmento, motivo, origen, conCuenta, pais, alta, verificada]) => ({
      id: String(id),
      segmento: String(segmento),
      motivo: txt(motivo),
      origen: origen === "recepcion" ? "recepcion" : "app",
      conCuenta: !!conCuenta,
      pais: txt(pais),
      alta: String(alta),
      verificada: !!verificada,
    })),
    reservas: lista(d.reservas).map(([persona, unidad, dia, bloque, estado, entrada, salida, creada, metodo]) => ({
      persona: String(persona),
      unidad: String(unidad),
      dia: String(dia),
      bloque: String(bloque),
      estado: estado as Estado,
      entrada: num(entrada),
      salida: num(salida),
      creada: String(creada),
      metodo: (metodo ?? null) as Metodo | null,
    })),
    accesos: lista(d.accesos).map(([persona, dia, minuto, sentido, resultado, metodo, latencia, enCola, terminal, turno]) => ({
      persona: String(persona),
      dia: String(dia),
      minuto: Number(minuto),
      sentido: sentido === "salida" ? "salida" : "entrada",
      resultado: resultado as Resultado,
      metodo: metodo as Metodo,
      latencia: num(latencia),
      enCola: !!enCola,
      terminal: txt(terminal),
      turno: txt(turno),
    })),
    maquinas: lista(d.maquinas).map(([id, nombre, tipo, espacio, estado]) => ({ id: String(id), nombre: String(nombre), tipo: String(tipo), espacio: String(espacio), estado: String(estado) })),
    usos: lista(d.usos).map(([persona, maquina, dia, inicio, horas, estado, motivo, entro]) => ({
      persona: String(persona),
      maquina: String(maquina),
      dia: String(dia),
      inicio: Number(inicio),
      horas: Number(horas),
      estado: String(estado),
      motivo: txt(motivo),
      entro: !!entro,
    })),
    actividades: lista(d.actividades).map(([id, titulo, tipo, lugar, dia, inicio, fin, capacidad, estado]) => ({
      id: String(id),
      titulo: String(titulo),
      tipo: String(tipo),
      lugar: String(lugar),
      dia: String(dia),
      inicio: Number(inicio),
      fin: Number(fin),
      capacidad: Number(capacidad),
      estado: String(estado),
    })),
    inscripciones: lista(d.inscripciones).map(([actividad, persona, estado, asistencia, subio]) => ({
      actividad: String(actividad),
      persona: String(persona),
      estado: String(estado),
      asistencia: txt(asistencia),
      subio: !!subio,
    })),
    sesiones: lista(d.sesiones).map(([id, tipo, dia, inicio, fin, lugar, capacidad]) => ({
      id: String(id),
      tipo: String(tipo),
      dia: String(dia),
      inicio: String(inicio),
      fin: String(fin),
      lugar: String(lugar),
      capacidad: Number(capacidad),
    })),
    capacitados: lista(d.capacitados).map(([sesion, persona, asistio, aprobada, aprobadaDia, vence]) => ({
      sesion: String(sesion),
      persona: String(persona),
      asistio: !!asistio,
      aprobada: !!aprobada,
      aprobadaDia: txt(aprobadaDia),
      vence: txt(vence),
    })),
    porVencer: lista(d.por_vencer).map(([tipo, persona, vence]) => ({ tipo: String(tipo), persona: String(persona), vence: String(vence) })),
  };
}

/** vivo_admin() a su forma de trabajo. */
export function decodificarVivo(d: Record<string, unknown>): Vivo {
  const ms = (x: unknown) => (x ? new Date(String(x)).getTime() : null);
  return {
    generado: ms(d.generado_at) ?? Date.now(),
    fichas: new Map(lista(d.fichas).map(([id, nombre, tono]) => [String(id), { nombre: String(nombre), tono: Number(tono) }])),
    terminales: (Array.isArray(d.terminales) ? (d.terminales as Record<string, unknown>[]) : []).map((t) => ({
      nombre: String(t.nombre),
      ultimoLatido: ms(t.ultimo_latido),
      turno: txt(t.turno),
      ultimoAcceso: ms(t.ultimo_acceso),
    })),
  };
}

/* ------------------------------------------------------------------ fechas y ayudas */

/** "2026-11-30" + n días. */
export function sumarDias(dia: string, n: number): string {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Días entre dos fechas (b − a). */
export function diasEntre(a: string, b: string): number {
  const f = (x: string) => {
    const [y, m, d] = x.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((f(b) - f(a)) / 86_400_000);
}

/** 0 = domingo … 6 = sábado. */
export function diaSemana(dia: string): number {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** El lunes de la semana de un día. */
export const lunesDe = (dia: string) => sumarDias(dia, -((diaSemana(dia) + 6) % 7));

export const aMinutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Las zonas que se reservan por bloque (la de charlas se mide por actividad). */
export const zonasDeBloque = (h: Hechos) => h.zonas.filter((z) => z.id !== "charlas" && h.unidades.some((u) => u.zona === z.id));

/** Cupos de una unidad en un bloque: un espacio exclusivo es un cupo. */
export const cuposDe = (u: Hechos["unidades"][number]) => (u.exclusiva ? 1 : u.capacidad);

/** Mediana y percentil 90 de una lista de números. */
export function percentiles(xs: number[]): { mediana: number | null; p90: number | null } {
  if (!xs.length) return { mediana: null, p90: null };
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))];
  return { mediana: q(0.5), p90: q(0.9) };
}

/** Las entradas que cuentan como visita: aprobadas o por excepción. */
export const esEntrada = (a: AccesoH) => a.sentido === "entrada" && (a.resultado === "aprobado" || a.resultado === "excepcion");

/** Una reserva que ocupa su cupo (no cancelada). */
export const ocupa = (r: ReservaH) => r.estado !== "cancelada";

/** Una reserva con llegada registrada. */
export const llego = (r: ReservaH) => r.estado === "completada" || r.entrada != null;

/** Horario del Hub: de lunes a viernes todos los bloques; el sábado hasta las 14:00; el domingo cerrado. */
export function abiertoEl(dia: string, inicioBloque: string): boolean {
  const wd = diaSemana(dia);
  if (wd === 0) return false;
  return wd !== 6 || aMinutos(inicioBloque) < 14 * 60;
}
