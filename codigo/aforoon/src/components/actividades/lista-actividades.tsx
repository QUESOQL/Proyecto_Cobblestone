"use client";

import { useState } from "react";
import { formatDay } from "@/lib/data";
import { comenzada, cuposLibres, diaDe, horario, nombreTipo, type Actividad } from "@/lib/actividades";
import { useAforo, useHydrated } from "@/lib/store";
import { Pill, Toast, cx } from "@/components/ui";

/**
 * Actividades del Hub en la app del socio: las próximas (y las canceladas en que estaba
 * inscrito, para que se entere), con inscripción y cancelación de un toque.
 */
export function ListaActividades() {
  const hydrated = useHydrated();
  const actividades = useAforo((s) => s.actividades);
  const signedIn = useAforo((s) => s.signedIn);
  const toggleTalk = useAforo((s) => s.toggleTalk);
  const [filtro, setFiltro] = useState<"todas" | "mias">("todas");
  const [toast, setToast] = useState<{ texto: string; tono: "neutral" | "negative" } | null>(null);
  const [enviando, setEnviando] = useState<string | null>(null);

  const visibles = hydrated ? actividades.filter((a) => a.estado === "programada" || a.inscrito || a.mi_estado === "espera") : [];
  const mias = visibles.filter((a) => a.inscrito || a.mi_estado === "espera");
  const lista = filtro === "mias" ? mias : visibles;

  const avisar = (texto: string, tono: "neutral" | "negative" = "neutral") => {
    setToast({ texto, tono });
    setTimeout(() => setToast(null), 3000);
  };

  const alternar = async (a: Actividad) => {
    setEnviando(a.id);
    const r = await toggleTalk(a.id);
    setEnviando(null);
    if (!r.ok) return avisar(r.error ?? "No se pudo. Inténtalo de nuevo.", "negative");
    if (a.mi_estado === "espera") return avisar("Saliste de la lista de espera.");
    if (a.inscrito) return avisar("Cancelaste tu inscripción. Tu cupo pasa a la siguiente persona de la lista de espera.");
    avisar(r.estado === "espera" ? "No quedaban cupos: quedaste en la lista de espera. Si se libera uno, es tuyo." : "Inscripción lista. Te esperamos.");
  };

  return (
    <section aria-labelledby="actividades-titulo" className="mt-7">
      <h2 id="actividades-titulo" className="text-[18px] font-normal">
        Charlas, talleres y cursos
      </h2>
      <p className="text-[13px] text-muted">
        Inscribirte te guarda el cupo. Si no quedan, entras a la lista de espera y, cuando alguien cancela, el cupo pasa solo
        a la siguiente. Puedes cancelar hasta que empiece.
      </p>

      {mias.length > 0 && (
        <div className="toggle mt-3" role="tablist" aria-label="Filtrar actividades">
          {(
            [
              ["todas", "Todas"],
              ["mias", `Mis inscripciones (${mias.length})`],
            ] as const
          ).map(([id, texto]) => (
            <button key={id} type="button" role="tab" aria-selected={filtro === id} onClick={() => setFiltro(id)} className="toggle-option press">
              {texto}
            </button>
          ))}
        </div>
      )}

      <ul className="mt-2" aria-label="Actividades">
        {hydrated && lista.length === 0 && <li className="py-4 text-[14px] text-muted">No hay actividades programadas por ahora.</li>}
        {lista.map((a) => {
          const libres = cuposLibres(a);
          const cancelada = a.estado === "cancelada";
          const esperando = a.mi_estado === "espera";
          const llena = libres <= 0 && !a.inscrito;
          const empezo = comenzada(a);
          const estadoBoton = a.inscrito ? "Inscrita" : esperando ? `En espera · ${a.puesto ?? ""}°` : llena ? "Lista de espera" : "Inscribirme";
          const etiqueta = a.inscrito
            ? `Inscrita en ${a.titulo}`
            : esperando
              ? `En lista de espera de ${a.titulo}, puesto ${a.puesto}`
              : llena
                ? `Unirme a la lista de espera de ${a.titulo}`
                : `Inscribirme en ${a.titulo}`;
          const dia = diaDe(a);
          return (
            <li key={a.id} className="flex gap-3 border-b border-rule py-3.5 last:border-b-0">
              <div className="num flex w-12 flex-none flex-col items-center self-start rounded-card bg-raised py-1.5 text-center">
                <span className="text-[11px] capitalize text-muted">{formatDay(dia, "short").split(" ")[0]}</span>
                <span className="text-[17px] font-medium leading-[22px]">{dia.slice(-2).replace(/^0/, "")}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-muted">
                  {nombreTipo(a.tipo)} · {a.gratuita ? "Gratis" : a.precio || "Pagado"}
                </p>
                <p className={cx("text-[14px] font-medium leading-[19px]", cancelada && "text-muted line-through")}>{a.titulo}</p>
                <p className="mt-0.5 text-[12px] text-muted">
                  <span className="num">{horario(a)}</span> · {a.lugar}
                  {a.responsable && <> · {a.responsable}</>}
                </p>
                {a.descripcion && <p className="mt-1 line-clamp-2 text-[12px] text-muted">{a.descripcion}</p>}
                {a.requisitos && <p className="mt-1 text-[12px]">Requisitos: {a.requisitos}</p>}
                {cancelada ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Pill tone="negative">Cancelada</Pill>
                    {a.motivo_cancelacion && <span className="text-[12px] text-muted">{a.motivo_cancelacion}</span>}
                  </div>
                ) : (
                  <p className={cx("num mt-1 text-[12px]", llena ? "text-muted" : libres <= 5 ? "font-medium text-accent-ink" : "text-muted")}>
                    {esperando
                      ? `Estás en el puesto ${a.puesto} de la lista de espera`
                      : llena
                        ? `Sin cupos${a.en_espera > 0 ? ` · ${a.en_espera} en lista de espera` : ""}`
                        : `Quedan ${libres} de ${a.capacidad}`}
                  </p>
                )}
              </div>
              {!cancelada && signedIn && (
                <button
                  type="button"
                  disabled={enviando === a.id || empezo}
                  aria-pressed={a.inscrito || esperando}
                  aria-label={etiqueta}
                  onClick={() => void alternar(a)}
                  className={cx(
                    "press h-11 flex-none self-center whitespace-nowrap rounded-full px-4 text-[13px] font-medium",
                    a.inscrito ? "bg-[var(--charcoal)] text-white" : esperando ? "bg-raised" : "border border-control",
                  )}
                >
                  {estadoBoton}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Toast message={toast?.texto ?? null} tone={toast?.tono} />
    </section>
  );
}
