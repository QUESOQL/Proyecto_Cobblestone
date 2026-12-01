"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { formatDay, formatMin } from "@/lib/data";
import { ERRORES_ACTIVIDAD, comenzada, listaAbierta, terminada, type Actividad, type Inscrito } from "@/lib/actividades";
import { supabase, toSantiago } from "@/lib/supabase";
import { Avatar, Button, Pill, cx } from "@/components/ui";
import { docDe } from "@/components/recepcion/persona";
import { BuscadorPersonas, useBusquedaPersonas } from "@/components/buscador-personas";

type Props = {
  actividad: Actividad;
  /** Algo cambió (asistencia, bajas, fila): quien la muestra puede recargar sus cifras. */
  onCambio?: () => void;
  /** Cambia cuando hay un acceso nuevo en la puerta: la lista se vuelve a pedir. */
  refresco?: string;
};

const ESTADO: Record<Inscrito["estado"], { texto: string; tono?: "positive" | "negative" | "warning" | "accent" }> = {
  inscrita: { texto: "Con cupo" },
  espera: { texto: "En espera", tono: "warning" },
  cancelada: { texto: "Canceló" },
  excepcional: { texto: "Excepcional", tono: "accent" },
};

const LLEGADA: Record<NonNullable<Inscrito["llego_por"]>, string> = { qr: "QR", nfc: "tarjeta", rut: "documento" };

/**
 * La lista de una actividad para el equipo (0016): quienes tienen cupo, la fila de espera
 * con su puesto y quienes cancelaron. Antes del inicio se puede dar de baja; desde una hora
 * antes se marca la asistencia y se deja entrar a alguien de la fila como excepción.
 */
export function ListaInscritos({ actividad: a, onCambio, refresco }: Props) {
  const [lista, setLista] = useState<Inscrito[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<string | null>(null);
  const busqueda = useBusquedaPersonas();

  const programada = a.estado === "programada";
  const abierta = programada && listaAbierta(a);
  const bajas = programada && !comenzada(a);
  const excepcion = abierta && !terminada(a);

  const cargar = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("inscritos_actividad", { p_id: a.id });
    if (err) return setError(ERRORES_ACTIVIDAD[err.message] ?? "No pudimos cargar la lista. Revisa la conexión.");
    setLista((data ?? []) as Inscrito[]);
  }, [a.id]);

  useEffect(() => {
    void cargar();
  }, [cargar, refresco]);

  /** Llama a una función de la 0016 y, si resulta, recarga la lista. */
  const hacer = async (clave: string, fn: string, args: Record<string, unknown>) => {
    setError(null);
    setEnviando(clave);
    const { error: err } = await supabase.rpc(fn, args);
    setEnviando(null);
    setQuitando(null);
    if (err) return setError(ERRORES_ACTIVIDAD[err.message] ?? "No se pudo. Inténtalo de nuevo.");
    await cargar();
    onCambio?.();
  };

  const asistencia = (p: Inscrito, asistio: boolean) =>
    hacer(p.persona_id, "asistencia_actividad", {
      p_charla: a.id,
      p_persona: p.persona_id,
      // Tocar de nuevo la opción marcada la desmarca.
      p_asistio: p.asistencia === (asistio ? "asistio" : "no_asistio") ? null : asistio,
    });

  if (!lista) return <p className="text-[13px] text-muted">{error ?? "Cargando…"}</p>;
  const visibles = lista.filter(busqueda.coincide);

  const cuenta = (e: Inscrito["estado"]) => lista.filter((p) => p.estado === e).length;
  const sinMarcar = lista.filter((p) => p.estado === "inscrita" && !p.asistencia).length;
  const resumen = [
    `${cuenta("inscrita")} con cupo`,
    cuenta("espera") > 0 && `${cuenta("espera")} en espera`,
    cuenta("excepcional") > 0 && `${cuenta("excepcional")} excepcionales`,
    cuenta("cancelada") > 0 && `${cuenta("cancelada")} cancelaron`,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="num text-[13px] text-muted">{resumen.join(" · ")}</p>
        {abierta && sinMarcar > 0 && (
          <Button onClick={() => void hacer("cerrar", "cerrar_asistencia", { p_charla: a.id })} disabled={!!enviando}>
            Marcar el resto como no asistió ({sinMarcar})
          </Button>
        )}
      </div>
      {!abierta && programada && cuenta("inscrita") > 0 && (
        <p className="text-[12px] text-muted">La asistencia se marca desde una hora antes del inicio.</p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-negative">
          {error}
        </p>
      )}
      {lista.length === 0 && <p className="text-[13px] text-muted">Aún no hay inscritos.</p>}
      {lista.length > 0 && <BuscadorPersonas busqueda={busqueda} total={lista.length} visibles={visibles.length} />}
      {lista.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label={`Lista de ${a.titulo}`}>
          {visibles.map((p) => (
            <FilaInscrito
              key={p.persona_id}
              p={p}
              abierta={abierta}
              bajas={bajas}
              excepcion={excepcion}
              ocupado={enviando === p.persona_id}
              quitando={quitando === p.persona_id}
              onAsistencia={(asistio) => void asistencia(p, asistio)}
              onExcepcion={() => void hacer(p.persona_id, "asistencia_excepcional", { p_charla: a.id, p_persona: p.persona_id })}
              onQuitar={(confirmar) =>
                confirmar ? void hacer(p.persona_id, "quitar_inscripcion", { p_charla: a.id, p_persona: p.persona_id }) : setQuitando(p.persona_id)
              }
              onVolver={() => setQuitando(null)}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

type FilaProps = {
  p: Inscrito;
  abierta: boolean;
  bajas: boolean;
  excepcion: boolean;
  ocupado: boolean;
  quitando: boolean;
  onAsistencia: (asistio: boolean) => void;
  onExcepcion: () => void;
  /** Sin confirmar, pide confirmación; confirmado, da de baja. */
  onQuitar: (confirmar: boolean) => void;
  onVolver: () => void;
};

function FilaInscrito({ p, abierta, bajas, excepcion, ocupado, quitando, onAsistencia, onExcepcion, onQuitar, onVolver }: FilaProps) {
  const t = toSantiago(p.inscrita_at);
  const conCupo = p.estado === "inscrita" || p.estado === "excepcional";
  const verAsistencia = abierta && conCupo;
  const verExcepcion = excepcion && !conCupo;
  const verBaja = bajas && (p.estado === "inscrita" || p.estado === "espera") && !quitando;

  return (
    <li className="rounded-card border border-border bg-surface p-2.5">
      <div className={cx("flex items-center gap-3", p.estado === "cancelada" && "opacity-60")}>
        <Avatar name={p.nombre} hue={p.tono} size={28} />
        <div className="min-w-0 flex-1">
          <p className="break-words text-[14px] leading-[1.3]">{p.nombre}</p>
          <p className="num text-[12px] text-muted">
            {docDe(p)} · {p.origen === "recepcion" ? "en recepción" : "en la app"} {formatDay(t.day, "short")} {formatMin(t.min)}
          </p>
        </div>
        <div className="flex flex-none flex-col items-end gap-1">
          <Pill tone={ESTADO[p.estado].tono}>{p.estado === "espera" && p.puesto ? `En espera · ${p.puesto}°` : ESTADO[p.estado].texto}</Pill>
          {p.promovida && p.estado === "inscrita" && <span className="text-[11px] text-muted">Subió de la lista</span>}
          {p.llego_por && <span className="text-[11px] text-muted">Llegó con {LLEGADA[p.llego_por]}</span>}
        </div>
      </div>

      {(verAsistencia || verExcepcion || verBaja) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {verAsistencia && (
            <div role="group" aria-label={`Asistencia de ${p.nombre}`} className="flex gap-2">
              <Button
                aria-pressed={p.asistencia === "asistio"}
                onClick={() => onAsistencia(true)}
                disabled={ocupado}
                className={cx(p.asistencia === "asistio" && "!bg-[var(--pill-positive-bg)] !text-[var(--pill-positive-ink)]")}
              >
                <Check size={16} aria-hidden="true" /> Asistió
              </Button>
              <Button
                aria-pressed={p.asistencia === "no_asistio"}
                onClick={() => onAsistencia(false)}
                disabled={ocupado}
                className={cx(p.asistencia === "no_asistio" && "!bg-[var(--pill-negative-bg)] !text-[var(--pill-negative-ink)]")}
              >
                <X size={16} aria-hidden="true" /> {p.estado === "excepcional" ? "Quitar" : "No asistió"}
              </Button>
            </div>
          )}
          {verExcepcion && (
            <Button onClick={onExcepcion} disabled={ocupado} aria-label={`Dejar entrar a ${p.nombre} como excepción`}>
              Dejar entrar (excepción)
            </Button>
          )}
          {verBaja && (
            <Button onClick={() => onQuitar(false)} disabled={ocupado} aria-label={`Dar de baja a ${p.nombre}`}>
              Dar de baja
            </Button>
          )}
        </div>
      )}

      {quitando && (
        <div className="mt-2 flex flex-col gap-2 rounded-card bg-raised p-2.5" role="group" aria-label={`Confirmar baja de ${p.nombre}`}>
          <p className="text-[13px]">
            {p.estado === "espera"
              ? `${p.nombre} saldrá de la lista de espera.`
              : `${p.nombre} pierde su cupo; si hay lista de espera, pasa a la siguiente persona.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => onQuitar(true)} disabled={ocupado}>
              Sí, dar de baja
            </Button>
            <Button onClick={onVolver}>Volver</Button>
          </div>
        </div>
      )}
    </li>
  );
}
