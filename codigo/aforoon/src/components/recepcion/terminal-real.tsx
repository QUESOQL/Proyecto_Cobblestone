"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Nfc, Search, UserPlus } from "lucide-react";
import { TIPOS_DOCUMENTO, documentoValido, nombreDocumento, type TipoDocumento } from "@/lib/documento";
import { leerAF2, verificarAF2 } from "@/lib/af2";
import { supabase } from "@/lib/supabase";
import { Avatar, Button, CapacityTrack, Field, TopBar, Wordmark, cx } from "@/components/ui";
import type { Turno } from "./inicio-turno";
import { LectorQR } from "./lector-qr";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";
import { PanelLector, useLector } from "./panel-lector";
import { FichaPersona } from "./ficha-persona";
import { NuevaPersona } from "./nueva-persona";
import { ActividadesHoy } from "./actividades-hoy";
import { ERRORES_ACTIVIDAD } from "@/lib/actividades";
import { ERRORES_PERSONA, docDe, type PersonaVista } from "./persona";
import { ERRORES_LECTURA, type LecturaBLE } from "@/lib/lector/protocolo-ble";
import {
  buscarEnCopia,
  esSinConexion,
  excepcionLocal,
  huellaTarjeta,
  pendientesEnCopia,
  reconocerQR,
  reconocerTarjeta,
  validarLocal,
  type Metodo,
  type Sentido,
  type VistaAcceso,
} from "@/lib/sin-internet";
import type { LecturaAF2 } from "@/lib/af2";
import { ESPERA_RED_MS, ahoraReal, copiaVigente, horaDe, useSinInternet } from "./use-sin-internet";
import { COPIA, ERRORES, FUERA_DE_COPIA, METODO, RECHAZOS, SIN_COPIA, colorDe, motivo } from "./textos-acceso";
import { EstadoConexion } from "./estado-conexion";
import { RegistroAccesos, type AccesoReciente } from "./registro-accesos";

/*
 * Terminal real de recepción: registra accesos en Supabase a nombre del turno abierto.
 * La persona se identifica con el QR firmado de su credencial (fase 3: la cámara lee el
 * QR, este celular verifica la firma con la clave pública y acceso_qr() revisa la hora y
 * que no se haya usado), por RUT, o desde la lista de quienes tienen reserva en el bloque.
 * Sin internet (fase 6) valida con la copia del día y deja cada acceso en una cola que se
 * sube sola cuando vuelve la conexión (use-sin-internet.ts).
 */

interface Puerta {
  bloque: { id: string; inicio: string; fin: string } | null;
  pendientes: { reserva_id: string; destino: string; persona: PersonaVista }[];
  dentro: { zona_id: string; zona: string; dentro: number; aforo: number }[];
  excepciones: number;
  ultimos: AccesoReciente[];
}

/** Una llamada a Supabase que no espera a la red más de ESPERA_RED_MS. */
const conEspera = () => AbortSignal.timeout(ESPERA_RED_MS);

/** Cómo se busca a una persona: por cualquier documento o por su nombre. */
type ModoBusqueda = TipoDocumento | "nombre";
const MODOS: readonly { id: ModoBusqueda; nombre: string }[] = [...TIPOS_DOCUMENTO, { id: "nombre", nombre: "Nombre" }];
const nombreModo = (m: ModoBusqueda) => (m === "nombre" ? "Nombre" : nombreDocumento(m));

export function TerminalReal({ turno, cerrarTurno }: { turno: Turno; cerrarTurno: () => Promise<void> }) {
  const [sentido, setSentido] = useState<Sentido>("entrada");
  const [puerta, setPuerta] = useState<Puerta | null>(null);
  const [vista, setVista] = useState<VistaAcceso | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tipoDoc, setTipoDoc] = useState<ModoBusqueda>("rut");
  const [rut, setRut] = useState("");
  const [resultados, setResultados] = useState<PersonaVista[] | null>(null);
  const [nueva, setNueva] = useState(false);
  // Tarjetas: la última leída que no era de nadie, y la persona que espera su tarjeta nueva.
  const [uidLeido, setUidLeido] = useState<string | null>(null);
  const [esperando, setEsperando] = useState<PersonaVista | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Una tarjeta que ya es de otra persona: el guardia puede pasársela a quien eligió.
  const [reasignar, setReasignar] = useState<{ persona: PersonaVista; uid: string } | null>(null);
  const [camara, setCamara] = useState(false);
  const [avisoCamara, setAvisoCamara] = useState<string | null>(null);
  const [rechazo, setRechazo] = useState<string | null>(null);
  // Una tarjeta leída por el lector: hasta la fase 5 todavía no identifica a nadie.
  const [tarjeta, setTarjeta] = useState<{ titulo: string; texto: string } | null>(null);
  const t0 = useRef(0);
  // Claves públicas ya consultadas en este turno (una lectura repetida no vuelve a pedirla).
  const claves = useRef(new Map<string, JsonWebKey>());
  const red = useSinInternet();
  const { marcarSinConexion } = red;

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("puerta_ahora").abortSignal(conEspera());
    if (data) setPuerta(data as Puerta);
    else if (esSinConexion(error)) marcarSinConexion();
  }, [marcarSinConexion]);

  /**
   * Valida con la copia del día y deja el acceso en la cola. Nulo (con el aviso en pantalla)
   * si no hay copia de hoy o la persona no está en ella.
   */
  const validarSinInternet = (personaId: string, metodo: Metodo, extra: Parameters<typeof validarLocal>[5] = {}): VistaAcceso | null => {
    const copia = red.copiaActual();
    if (!copiaVigente(copia)) {
      setError(SIN_COPIA);
      return null;
    }
    const r = validarLocal(copia, personaId, metodo, sentido, horaDe(copia), extra);
    if (!r) {
      setError(FUERA_DE_COPIA);
      return null;
    }
    red.guardarCopia(r.copia);
    red.encolar(r.acceso);
    return r.vista;
  };

  // El estado de la puerta se refresca solo cada 15 segundos (y después de cada registro).
  useEffect(() => {
    void cargar();
    const id = setInterval(() => void cargar(), 15_000);
    return () => clearInterval(id);
  }, [cargar]);

  // El panel de administración ve si el terminal está en línea (latido_terminal, 0019).
  useEffect(() => {
    // La consulta de Supabase solo se envía al pedir su resultado (.then).
    const latido = () => void supabase.rpc("latido_terminal").abortSignal(conEspera()).then(() => undefined);
    latido();
    const id = setInterval(latido, 60_000);
    return () => clearInterval(id);
  }, []);

  // Para que /recepcion abra sin internet (public/sw.js). En desarrollo no: estorbaría a la recarga en caliente.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  const fallar = async (codigo: string) => {
    setError(ERRORES[codigo] ?? ERRORES_PERSONA[codigo] ?? "No se pudo registrar. Revisa la conexión e inténtalo de nuevo.");
    if (codigo === "sin_turno") await cerrarTurno();
  };

  const limpiar = () => {
    setError(null);
    setVista(null);
    setRechazo(null);
    setTarjeta(null);
    setAviso(null);
    setReasignar(null);
  };

  /** Cambia una persona en la lista de resultados (después de vincularla o darle tarjeta). */
  const actualizar = (p: PersonaVista) => setResultados((rs) => rs?.map((r) => (r.persona_id === p.persona_id ? p : r)) ?? [p]);

  /**
   * Asocia una tarjeta a una persona (0014: recepción también puede). Con `pasar`, la tarjeta
   * se le quita a quien la tenía (reasignar_tarjeta).
   */
  const enrolar = async (persona: PersonaVista, uid: string, seq: number, pasar = false) => {
    limpiar();
    setOcupado("tarjeta");
    const { error } = await supabase.rpc(pasar ? "reasignar_tarjeta" : "enrolar_tarjeta", { p_persona: persona.persona_id, p_uid: uid });
    setOcupado(null);
    setEsperando(null);
    setUidLeido(null);
    if (error) {
      const enUso = error.message === "tarjeta_en_uso";
      setTarjeta({
        titulo: "No se asignó la tarjeta",
        texto: enUso
          ? `Esa tarjeta ya es de otra persona. Si se la entregaste a ${persona.nombre}, puedes pasársela: a la otra persona dejará de abrirle el paso.`
          : (ERRORES_PERSONA[error.message] ?? "No se pudo asignar. Inténtalo de nuevo."),
      });
      if (enUso) setReasignar({ persona, uid });
      lector.enviar(seq, "ambar");
      return;
    }
    setAviso(`Tarjeta asignada a ${persona.nombre}. Desde ahora entra acercándola al lector.`);
    actualizar({ ...persona, con_tarjeta: true });
    lector.enviar(seq, "verde");
  };

  /** Con una tarjeta recién leída, se asigna de inmediato; si no, se espera la próxima. */
  const asignarTarjeta = (persona: PersonaVista) => {
    limpiar();
    if (!red.enLinea) {
      setError("Sin internet no se pueden asignar tarjetas. Inténtalo cuando vuelva la conexión.");
      return;
    }
    if (uidLeido) return void enrolar(persona, uidLeido, 0);
    if (lector.estado !== "conectado") {
      setError("Conecta el lector de tarjetas para asignar una.");
      return;
    }
    setEsperando(persona);
  };

  /**
   * Lo que llega del lector ESP32 por Bluetooth. Si la tarjeta está asociada a una persona
   * (0012, por UID), se registra el acceso; si no, se muestra su UID para poder asociarla.
   */
  const alLeerTarjeta = async (l: LecturaBLE) => {
    setCamara(false);
    limpiar();
    if (l.tipo === "error") {
      setTarjeta({ titulo: "No se pudo leer la tarjeta", texto: ERRORES_LECTURA[l.codigo] ?? "Pídele que la acerque de nuevo y la deje quieta un segundo." });
      lector.enviar(l.seq, "rojo");
      return;
    }
    if (esperando) return enrolar(esperando, l.uid, l.seq);
    const desde = performance.now();
    if (!red.enLinea) return tarjetaSinInternet(l, desde);
    setOcupado("tarjeta");
    const { data, error } = await supabase.rpc("acceso_tarjeta", { p_uid: l.uid, p_sentido: sentido, p_latencia: null }).abortSignal(conEspera());
    setOcupado(null);
    if (esSinConexion(error)) {
      red.marcarSinConexion();
      return tarjetaSinInternet(l, desde);
    }
    if (!error) {
      const v = { ...(data as VistaAcceso), latencia: Math.round((performance.now() - desde) / 100) / 10 };
      setVista(v);
      lector.enviar(l.seq, colorDe(v));
      void cargar();
      return;
    }
    if (error.message === "tarjeta_desconocida" || error.message === "tarjeta_revocada") {
      setUidLeido(l.uid);
      setTarjeta({
        titulo: error.message === "tarjeta_revocada" ? "Tarjeta dada de baja" : "Tarjeta sin asignar",
        texto: `UID ${l.uid}. No es de ninguna persona. Para asignarla, busca a la persona (o regístrala) y toca «Asignar la tarjeta leída».`,
      });
      lector.enviar(l.seq, "ambar");
      return;
    }
    lector.enviar(l.seq, "rojo");
    void fallar(error.message);
  };

  /** La tarjeta, reconocida por su huella en la copia del día. */
  const tarjetaSinInternet = async (l: Extract<LecturaBLE, { uid: string }>, desde: number) => {
    const copia = red.copiaActual();
    const huella = await huellaTarjeta(l.uid);
    const personaId = copia && huella ? reconocerTarjeta(copia, huella) : null;
    if (!personaId || !huella) {
      setTarjeta({
        titulo: "Tarjeta no reconocida",
        texto: "Sin internet solo se reconocen las tarjetas que ya estaban asignadas al descargar la copia del día. Pídele su QR o búscala por nombre.",
      });
      lector.enviar(l.seq, "ambar");
      return;
    }
    const v = validarSinInternet(personaId, "nfc", { huella, latencia: Math.round((performance.now() - desde) / 100) / 10 });
    if (!v) return lector.enviar(l.seq, "rojo");
    setVista(v);
    lector.enviar(l.seq, colorDe(v));
  };
  const lector = useLector((l) => void alLeerTarjeta(l));

  /** Muestra el resultado en pantalla y en el anillo del lector (si está conectado). */
  const mostrar = (v: VistaAcceso) => {
    setVista(v);
    lector.enviar(0, colorDe(v));
  };

  const abrirCamara = () => {
    limpiar();
    setAvisoCamara(null);
    setCamara(true);
  };

  /** Lo que leyó la cámara: verificar la firma aquí y registrar en la base. */
  const leerQR = async (texto: string, desde: number) => {
    setCamara(false);
    limpiar();
    setOcupado("qr");
    const rechazar = (codigo: string) => {
      setOcupado(null);
      if (RECHAZOS[codigo]) {
        setRechazo(RECHAZOS[codigo]);
        lector.enviar(0, "rojo");
      } else void fallar(codigo);
    };

    const lectura = leerAF2(texto);
    if (!lectura) return rechazar("no_af2");
    if (!red.enLinea) return qrSinInternet(lectura, desde, rechazar);
    let clave = claves.current.get(lectura.cid);
    if (!clave) {
      const { data, error } = await supabase.rpc("clave_qr", { p_cid: lectura.cid }).abortSignal(conEspera());
      if (esSinConexion(error)) {
        red.marcarSinConexion();
        return qrSinInternet(lectura, desde, rechazar);
      }
      if (error) return rechazar(error.message);
      clave = data as JsonWebKey;
      claves.current.set(lectura.cid, clave);
    }
    if (!(await verificarAF2(clave, lectura))) return rechazar("firma_invalida");

    const { data, error } = await supabase
      .rpc("acceso_qr", {
        p_cid: lectura.cid,
        p_t: lectura.t,
        p_sentido: sentido,
        p_latencia: Math.round((performance.now() - desde) / 100) / 10,
      })
      .abortSignal(conEspera());
    if (esSinConexion(error)) {
      red.marcarSinConexion();
      return qrSinInternet(lectura, desde, rechazar);
    }
    if (error) {
      if (error.message === "qr_revocado") claves.current.delete(lectura.cid);
      return rechazar(error.message);
    }
    red.gastarQR(lectura.cid, lectura.t);
    const latencia = Math.round((performance.now() - desde) / 100) / 10;
    mostrar({ ...(data as VistaAcceso), latencia });
    setOcupado(null);
    void cargar();
  };

  /** El QR, verificado con la clave guardada en la copia del día. */
  const qrSinInternet = async (lectura: LecturaAF2, desde: number, rechazar: (codigo: string) => void) => {
    const copia = red.copiaActual();
    if (!copiaVigente(copia)) {
      setOcupado(null);
      setError(SIN_COPIA);
      return;
    }
    const r = await reconocerQR(copia, lectura, ahoraReal(copia));
    if ("rechazo" in r) return rechazar(r.rechazo === "qr_desconocido" ? "qr_desconocido_sin_red" : r.rechazo);
    red.guardarCopia(r.copia);
    const v = validarSinInternet(r.personaId, "qr", { cid: lectura.cid, t: lectura.t, latencia: Math.round((performance.now() - desde) / 100) / 10 });
    setOcupado(null);
    if (v) mostrar(v);
  };

  const registrar = async (persona: PersonaVista) => {
    setOcupado(persona.persona_id);
    setCamara(false);
    limpiar();
    t0.current = performance.now();
    const sinInternet = () => {
      const v = validarSinInternet(persona.persona_id, "rut");
      setOcupado(null);
      if (!v) return;
      mostrar(v);
      setResultados(null);
      setRut("");
    };
    if (!red.enLinea) return sinInternet();
    const { data, error } = await supabase
      .rpc("registrar_acceso", {
        p_persona: persona.persona_id,
        p_metodo: "rut",
        p_sentido: sentido,
        p_latencia: null,
      })
      .abortSignal(conEspera());
    if (esSinConexion(error)) {
      red.marcarSinConexion();
      return sinInternet();
    }
    if (error) {
      setOcupado(null);
      return fallar(error.message);
    }
    const latencia = Math.round((performance.now() - t0.current) / 100) / 10;
    const { data: v } = await supabase.rpc("vista_acceso", { p_acceso: (data as { acceso_id: string }).acceso_id });
    if (v) mostrar({ ...(v as VistaAcceso), latencia });
    setOcupado(null);
    setResultados(null);
    setRut("");
    void cargar();
  };

  const excepcion = async () => {
    if (!vista) return;
    // Sin internet (o validado con la copia): la excepción queda en la cola.
    if (vista.en_cola || !red.enLinea) {
      const copia = red.copiaActual();
      const r = copia ? excepcionLocal(copia, vista.persona.persona_id, vista.metodo, horaDe(copia)) : null;
      if (!r) return setError(SIN_COPIA);
      red.encolar(r.acceso);
      mostrar(r.vista);
      return;
    }
    setOcupado(vista.persona.persona_id);
    // En lista de espera de una actividad que empieza ahora: entra a esa actividad como excepcional.
    if (vista.espera) {
      const { error: err } = await supabase.rpc("asistencia_excepcional", { p_charla: vista.espera.id, p_persona: vista.persona.persona_id });
      if (err) {
        setOcupado(null);
        return setError(ERRORES_ACTIVIDAD[err.message] ?? "No se pudo dejarla entrar a la actividad.");
      }
    }
    const { data, error } = await supabase.rpc("permitir_excepcion", { p_persona: vista.persona.persona_id, p_metodo: vista.metodo });
    if (error) {
      setOcupado(null);
      return fallar(error.message);
    }
    const { data: v } = await supabase.rpc("vista_acceso", { p_acceso: data as string });
    if (v) mostrar(v as VistaAcceso);
    setOcupado(null);
    void cargar();
  };

  const buscar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultados(null);
    const enCopia = () => {
      const copia = red.copiaActual();
      if (!copiaVigente(copia)) return setError(SIN_COPIA);
      if (tipoDoc !== "nombre") return setError("Sin internet solo se puede buscar por nombre, entre quienes tienen reserva, actividad o credencial hoy.");
      setResultados(buscarEnCopia(copia, rut));
    };
    if (!red.enLinea) return enCopia();
    const { data, error } =
      tipoDoc === "nombre"
        ? await supabase.rpc("buscar_por_nombre", { p_texto: rut }).abortSignal(conEspera())
        : await supabase.rpc("buscar_por_documento", { p_tipo: tipoDoc, p_numero: rut }).abortSignal(conEspera());
    if (esSinConexion(error)) {
      red.marcarSinConexion();
      return enCopia();
    }
    if (error) return fallar(error.message);
    if (tipoDoc === "nombre") return setResultados(data as PersonaVista[]);
    setResultados(data ? [data as PersonaVista] : []);
  };

  const buscable =
    tipoDoc === "nombre" ? rut.trim().length >= 3 : tipoDoc === "rut" ? rut.replace(/[^0-9kK]/g, "").length >= 8 : documentoValido(rut);
  const totalDentro = (puerta?.dentro.reduce((a, z) => a + z.dentro, 0) ?? 0) + (puerta?.excepciones ?? 0);
  const copia = vista ? COPIA[vista.resultado] : null;

  // Sin internet, la lista de quienes llegan sale de la copia y el registro muestra la cola.
  const copiaHoy = copiaVigente(red.copia) ? red.copia : null;
  const enPuerta: Puerta | null =
    !red.enLinea && copiaHoy
      ? { dentro: [], excepciones: 0, ultimos: [], ...puerta, ...pendientesEnCopia(copiaHoy, horaDe(copiaHoy).minuto) }
      : puerta;
  const enCola = red.cola.map((a) => ({ id: a.id, ocurrido_at: a.ocurrido_at, sentido: a.sentido, resultado: a.resultado, metodo: a.metodo, nombre: a.nombre, en_cola: true }));
  const ultimos = puerta || enCola.length ? [...enCola.reverse(), ...(puerta?.ultimos ?? [])].slice(0, 8) : null;

  /** Con accesos en cola, el turno no se cierra hasta subirlos (quedarían sin autor). */
  const cerrar = async () => {
    setError(null);
    if (red.cola.length && (await red.sincronizar()) > 0) {
      setError(`Hay ${red.cola.length} ${red.cola.length === 1 ? "acceso" : "accesos"} sin subir. El turno se puede cerrar cuando vuelva internet.`);
      return;
    }
    if (!red.enLinea) {
      setError("Sin internet no se puede cerrar el turno. Inténtalo cuando vuelva la conexión.");
      return;
    }
    red.olvidar();
    await cerrarTurno();
  };

  return (
    <div className="min-h-dvh bg-ground">
      <TopBar
        title={<Wordmark sub="Terminal de acceso" />}
        action={
          <>
            <span className="hidden text-right text-[13px] md:block">
              {turno.terminal}
              {enPuerta?.bloque && (
                <span className="num block opacity-70">
                  Bloque {enPuerta.bloque.inicio}–{enPuerta.bloque.fin}
                </span>
              )}
            </span>
            <div className="flex items-center gap-2 border-l border-[#333] pl-3">
              <span className="hidden text-[13px] sm:inline">
                Turno: <span className="font-medium">{turno.nombre}</span>
              </span>
              <button onClick={() => void cerrar()} className="topbar-link press inline-flex">
                Cerrar turno
              </button>
            </div>
          </>
        }
      />

      <div className="mx-auto max-w-[1180px] px-4 py-4 md:px-6 md:py-6">
        <h1 className="sr-only">Terminal de acceso</h1>
        <EstadoConexion enLinea={red.enLinea} copia={copiaHoy} enCola={red.cola.length} sincronizando={red.sincronizando} descartados={red.descartados} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-6">
            {/* Resultado */}
            <section aria-labelledby="resultado-titulo" className="overflow-hidden rounded-card border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-rule px-4 py-3 md:px-5">
                <div role="tablist" aria-label="Sentido" className="toggle">
                  {(["entrada", "salida"] as Sentido[]).map((m) => (
                    <button
                      key={m}
                      role="tab"
                      aria-selected={sentido === m}
                      onClick={() => {
                        setSentido(m);
                        setVista(null);
                        setRechazo(null);
                      }}
                      className="toggle-option press h-11 px-5 capitalize"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 md:p-5" aria-live="polite">
                {error && (
                  <p role="alert" className="mb-4 rounded-card bg-[var(--pill-negative-bg)] p-3 text-[14px] text-[var(--pill-negative-ink)]">
                    {error}
                  </p>
                )}
                {aviso && (
                  <div className="enter flex flex-col gap-4">
                    <div className="rounded-card bg-[var(--pill-positive-bg)] px-4 py-5 text-center text-[var(--pill-positive-ink)]">
                      <p id="resultado-titulo" className="text-[26px] font-medium uppercase leading-[1.2]">
                        Listo
                      </p>
                    </div>
                    <p className="card !p-4 text-[15px]">{aviso}</p>
                    <div>
                      <Button onClick={() => setAviso(null)}>Listo</Button>
                    </div>
                  </div>
                )}
                {esperando && (
                  <div className="enter flex flex-col gap-4">
                    <div className="rounded-card bg-raised px-4 py-5 text-center">
                      <Nfc size={28} className="mx-auto" aria-hidden="true" />
                      <p id="resultado-titulo" className="mt-2 text-[22px] leading-[1.25]">
                        Acerca la tarjeta al lector
                      </p>
                      <p className="mt-1 text-[14px] text-muted">Se asignará a {esperando.nombre}.</p>
                    </div>
                    <div>
                      <Button onClick={() => setEsperando(null)}>Cancelar</Button>
                    </div>
                  </div>
                )}
                {!vista && !rechazo && !tarjeta && !camara && !aviso && !esperando && (
                  <div className="flex flex-col items-start gap-4">
                    <div>
                      <h2 id="resultado-titulo" className="text-[24px] leading-[1.3]">
                        {ocupado === "qr" ? "Validando el QR…" : ocupado ? "Registrando…" : "Escanea el QR de la credencial"}
                      </h2>
                      <p className="mt-1 text-[14px] text-muted">También puedes buscar por documento o nombre, o elegir de la lista.</p>
                    </div>
                    {avisoCamara && (
                      <p role="status" className="text-[14px] text-[var(--pill-warning-ink)]">
                        {avisoCamara}
                      </p>
                    )}
                    {!ocupado && (
                      <Button variant="primary" size="lg" onClick={abrirCamara}>
                        <Camera size={18} aria-hidden="true" /> Escanear QR
                      </Button>
                    )}
                  </div>
                )}
                {camara && (
                  <div>
                    <h2 id="resultado-titulo" className="sr-only">
                      Leyendo QR
                    </h2>
                    <LectorQR
                      onLectura={(texto, desde) => void leerQR(texto, desde)}
                      onCerrar={(aviso) => {
                        setCamara(false);
                        setAvisoCamara(aviso ?? null);
                      }}
                    />
                  </div>
                )}
                {tarjeta && (
                  <div className="enter flex flex-col gap-4">
                    <div className="rounded-card bg-[var(--pill-warning-bg)] px-4 py-5 text-center text-[var(--pill-warning-ink)]">
                      <p id="resultado-titulo" className="text-[26px] font-medium uppercase leading-[1.2]">
                        Ámbar · revisar
                      </p>
                      <p className="num mt-1 text-[13px] opacity-80">{tarjeta.titulo} · lector ESP32</p>
                    </div>
                    <p className="card !p-4 text-[15px]">{tarjeta.texto}</p>
                    <div className="flex flex-wrap gap-2">
                      {reasignar ? (
                        <Button variant="primary" onClick={() => void enrolar(reasignar.persona, reasignar.uid, 0, true)} disabled={!!ocupado}>
                          <Nfc size={16} aria-hidden="true" /> Pasársela a {reasignar.persona.nombre}
                        </Button>
                      ) : (
                        <Button variant="primary" onClick={abrirCamara}>
                          <Camera size={16} aria-hidden="true" /> Escanear QR
                        </Button>
                      )}
                      <Button onClick={() => limpiar()}>Listo</Button>
                    </div>
                  </div>
                )}
                {rechazo && (
                  <div className="enter flex flex-col gap-4">
                    <div className="rounded-card bg-[var(--pill-negative-bg)] px-4 py-5 text-center text-[var(--pill-negative-ink)]">
                      <p id="resultado-titulo" className="text-[26px] font-medium uppercase leading-[1.2]">
                        Denegado · no pasa
                      </p>
                      <p className="num mt-1 text-[13px] opacity-80">QR no válido</p>
                    </div>
                    <p className="card !p-4 text-[15px]">{rechazo}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={abrirCamara}>
                        <Camera size={16} aria-hidden="true" /> Escanear de nuevo
                      </Button>
                      <Button onClick={() => setRechazo(null)}>Listo</Button>
                    </div>
                  </div>
                )}
                {vista && copia && (
                  <div className="enter flex flex-col gap-4">
                    <div
                      className={cx(
                        "rounded-card px-4 py-5 text-center",
                        copia.pasa ? "bg-[var(--pill-positive-bg)] text-[var(--pill-positive-ink)]" : "bg-[var(--pill-negative-bg)] text-[var(--pill-negative-ink)]",
                      )}
                    >
                      <p id="resultado-titulo" className="text-[26px] font-medium uppercase leading-[1.2]">
                        {copia.titulo}
                      </p>
                      <p className="num mt-1 text-[13px] opacity-80">
                        {vista.sentido === "salida" ? "Salida" : "Entrada"} · {METODO[vista.metodo]}{vista.latencia != null ? ` · ${vista.latencia.toLocaleString("es-CL")} s` : ""}{vista.en_cola ? " · sin internet" : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <Avatar name={vista.persona.nombre} hue={vista.persona.tono} size={64} />
                      <div className="min-w-0">
                        <p className="truncate text-[22px] leading-[1.25]">{vista.persona.nombre}</p>
                        <p className="num text-[13px] text-muted">
                          {docDe(vista.persona)} · {vista.persona.segmento}
                        </p>
                      </div>
                    </div>
                    <p className="card !p-4 text-[15px]">{motivo(vista)}</p>
                    <div className="flex flex-wrap gap-2">
                      {vista.resultado === "sin_reserva" && (
                        <Button variant="primary" onClick={() => void excepcion()} disabled={!!ocupado}>
                          {vista.espera ? `Dejar entrar a «${vista.espera.titulo}» (excepción)` : "Permitir como excepción"}
                        </Button>
                      )}
                      {vista.metodo === "qr" && (
                        <Button variant={vista.resultado === "sin_reserva" ? "secondary" : "primary"} onClick={abrirCamara}>
                          <Camera size={16} aria-hidden="true" /> Escanear otro
                        </Button>
                      )}
                      <Button onClick={() => setVista(null)}>Listo</Button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Buscar por documento o nombre, y registrar a quien no está */}
            <section aria-labelledby="rut-titulo" className="rounded-card border border-border bg-surface p-4 md:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="rut-titulo" className="text-[18px]">
                  Buscar persona
                </h2>
                {!nueva && (
                  <Button onClick={() => setNueva(true)}>
                    <UserPlus size={16} aria-hidden="true" /> Registrar persona nueva
                  </Button>
                )}
              </div>
              <form onSubmit={buscar} className="mt-3 flex flex-wrap items-end gap-2">
                <div className="flex w-full flex-col gap-1.5 sm:w-[180px]">
                  <span className="text-[13px] font-medium">Buscar por</span>
                  <DropdownMenu
                    field
                    aria-label={`Buscar por: ${nombreModo(tipoDoc)}`}
                    label={nombreModo(tipoDoc)}
                    items={MODOS.map((t) => ({
                      label: t.nombre,
                      selected: t.id === tipoDoc,
                      onSelect: () => {
                        setTipoDoc(t.id);
                        setResultados(null);
                      },
                    }))}
                  />
                </div>
                <div className="flex min-w-0 flex-1 items-end gap-2">
                  <Field label={tipoDoc === "rut" ? "RUT" : tipoDoc === "nombre" ? "Nombre o apellido" : "Número"} className="min-w-0 flex-1">
                    <input
                      className={cx("input", tipoDoc !== "nombre" && "num")}
                      inputMode="text"
                      autoComplete="off"
                      placeholder={tipoDoc === "rut" ? "12.345.678-5" : tipoDoc === "nombre" ? "Ej.: José Núñez" : "AB1234567"}
                      value={rut}
                      onChange={(e) => setRut(e.target.value)}
                    />
                  </Field>
                  <Button type="submit" variant="primary" disabled={!buscable} aria-label={tipoDoc === "rut" ? "Buscar RUT" : tipoDoc === "nombre" ? "Buscar nombre" : "Buscar documento"}>
                    <Search size={18} aria-hidden="true" />
                  </Button>
                </div>
              </form>
              {resultados?.length === 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <p className="text-[14px] text-muted">
                    No hay nadie registrado con ese {tipoDoc === "rut" ? "RUT" : tipoDoc === "nombre" ? "nombre" : nombreDocumento(tipoDoc).toLowerCase()}.
                  </p>
                  {!nueva && (
                    <button type="button" onClick={() => setNueva(true)} className="press text-[14px] font-medium underline">
                      Registrarla
                    </button>
                  )}
                </div>
              )}
              {resultados && resultados.length > 0 && (
                <ul className="mt-3 flex flex-col gap-2" aria-label="Personas encontradas">
                  {resultados.map((p) => (
                    <FichaPersona
                      key={p.persona_id}
                      persona={p}
                      sentido={sentido}
                      ocupado={!!ocupado}
                      textoTarjeta={uidLeido ? "Asignar la tarjeta leída" : "Asignar tarjeta"}
                      onRegistrar={(x) => void registrar(x)}
                      onAsignarTarjeta={asignarTarjeta}
                      onActualizada={actualizar}
                    />
                  ))}
                </ul>
              )}
              {nueva && (
                <NuevaPersona
                  onCancelar={() => setNueva(false)}
                  onCreada={(p, existia) => {
                    setNueva(false);
                    setResultados([p]);
                    limpiar();
                    setAviso(existia ? `${p.nombre} ya estaba registrada con ese documento: no se creó otro perfil.` : `${p.nombre} quedó registrada. Puedes registrar su entrada o asignarle una tarjeta.`);
                  }}
                />
              )}
            </section>

            {/* En la puerta */}
            <section aria-labelledby="puerta-titulo">
              <div className="flex items-baseline justify-between">
                <h2 id="puerta-titulo" className="text-[18px]">
                  Con reserva en este bloque
                </h2>
                <span className="num text-[12px] text-muted">{enPuerta ? `${enPuerta.pendientes.length} por llegar` : ""}</span>
              </div>
              <ul className="mt-2 overflow-hidden rounded-card border border-border bg-surface" aria-label="Personas por llegar">
                {!enPuerta && <li className="px-4 py-5 text-[14px] text-muted">Cargando…</li>}
                {enPuerta && !enPuerta.bloque && <li className="px-4 py-5 text-[14px] text-muted">El Hub está fuera del horario de bloques.</li>}
                {enPuerta?.bloque && enPuerta.pendientes.length === 0 && <li className="px-4 py-5 text-[14px] text-muted">Llegaron todas las personas con reserva.</li>}
                {enPuerta?.pendientes.slice(0, 12).map((p) => (
                  <li key={p.reserva_id} className="flex items-center gap-3 border-b border-rule px-4 py-3 last:border-b-0">
                    <Avatar name={p.persona.nombre} hue={p.persona.tono} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{p.persona.nombre}</p>
                      <p className="text-[12px] text-muted">{p.destino}</p>
                    </div>
                    <Button onClick={() => void registrar(p.persona)} disabled={!!ocupado} aria-label={`Registrar entrada de ${p.persona.nombre}`}>
                      Entrada
                    </Button>
                  </li>
                ))}
              </ul>
            </section>

            <ActividadesHoy refresco={puerta?.ultimos[0]?.id} />
          </div>

          {/* Columna lateral */}
          <aside className="flex min-w-0 flex-col gap-6">
            <PanelLector lector={lector} />
            <section aria-labelledby="dentro-titulo" className="rounded-card border border-border bg-surface p-5">
              <h2 id="dentro-titulo" className="text-[14px] text-muted">
                Dentro del Hub ahora
              </h2>
              <p className="num mt-1 text-[36px] leading-[1.22]">
                {totalDentro}
                <span className="ml-1.5 text-[14px] text-muted">personas</span>
              </p>
              <ul className="mt-3">
                {puerta?.dentro.map((z) => (
                  <li key={z.zona_id} className="py-2.5">
                    <div className="flex items-baseline justify-between text-[13px]">
                      <span>{z.zona}</span>
                      <span className="num">
                        {z.dentro}
                        <span className="text-muted"> / {z.aforo}</span>
                      </span>
                    </div>
                    <CapacityTrack used={z.dentro} capacity={z.aforo} className="mt-1.5" label={`${z.zona}: ${z.dentro} de ${z.aforo}`} />
                  </li>
                ))}
              </ul>
              {!!puerta?.excepciones && (
                <p className="num mt-1 text-[12px] text-muted">
                  Incluye {puerta.excepciones} {puerta.excepciones === 1 ? "ingreso" : "ingresos"} por excepción hoy.
                </p>
              )}
            </section>

            <RegistroAccesos ultimos={ultimos} />
          </aside>
        </div>
      </div>
    </div>
  );
}
