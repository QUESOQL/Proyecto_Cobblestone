"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { desdeSantiago, supabase, toSantiago } from "@/lib/supabase";
import { esSinConexion, gastarQR, type AccesoEnCola, type CopiaDia, type HoraHub } from "@/lib/sin-internet";

/*
 * La copia del día y la cola de accesos del terminal (fase 6). Las dos viven en el
 * almacenamiento del navegador para sobrevivir a una recarga sin internet; se borran al
 * cerrar el turno. Con internet, la copia se renueva cada 2 minutos; sin internet, se prueba
 * la conexión cada 15 segundos y, al volver, se sube la cola en orden.
 */

const CLAVE_COPIA = "aforoon.terminal.copia";
const CLAVE_COLA = "aforoon.terminal.cola";
const REFRESCO_EN_LINEA_MS = 2 * 60_000;
const REFRESCO_SIN_RED_MS = 15_000;
/** Cuánto se espera a la red antes de validar con la copia (la meta es menos de 7 s). */
export const ESPERA_RED_MS = 4_000;

/** Errores de sincronizar_acceso por los que el acceso no se sube nunca (se descarta). */
const SIN_ARREGLO = new Set(["datos_invalidos", "fuera_de_plazo", "persona_inexistente"]);

function leer<T>(clave: string): T | null {
  try {
    const texto = localStorage.getItem(clave);
    return texto ? (JSON.parse(texto) as T) : null;
  } catch {
    return null;
  }
}

function guardar(clave: string, valor: unknown): void {
  try {
    if (valor == null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Sin espacio: la copia sigue en memoria mientras la página esté abierta.
  }
}

/** Instante real corregido con la hora del servidor. */
export const ahoraReal = (copia: CopiaDia, ahora = Date.now()) => ahora + (copia.servidor_ms - copia.recibida_ms);

/** La hora del Hub según la copia: la de la demo (10:24) si estaba activa, o la real corregida. */
export function horaDe(copia: CopiaDia, ahora = Date.now()): HoraHub {
  if (copia.reloj.demo) {
    return { dia: copia.reloj.dia, minuto: copia.reloj.minuto, ms: new Date(desdeSantiago(copia.reloj.dia, copia.reloj.minuto)).getTime() };
  }
  const ms = ahoraReal(copia, ahora);
  const s = toSantiago(new Date(ms).toISOString());
  return { dia: s.day, minuto: s.min, ms };
}

/** ¿La copia es de hoy? Una de ayer no sirve para validar. */
export const copiaVigente = (copia: CopiaDia | null): copia is CopiaDia =>
  !!copia && copia.reloj.dia === toSantiago(new Date(ahoraReal(copia)).toISOString()).day;

export interface SinInternet {
  enLinea: boolean;
  copia: CopiaDia | null;
  cola: AccesoEnCola[];
  sincronizando: boolean;
  /** Accesos que el servidor rechazó al subirlos (por ejemplo, de hace más de un día). */
  descartados: number;
  copiaActual: () => CopiaDia | null;
  guardarCopia: (c: CopiaDia) => void;
  encolar: (a: AccesoEnCola) => void;
  /** El QR se usó con internet: el mismo código no vale después sin internet. */
  gastarQR: (cid: string, t: number) => void;
  marcarSinConexion: () => void;
  sincronizar: () => Promise<number>;
  /** Al cerrar el turno: borra la copia y la cola (solo si la cola está vacía). */
  olvidar: () => boolean;
}

export function useSinInternet(): SinInternet {
  const [enLinea, setEnLinea] = useState(true);
  const [copia, setCopia] = useState<CopiaDia | null>(null);
  const [cola, setCola] = useState<AccesoEnCola[]>([]);
  const [sincronizando, setSincronizando] = useState(false);
  const [descartados, setDescartados] = useState(0);
  const copiaRef = useRef<CopiaDia | null>(null);
  const colaRef = useRef<AccesoEnCola[]>([]);
  const enLineaRef = useRef(true);
  const subiendo = useRef(false);

  const guardarCopia = useCallback((c: CopiaDia | null) => {
    copiaRef.current = c;
    setCopia(c);
    guardar(CLAVE_COPIA, c);
  }, []);

  const ponerCola = useCallback((c: AccesoEnCola[]) => {
    colaRef.current = c;
    setCola(c);
    guardar(CLAVE_COLA, c);
  }, []);

  const ponerEnLinea = useCallback((v: boolean) => {
    enLineaRef.current = v;
    setEnLinea(v);
  }, []);

  const descargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("copia_del_dia").abortSignal(AbortSignal.timeout(ESPERA_RED_MS * 2));
    if (error) {
      if (esSinConexion(error)) ponerEnLinea(false);
      return;
    }
    ponerEnLinea(true);
    // Lo que ya se gastó sin internet (QR) se conserva aunque la copia nueva no lo traiga aún.
    let nueva: CopiaDia = { ...(data as Omit<CopiaDia, "recibida_ms">), recibida_ms: Date.now() };
    for (const q of copiaRef.current?.qr ?? []) nueva = gastarQR(nueva, q.cid, q.ultimo_t);
    guardarCopia(nueva);
  }, [guardarCopia, ponerEnLinea]);

  const sincronizar = useCallback(async () => {
    if (subiendo.current) return colaRef.current.length;
    subiendo.current = true;
    setSincronizando(true);
    try {
      while (colaRef.current.length) {
        const a = colaRef.current[0];
        const { error } = await supabase
          .rpc("sincronizar_acceso", {
            p_id: a.id,
            p_persona: a.persona_id,
            p_metodo: a.metodo,
            p_sentido: a.sentido,
            p_resultado: a.resultado,
            p_ocurrido_at: a.ocurrido_at,
            p_latencia: a.latencia,
            p_cid: a.cid ?? null,
            p_t: a.t ?? null,
            p_huella: a.huella ?? null,
          })
          .abortSignal(AbortSignal.timeout(ESPERA_RED_MS * 2));
        if (error && esSinConexion(error)) {
          ponerEnLinea(false);
          break;
        }
        // Sin turno se espera al próximo PIN; otro error inesperado se reintenta en el próximo ciclo.
        if (error && !SIN_ARREGLO.has(error.message)) break;
        if (error) setDescartados((n) => n + 1);
        ponerEnLinea(true);
        ponerCola(colaRef.current.filter((x) => x.id !== a.id));
      }
    } finally {
      subiendo.current = false;
      setSincronizando(false);
    }
    if (!colaRef.current.length && enLineaRef.current) await descargar();
    return colaRef.current.length;
  }, [descargar, ponerCola, ponerEnLinea]);

  const ciclo = useCallback(async () => {
    if (colaRef.current.length) await sincronizar();
    else await descargar();
  }, [descargar, sincronizar]);

  // Al abrir: lo guardado (por si se recargó sin internet) y, después, la copia nueva.
  useEffect(() => {
    const guardada = leer<CopiaDia>(CLAVE_COPIA);
    copiaRef.current = guardada;
    setCopia(guardada);
    const enCola = leer<AccesoEnCola[]>(CLAVE_COLA) ?? [];
    colaRef.current = enCola;
    setCola(enCola);
    if (!navigator.onLine) ponerEnLinea(false);
    void ciclo();
  }, [ciclo, ponerEnLinea]);

  useEffect(() => {
    const id = setInterval(() => void ciclo(), enLinea ? REFRESCO_EN_LINEA_MS : REFRESCO_SIN_RED_MS);
    return () => clearInterval(id);
  }, [ciclo, enLinea]);

  useEffect(() => {
    const alVolver = () => void ciclo();
    const alPerder = () => ponerEnLinea(false);
    window.addEventListener("online", alVolver);
    window.addEventListener("offline", alPerder);
    return () => {
      window.removeEventListener("online", alVolver);
      window.removeEventListener("offline", alPerder);
    };
  }, [ciclo, ponerEnLinea]);

  const copiaActual = useCallback(() => copiaRef.current, []);
  const encolar = useCallback((a: AccesoEnCola) => ponerCola([...colaRef.current, a]), [ponerCola]);
  const gastar = useCallback(
    (cid: string, t: number) => {
      if (copiaRef.current) guardarCopia(gastarQR(copiaRef.current, cid, t));
    },
    [guardarCopia],
  );
  const marcarSinConexion = useCallback(() => ponerEnLinea(false), [ponerEnLinea]);
  const olvidar = useCallback(() => {
    if (colaRef.current.length) return false;
    guardarCopia(null);
    ponerCola([]);
    return true;
  }, [guardarCopia, ponerCola]);

  return { enLinea, copia, cola, sincronizando, descartados, copiaActual, guardarCopia, encolar, gastarQR: gastar, marcarSinConexion, sincronizar, olvidar };
}
