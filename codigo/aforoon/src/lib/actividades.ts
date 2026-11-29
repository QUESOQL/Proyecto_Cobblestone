/**
 * Actividades del Hub (charlas, talleres, cursos y otras), como las devuelven actividades()
 * y actividades_admin() de la migración 0015. Las fechas vienen en ISO; se muestran en la
 * hora de Santiago.
 */
import { formatDay, formatMin } from "@/lib/data";
import { toSantiago } from "@/lib/supabase";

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
  inscritos: number;
  /** Si quien llama está inscrito (falso sin sesión). */
  inscrito: boolean;
  /** Solo en actividades_admin(). */
  asistentes?: number | null;
  nota?: number | null;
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
};
