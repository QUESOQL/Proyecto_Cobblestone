"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDay } from "@/lib/data";
import { ERRORES_ACTIVIDAD, comenzada, cuposLibres, diaDe, horario, listaAbierta, nombreTipo, terminada, type Actividad } from "@/lib/actividades";
import { supabase } from "@/lib/supabase";
import { Button, Pill } from "@/components/ui";
import type { PersonaVista } from "./persona";

/**
 * Inscripción presencial (0016): las próximas actividades vistas desde una persona, también
 * sin cuenta. Recepción la inscribe (o la pone en la lista de espera), la da de baja, marca
 * su asistencia o la deja entrar como excepción si no tiene cupo.
 */
export function ActividadesPersona({ persona }: { persona: PersonaVista }) {
  const [lista, setLista] = useState<Actividad[] | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; error?: boolean } | null>(null);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.rpc("actividades_persona", { p_persona: persona.persona_id });
    if (error) return setAviso({ texto: ERRORES_ACTIVIDAD[error.message] ?? "No pudimos cargar las actividades.", error: true });
    setLista(((data ?? []) as Actividad[]).filter((a) => a.estado === "programada"));
  }, [persona.persona_id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const hacer = async (a: Actividad, fn: string, args: Record<string, unknown>, texto: (r: unknown) => string) => {
    setAviso(null);
    setEnviando(a.id);
    const { data, error } = await supabase.rpc(fn, { p_charla: a.id, p_persona: persona.persona_id, ...args });
    setEnviando(null);
    if (error) return setAviso({ texto: ERRORES_ACTIVIDAD[error.message] ?? "No se pudo. Inténtalo de nuevo.", error: true });
    setAviso({ texto: texto(data) });
    await cargar();
  };

  const inscribir = (a: Actividad) =>
    hacer(a, "inscribir_persona", {}, (r) =>
      r === "espera" ? `${persona.nombre} quedó en la lista de espera de «${a.titulo}».` : `${persona.nombre} quedó inscrita en «${a.titulo}».`,
    );
  const bajar = (a: Actividad) => hacer(a, "quitar_inscripcion", {}, () => `${persona.nombre} ya no está en «${a.titulo}».`);
  const asistio = (a: Actividad) => hacer(a, "asistencia_actividad", { p_asistio: true }, () => `Asistencia marcada en «${a.titulo}».`);
  const excepcion = (a: Actividad) => hacer(a, "asistencia_excepcional", {}, () => `${persona.nombre} entra a «${a.titulo}» como excepción.`);

  return (
    <section aria-label={`Actividades de ${persona.nombre}`} className="mt-3 rounded-card border border-border bg-surface p-3">
      <h3 className="text-[14px] font-medium">Charlas, talleres y cursos</h3>
      {aviso && (
        <p role={aviso.error ? "alert" : "status"} className={aviso.error ? "mt-2 text-[13px] text-negative" : "mt-2 text-[13px] text-[var(--pill-positive-ink)]"}>
          {aviso.texto}
        </p>
      )}
      {!lista && <p className="mt-2 text-[13px] text-muted">Cargando…</p>}
      {lista?.length === 0 && <p className="mt-2 text-[13px] text-muted">No hay actividades programadas.</p>}
      {lista && lista.length > 0 && (
        <ul className="mt-2 flex flex-col divide-y divide-[var(--rule)]">
          {lista.map((a) => {
            const empezo = comenzada(a);
            const abierta = listaAbierta(a) && !terminada(a);
            const conCupo = a.mi_estado === "inscrita" || a.mi_estado === "excepcional";
            const ocupado = enviando === a.id;
            return (
              <li key={a.id} className="flex flex-col gap-2 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[12px] text-muted">
                      <span className="capitalize">{formatDay(diaDe(a), "short")}</span> · <span className="num">{horario(a)}</span> · {nombreTipo(a.tipo)}
                    </p>
                    <p className="break-words text-[14px] font-medium leading-[1.3]">{a.titulo}</p>
                    <p className="num text-[12px] text-muted">
                      {cuposLibres(a) > 0 ? `Quedan ${cuposLibres(a)} de ${a.capacidad}` : "Sin cupos"}
                      {a.en_espera > 0 && ` · ${a.en_espera} en espera`}
                    </p>
                  </div>
                  {a.mi_estado === "inscrita" && <Pill tone="positive">Inscrita</Pill>}
                  {a.mi_estado === "espera" && <Pill tone="warning">En espera · {a.puesto}°</Pill>}
                  {a.mi_estado === "excepcional" && <Pill tone="accent">Excepcional</Pill>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!a.mi_estado && !empezo && (
                    <Button onClick={() => void inscribir(a)} disabled={ocupado} aria-label={`Inscribir a ${persona.nombre} en ${a.titulo}`}>
                      {cuposLibres(a) > 0 && a.en_espera === 0 ? "Inscribir" : "Anotar en lista de espera"}
                    </Button>
                  )}
                  {a.mi_estado === "inscrita" && abierta && (
                    <Button variant="primary" onClick={() => void asistio(a)} disabled={ocupado} aria-label={`Marcar asistencia de ${persona.nombre} en ${a.titulo}`}>
                      Marcar asistencia
                    </Button>
                  )}
                  {!conCupo && abierta && (
                    <Button onClick={() => void excepcion(a)} disabled={ocupado} aria-label={`Dejar entrar a ${persona.nombre} a ${a.titulo} como excepción`}>
                      Dejar entrar (excepción)
                    </Button>
                  )}
                  {(a.mi_estado === "inscrita" || a.mi_estado === "espera") && !empezo && (
                    <Button onClick={() => void bajar(a)} disabled={ocupado} aria-label={`Dar de baja a ${persona.nombre} de ${a.titulo}`}>
                      {a.mi_estado === "espera" ? "Sacar de la lista" : "Dar de baja"}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
