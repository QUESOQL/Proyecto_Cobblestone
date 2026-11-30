/*
 * Fase 6 · validar sin internet. El terminal guarda la copia del día (copia_del_dia, 0018) y,
 * si se corta la conexión, decide aquí lo mismo que registrar_acceso decidiría en el servidor:
 * reserva del bloque en curso, actividad por empezar o en curso, reserva de máquina (con su
 * capacitación y el retraso de 20 minutos). Cada acceso queda en una cola que se sube con
 * sincronizar_acceso cuando vuelve internet.
 *
 * Nada de este archivo toca la red ni React: recibe la copia y la hora, y devuelve resultados
 * nuevos sin modificar los que recibe.
 */

import { periodo, verificarAF2, type LecturaAF2 } from "./af2";
import type { PersonaVista } from "@/components/recepcion/persona";

export type Sentido = "entrada" | "salida";
export type Metodo = "nfc" | "qr" | "rut";
export type Resultado = "aprobado" | "sin_reserva" | "no_enrolado" | "excepcion" | "sin_capacitacion" | "atrasado";

/** Lo que el terminal muestra de un acceso (vista_acceso en 0007 y 0017). */
export interface VistaAcceso {
  acceso_id: string;
  resultado: Resultado;
  sentido: Sentido;
  metodo: Metodo;
  latencia: number | null;
  persona: PersonaVista;
  destino: string | null;
  detalle_destino: string | null;
  proxima: { destino: string; horario: string } | null;
  /** La actividad por la que entró; su asistencia quedó marcada (0017). */
  actividad?: { id: string; titulo: string; lugar: string; horario: string } | null;
  /** Para "sin reserva": la actividad que empieza ahora y en cuya lista de espera está. */
  espera?: { id: string; titulo: string; puesto: number; horario: string } | null;
  /** Se validó con la copia del día y espera subirse. */
  en_cola?: boolean;
}

export interface CopiaDia {
  generada_at: string;
  /** Hora del servidor (ms) al generar la copia: corrige el reloj del terminal. */
  servidor_ms: number;
  /** Hora del terminal (ms) al recibirla. La agrega el terminal. */
  recibida_ms: number;
  reloj: { dia: string; minuto: number; demo: boolean };
  bloques: { id: string; inicio: string; fin: string }[];
  reservas: { persona_id: string; bloque_id: string; destino: string; zona_id: string; entro: boolean }[];
  maquinas: { persona_id: string; destino: string; inicio: string; fin: string; horario: string; entro: boolean; capacitada: boolean }[];
  actividades: {
    persona_id: string;
    id: string;
    titulo: string;
    lugar: string;
    inicio: string;
    fin: string;
    horario: string;
    estado: "inscrita" | "excepcional" | "espera";
    puesto: number | null;
  }[];
  qr: { cid: string; persona_id: string; clave: JsonWebKey; ultimo_t: number }[];
  tarjetas: { huella: string; persona_id: string }[];
  personas: PersonaVista[];
}

/** Un acceso validado sin internet, tal como se sube con sincronizar_acceso. */
export interface AccesoEnCola {
  id: string;
  persona_id: string;
  nombre: string;
  metodo: Metodo;
  sentido: Sentido;
  resultado: Resultado;
  ocurrido_at: string;
  latencia: number | null;
  cid?: string;
  t?: number;
  huella?: string;
}

/** La hora del Hub: día y minuto en Santiago, y el instante (ms) en que ocurre el acceso. */
export interface HoraHub {
  dia: string;
  minuto: number;
  ms: number;
}

const MIN = 60_000;
const MINUTOS_ANTES_ACTIVIDAD = 10;
const MINUTOS_ATRASO = 20;
const HORA_ANTES_MAQUINA = 60;

const aMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const ms = (iso: string) => new Date(iso).getTime();

/** El bloque de 2 h en que cae un minuto del día, si lo hay. */
export function bloqueDe(copia: CopiaDia, minuto: number) {
  return copia.bloques.find((b) => aMin(b.inicio) <= minuto && minuto < aMin(b.fin)) ?? null;
}

const personaDe = (copia: CopiaDia, id: string) => copia.personas.find((p) => p.persona_id === id) ?? null;

/** Reglas de registrar_acceso (0017) aplicadas a la copia. */
function decidir(copia: CopiaDia, persona: PersonaVista, sentido: Sentido, hora: HoraHub) {
  const bloque = bloqueDe(copia, hora.minuto);
  const res = bloque ? copia.reservas.find((r) => r.persona_id === persona.persona_id && r.bloque_id === bloque.id) : undefined;
  const enVentana = (inicio: string, fin: string, antes: number) => hora.ms >= ms(inicio) - antes * MIN && hora.ms < ms(fin);
  const primera = <T extends { inicio: string }>(xs: T[]) => [...xs].sort((a, b) => ms(a.inicio) - ms(b.inicio))[0];

  const act =
    sentido === "entrada"
      ? primera(
          copia.actividades.filter(
            (a) => a.persona_id === persona.persona_id && a.estado !== "espera" && enVentana(a.inicio, a.fin, MINUTOS_ANTES_ACTIVIDAD),
          ),
        )
      : undefined;
  const maq =
    !res && !act && sentido === "entrada"
      ? primera(copia.maquinas.filter((m) => m.persona_id === persona.persona_id && enVentana(m.inicio, m.fin, HORA_ANTES_MAQUINA)))
      : undefined;

  let resultado: Resultado = "aprobado";
  if (!persona.verificada) resultado = "no_enrolado";
  else if (maq && !maq.entro && hora.ms > ms(maq.inicio) + MINUTOS_ATRASO * MIN) resultado = "atrasado";
  else if (maq && !maq.capacitada) resultado = "sin_capacitacion";
  else if (!res && !maq && !act && sentido === "entrada") resultado = "sin_reserva";
  return { bloque, res, act, maq, resultado };
}

/**
 * Valida un acceso con la copia del día. Devuelve lo que el terminal muestra, el acceso para la
 * cola y la copia actualizada (la reserva o la máquina quedan marcadas como "entró"). Nulo si la
 * persona no está en la copia.
 */
export function validarLocal(
  copia: CopiaDia,
  personaId: string,
  metodo: Metodo,
  sentido: Sentido,
  hora: HoraHub,
  extra: Pick<AccesoEnCola, "cid" | "t" | "huella"> & { latencia?: number | null } = {},
): { vista: VistaAcceso; acceso: AccesoEnCola; copia: CopiaDia } | null {
  const persona = personaDe(copia, personaId);
  if (!persona) return null;
  const { bloque, res, act, maq, resultado } = decidir(copia, persona, sentido, hora);
  const id = crypto.randomUUID();

  const proximaRes = copia.reservas
    .filter((r) => r.persona_id === personaId)
    .map((r) => ({ r, b: copia.bloques.find((b) => b.id === r.bloque_id) }))
    .filter((x) => x.b && aMin(x.b.inicio) > hora.minuto)
    .sort((a, b) => aMin(a.b!.inicio) - aMin(b.b!.inicio))[0];
  const espera =
    resultado === "sin_reserva"
      ? copia.actividades.find(
          (a) => a.persona_id === personaId && a.estado === "espera" && hora.ms >= ms(a.inicio) - MINUTOS_ANTES_ACTIVIDAD * MIN && hora.ms < ms(a.fin),
        )
      : undefined;
  const aprobado = resultado === "aprobado";

  const vista: VistaAcceso = {
    acceso_id: id,
    resultado,
    sentido,
    metodo,
    latencia: extra.latencia ?? null,
    persona,
    destino: res?.destino ?? maq?.destino ?? null,
    detalle_destino: res && bloque ? `${bloque.inicio}–${bloque.fin}` : (maq?.horario ?? null),
    proxima: proximaRes ? { destino: proximaRes.r.destino, horario: `${proximaRes.b!.inicio}–${proximaRes.b!.fin}` } : null,
    actividad: aprobado && act ? { id: act.id, titulo: act.titulo, lugar: act.lugar, horario: act.horario } : null,
    espera: espera ? { id: espera.id, titulo: espera.titulo, puesto: espera.puesto ?? 0, horario: espera.horario } : null,
    en_cola: true,
  };
  const acceso: AccesoEnCola = {
    id,
    persona_id: personaId,
    nombre: persona.nombre,
    metodo,
    sentido,
    resultado,
    ocurrido_at: new Date(hora.ms).toISOString(),
    latencia: extra.latencia ?? null,
    cid: extra.cid,
    t: extra.t,
    huella: extra.huella,
  };

  const nueva: CopiaDia = {
    ...copia,
    reservas: aprobado && res && sentido === "entrada" ? copia.reservas.map((r) => (r === res ? { ...r, entro: true } : r)) : copia.reservas,
    maquinas:
      resultado === "atrasado"
        ? copia.maquinas.filter((m) => m !== maq)
        : aprobado && maq
          ? copia.maquinas.map((m) => (m === maq ? { ...m, entro: true } : m))
          : copia.maquinas,
  };
  return { vista, acceso, copia: nueva };
}

/** Ingreso por excepción sin internet (permitir_excepcion, 0006). */
export function excepcionLocal(copia: CopiaDia, personaId: string, metodo: Metodo, hora: HoraHub): { vista: VistaAcceso; acceso: AccesoEnCola } | null {
  const persona = personaDe(copia, personaId);
  if (!persona) return null;
  const id = crypto.randomUUID();
  return {
    vista: { acceso_id: id, resultado: "excepcion", sentido: "entrada", metodo, latencia: null, persona, destino: null, detalle_destino: null, proxima: null, en_cola: true },
    acceso: { id, persona_id: personaId, nombre: persona.nombre, metodo, sentido: "entrada", resultado: "excepcion", ocurrido_at: new Date(hora.ms).toISOString(), latencia: null },
  };
}

/**
 * Reconoce un QR AF2 con la copia: clave pública guardada, firma, periodo de 30 s (±1, con la
 * hora corregida) y un solo uso. Devuelve la persona y la copia con el periodo gastado, o el
 * código de rechazo (los mismos de acceso_qr).
 */
export async function reconocerQR(
  copia: CopiaDia,
  lectura: LecturaAF2,
  ahoraMs: number,
): Promise<{ personaId: string; copia: CopiaDia } | { rechazo: "qr_desconocido" | "firma_invalida" | "qr_vencido" | "qr_reutilizado" }> {
  const qr = copia.qr.find((q) => q.cid === lectura.cid);
  if (!qr) return { rechazo: "qr_desconocido" };
  if (!(await verificarAF2(qr.clave, lectura))) return { rechazo: "firma_invalida" };
  if (Math.abs(periodo(ahoraMs) - lectura.t) > 1) return { rechazo: "qr_vencido" };
  if (lectura.t <= qr.ultimo_t) return { rechazo: "qr_reutilizado" };
  return { personaId: qr.persona_id, copia: gastarQR(copia, lectura.cid, lectura.t) };
}

/** Marca un periodo como usado (también después de un acceso con internet). */
export function gastarQR(copia: CopiaDia, cid: string, t: number): CopiaDia {
  return { ...copia, qr: copia.qr.map((q) => (q.cid === cid ? { ...q, ultimo_t: Math.max(q.ultimo_t, t) } : q)) };
}

/** "E3:A9:EE:E3" → "E3A9EEE3"; nulo si no son 4, 7 o 10 bytes (uid_normalizado, 0012). */
export function uidNormalizado(uid: string): string | null {
  const u = uid.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  return [8, 14, 20].includes(u.length) ? u : null;
}

/** La misma huella que huella_copia() en la 0018: SHA-256 de "aforoon-uid:" + UID. */
export async function huellaTarjeta(uid: string): Promise<string | null> {
  const u = uidNormalizado(uid);
  if (!u) return null;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`aforoon-uid:${u}`)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** La persona dueña de una tarjeta según la copia. */
export function reconocerTarjeta(copia: CopiaDia, huella: string): string | null {
  return copia.tarjetas.find((t) => t.huella === huella)?.persona_id ?? null;
}

const sinTildes = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Búsqueda por nombre entre las personas de la copia (sin internet no se busca por documento). */
export function buscarEnCopia(copia: CopiaDia, texto: string): PersonaVista[] {
  const partes = sinTildes(texto).split(/\s+/).filter(Boolean);
  if (!partes.length) return [];
  return copia.personas.filter((p) => partes.every((x) => sinTildes(p.nombre).includes(x))).slice(0, 20);
}

/** Quienes tienen reserva en el bloque en curso y todavía no entran. */
export function pendientesEnCopia(copia: CopiaDia, minuto: number) {
  const bloque = bloqueDe(copia, minuto);
  if (!bloque) return { bloque: null, pendientes: [] };
  const pendientes = copia.reservas
    .filter((r) => r.bloque_id === bloque.id && !r.entro)
    .flatMap((r) => {
      const persona = personaDe(copia, r.persona_id);
      return persona ? [{ reserva_id: `${r.persona_id}:${r.bloque_id}`, destino: r.destino, persona }] : [];
    })
    .sort((a, b) => a.persona.nombre.localeCompare(b.persona.nombre, "es"));
  return { bloque, pendientes };
}

/** ¿El error de Supabase es por falta de conexión (y no una regla que rechazó la llamada)? */
export function esSinConexion(error: { message?: string; code?: string; name?: string } | null | undefined): boolean {
  if (!error) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (error.code) return false;
  return /fetch|network|load failed|abort|timeout|retryable/i.test(`${error.name ?? ""} ${error.message ?? ""}`);
}
