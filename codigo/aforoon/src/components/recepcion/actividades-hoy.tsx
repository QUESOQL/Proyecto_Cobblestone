"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { TODAY } from "@/lib/data";
import { diaDe, horario, listaAbierta, nombreTipo, type Actividad } from "@/lib/actividades";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui";
import { ListaInscritos } from "@/components/actividades/lista-inscritos";

/**
 * Las actividades de hoy en el terminal de recepción: cupos, fila de espera y la lista para
 * marcar asistencia (desde una hora antes). Quien entra con QR o tarjeta queda marcado solo;
 * para inscribir a alguien, se busca a la persona.
 */
export function ActividadesHoy({ refresco }: { refresco?: string }) {
  const [lista, setLista] = useState<Actividad[] | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const { data } = await supabase.rpc("actividades");
    setLista(((data ?? []) as Actividad[]).filter((a) => a.estado === "programada" && diaDe(a) === TODAY));
  }, []);

  // Se recarga con cada acceso nuevo: entrar con QR o tarjeta marca la asistencia (0017).
  useEffect(() => {
    void cargar();
  }, [cargar, refresco]);

  return (
    <section aria-labelledby="actividades-hoy-titulo">
      <div className="flex items-baseline justify-between">
        <h2 id="actividades-hoy-titulo" className="text-[18px]">
          Actividades de hoy
        </h2>
        <span className="num text-[12px] text-muted">{lista ? `${lista.length} ${lista.length === 1 ? "actividad" : "actividades"}` : ""}</span>
      </div>
      <ul className="mt-2 overflow-hidden rounded-card border border-border bg-surface" aria-label="Actividades de hoy">
        {!lista && <li className="px-4 py-5 text-[14px] text-muted">Cargando…</li>}
        {lista?.length === 0 && <li className="px-4 py-5 text-[14px] text-muted">Hoy no hay charlas, talleres ni cursos.</li>}
        {lista?.map((a) => (
          <li key={a.id} className="border-b border-rule px-4 py-3 last:border-b-0">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-muted">
                  <span className="num">{horario(a)}</span> · {nombreTipo(a.tipo)} · {a.lugar}
                </p>
                <p className="break-words text-[14px] font-medium leading-[1.3]">{a.titulo}</p>
                <p className="num text-[12px] text-muted">
                  {a.inscritos} / {a.capacidad} inscritos{a.en_espera > 0 && ` · ${a.en_espera} en espera`}
                </p>
              </div>
              <Button onClick={() => setAbierta(abierta === a.id ? null : a.id)} aria-expanded={abierta === a.id} aria-label={`Lista de ${a.titulo}`}>
                <ClipboardCheck size={16} aria-hidden="true" /> {listaAbierta(a) ? "Pasar lista" : "Ver lista"}
              </Button>
            </div>
            {abierta === a.id && (
              <div className="mt-3">
                <ListaInscritos actividad={a} refresco={refresco} onCambio={() => void cargar()} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
