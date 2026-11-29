/**
 * Actividades del Hub (charlas, talleres, cursos y otras), como las devuelven actividades()
 * y actividades_admin() de la migración 0015. Las fechas vienen en ISO; se muestran en la
 * hora de Santiago.
 */
import { NOW_MIN, TODAY, formatDay, formatMin } from "@/lib/data";
import { desdeSantiago, toSantiago } from "@/lib/supabase";
import type { PersonaVista } from "@/components/recepcion/persona";

export type TipoActividad = "charla" | "taller" | "curso" | "otro";

export interface Actividad {
  id: string;
  tipo: TipoActividad;
  titulo: string;
  descripcion: string;
  tema: string;
  responsable: string;
  unidad_id: string;
  lugar: string;
  inicio: string;
  fin: string;
  capacidad: number;
  gratuita: boolean;
  precio: string;
  requisitos: string;
  estado: "programada" | "cancelada";
  motivo_cancelacion: string | null;
  /** Cupos tomados (las inscritas; la fila de espera no cuenta). */
  inscritos: number;
  /** Cuántas esperan un cupo (0016). */
  en_espera: number;
  /** Si quien llama tiene cupo o entró como excepcional (falso sin sesión). */
  inscrito: boolean;
  /** Estado de quien llama, o nulo si no está (o canceló). */
  mi_estado: EstadoInscripcion | null;
  /** Puesto en la fila de espera (1 = la siguiente en subir). */
  puesto: number | null;
  /** Solo en actividades_admin(). */
  asistentes?: number | null;
  nota?: number | null;
  asistieron?: number;
  no_asistieron?: number;
  cancelaron?: number;
  excepcionales?: number;
  sin_marcar?: number;
}

/** inscrita: tiene cupo · espera: en la fila · cancelada · excepcional: entró sin cupo. */
export type EstadoInscripcion = "inscrita" | "espera" | "cancelada" | "excepcional";

/** Una fila de inscritos_actividad() (0016). */
export type Inscrito = PersonaVista & {
  inscrita_at: string;
  estado: EstadoInscripcion;
  origen: "app" | "recepcion";
  asistencia: "asistio" | "no_asistio" | null;
  puesto: number | null;
  promovida: boolean;
  /** Si la asistencia se marcó al entrar al Hub, con qué (0017). */
  llego_por?: "qr" | "nfc" | "rut" | null;
};

/**
 * La hora del Hub en milisegundos: el reloj de la demo (siempre las 10:24 de hoy, igual que
 * ahora() en el servidor), para que la app decida lo mismo que la base.
 */
export function ahoraHub(): number {
  return Date.parse(desdeSantiago(TODAY, NOW_MIN));
}

/** Ya empezó (la inscripción y las bajas se cierran). */
export function comenzada(a: Pick<Actividad, "inicio">): boolean {
  return Date.parse(a.inicio) <= ahoraHub();
}

/** Ya terminó. */
export function terminada(a: Pick<Actividad, "fin">): boolean {
  return Date.parse(a.fin) <= ahoraHub();
}

/** La lista de asistencia se pasa desde una hora antes del inicio (lista_abierta en 0016). */
export function listaAbierta(a: Pick<Actividad, "inicio">): boolean {
  return ahoraHub() >= Date.parse(a.inicio) - 3_600_000;
}

export const TIPOS_ACTIVIDAD: readonly { id: TipoActividad; nombre: string }[] = [
  { id: "charla", nombre: "Charla" },
  { id: "taller", nombre: "Taller" },
  { id: "curso", nombre: "Curso" },
  { id: "otro", nombre: "Otra actividad" },
];

export function nombreTipo(t: TipoActividad): string {
  return TIPOS_ACTIVIDAD.find((x) => x.id === t)?.nombre ?? "Actividad";
}

/** "14:30–16:30" en hora de Santiago. */
export function horario(a: Pick<Actividad, "inicio" | "fin">): string {
  return `${formatMin(toSantiago(a.inicio).min)}–${formatMin(toSantiago(a.fin).min)}`;
}

/** Día de la actividad (YYYY-MM-DD) en Santiago. */
export function diaDe(a: Pick<Actividad, "inicio">): string {
  return toSantiago(a.inicio).day;
}

/** "Hoy", "Mañana" o "jueves 4 dic". */
export function fechaCorta(a: Pick<Actividad, "inicio">): string {
  return formatDay(diaDe(a));
}

export function cuposLibres(a: Pick<Actividad, "capacidad" | "inscritos">): number {
  return Math.max(0, a.capacidad - a.inscritos);
}

/** Mensajes de los códigos de error de las funciones de actividades. */
export const ERRORES_ACTIVIDAD: Record<string, string> = {
  sin_permiso: "Solo administración puede crear o cambiar actividades.",
  sin_enrolar: "Termina tu registro para inscribirte.",
  titulo_vacio: "Escribe el nombre de la actividad.",
  tipo_invalido: "Elige el tipo de actividad.",
  horario_invalido: "Revisa el horario: el término debe ser después del inicio y durar hasta 12 horas.",
  horario_pasado: "La actividad tiene que empezar más adelante.",
  datos_invalidos: "Revisa la fecha, el horario y el cupo.",
  sala_inexistente: "Elige un lugar.",
  capacidad_invalida: "El cupo debe ser de al menos 1 persona.",
  capacidad_sala: "El cupo supera la capacidad del lugar.",
  capacidad_menor_inscritos: "Ya hay más inscritos que ese cupo.",
  sala_ocupada: "Ese lugar ya tiene otra actividad en ese horario.",
  actividad_inexistente: "La actividad ya no existe o ya estaba cancelada.",
  actividad_cancelada: "Esta actividad fue cancelada.",
  actividad_comenzada: "La actividad ya empezó.",
  charla_llena: "No quedan cupos.",
  charla_inexistente: "La actividad ya no existe.",
  persona_inexistente: "Esa persona ya no está registrada.",
  lista_cerrada: "La asistencia se marca desde una hora antes del inicio.",
  sin_inscripcion: "Esa persona no tiene cupo en la actividad. Déjala entrar como excepción.",
  ya_inscrita: "Esa persona ya tiene cupo: marca su asistencia.",
  actividad_terminada: "La actividad ya terminó.",
  sin_turno: "El turno se cerró. Vuelve a ingresar tu PIN.",
};
