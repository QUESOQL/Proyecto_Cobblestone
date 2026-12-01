"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Download, WifiOff, X } from "lucide-react";
import { formatDay, formatMin } from "@/lib/data";
import { useAforo, useHydrated } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { exportarDemo } from "@/lib/panel";
import { useHechos } from "@/lib/metricas/fuente";
import { GRACIA_MIN, META_LATENCIA_S, calcularHoy, type DatosHoy } from "@/lib/metricas/hoy";
import { Avatar, Pill, cx } from "@/components/ui";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";
import { Seccion } from "./graficos";
import { GraficoArea, TablaPestanas, TarjetasResumen, Tendencia, variacion, type Tarjeta } from "./tablero";
import { serieDiaria } from "@/lib/metricas/periodo";
import { aMinutos, sumarDias } from "@/lib/metricas/hechos";
import { Encabezado, Estado, Pie } from "./pagina-admin";
import { GrillaBloques, LineaMaquinas } from "./hoy-grilla";

/*
 * Hoy: operación en vivo. Arriba lo que hay que resolver (incidencias), después cuánta gente
 * hay y dónde queda cupo, quiénes no llegaron, las actividades y el estado de la puerta.
 * Se actualiza cada minuto.
 */

const COLUMNAS_CSV = ["dia", "bloque", "espacio", "socio", "perfil", "estado", "entrada", "salida", "metodo"];
const VISIBLES = 3;

export function PanelHoy({ demo }: { demo: boolean }) {
  const fuente = useHechos(demo, { antes: 7, despues: 2 }, { conVivo: true, cadaMs: 60_000 });
  const datos = useMemo(() => (fuente.hechos && fuente.vivo ? calcularHoy(fuente.hechos, fuente.vivo) : null), [fuente.hechos, fuente.vivo]);
  const exportar = useExportar(demo);

  if (!datos) return <Estado error={fuente.error} />;
  return (
    <>
      {fuente.error && (
        <p role="alert" className="mb-4 rounded-card bg-[var(--pill-warning-bg)] p-3 text-[14px] text-[var(--pill-warning-ink)]">
          {fuente.error}
        </p>
      )}
      <Encabezado
        titulo="Hoy"
        demo={demo}
        dia={datos.dia}
        minuto={datos.minuto}
        actualizado={demo ? null : fuente.vivo?.generado}
        sub={datos.hallazgos.length ? datos.hallazgos.join(" · ") : "Sin pendientes por ahora"}
        acciones={
          <DropdownMenu
            label="Exportar"
            icon={<Download size={16} aria-hidden="true" />}
            aria-label="Exportar"
            items={[{ label: "Accesos de hoy (CSV)", onSelect: () => void exportar(datos.dia) }]}
          />
        }
      />

      <div className="mt-6 flex flex-col gap-6">
        <TarjetasResumen label="Cifras de hoy" tarjetas={tarjetasDe(datos)} />
        <GraficoReservas demo={demo} />
        <TablaPestanas
          label="Detalle de hoy"
          pestanas={[
            { id: "revisar", label: "Para revisar", cuenta: datos.incidencias.reduce((a, g) => a + g.filas.length, 0), contenido: <ParaRevisar datos={datos} demo={demo} /> },
            {
              id: "bloques",
              label: "Reservas por bloque",
              contenido: (
                <Seccion id="grilla-titulo" titulo="Reservas por bloque" sub="Reservados sobre cupos; en los bloques ya iniciados, cuántos llegaron. Toca una zona para ver sus espacios.">
                  <GrillaBloques datos={datos} />
                </Seccion>
              ),
            },
            { id: "sinllegada", label: "Sin llegada", cuenta: datos.sinLlegada.length, contenido: <SinLlegada datos={datos} /> },
            { id: "actividades", label: "Actividades", cuenta: datos.actividades.length + datos.sesiones.length, contenido: <ActividadesHoy datos={datos} demo={demo} /> },
            {
              id: "maquinas",
              label: "Máquinas",
              cuenta: datos.maquinas.noDisponibles.length || undefined,
              contenido: (
                <Seccion
                  id="maquinas-titulo"
                  titulo="Máquinas hoy"
                  sub="Horas reservadas de 08:00 a 20:00. La línea marca la hora actual."
                  accion={
                    datos.maquinas.noDisponibles.length ? (
                      <span className="text-[13px] text-[var(--negative)]">
                        {datos.maquinas.noDisponibles
                          .map((m) => `${m.nombre}: ${m.estado === "mantencion" ? "en mantención" : "fuera de servicio"}${m.reservas ? ` · ${m.reservas} ${m.reservas === 1 ? "reserva" : "reservas"} en 48 h` : ""}`)
                          .join(" · ")}
                      </span>
                    ) : undefined
                  }
                >
                  <LineaMaquinas datos={datos} />
                </Seccion>
              ),
            },
          ]}
        />
        <EstadoPuerta datos={datos} />
      </div>
      <Pie demo={demo} texto={demo ? "" : "Se actualiza cada minuto."} />
      <AvisoPuerta datos={datos} />
    </>
  );
}

/** Las cuatro tarjetas de arriba: gente dentro, personas del día, cupos libres e incidencias. */
function tarjetasDe(d: DatosHoy): Tarjeta[] {
  const diaPasado = formatDay(d.distintas.diaSemanaPasada, "long").toLowerCase();
  const cambio = variacion(d.distintas.hoy, d.distintas.semanaPasada);
  const b = d.bloqueActual;
  const incidencias = d.incidencias.reduce((a, g) => a + g.filas.length, 0);
  return [
    {
      label: "Personas dentro ahora",
      valor: d.dentro.n,
      distintivo: d.dentro.aforo ? `${Math.round((d.dentro.n / d.dentro.aforo) * 100)} %` : undefined,
      resumen: `De ${d.dentro.aforo} de capacidad de los espacios`,
      nota: d.dentro.conSalida != null && d.dentro.conSalida < 0.8 ? "Estimado: faltan salidas por marcar" : "Según las entradas y salidas de la puerta",
    },
    {
      label: "Personas distintas hoy",
      valor: d.distintas.hoy,
      cambio,
      resumen: <Tendencia cambio={cambio} frente={`frente al ${diaPasado.split(" ")[0]} pasado`} />,
      nota: `El ${diaPasado} a esta hora: ${d.distintas.semanaPasada}`,
    },
    {
      label: "Cupos libres ahora",
      valor: b ? b.libres : "—",
      alerta: !!b && b.libres === 0,
      distintivo: b ? `Bloque ${b.inicio}` : undefined,
      resumen: !b ? "Fuera del horario de bloques" : b.libres === 0 ? "Bloque lleno" : `${Math.round(((b.capacidad - b.libres) / Math.max(1, b.capacidad)) * 100)} % reservado`,
      nota: b ? `De ${b.capacidad} cupos, de ${b.inicio} a ${b.fin}` : undefined,
    },
    {
      label: "Incidencias de la puerta",
      valor: incidencias,
      resumen: incidencias ? d.incidencias.map((g) => `${g.titulo}: ${g.filas.length}`).slice(0, 2).join(" · ") : "Sin incidencias desde las 08:00",
      nota: "Lecturas que no fueron un acceso normal",
    },
  ];
}

/** Reservas y llegadas por día de los últimos 3 meses (carga aparte: no se refresca cada minuto). */
function GraficoReservas({ demo }: { demo: boolean }) {
  const fuente = useHechos(demo, { antes: 90 });
  const h = fuente.hechos;
  const datos = useMemo(() => (h ? serieDiaria(h, { desde: sumarDias(h.reloj.dia, -90), hasta: h.reloj.dia }) : null), [h]);
  if (!datos)
    return (
      <div className="flex h-[360px] items-center justify-center rounded-[12px] border border-border bg-surface text-[14px] text-muted" role="status">
        {fuente.error ?? "Cargando el gráfico…"}
      </div>
    );
  return (
    <GraficoArea
      titulo="Reservas y llegadas"
      descripcion={(r) => `Reservas de espacio por día y cuántas llegaron, ${r === "3 meses" ? "últimos 3 meses" : `últimos ${r}`}. Hoy cuenta solo los bloques ya terminados.`}
      datos={datos}
      series={[
        { id: "reservas", label: "Reservas", tinta: "suave" },
        { id: "llegaron", label: "Llegaron", tinta: "fuerte" },
      ]}
    />
  );
}

function ParaRevisar({ datos, demo }: { datos: DatosHoy; demo: boolean }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const total = datos.incidencias.reduce((a, g) => a + g.filas.length, 0);
  return (
    <Seccion
      id="revisar-titulo"
      titulo="Para revisar"
      sub={total ? `${total} ${total === 1 ? "lectura" : "lecturas"} de la puerta hoy que no fueron un acceso normal.` : undefined}
      accion={
        <Link href={demo ? "/recepcion?demo=1" : "/recepcion"} className="text-[13px] underline underline-offset-4">
          Ver el terminal de acceso
        </Link>
      }
    >
      {!total && <p className="text-[14px] text-muted">Sin incidencias desde las 08:00.</p>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {datos.incidencias.map((g) => {
          const todas = abierto === g.tipo;
          return (
            <div key={g.tipo} className="min-w-0">
              <div className="flex items-center justify-between gap-2 border-b border-rule pb-2">
                <Pill tone={g.tono}>{g.titulo}</Pill>
                <span className="num text-[13px] text-muted">{g.filas.length}</span>
              </div>
              <ul>
                {(todas ? g.filas : g.filas.slice(0, VISIBLES)).map((f, i) => (
                  <li key={i} className="flex items-center gap-3 border-b border-rule py-2 last:border-b-0">
                    <Avatar name={f.nombre} hue={f.tono} size={28} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{f.nombre}</span>
                    <span className="num flex-none text-[12px] text-muted">
                      {formatMin(f.minuto)} · {f.metodo.toUpperCase()}
                    </span>
                  </li>
                ))}
              </ul>
              {g.filas.length > VISIBLES && (
                <button type="button" onClick={() => setAbierto(todas ? null : g.tipo)} className="press mt-1 inline-flex items-center gap-1 text-[13px] underline underline-offset-4" aria-expanded={todas}>
                  {todas ? "Ver menos" : `Ver todas (${g.filas.length})`} <ChevronDown size={14} className={cx(todas && "rotate-180")} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Seccion>
  );
}

function SinLlegada({ datos }: { datos: DatosHoy }) {
  const [todas, setTodas] = useState(false);
  const b = datos.bloqueActual;
  const lista = todas ? datos.sinLlegada : datos.sinLlegada.slice(0, 6);
  return (
    <Seccion
      id="sinllegada-titulo"
      titulo="Sin llegada en el bloque en curso"
      sub={
        !b
          ? "Fuera del horario de bloques."
          : datos.porLlegar
            ? `${datos.porLlegar} con reserva aún pueden llegar: se cuentan como sin llegada después de las ${formatMin(aMinutos(b.inicio) + GRACIA_MIN)}.`
            : `Reservas del bloque ${b.inicio}–${b.fin} sin entrada después de ${GRACIA_MIN} minutos. Sus cupos se pueden ofrecer en el mesón.`
      }
    >
      {b && !datos.porLlegar && datos.sinLlegada.length === 0 && <p className="text-[14px] text-muted">Llegaron todas las personas con reserva.</p>}
      <ul>
        {lista.map((p) => (
          <li key={p.persona} className="flex items-center gap-3 border-b border-rule py-2 last:border-b-0">
            <Avatar name={p.nombre} hue={p.tono} size={28} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.nombre}</span>
            <span className="flex-none text-[12px] text-muted">{p.espacio}</span>
          </li>
        ))}
      </ul>
      {datos.sinLlegada.length > 6 && (
        <button type="button" onClick={() => setTodas(!todas)} className="press mt-2 text-[13px] underline underline-offset-4" aria-expanded={todas}>
          {todas ? "Ver menos" : `Ver todas (${datos.sinLlegada.length})`}
        </button>
      )}
    </Seccion>
  );
}

function ActividadesHoy({ datos, demo }: { datos: DatosHoy; demo: boolean }) {
  const vacio = !datos.actividades.length && !datos.sesiones.length;
  return (
    <Seccion
      id="acts-titulo"
      titulo="Actividades de hoy"
      accion={
        !demo ? (
          <Link href="/admin/actividades" className="text-[13px] underline underline-offset-4">
            Gestionar actividades
          </Link>
        ) : undefined
      }
    >
      {vacio && <p className="text-[14px] text-muted">No hay actividades ni capacitaciones hoy.</p>}
      <ul>
        {datos.actividades.map((a) => (
          <li key={a.id} className="flex items-start gap-3 border-b border-rule py-2.5 last:border-b-0">
            <span className="num w-11 flex-none pt-0.5 text-[13px] text-muted">{formatMin(a.inicio)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{a.titulo}</p>
              <p className="text-[12px] text-muted">{a.lugar}</p>
            </div>
            <div className="num flex-none text-right text-[13px]">
              {a.inscritos}
              <span className="text-muted"> / {a.capacidad}</span>
              <span className="block text-[12px] text-muted">
                {a.espera ? `${a.espera} en espera · ` : ""}
                {a.llegaron} llegaron
              </span>
            </div>
          </li>
        ))}
        {datos.sesiones.map((s) => (
          <li key={s.id} className="flex items-start gap-3 border-b border-rule py-2.5 last:border-b-0">
            <span className="num w-11 flex-none pt-0.5 text-[13px] text-muted">{s.inicio}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">Capacitación: {s.tipo}</p>
              <p className="text-[12px] text-muted">{s.lugar}</p>
            </div>
            <Link href={demo ? "/admin/capacitaciones?demo=1" : "/admin/capacitaciones"} className="num flex-none text-right text-[13px] underline underline-offset-4">
              {s.inscritos} inscritos · {s.marcados} marcados
              {s.porAprobar ? <span className="block text-[12px]">{s.porAprobar} por aprobar</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}

/** "hace 5 min", "hace 3 h" o "hace 2 días". */
function hace(min: number | null) {
  if (min == null) return "desde que se registró";
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
}

/** Una línea gris con el estado de la puerta: terminales, lecturas de hoy y tiempo de validación. */
function EstadoPuerta({ datos }: { datos: DatosHoy }) {
  const p = datos.puerta;
  const enLinea = p.terminales.filter((t) => t.enLinea).length;
  const caidos = p.terminales.length - enLinea;
  const latencia = p.latencia.mediana == null ? "sin lecturas" : `${p.latencia.mediana.toLocaleString("es-CL")} s de mediana (meta: menos de ${META_LATENCIA_S} s)`;
  return (
    <p className="num rounded-card border border-border bg-surface px-5 py-3 text-[13px] text-muted">
      <span className="font-medium text-text">Puerta:</span> {enLinea} de {p.terminales.length} {p.terminales.length === 1 ? "terminal en línea" : "terminales en línea"}
      {caidos ? ` (${caidos} sin conexión)` : ""} · {p.accesosHoy} lecturas hoy · {latencia}
      {p.enCola ? ` · ${p.enCola} subidas sin internet` : ""}
    </p>
  );
}

/**
 * Aviso en rojo, abajo a la derecha (como un toast), cuando un terminal de la puerta no
 * responde mientras el Hub está abierto. Se puede cerrar; vuelve a salir solo si cambia qué
 * terminales están sin conexión.
 */
function AvisoPuerta({ datos }: { datos: DatosHoy }) {
  const caidos = datos.hubAbierto ? datos.puerta.terminales.filter((t) => !t.enLinea) : [];
  const clave = caidos.map((t) => t.nombre).sort().join("|");
  const [cerrado, setCerrado] = useState<string | null>(null);
  useEffect(() => setCerrado(sessionStorage.getItem("aforoon.aviso-puerta")), []);
  const cerrar = () => {
    sessionStorage.setItem("aforoon.aviso-puerta", clave);
    setCerrado(clave);
  };
  const visible = caidos.length > 0 && cerrado !== clave;
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="alert"
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="fixed inset-x-4 bottom-4 z-40 flex items-start gap-3 rounded-[12px] border border-[var(--negative)] bg-[var(--pill-negative-bg)] p-4 text-[var(--pill-negative-ink)] shadow-[0_10px_30px_rgba(0,0,0,0.15)] sm:left-auto sm:right-6 sm:bottom-6 sm:w-[380px]"
        >
          <WifiOff size={18} className="mt-0.5 flex-none" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-[13px]">
            <p className="text-[14px] font-medium">{caidos.length === 1 ? "Un terminal de la puerta no responde" : `${caidos.length} terminales de la puerta no responden`}</p>
            {caidos.map((t) => (
              <p key={t.nombre} className="num mt-0.5">
                {t.nombre}: sin conexión {hace(t.hace)}
                {t.turno ? ` · turno de ${t.turno}` : ""}.
              </p>
            ))}
            <p className="mt-1 opacity-80">Si sigue validando sin internet, sus accesos se suben al volver.</p>
          </div>
          <button type="button" onClick={cerrar} aria-label="Cerrar el aviso" className="press -mr-1 -mt-1 inline-flex size-8 flex-none items-center justify-center rounded-full hover:bg-black/5">
            <X size={16} aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Descarga los accesos de hoy en CSV (con internet, de exportar_dia; en la demo, de los datos locales). */
function useExportar(demo: boolean) {
  const hydrated = useHydrated();
  const s = useAforo();
  return async (dia: string) => {
    let filas: string[][];
    if (demo) filas = exportarDemo(hydrated ? s : { ...s, myReservations: [], overrides: {} });
    else {
      const { data } = await supabase.rpc("exportar_dia");
      filas = ((data ?? []) as Record<string, string>[]).map((r) => COLUMNAS_CSV.map((c) => String(r[c] ?? "")));
    }
    const csv = [COLUMNAS_CSV, ...filas].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `aforoon-accesos-${dia}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
}
