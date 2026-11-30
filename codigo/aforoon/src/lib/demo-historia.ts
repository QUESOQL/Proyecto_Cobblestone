/*
 * Historia de la demo: 12 semanas antes de la semana de BASE_RESERVATIONS, para que el panel
 * tenga tendencias y un reporte mensual. Se genera recién cuando alguien la pide (el panel con
 * ?demo=1 y scripts/seed-demo.mjs), con semillas propias: los datos de ±6 días que usan las
 * otras pantallas y las pruebas no cambian.
 *
 * Solo importa ./data y ./lab (con rutas relativas) para que seed-demo pueda compilarlo.
 */

import { BASE_RESERVATIONS, BLOCKS, MEMBERS, NOW_MIN, TALKS, UNITS, dayKey, dayOffset, demandaDemo, isOpen, weekdayOf, type BlockId, type Member, type Reservation } from "./data";
import { MACHINES, TRAINING_KINDS, startTimes, type TrainingType } from "./lab";

/** Días de historia antes de la semana de la demo (la semana de la demo empieza en -6). */
export const DIAS_HISTORIA = 84;
const PRIMER_DIA = -6 - DIAS_HISTORIA;

export type Motivo = "Trabajar en el cowork" | "Capacitación" | "Charlas" | "Asesoría de empleo" | "Reunión de trabajo";
export type MetodoAcceso = "nfc" | "qr" | "rut";
export type ResultadoAcceso = "aprobado" | "sin_reserva" | "no_enrolado" | "excepcion" | "sin_capacitacion" | "atrasado";

export interface PerfilDemo {
  /** Día (desplazamiento desde hoy) en que se creó el perfil. */
  alta: number;
  motivo: Motivo;
  /** País del documento si es extranjero (ISO 3166). */
  pais: string | null;
  origen: "app" | "recepcion";
}

export interface ReservaHistoria extends Reservation {
  /** Días de anticipación con que se hizo la reserva. */
  anticipacion: number;
}

export interface AccesoDemo {
  memberId: string;
  day: string;
  min: number;
  sentido: "entrada" | "salida";
  resultado: ResultadoAcceso;
  metodo: MetodoAcceso;
  latencia: number;
  enCola: boolean;
  terminal: string;
}

export interface UsoMaquinaDemo {
  id: string;
  memberId: string;
  machineId: string;
  day: string;
  startMin: number;
  hours: number;
  estado: "confirmada" | "cancelada";
  motivo: "atraso" | "usuario" | null;
  entro: boolean;
}

export interface ActividadDemo {
  id: string;
  titulo: string;
  tipo: "charla" | "taller" | "curso";
  trainerId: string;
  unitId: string;
  day: string;
  block: BlockId;
  capacidad: number;
  inscripciones: { memberId: string; estado: "inscrita" | "espera" | "cancelada"; asistencia: "asistio" | "no_asistio" | null; subio: boolean }[];
}

export interface SesionDemo {
  id: string;
  kind: TrainingType;
  day: string;
  startMin: number;
  endMin: number;
  place: string;
  capacity: number;
  inscritos: { memberId: string; asistio: boolean; aprobada: boolean }[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function barajar<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const elegir = <T>(xs: readonly T[], rnd: () => number) => xs[Math.floor(rnd() * xs.length)];

function una<T>(fn: () => T): () => T {
  let v: T | undefined;
  return () => (v ??= fn());
}

/* ------------------------------------------------------------------ perfiles */

const MOTIVOS_POR_SEGMENTO: Record<string, Motivo[]> = {
  Emprendimiento: ["Trabajar en el cowork", "Reunión de trabajo", "Capacitación"],
  "Búsqueda de empleo": ["Asesoría de empleo", "Capacitación", "Charlas"],
  Estudiante: ["Trabajar en el cowork", "Charlas", "Capacitación"],
  Startup: ["Trabajar en el cowork", "Reunión de trabajo"],
  "Vecino/a": ["Charlas", "Capacitación", "Trabajar en el cowork"],
  Empresa: ["Reunión de trabajo", "Trabajar en el cowork"],
};
const PAISES: [string, number][] = [
  ["VE", 0.4],
  ["PE", 0.22],
  ["CO", 0.16],
  ["AR", 0.08],
  ["HT", 0.08],
  ["BO", 0.06],
];

/** Perfil de cada socio de la demo: alta, motivo, país y si lo registró recepción. */
export const perfilesDemo = una((): Map<string, PerfilDemo> => {
  const rnd = mulberry32(42_881);
  // Nadie se da de alta después de su primera reserva de la semana de la demo.
  const primera = new Map<string, number>();
  for (const r of BASE_RESERVATIONS) primera.set(r.memberId, Math.min(primera.get(r.memberId) ?? 99, dayOffset(r.day)));
  const out = new Map<string, PerfilDemo>();
  for (const m of MEMBERS) {
    // Seis de cada diez ya estaban antes de la historia; el resto llega de a poco.
    const sorteo = rnd() < 0.6 ? PRIMER_DIA - Math.floor(rnd() * 240) : PRIMER_DIA + Math.floor(rnd() * (DIAS_HISTORIA + 6));
    const alta = Math.min(sorteo, primera.get(m.id) ?? 0);
    const extranjero = rnd() < 0.1;
    let pais: string | null = null;
    if (extranjero) {
      let acc = 0;
      const x = rnd();
      pais = PAISES.find(([, w]) => (acc += w) > x)?.[0] ?? "VE";
    }
    out.set(m.id, { alta, motivo: elegir(MOTIVOS_POR_SEGMENTO[m.segment], rnd), pais, origen: rnd() < 0.08 ? "recepcion" : "app" });
  }
  return out;
});

const activoEl = (m: Member, off: number) => (perfilesDemo().get(m.id)?.alta ?? 0) <= off;

/* ------------------------------------------------------------------ reservas */

/** Reservas de las 12 semanas anteriores (días -90 a -7), todas ya ocurridas. */
export const reservasHistoria = una((): ReservaHistoria[] => {
  const rnd = mulberry32(90_210);
  const out: ReservaHistoria[] = [];
  let seq = 0;
  for (let off = PRIMER_DIA; off <= -7; off++) {
    const day = dayKey(off);
    // El uso crece de a poco: la historia parte en 70 % de la semana de la demo.
    const crecimiento = 0.7 + 0.3 * ((off - PRIMER_DIA) / DIAS_HISTORIA);
    for (const block of BLOCKS) {
      if (!isOpen(day, block.id)) continue;
      const pool = barajar(
        MEMBERS.filter((m) => activoEl(m, off)),
        rnd,
      );
      let p = 0;
      for (const unit of UNITS) {
        const n = Math.round(demandaDemo(unit, day, block.id, rnd) * crecimiento);
        for (let i = 0; i < n && p < pool.length; i++) {
          const member = pool[p++];
          const x = rnd();
          const anticipacion = x < 0.2 ? 0 : x < 0.5 ? 1 : x < 0.95 ? 2 + Math.floor(rnd() * 6) : 8 + Math.floor(rnd() * 6);
          // Las reservas lejanas fallan más.
          const noShow = rnd() < (anticipacion > 7 ? 0.22 : anticipacion >= 2 ? 0.13 : 0.07);
          const cancelada = !noShow && rnd() < 0.04;
          const entra = !noShow && !cancelada;
          out.push({
            id: `h${++seq}`,
            memberId: member.id,
            unitId: unit.id,
            day,
            block: block.id,
            status: cancelada ? "cancelada" : noShow ? "no_show" : "completada",
            checkInMin: entra ? block.startMin + Math.floor(rnd() * 38) : undefined,
            checkOutMin: entra ? Math.min(block.endMin + 10, block.endMin - 25 + Math.floor(rnd() * 35)) : undefined,
            method: entra ? (rnd() < 0.62 ? "nfc" : "qr") : undefined,
            anticipacion,
          });
        }
      }
    }
  }
  return out;
});

/** Anticipación de una reserva de la semana de la demo (no la guarda data.ts): estable por id. */
export function anticipacionDe(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  const x = (Math.abs(h) % 100) / 100;
  return x < 0.2 ? 0 : x < 0.5 ? 1 : x < 0.95 ? 2 + (Math.abs(h) % 6) : 8 + (Math.abs(h) % 5);
}

/* ------------------------------------------------------------------ accesos */

const TERMINALES = ["Recepción Edificio Hub", "Recepción Edificio Empleo"];

/**
 * Accesos en la puerta: la entrada y la salida de cada reserva con llegada (historia y semana
 * de la demo, hasta las 10:24 de hoy) y, cada día, algunos rechazos y excepciones.
 */
export const accesosDemo = una((): AccesoDemo[] => {
  const rnd = mulberry32(7_000);
  const out: AccesoDemo[] = [];
  const latenciaDe = (m: MetodoAcceso) =>
    Math.round((m === "nfc" ? 0.4 + rnd() * 1.1 : m === "qr" ? 1.1 + rnd() * 2.4 : 3.5 + rnd() * 5.5) * 10) / 10;
  const reservas: Reservation[] = [...reservasHistoria(), ...BASE_RESERVATIONS];
  for (const r of reservas) {
    if (r.checkInMin === undefined) continue;
    const off = dayOffset(r.day);
    if (off > 0 || (off === 0 && r.checkInMin > NOW_MIN)) continue;
    // Uno de cada nueve entra dando su RUT en el mesón (sin teléfono o sin la app abierta).
    const metodo: MetodoAcceso = rnd() < 0.11 ? "rut" : (r.method ?? "qr");
    const terminal = r.unitId.startsWith("sala") || r.unitId === "entrevistas" ? TERMINALES[1] : TERMINALES[0];
    const enCola = off < 0 && rnd() < 0.015;
    out.push({ memberId: r.memberId, day: r.day, min: r.checkInMin, sentido: "entrada", resultado: "aprobado", metodo, latencia: latenciaDe(metodo), enCola, terminal });
    if (r.checkOutMin !== undefined && (off < 0 || r.checkOutMin <= NOW_MIN)) {
      out.push({ memberId: r.memberId, day: r.day, min: r.checkOutMin, sentido: "salida", resultado: "aprobado", metodo, latencia: latenciaDe(metodo), enCola, terminal });
    }
  }
  // Rechazos del día: sin reserva (a veces con excepción), sin enrolar y sin capacitación.
  for (let off = PRIMER_DIA; off <= 0; off++) {
    const day = dayKey(off);
    if (!BLOCKS.some((b) => isOpen(day, b.id))) continue;
    const n = 2 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const min = 8 * 60 + Math.floor(rnd() * (off === 0 ? NOW_MIN - 8 * 60 : 11 * 60));
      const m = elegir(
        MEMBERS.filter((x) => activoEl(x, off)),
        rnd,
      );
      const x = rnd();
      const resultado: ResultadoAcceso = !m.verified ? "no_enrolado" : x < 0.75 ? "sin_reserva" : x < 0.9 ? "sin_capacitacion" : "atrasado";
      const metodo: MetodoAcceso = rnd() < 0.5 ? "qr" : rnd() < 0.5 ? "nfc" : "rut";
      const terminal = elegir(TERMINALES, rnd);
      out.push({ memberId: m.id, day, min, sentido: "entrada", resultado, metodo, latencia: latenciaDe(metodo), enCola: false, terminal });
      if (resultado === "sin_reserva" && rnd() < 0.45) {
        out.push({ memberId: m.id, day, min: min + 1, sentido: "entrada", resultado: "excepcion", metodo, latencia: latenciaDe(metodo), enCola: false, terminal });
      }
    }
  }
  return out.sort((a, b) => (a.day === b.day ? a.min - b.min : a.day < b.day ? -1 : 1));
});

/* ------------------------------------------------------------------ máquinas */

/** Usos de máquinas en la historia y en los días ya pasados de la semana de la demo. */
export const usosHistoria = una((): UsoMaquinaDemo[] => {
  const rnd = mulberry32(1_881);
  const out: UsoMaquinaDemo[] = [];
  let seq = 0;
  for (let off = PRIMER_DIA; off <= -1; off++) {
    const day = dayKey(off);
    const activos = MEMBERS.filter((m) => activoEl(m, off));
    for (const m of MACHINES) {
      const inicios = startTimes(m.space, day);
      if (!inicios.length) continue;
      const n = rnd() < 0.3 ? 0 : rnd() < 0.6 ? 1 : 2;
      // Sin superponerse: la siguiente reserva parte después de que termina la anterior.
      let desde = 0;
      for (let i = 0; i < n; i++) {
        const libres = inicios.filter((x) => x >= desde);
        if (!libres.length) break;
        const startMin = libres[Math.min(libres.length - 1, Math.floor(rnd() * Math.min(3, libres.length)))];
        const hours = m.runsOvernight && rnd() < 0.25 ? 4 + Math.floor(rnd() * 4) : 1 + Math.floor(rnd() * 3);
        desde = startMin + hours * 60 + 30;
        const x = rnd();
        const motivo = x < 0.08 ? "atraso" : x < 0.12 ? "usuario" : null;
        out.push({
          id: `hm${++seq}`,
          memberId: elegir(activos, rnd).id,
          machineId: m.id,
          day,
          startMin,
          hours,
          estado: motivo ? "cancelada" : "confirmada",
          motivo,
          entro: !motivo,
        });
      }
    }
  }
  return out;
});

/* ------------------------------------------------------------------ actividades */

const TIPOS: ActividadDemo["tipo"][] = ["charla", "taller", "charla", "curso"];

/** Tres actividades por semana en la historia, con su lista y la asistencia marcada. */
export const actividadesHistoria = una((): ActividadDemo[] => {
  const rnd = mulberry32(3_303);
  const out: ActividadDemo[] = [];
  let seq = 0;
  for (let off = PRIMER_DIA; off <= -7; off++) {
    const day = dayKey(off);
    const wd = weekdayOf(day);
    if (![2, 3, 4].includes(wd)) continue;
    const base = TALKS[(seq + wd) % TALKS.length];
    const tipo = TIPOS[seq % TIPOS.length];
    const enCharlas = tipo === "charla";
    const capacidad = enCharlas ? 40 + Math.floor(rnd() * 21) : 12;
    const block: BlockId = elegir(["b12", "b16", "b18"] as const, rnd);
    const pool = barajar(
      MEMBERS.filter((m) => activoEl(m, off)),
      rnd,
    );
    const demanda = Math.round(capacidad * (0.55 + rnd() * 0.6));
    const inscripciones: ActividadDemo["inscripciones"] = [];
    pool.slice(0, demanda).forEach((m, i) => {
      if (i < capacidad) {
        const cancelo = rnd() < 0.06;
        inscripciones.push({ memberId: m.id, estado: cancelo ? "cancelada" : "inscrita", asistencia: cancelo ? null : rnd() < 0.72 ? "asistio" : "no_asistio", subio: false });
      } else {
        // Lista de espera: algunos suben cuando otro cancela.
        const subio = rnd() < 0.35;
        inscripciones.push({ memberId: m.id, estado: subio ? "inscrita" : "espera", asistencia: subio ? (rnd() < 0.7 ? "asistio" : "no_asistio") : null, subio });
      }
    });
    out.push({
      id: `h-act-${++seq}`,
      titulo: base.title,
      tipo,
      trainerId: base.trainerId,
      unitId: enCharlas ? "charlas" : "sala-1",
      day,
      block,
      capacidad,
      inscripciones,
    });
  }
  return out;
});

/** Una sesión de cada capacitación cada dos semanas, con asistencia y aprobaciones. */
export const sesionesHistoria = una((): SesionDemo[] => {
  const rnd = mulberry32(4_404);
  const out: SesionDemo[] = [];
  for (let semana = 0; semana < DIAS_HISTORIA / 7; semana += 2) {
    TRAINING_KINDS.forEach((k, i) => {
      const off = PRIMER_DIA + semana * 7 + 1 + i;
      const day = dayKey(off);
      if (weekdayOf(day) === 0) return;
      const pool = barajar(
        MEMBERS.filter((m) => activoEl(m, off)),
        rnd,
      );
      const capacity = k.id === "costura" ? 10 : 6;
      const n = 3 + Math.floor(rnd() * (capacity - 2));
      out.push({
        id: `h-cap-${k.id}-${semana}`,
        kind: k.id,
        day,
        startMin: 600,
        endMin: 720,
        place: k.space === "textil" ? "Sala vitrina" : "Lab881",
        capacity,
        inscritos: pool.slice(0, n).map((m) => {
          const asistio = rnd() < 0.85;
          return { memberId: m.id, asistio, aprobada: asistio && rnd() < 0.9 };
        }),
      });
    });
  }
  return out;
});
