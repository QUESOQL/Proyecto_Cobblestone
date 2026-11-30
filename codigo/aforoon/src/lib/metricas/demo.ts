/*
 * Los hechos del panel con los datos de ejemplo (?demo=1): la semana de la demo de data.ts y
 * lab.ts más la historia de demo-historia.ts, en la misma forma que hechos_panel().
 */

import { BASE_RESERVATIONS, BLOCKS, MEMBERS, NOW_MIN, TALKS, TODAY, UNITS, ZONES, blockById, dayOffset } from "@/lib/data";
import { BASE_MACHINE_BOOKINGS, MACHINES, TRAINING_SESSIONS } from "@/lib/lab";
import {
  accesosDemo,
  actividadesHistoria,
  anticipacionDe,
  perfilesDemo,
  reservasHistoria,
  sesionesHistoria,
  usosHistoria,
} from "@/lib/demo-historia";
import { sumarDias, type Hechos, type ReservaH, type Vivo } from "./hechos";

/** En la demo, la impresora de resina está en mantención (para ver el aviso de Hoy). */
const EN_MANTENCION = "halot";

const enRango = (dia: string, desde: string, hasta: string) => dia >= desde && dia <= hasta;

export function hechosDemo(desde: string, hasta: string): Hechos {
  const perfiles = perfilesDemo();
  const dentro = (dia: string) => enRango(dia, desde, hasta);

  const reservas: ReservaH[] = [
    ...reservasHistoria().map((r) => ({ r, anticipacion: r.anticipacion })),
    ...BASE_RESERVATIONS.map((r) => ({ r, anticipacion: anticipacionDe(r.id) })),
  ]
    .filter(({ r }) => dentro(r.day))
    .map(({ r, anticipacion }) => ({
      persona: r.memberId,
      unidad: r.unitId,
      dia: r.day,
      bloque: r.block,
      estado: r.status,
      entrada: r.checkInMin ?? null,
      salida: r.checkOutMin ?? null,
      creada: sumarDias(r.day, -anticipacion),
      metodo: r.method ?? null,
    }));

  const accesos = accesosDemo()
    .filter((a) => dentro(a.day))
    .map((a) => ({
      persona: a.memberId,
      dia: a.day,
      minuto: a.min,
      sentido: a.sentido,
      resultado: a.resultado,
      metodo: a.metodo,
      latencia: a.latencia,
      enCola: a.enCola,
      terminal: a.terminal,
      turno: `${a.terminal}·${a.day}`,
    }));

  const usos = [
    ...usosHistoria().map((u) => ({ persona: u.memberId, maquina: u.machineId, dia: u.day, inicio: u.startMin, horas: u.hours, estado: u.estado, motivo: u.motivo, entro: u.entro })),
    ...BASE_MACHINE_BOOKINGS.map((b) => ({
      persona: b.memberId,
      maquina: b.machineId,
      dia: b.day,
      inicio: b.startMin,
      horas: b.hours,
      estado: b.status,
      motivo: b.cancelReason ?? null,
      entro: dayOffset(b.day) === 0 && b.startMin <= NOW_MIN,
    })),
  ].filter((u) => dentro(u.dia));

  const minDe = (b: string, campo: "startMin" | "endMin") => blockById(b as Parameters<typeof blockById>[0])[campo];
  const actividades = [
    ...actividadesHistoria().map((a) => ({ id: a.id, titulo: a.titulo, tipo: a.tipo, unidad: a.unitId, dia: a.day, bloque: a.block, capacidad: a.capacidad })),
    ...TALKS.map((t) => ({ id: t.id, titulo: t.title, tipo: "charla", unidad: t.unitId, dia: t.day, bloque: t.block, capacidad: t.capacity })),
  ]
    .filter((a) => dentro(a.dia))
    .map((a) => ({
      id: a.id,
      titulo: a.titulo,
      tipo: a.tipo,
      lugar: UNITS.find((u) => u.id === a.unidad)?.name ?? a.unidad,
      dia: a.dia,
      inicio: minDe(a.bloque, "startMin"),
      fin: minDe(a.bloque, "endMin"),
      capacidad: a.capacidad,
      estado: "programada",
    }));
  const ids = new Set(actividades.map((a) => a.id));
  const inscripciones = [
    ...actividadesHistoria().flatMap((a) => a.inscripciones.map((i) => ({ actividad: a.id, persona: i.memberId, estado: i.estado, asistencia: i.asistencia, subio: i.subio }))),
    ...TALKS.flatMap((t) =>
      t.enrolledIds.map((id, i) => ({
        actividad: t.id,
        persona: id,
        estado: "inscrita",
        // Las charlas que ya pasaron traen cuántos asistieron.
        asistencia: t.attended == null ? null : i < t.attended ? "asistio" : "no_asistio",
        subio: false,
      })),
    ),
  ].filter((i) => ids.has(i.actividad));

  const sesiones = [
    ...sesionesHistoria().map((s) => ({ s, inscritos: s.inscritos })),
    ...TRAINING_SESSIONS.map((s) => ({ s, inscritos: s.enrolledIds.map((memberId) => ({ memberId, asistio: false, aprobada: false })) })),
  ].filter(({ s }) => dentro(s.day));
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  return {
    reloj: { dia: TODAY, minuto: NOW_MIN, demo: true },
    desde,
    hasta,
    zonas: ZONES.map((z) => ({ id: z.id, nombre: z.name })),
    unidades: UNITS.map((u) => ({ id: u.id, zona: u.zoneId, nombre: u.name, capacidad: u.capacity, exclusiva: u.exclusive })),
    bloques: BLOCKS.map((b) => ({ id: b.id, inicio: b.start, fin: b.end })),
    personas: MEMBERS.map((m) => {
      const p = perfiles.get(m.id)!;
      return {
        id: m.id,
        segmento: m.segment,
        motivo: p.motivo,
        origen: p.origen,
        conCuenta: p.origen === "app",
        pais: p.pais,
        alta: sumarDias(TODAY, p.alta),
        verificada: m.verified,
      };
    }),
    reservas,
    accesos,
    maquinas: MACHINES.map((m) => ({ id: m.id, nombre: m.name, tipo: m.training, espacio: m.space, estado: m.id === EN_MANTENCION ? "mantencion" : "disponible" })),
    usos,
    actividades,
    inscripciones,
    sesiones: sesiones.map(({ s }) => ({ id: s.id, tipo: s.kind, dia: s.day, inicio: hhmm(s.startMin), fin: hhmm(s.endMin), lugar: s.place, capacidad: s.capacity })),
    capacitados: sesiones.flatMap(({ s, inscritos }) =>
      inscritos.map((i) => ({ sesion: s.id, persona: i.memberId, asistio: i.asistio, aprobada: i.aprobada, aprobadaDia: i.aprobada ? s.day : null, vence: null })),
    ),
    porVencer: [],
  };
}

/** Nombres de todos los socios de ejemplo y dos terminales en línea. */
export function vivoDemo(): Vivo {
  const ahora = Date.now();
  return {
    generado: ahora,
    fichas: new Map(MEMBERS.map((m) => [m.id, { nombre: m.name, tono: m.hue }])),
    terminales: [
      { nombre: "Recepción Edificio Hub", ultimoLatido: ahora - 20_000, turno: "Rocío (demo)", ultimoAcceso: ahora - 60_000 },
      { nombre: "Recepción Edificio Empleo", ultimoLatido: ahora - 45_000, turno: "Marcos (demo)", ultimoAcceso: ahora - 300_000 },
    ],
  };
}
