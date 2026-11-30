"use client";

import { useMemo, useState } from "react";
import { formatMin } from "@/lib/data";
import { useHechos } from "@/lib/metricas/fuente";
import { sumarDias, type Hechos } from "@/lib/metricas/hechos";
import {
  anticipacion,
  espacios,
  frecuencia,
  mapaCalor,
  maquinas,
  noShow,
  nuevas,
  perdidaPorZona,
  puerta,
  quienes,
  usoSemanal,
  visitas,
  type Periodo,
} from "@/lib/metricas/periodo";
import { Tabs } from "@/components/ui";
import { BarrasApiladas, ListaBarras, MapaCalor, Seccion, pct, proporcion } from "./graficos";
import { TarjetasResumen, Tendencia, variacion } from "./tablero";
import { Encabezado, Estado, Pie } from "./pagina-admin";

/*
 * Tendencias: semana y mes, para planificar. Compara siempre con el periodo anterior de igual
 * largo. Los porcentajes con menos de 20 casos se muestran como conteo.
 */

const PERIODOS = [
  { id: "4", label: "4 semanas" },
  { id: "8", label: "8 semanas" },
  { id: "12", label: "12 semanas" },
] as const;
type IdPeriodo = (typeof PERIODOS)[number]["id"];

const DIAS = ["", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export function PanelTendencias({ demo }: { demo: boolean }) {
  const [semanas, setSemanas] = useState<IdPeriodo>("4");
  const n = Number(semanas);
  // El doble de días: el periodo y el anterior, para comparar.
  const fuente = useHechos(demo, { antes: n * 14 - 1 });
  const h = fuente.hechos;

  return (
    <>
      <Encabezado
        titulo="Tendencias"
        demo={demo}
        sub="Personas, ocupación y la puerta, comparadas con el periodo anterior de igual largo."
        acciones={<Tabs items={PERIODOS.map((p) => ({ id: p.id, label: p.label }))} value={semanas} onChange={setSemanas} label="Periodo" />}
      />
      {!h ? <Estado error={fuente.error} /> : <Contenido h={h} semanas={n} />}
      <Pie demo={demo} texto="Solo cuentan los días ya ocurridos." />
    </>
  );
}

function Contenido({ h, semanas }: { h: Hechos; semanas: number }) {
  const [vista, setVista] = useState<"real" | "reservado">("real");
  const hoy = h.reloj.dia;
  const p: Periodo = { desde: sumarDias(hoy, -(semanas * 7 - 1)), hasta: hoy };
  const ant: Periodo = { desde: sumarDias(p.desde, -semanas * 7), hasta: sumarDias(p.desde, -1) };

  const c = useMemo(() => {
    const v = visitas(h, p);
    const va = visitas(h, ant);
    return {
      v,
      va,
      nuevas: nuevas(h, p).size,
      nuevasAnt: nuevas(h, ant).size,
      semanal: usoSemanal(h, p),
      frecuencia: frecuencia(h, p),
      calor: mapaCalor(h, p),
      perdida: perdidaPorZona(h, p),
      noShow: noShow(h, p),
      noShowAnt: noShow(h, ant),
      anticipacion: anticipacion(h, p),
      espacios: espacios(h, p),
      quienes: quienes(h, p),
      maquinas: maquinas(h, p),
      puerta: puerta(h, p),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h, semanas]);

  const tasaNs = c.noShow.total.n ? c.noShow.total.faltas / c.noShow.total.n : null;
  const tasaNsAnt = c.noShowAnt.total.n ? c.noShowAnt.total.faltas / c.noShowAnt.total.n : null;

  return (
    <div className="mt-6 flex flex-col gap-6">
      {/* 1. Uso */}
      <TarjetasResumen
        label="Uso del periodo"
        tarjetas={[
          { label: "Personas distintas", valor: c.v.personas, cambio: variacion(c.v.personas, c.va.personas), resumen: <Tendencia cambio={variacion(c.v.personas, c.va.personas)} frente="frente al periodo anterior" />, nota: `Antes: ${c.va.personas}` },
          { label: "Visitas (días-persona)", valor: c.v.diasPersona.toLocaleString("es-CL"), cambio: variacion(c.v.diasPersona, c.va.diasPersona), resumen: <Tendencia cambio={variacion(c.v.diasPersona, c.va.diasPersona)} frente="frente al periodo anterior" />, nota: `Antes: ${c.va.diasPersona.toLocaleString("es-CL")}` },
          { label: "Personas nuevas", valor: c.nuevas, cambio: variacion(c.nuevas, c.nuevasAnt), resumen: <Tendencia cambio={variacion(c.nuevas, c.nuevasAnt)} frente="frente al periodo anterior" />, nota: "Primera visita desde que se registraron" },
          {
            label: "No llegaron a su reserva",
            valor: proporcion(c.noShow.total.faltas, c.noShow.total.n),
            distintivo: tasaNsAnt != null ? `Antes ${proporcion(c.noShowAnt.total.faltas, c.noShowAnt.total.n)}` : undefined,
            resumen: `${c.noShow.total.faltas.toLocaleString("es-CL")} de ${c.noShow.total.n.toLocaleString("es-CL")} reservas`,
            nota: "Cupos que quedaron sin usar",
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Seccion id="semanal-titulo" titulo="Personas por semana" sub="Distintas con al menos una entrada. Nueva: su primera visita desde que se registró.">
          <BarrasApiladas
            ariaLabel="Personas distintas por semana, nuevas y recurrentes"
            series={[
              { id: "nuevas", label: "Nuevas", tinta: "fuerte" },
              { id: "recurrentes", label: "Recurrentes", tinta: "suave" },
            ]}
            grupos={c.semanal.map((s) => ({
              label: `${s.lunes.slice(8, 10)}/${s.lunes.slice(5, 7)}`,
              titulo: `Semana del ${s.lunes.slice(8, 10)}/${s.lunes.slice(5, 7)}`,
              valores: { nuevas: s.nuevas, recurrentes: s.recurrentes },
            }))}
          />
        </Seccion>
        <Seccion id="frecuencia-titulo" titulo="Frecuencia de visita" sub="Cuántos días vino cada persona en el periodo.">
          <ListaBarras filas={c.frecuencia} total={c.v.personas} />
        </Seccion>
      </div>

      {/* 2. Mapa de calor */}
      <Seccion
        id="calor-titulo"
        titulo="Cuándo se llena"
        sub={`Ocupación promedio por día y bloque (${c.calor.capacidad} cupos por bloque). ${vista === "real" ? "Real: personas que llegaron." : "Reservado: cupos tomados, llegaran o no."}`}
        accion={
          <Tabs
            items={[
              { id: "real" as const, label: "Real" },
              { id: "reservado" as const, label: "Reservado" },
            ]}
            value={vista}
            onChange={setVista}
            label="Qué mostrar"
          />
        }
      >
        <MapaCalor
          ariaLabel={`Ocupación ${vista} por día de la semana y bloque`}
          columnas={h.bloques.map((b) => b.inicio)}
          filas={c.calor.filas.map((f) => ({ label: DIAS[f.wd], valores: f.celdas.map((x) => (vista === "real" ? x.real : x.reservado)) }))}
          detalle={(i, j) => {
            const f = c.calor.filas[i];
            const x = f.celdas[j];
            return `${DIAS[f.wd]} ${h.bloques[j].inicio}: ${pct(x.real)} real, ${pct(x.reservado)} reservado · promedio de ${x.dias} ${x.dias === 1 ? "día" : "días"}`;
          }}
        />
      </Seccion>

      {/* 3. Capacidad perdida */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <Seccion id="perdida-titulo" titulo="Reservado frente a real" sub="Reservas ya ocurridas y cuántas llegaron.">
          <ListaBarras filas={c.perdida.map((z) => ({ label: z.zona, value: z.llegaron, base: z.reservadas, nota: `${z.reservadas - z.llegaron} cupos reservados sin uso` }))} />
        </Seccion>
        <Seccion
          id="noshow-titulo"
          titulo="No llegaron, por perfil"
          sub={`No-show del periodo: ${tasaNs == null ? "—" : proporcion(c.noShow.total.faltas, c.noShow.total.n)}${tasaNsAnt != null ? ` (antes ${proporcion(c.noShowAnt.total.faltas, c.noShowAnt.total.n)})` : ""}.`}
        >
          <ListaBarras filas={c.noShow.porSegmento.map((s) => ({ label: s.label, value: s.faltas, base: s.n }))} />
        </Seccion>
        <Seccion id="anticipacion-titulo" titulo="No llegaron, por anticipación" sub="Las reservas hechas con mucha anticipación fallan más.">
          <ListaBarras filas={c.noShow.porAnticipacion.map((s) => ({ label: s.label, value: s.faltas, base: s.n }))} />
        </Seccion>
      </div>

      {/* 4. Espacios */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Seccion id="espacios-titulo" titulo="Ocupación real por espacio" sub="Personas que llegaron sobre los cupos abiertos del periodo.">
          <ListaBarras filas={c.espacios.porUnidad.map((u) => ({ label: u.nombre, value: u.llegaron, base: u.cupos }))} />
        </Seccion>
        <div className="flex flex-col gap-6">
          <Seccion id="reservan-titulo" titulo="Con cuánta anticipación reservan" sub="Reservas del periodo según cuántos días antes se hicieron.">
            <ListaBarras filas={c.anticipacion} total={c.anticipacion.reduce((a, x) => a + x.value, 0)} />
          </Seccion>
          <Seccion id="permanencia-titulo" titulo="Permanencia" sub="Mediana entre la entrada y la salida, por zona.">
            <ul>
              {c.espacios.permanencia.map((z) => (
                <li key={z.zona} className="flex items-baseline justify-between border-b border-rule py-2 text-[13px] last:border-b-0">
                  <span>{z.zona}</span>
                  <span className="num">
                    {z.mediana == null ? "—" : `${Math.floor(z.mediana / 60)} h ${String(z.mediana % 60).padStart(2, "0")} min`}
                    <span className="ml-1.5 text-[12px] text-muted">n = {z.n}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Seccion>
        </div>
      </div>

      {/* 5. Quiénes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Seccion id="segmento-titulo" titulo="Quiénes vienen" sub={`${c.quienes.total} personas distintas en el periodo, por perfil declarado.`}>
          <ListaBarras filas={c.quienes.segmento} total={c.quienes.total} />
        </Seccion>
        <Seccion id="motivo-titulo" titulo="Para qué vienen" sub="Motivo principal declarado al registrarse.">
          <ListaBarras filas={c.quienes.motivo} total={c.quienes.total} />
        </Seccion>
      </div>

      {/* 6. Lab881 */}
      <Seccion id="lab-titulo" titulo="Lab881 y cowork textil" sub="Horas reservadas frente a horas usadas por máquina; las canceladas por retraso cuentan como reservadas.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="h-9 text-left font-normal">Máquina</th>
                <th className="h-9 px-3 text-right font-normal">Reservadas</th>
                <th className="h-9 px-3 text-right font-normal">Usadas</th>
                <th className="h-9 px-3 text-right font-normal">Uso</th>
                <th className="h-9 text-right font-normal">Por retraso</th>
              </tr>
            </thead>
            <tbody>
              {c.maquinas.map((m) => (
                <tr key={m.id} className="border-t border-rule">
                  <td className="py-2">{m.nombre}</td>
                  <td className="num px-3 py-2 text-right">{m.reservadas} h</td>
                  <td className="num px-3 py-2 text-right">{m.usadas} h</td>
                  <td className="num px-3 py-2 text-right">{proporcion(m.usadas, m.reservadas)}</td>
                  <td className="num py-2 text-right">{m.retrasos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Seccion>

      {/* 7. Puerta */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <Seccion id="metodo-titulo" titulo="Cómo entran" sub="Entradas aprobadas por método.">
          <ListaBarras filas={c.puerta.metodo} total={c.puerta.metodo.reduce((a, x) => a + x.value, 0)} />
        </Seccion>
        <Seccion id="resultados-titulo" titulo="Resultados de la puerta" sub={`${c.puerta.entradas} lecturas de entrada.`}>
          <ListaBarras filas={c.puerta.resultados.filter((r) => r.value > 0)} total={c.puerta.entradas} />
        </Seccion>
        <Seccion
          id="latencia-titulo"
          titulo="Tiempo de validación"
          sub={`Meta: menos de 7 s. Mediana ${fmtS(c.puerta.latencia.total.mediana)}, p90 ${fmtS(c.puerta.latencia.total.p90)}. Sin los accesos subidos sin internet.`}
        >
          <ul>
            {c.puerta.latencia.porMetodo.map((m) => (
              <li key={m.label} className="flex items-baseline justify-between border-b border-rule py-2 text-[13px] last:border-b-0">
                <span>{m.label}</span>
                <span className="num">
                  {fmtS(m.mediana)} <span className="text-muted">· p90 {fmtS(m.p90)}</span>
                  {m.sobreMeta > 0 && <span className="ml-1.5 text-[12px] text-[var(--negative)]">{m.sobreMeta} sobre 7 s</span>}
                </span>
              </li>
            ))}
          </ul>
        </Seccion>
      </div>
      <Seccion id="terminales-titulo" titulo="Por terminal" sub="Lecturas subidas sin internet e ingresos por excepción sobre las entradas de cada terminal. Es para revisar la conexión y los criterios, no para comparar personas.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="h-9 text-left font-normal">Terminal</th>
                <th className="h-9 px-3 text-right font-normal">Lecturas</th>
                <th className="h-9 px-3 text-right font-normal">Sin internet</th>
                <th className="h-9 text-right font-normal">Excepciones</th>
              </tr>
            </thead>
            <tbody>
              {c.puerta.terminales.map((t) => (
                <tr key={t.terminal} className="border-t border-rule">
                  <td className="py-2">{t.terminal}</td>
                  <td className="num px-3 py-2 text-right">{t.accesos}</td>
                  <td className="num px-3 py-2 text-right">{proporcion(t.enCola, t.accesos)}</td>
                  <td className="num py-2 text-right">{proporcion(t.excepciones, t.entradas)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Seccion>
      <p className="sr-only">Periodo del {p.desde} al {p.hasta}, comparado con el del {ant.desde} al {ant.hasta}. Hora del Hub {formatMin(h.reloj.minuto)}.</p>
    </div>
  );
}

const fmtS = (x: number | null) => (x == null ? "—" : `${x.toLocaleString("es-CL")} s`);
