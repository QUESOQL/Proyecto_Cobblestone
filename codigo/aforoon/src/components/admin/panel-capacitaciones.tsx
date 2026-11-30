"use client";

import { useMemo } from "react";
import { TRAINING_KINDS } from "@/lib/lab";
import { useHechos } from "@/lib/metricas/fuente";
import { sumarDias } from "@/lib/metricas/hechos";
import { capacitaciones } from "@/lib/metricas/periodo";
import { TrainingAdmin } from "@/components/training-admin";
import { Seccion, proporcion } from "./graficos";
import { Encabezado, Pie } from "./pagina-admin";

/*
 * Capacitaciones de máquinas: marcar asistencia y aprobar (antes estaba al final del panel),
 * las habilitaciones que vencen en 30 días y la demanda de las últimas 12 semanas.
 * Aprobar solo es posible con la asistencia marcada (aprobar_capacitacion lo exige).
 */

const nombre = (id: string) => TRAINING_KINDS.find((k) => k.id === id)?.name ?? id;

export function PanelCapacitaciones({ demo }: { demo: boolean }) {
  const fuente = useHechos(demo, { antes: 83 });
  const h = fuente.hechos;
  const demanda = useMemo(() => (h ? capacitaciones(h, { desde: sumarDias(h.reloj.dia, -83), hasta: h.reloj.dia }) : []), [h]);
  const porVencer = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of h?.porVencer ?? []) m.set(v.tipo, (m.get(v.tipo) ?? 0) + 1);
    return m;
  }, [h]);

  return (
    <>
      <Encabezado titulo="Capacitaciones" demo={demo} sub="Asistencia y aprobación por sesión. Aprobar habilita las máquinas de ese tipo; solo se aprueba a quien asistió." />
      <div className="mt-6 flex flex-col gap-6">
        <TrainingAdmin />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Seccion id="demanda-titulo" titulo="Demanda" sub="Últimas 12 semanas: inscritos sobre cupos y personas habilitadas, por tipo de máquina.">
            {!demanda.length ? (
              <p className="text-[13px] text-muted">{fuente.error ?? "Sin sesiones en el periodo."}</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-[12px] text-muted">
                    <th className="h-8 text-left font-normal">Capacitación</th>
                    <th className="h-8 px-2 text-right font-normal">Sesiones</th>
                    <th className="h-8 px-2 text-right font-normal">Inscritos / cupos</th>
                    <th className="h-8 text-right font-normal">Habilitadas</th>
                  </tr>
                </thead>
                <tbody>
                  {demanda.map((d) => (
                    <tr key={d.tipo} className="border-t border-rule">
                      <td className="py-2">{nombre(d.tipo)}</td>
                      <td className="num px-2 py-2 text-right">{d.sesiones}</td>
                      <td className="num px-2 py-2 text-right">
                        {d.inscritos} / {d.cupos} <span className="text-muted">({proporcion(d.inscritos, d.cupos)})</span>
                      </td>
                      <td className="num py-2 text-right">{d.aprobados}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Seccion>
          <Seccion id="vencen-titulo" titulo="Habilitaciones por vencer" sub="Aprobaciones que vencen en los próximos 30 días: conviene invitar a repetir la capacitación.">
            <ul>
              {TRAINING_KINDS.map((k) => (
                <li key={k.id} className="flex items-baseline justify-between border-b border-rule py-2 text-[13px] last:border-b-0">
                  <span>{k.name}</span>
                  <span className="num">{porVencer.get(k.id) ?? 0}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-muted">Hoy las habilitaciones no vencen mientras el Hub no defina su vigencia.</p>
          </Seccion>
        </div>
      </div>
      <Pie demo={demo} />
    </>
  );
}
