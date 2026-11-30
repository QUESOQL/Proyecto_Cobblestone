"use client";

import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { formatMin } from "@/lib/data";
import type { Celda, DatosHoy } from "@/lib/metricas/hoy";
import { Pill, cx } from "@/components/ui";
import { Leyenda } from "./graficos";

/** Grilla zona × bloque: reservados sobre cupos y, en lo ya iniciado, cuántos llegaron. */
export function GrillaBloques({ datos }: { datos: DatosHoy }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[13px]">
        <thead>
          <tr className="text-[12px] text-muted">
            <th className="h-9 pr-3 text-left font-normal">Zona</th>
            {datos.bloques.map((b) => {
              const actual = datos.bloqueActual?.id === b.id;
              return (
                <th key={b.id} scope="col" className={cx("num h-9 px-2 text-center font-normal", actual && "rounded-t-[6px] bg-raised font-medium text-text")}>
                  {b.inicio}
                  {actual && <span className="sr-only"> (en curso)</span>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {datos.grilla.map((z) => {
            const abiertaZona = abierta === z.zona;
            return (
              <Fragment key={z.zona}>
                <tr className="border-t border-rule">
                  <th scope="row" className="py-1 pr-3 text-left font-normal">
                    <button type="button" onClick={() => setAbierta(abiertaZona ? null : z.zona)} aria-expanded={abiertaZona} className="press inline-flex min-h-11 items-center gap-1 font-medium">
                      <ChevronRight size={14} className={cx("transition-transform", abiertaZona && "rotate-90")} aria-hidden="true" />
                      {z.nombre}
                    </button>
                  </th>
                  {z.celdas.map((c) => (
                    <CeldaBloque key={c.bloque} c={c} actual={datos.bloqueActual?.id === c.bloque} />
                  ))}
                </tr>
                {abiertaZona &&
                  z.espacios.map((e) => (
                    <tr key={e.nombre} className="text-muted">
                      <th scope="row" className="py-1.5 pl-5 pr-3 text-left text-[12px] font-normal">
                        {e.nombre}
                      </th>
                      {e.celdas.map((c) => (
                        <CeldaBloque key={c.bloque} c={c} actual={datos.bloqueActual?.id === c.bloque} chica />
                      ))}
                    </tr>
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CeldaBloque({ c, actual, chica = false }: { c: Celda; actual: boolean; chica?: boolean }) {
  if (c.cerrado)
    return (
      <td className={cx("px-2 py-1.5 text-center text-[12px] text-muted", actual && "bg-raised")}>
        <span className="block rounded-[4px] bg-[repeating-linear-gradient(135deg,var(--rule)_0_4px,transparent_4px_8px)] py-1.5">Cerrado</span>
      </td>
    );
  const lleno = c.capacidad > 0 && c.reservados >= c.capacidad && c.momento !== "pasado";
  return (
    <td className={cx("num px-2 py-1.5 text-center", actual && "bg-raised")}>
      <span className={cx("block", chica ? "text-[12px]" : "text-[14px] font-medium", lleno && "text-[var(--negative)]")}>
        {c.reservados}
        <span className={cx("font-normal", !lleno && "text-muted")}>/{c.capacidad}</span>
      </span>
      {!chica && (
        <span className={cx("block text-[11px]", lleno ? "text-[var(--negative)]" : "text-muted")}>
          {lleno ? "Lleno" : c.momento === "futuro" ? "reservado" : `${c.llegaron} llegaron`}
        </span>
      )}
    </td>
  );
}

const DESDE = 8 * 60;
const HASTA = 20 * 60;
const pos = (min: number) => `${(Math.min(HASTA, Math.max(DESDE, min)) - DESDE) / (HASTA - DESDE) * 100}%`;

/** Una fila por máquina con sus horas reservadas hoy (de 08:00 a 20:00) y la hora actual. */
export function LineaMaquinas({ datos }: { datos: DatosHoy }) {
  const ahora = datos.minuto >= DESDE && datos.minuto <= HASTA;
  return (
    <div>
      <Leyenda
        series={[
          { label: "En uso o ya usada", color: "var(--text)" },
          { label: "Reservada", color: "var(--inactive)" },
        ]}
      />
      <div className="mt-3 overflow-x-auto">
        <div className="min-w-[560px]">
          <div className="ml-[170px] mr-2 flex justify-between pb-1 text-[11px] text-muted">
            {[8, 10, 12, 14, 16, 18, 20].map((h) => (
              <span key={h} className="num w-0 text-center">
                {String(h).padStart(2, "0")}
              </span>
            ))}
          </div>
          <ul>
            {datos.maquinas.linea.map((m) => {
              const fuera = m.estado !== "disponible";
              return (
                <li key={m.id} className="flex items-center gap-2 border-t border-rule py-1.5">
                  <span className="flex w-[162px] flex-none items-center gap-1.5 truncate text-[13px]">
                    <span className="truncate">{m.nombre}</span>
                    {fuera && <Pill tone="negative">{m.estado === "mantencion" ? "Mantención" : "Fuera"}</Pill>}
                  </span>
                  <div className="relative h-6 flex-1 rounded-[4px] bg-raised">
                    {m.usos.map((u, i) => {
                      const fin = u.inicio + u.horas * 60;
                      const usado = u.entro || fin <= datos.minuto;
                      return (
                        <span
                          key={i}
                          className="absolute top-1 bottom-1 rounded-[3px]"
                          style={{ left: pos(u.inicio), width: `calc(${pos(fin)} - ${pos(u.inicio)} - 2px)`, background: fuera ? "var(--negative)" : usado ? "var(--text)" : "var(--inactive)" }}
                          title={`${m.nombre}: ${formatMin(u.inicio)}–${formatMin(Math.min(fin, 24 * 60 - 1))}`}
                        />
                      );
                    })}
                    {ahora && <span className="absolute -top-0.5 -bottom-0.5 w-[2px] bg-[var(--text)] shadow-[0_0_0_1px_var(--surface)]" style={{ left: pos(datos.minuto) }} aria-hidden="true" />}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <p className="sr-only">
        {datos.maquinas.linea.map((m) => `${m.nombre}: ${m.usos.length ? m.usos.map((u) => `${formatMin(u.inicio)} por ${u.horas} h`).join(", ") : "libre"}.`).join(" ")}
      </p>
    </div>
  );
}
