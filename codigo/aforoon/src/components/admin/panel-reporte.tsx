"use client";

import { useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { TRAINING_KINDS } from "@/lib/lab";
import { useHechos } from "@/lib/metricas/fuente";
import { sumarDias, type Hechos } from "@/lib/metricas/hechos";
import { MINIMO_PERSONAS, calcularReporte, filasCsv, mesAnterior, periodoDelMes, type Conteo, type Reporte } from "@/lib/metricas/reporte";
import { Button } from "@/components/ui";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";
import { MapaCalor, Seccion, proporcion } from "./graficos";
import { TarjetasResumen, Tendencia, variacion } from "./tablero";
import { Encabezado, Estado, Pie } from "./pagina-admin";

/*
 * Reporte mensual para la municipalidad: una página imprimible (o PDF desde el navegador) y un
 * CSV, solo con agregados. Los grupos de menos de 5 personas se muestran como "menos de 5".
 */

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const tipoCapacitacion = (id: string) => TRAINING_KINDS.find((k) => k.id === id)?.name ?? id;
const TIPO_ACTIVIDAD: Record<string, string> = { charla: "Charlas", taller: "Talleres", curso: "Cursos", otro: "Otras" };

export function PanelReporte({ demo, hoy }: { demo: boolean; hoy: string }) {
  const meses = [hoy.slice(0, 7), mesAnterior(hoy.slice(0, 7)), mesAnterior(mesAnterior(hoy.slice(0, 7)))];
  const [mes, setMes] = useState(meses[1]);
  // El mes y el anterior, para comparar.
  const rango = { desde: `${mesAnterior(mes)}-01`, hasta: periodoDelMes(mes, hoy).hasta };
  const fuente = useHechos(demo, rango);
  const h = fuente.hechos;
  const r = useMemo(() => (h ? calcularReporte(h, mes) : null), [h, mes]);

  const descargar = () => {
    if (!r) return;
    const csv = filasCsv(r)
      .map((f) => f.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `aforoon-reporte-${mes}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Encabezado
        titulo={`Reporte de ${nombreMes(mes)}`}
        demo={demo}
        sub="Uso del Hub Providencia en el mes. Solo cifras agregadas, sin datos de personas."
        acciones={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <DropdownMenu
              label={nombreMes(mes)}
              aria-label={`Mes: ${nombreMes(mes)}`}
              items={meses.map((m) => ({ label: m === meses[0] ? `${nombreMes(m)} (en curso)` : nombreMes(m), selected: m === mes, onSelect: () => setMes(m) }))}
            />
            <Button onClick={descargar} disabled={!r}>
              <Download size={16} aria-hidden="true" /> CSV
            </Button>
            <Button variant="primary" onClick={() => window.print()} disabled={!r}>
              <Printer size={16} aria-hidden="true" /> Imprimir o PDF
            </Button>
          </div>
        }
      />
      {!r || !h ? <Estado error={fuente.error} /> : <Contenido r={r} h={h} />}
      <Pie demo={demo} texto="Las celdas con menos de 5 personas no muestran su número." />
    </>
  );
}

const mostrar = (c: Conteo) => (typeof c === "number" ? c.toLocaleString("es-CL") : c);

function Contenido({ r, h }: { r: Reporte; h: Hechos }) {
  const s = r.resumen;
  const a = r.actividades;
  return (
    <div className="mt-6 flex flex-col gap-6">
      {r.enCurso && (
        <p role="status" className="rounded-card bg-[var(--pill-warning-bg)] p-3 text-[14px] text-[var(--pill-warning-ink)] print:border print:border-border">
          El mes está en curso: las cifras van hasta el {Number(r.periodo.hasta.slice(8))} y se comparan con el mes anterior completo.
        </p>
      )}
      <p className="text-[16px] leading-[1.5]">
        En {nombreMes(r.mes)}, <strong className="num">{s.personas.toLocaleString("es-CL")}</strong> personas usaron el Hub en{" "}
        <strong className="num">{s.visitas.toLocaleString("es-CL")}</strong> visitas; <strong className="num">{s.nuevas}</strong> vinieron por primera vez.
      </p>

      <TarjetasResumen
        label="Resumen del mes"
        tarjetas={[
          { label: "Personas atendidas", valor: s.personas.toLocaleString("es-CL"), cambio: variacion(s.personas, s.personasAnt), resumen: <Tendencia cambio={variacion(s.personas, s.personasAnt)} frente="frente al mes anterior" />, nota: `Mes anterior: ${s.personasAnt.toLocaleString("es-CL")}` },
          { label: "Visitas (días-persona)", valor: s.visitas.toLocaleString("es-CL"), cambio: variacion(s.visitas, s.visitasAnt), resumen: <Tendencia cambio={variacion(s.visitas, s.visitasAnt)} frente="frente al mes anterior" />, nota: `Mes anterior: ${s.visitasAnt.toLocaleString("es-CL")}` },
          { label: "Personas nuevas", valor: s.nuevas, cambio: variacion(s.nuevas, s.nuevasAnt), resumen: <Tendencia cambio={variacion(s.nuevas, s.nuevasAnt)} frente="frente al mes anterior" />, nota: `Mes anterior: ${s.nuevasAnt}` },
          { label: "Horas de uso estimadas", valor: s.horas.toLocaleString("es-CL"), cambio: variacion(s.horas, s.horasAnt), resumen: <Tendencia cambio={variacion(s.horas, s.horasAnt)} frente="frente al mes anterior" />, nota: "Entre la entrada y la salida" },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 print:grid-cols-3">
        <Tabla id="perfil-titulo" titulo="Perfil" filas={r.quienes.segmento} />
        <Tabla id="motivo-titulo" titulo="Motivo de visita" filas={r.quienes.motivo} />
        <Tabla
          id="paises-titulo"
          titulo="Personas extranjeras"
          sub={`${mostrar(r.quienes.extranjeros)} en total, según el país del documento.`}
          filas={r.quienes.paises}
          vacio="Ninguna en el mes."
        />
      </div>

      <Seccion id="espacios-titulo" titulo="Uso de los espacios" sub="Ocupación real (personas que llegaron sobre cupos abiertos), por zona y día de la semana.">
        <MapaCalor
          ariaLabel="Ocupación real por zona y día de la semana"
          columnas={["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"]}
          filas={r.espacios.map((z) => ({ label: z.zona, valores: z.valores }))}
          detalle={(i, j) => {
            const z = r.espacios[i];
            const v = z.valores[j];
            const dia = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábados"][j];
            return v == null ? `${z.zona}, ${dia}: sin datos` : `${z.zona}, ${dia}: llegaron personas al ${Math.round(v * 100)} % de los cupos abiertos`;
          }}
        />
      </Seccion>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 print:grid-cols-2">
        <Seccion id="actividades-titulo" titulo="Actividades" sub={`${a.actividades} actividades · ${mostrar(a.asistentesUnicos < MINIMO_PERSONAS && a.asistentesUnicos > 0 ? "menos de 5" : a.asistentesUnicos)} personas distintas asistieron.`}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="h-8 text-left font-normal">Tipo</th>
                <th className="h-8 px-2 text-right font-normal">Cantidad</th>
                <th className="h-8 px-2 text-right font-normal">Asistencias</th>
                <th className="h-8 text-right font-normal">Asistencia</th>
              </tr>
            </thead>
            <tbody>
              {a.porTipo.map((t) => (
                <tr key={t.tipo} className="border-t border-rule">
                  <td className="py-2">{TIPO_ACTIVIDAD[t.tipo] ?? t.tipo}</td>
                  <td className="num px-2 py-2 text-right">{t.actividades}</td>
                  <td className="num px-2 py-2 text-right">{t.asistieron}</td>
                  <td className="num py-2 text-right">{proporcion(t.asistieron, t.conCupo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {a.espera.total > 0 && (
            <p className="mt-2 text-[13px] text-muted">
              Lista de espera: de {a.espera.total} personas, {a.espera.subieron} obtuvieron cupo y {a.espera.asistieron} asistieron.
            </p>
          )}
        </Seccion>
        <Seccion id="lab-titulo" titulo="Lab881 y capacitaciones" sub={`${r.lab.horasUsadas} horas de máquina usadas.`}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="h-8 text-left font-normal">Capacitación</th>
                <th className="h-8 px-2 text-right font-normal">Horas de uso</th>
                <th className="h-8 text-right font-normal">Habilitadas nuevas</th>
              </tr>
            </thead>
            <tbody>
              {TRAINING_KINDS.map((k) => {
                const horas = r.lab.porTipo.find((x) => x.tipo === k.id)?.horas ?? 0;
                const cap = r.lab.capacitaciones.find((x) => x.tipo === k.id);
                return (
                  <tr key={k.id} className="border-t border-rule">
                    <td className="py-2">{tipoCapacitacion(k.id)}</td>
                    <td className="num px-2 py-2 text-right">{horas} h</td>
                    <td className="num py-2 text-right">{cap ? mostrar(cap.aprobados) : 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Seccion>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 print:grid-cols-2">
        <Seccion id="inclusion-titulo" titulo="Inclusión" sub="Personas que no dependen de la app.">
          <Lista
            filas={[
              { label: "Registradas en el mesón este mes", value: r.inclusion.registradasEnMeson },
              { label: "Atendidas que se registraron en el mesón", value: r.inclusion.atendidasRegistradasEnMeson },
              { label: "Entraron alguna vez con tarjeta o RUT (sin QR)", value: r.inclusion.sinTelefono },
            ]}
          />
        </Seccion>
        <Seccion id="calidad-titulo" titulo="Calidad del servicio">
          <Lista
            filas={[
              { label: "Reservas sin llegada (no-show)", value: proporcion(r.calidad.noShow.faltas, r.calidad.noShow.n) },
              { label: "Tiempo de validación (mediana)", value: r.calidad.latencia.mediana == null ? "—" : `${r.calidad.latencia.mediana.toLocaleString("es-CL")} s · meta: menos de 7 s` },
              { label: "Validaciones sobre 7 s", value: proporcion(r.calidad.sobreMeta, r.calidad.conLatencia) },
              { label: "Lecturas registradas sin internet", value: proporcion(r.calidad.enCola, r.calidad.lecturas) },
            ]}
          />
        </Seccion>
      </div>

      <Seccion id="metodo-titulo" titulo="Notas de método">
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
          <li>Una persona atendida es alguien con al menos una entrada aprobada o por excepción en el mes. Una visita es un día-persona: entrar y salir dos veces el mismo día cuenta una vez.</li>
          <li>Nueva: su primera visita registrada cae en el mes y se registró después del {Number(h.desde.slice(8))}/{h.desde.slice(5, 7)}.</li>
          <li>Las horas de uso suman el tiempo entre la entrada y la salida de las reservas de espacio; sin salida marcada, se cuenta hasta el fin del bloque.</li>
          <li>El perfil y el motivo de visita los declara cada persona al registrarse y no se actualizan. El país sale del documento (pasaporte o DNI).</li>
          <li>Los grupos de menos de {MINIMO_PERSONAS} personas no muestran su número. Los porcentajes con menos de 20 casos se muestran como conteo.</li>
          <li>Todavía no se mide: días con un terminal sin conexión, satisfacción ni comuna de residencia.</li>
        </ul>
      </Seccion>
      <p className="num text-[12px] text-muted">
        Periodo: {r.periodo.desde} a {r.periodo.hasta}. Mes anterior: {r.anterior.desde} a {r.anterior.hasta}. Generado el {sumarDias(h.reloj.dia, 0)}.
      </p>
    </div>
  );
}

function Tabla({ id, titulo, sub, filas, vacio = "Sin datos." }: { id: string; titulo: string; sub?: string; filas: { label: string; value: Conteo }[]; vacio?: string }) {
  return (
    <Seccion id={id} titulo={titulo} sub={sub}>
      {filas.length ? <Lista filas={filas} /> : <p className="text-[13px] text-muted">{vacio}</p>}
    </Seccion>
  );
}

function Lista({ filas }: { filas: { label: string; value: Conteo | string }[] }) {
  return (
    <ul>
      {filas.map((f) => (
        <li key={f.label} className="flex items-baseline justify-between gap-3 border-b border-rule py-2 text-[13px] last:border-b-0">
          <span>{f.label}</span>
          <span className="num flex-none">{typeof f.value === "number" ? f.value.toLocaleString("es-CL") : f.value}</span>
        </li>
      ))}
    </ul>
  );
}
