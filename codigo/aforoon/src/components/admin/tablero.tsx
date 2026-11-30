"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { formatDay } from "@/lib/data";
import { Tabs, cx } from "@/components/ui";
import { Leyenda } from "./graficos";

/*
 * Piezas del tablero con la estructura de dashboard-01 de shadcn (tarjetas de resumen con su
 * variación, gráfico de área con selector de periodo y tabla con pestañas), dibujadas con los
 * componentes y el estilo del Hub: negro, blanco y grises; color solo para estados.
 */

/* ------------------------------------------------------------------ tarjetas */

export interface Tarjeta {
  label: string;
  valor: ReactNode;
  /** Variación porcentual frente al periodo de comparación (nulo si no hay base). */
  cambio?: number | null;
  /** Texto del distintivo cuando no es una variación (por ejemplo, "34 % de la capacidad"). */
  distintivo?: string;
  /** Primera línea del pie, en tinta. */
  resumen?: ReactNode;
  /** Segunda línea del pie, en gris. */
  nota?: ReactNode;
  alerta?: boolean;
}

/** Variación entre dos cifras en porcentaje, o nulo si la base es 0. */
export const variacion = (actual: number, anterior: number) => (anterior ? Math.round(((actual - anterior) / anterior) * 100) : null);

function Distintivo({ cambio, texto }: { cambio?: number | null; texto?: string }) {
  if (texto) return <span className="num inline-flex h-6 flex-none items-center rounded-full border border-border px-2 text-[12px] font-medium">{texto}</span>;
  if (cambio == null) return null;
  const Icono = cambio > 0 ? TrendingUp : cambio < 0 ? TrendingDown : Minus;
  return (
    <span className="num inline-flex h-6 flex-none items-center gap-1 rounded-full border border-border px-2 text-[12px] font-medium">
      <Icono size={13} aria-hidden="true" />
      {cambio > 0 ? "+" : ""}
      {cambio} %
    </span>
  );
}

/** Fila de tarjetas de resumen (una columna en el teléfono, dos en tablet, tres o cuatro en escritorio). */
export function TarjetasResumen({ tarjetas, label }: { tarjetas: Tarjeta[]; label: string }) {
  return (
    <section aria-label={label} className={cx("grid grid-cols-1 gap-4 sm:grid-cols-2", tarjetas.length >= 4 ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
      {tarjetas.map((t) => (
        <div
          key={t.label}
          className="flex min-w-0 flex-col justify-between gap-5 rounded-[12px] border border-border bg-gradient-to-t from-[var(--raised)] to-[var(--surface)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] text-muted">{t.label}</p>
              <p className={cx("num mt-1.5 text-[30px] font-semibold leading-[36px]", t.alerta && "text-[var(--negative)]")}>{t.valor}</p>
            </div>
            <Distintivo cambio={t.cambio} texto={t.distintivo} />
          </div>
          {(t.resumen || t.nota) && (
            <div className="flex flex-col gap-1 text-[13px]">
              {t.resumen && <p className="flex items-center gap-1.5 font-medium">{t.resumen}</p>}
              {t.nota && <p className="num text-muted">{t.nota}</p>}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

/** "Sube un 12 % frente a…" con su ícono, para el pie de una tarjeta. */
export function Tendencia({ cambio, frente }: { cambio: number | null; frente: string }) {
  if (cambio == null) return <>Sin datos para comparar</>;
  const Icono = cambio > 0 ? TrendingUp : cambio < 0 ? TrendingDown : Minus;
  return (
    <>
      {cambio > 0 ? `Sube un ${cambio} %` : cambio < 0 ? `Baja un ${-cambio} %` : "Igual"} {frente} <Icono size={15} aria-hidden="true" />
    </>
  );
}

/* ------------------------------------------------------------------ gráfico de área */

export interface SerieArea {
  id: string;
  label: string;
  /** La serie principal va en negro; la de fondo, en gris. */
  tinta: "fuerte" | "suave";
}

const COLOR = { fuerte: "var(--text)", suave: "var(--inactive)" } as const;

const RANGOS = [
  { id: "90", label: "3 meses" },
  { id: "30", label: "30 días" },
  { id: "7", label: "7 días" },
] as const;
type Rango = (typeof RANGOS)[number]["id"];

function useAncho() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Fecha corta: "30/11". */
const corta = (dia: string) => `${Number(dia.slice(8, 10))}/${dia.slice(5, 7)}`;

type Punto = { dia: string } & Record<string, number | string>;

/**
 * Gráfico de área con selector de 3 meses, 30 días o 7 días (en el teléfono parte en 7 días).
 * Las series se superponen, no se apilan: la de fondo es el total y la principal, una parte.
 * Al pasar el cursor o tocar, una línea vertical marca el día y un recuadro da sus valores.
 */
export function GraficoArea({
  titulo,
  descripcion,
  datos,
  series,
  alto = 250,
}: {
  titulo: string;
  descripcion: (rango: string) => string;
  datos: Punto[];
  series: SerieArea[];
  alto?: number;
}) {
  const id = useId().replace(/:/g, "");
  const [rango, setRango] = useState<Rango>("90");
  const [ref, W] = useAncho();
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 640px)").matches) setRango("7");
  }, []);

  // Días abiertos: 6 por semana.
  const visibles = datos.slice(-Math.ceil((Number(rango) * 6) / 7));
  const valor = (d: Punto, s: string) => Number(d[s] ?? 0);
  const top = Math.max(1, ...visibles.flatMap((d) => series.map((s) => valor(d, s.id))));
  const padL = 36;
  const padR = 8;
  const padT = 10;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = alto - padT - padB;
  const x = (i: number) => padL + (visibles.length > 1 ? (i / (visibles.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => padT + plotH - (v / (top * 1.08)) * plotH;
  const paso = Math.max(1, Math.ceil(visibles.length / Math.max(2, Math.floor(plotW / 56))));
  const ticks = [0, Math.round(top / 2), top];
  const nombreRango = RANGOS.find((r) => r.id === rango)!.label;

  const camino = (s: string) => visibles.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(valor(d, s)).toFixed(1)}`).join(" ");
  const alPasar = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - r.left) / r.width;
    setHover(Math.max(0, Math.min(visibles.length - 1, Math.round(rel * (visibles.length - 1)))));
  };
  const d = hover != null ? visibles[hover] : null;

  return (
    <section aria-labelledby={`${id}-t`} className="min-w-0 rounded-[12px] border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-t`} className="text-[18px] font-medium">
            {titulo}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">{descripcion(nombreRango.toLowerCase())}</p>
        </div>
        <Tabs items={RANGOS.map((r) => ({ id: r.id, label: r.label }))} value={rango} onChange={setRango} label="Periodo del gráfico" />
      </div>
      <div className="mt-3">
        <Leyenda series={series.map((s) => ({ label: s.label, color: COLOR[s.tinta] }))} />
      </div>
      <div className="relative mt-3" ref={ref}>
        <svg viewBox={`0 0 ${W} ${alto}`} width={W} height={alto} role="img" aria-label={`${titulo}, ${nombreRango}`} className="block max-w-full touch-pan-y overflow-visible">
          <defs>
            {series.map((s) => (
              <linearGradient key={s.id} id={`${id}-${s.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={COLOR[s.tinta]} stopOpacity={s.tinta === "fuerte" ? 0.25 : 0.35} />
                <stop offset="95%" stopColor={COLOR[s.tinta]} stopOpacity={0.03} />
              </linearGradient>
            ))}
          </defs>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={i === 0 ? "var(--inactive)" : "var(--border)"} strokeWidth={1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--muted)" className="num">
                {t}
              </text>
            </g>
          ))}
          {series.map((s) => (
            <g key={s.id}>
              <path d={`${camino(s.id)} L${x(visibles.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z`} fill={`url(#${id}-${s.id})`} />
              <path d={camino(s.id)} fill="none" stroke={COLOR[s.tinta]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          ))}
          {visibles.map((dd, i) =>
            i % paso === 0 ? (
              <text key={dd.dia} x={x(i)} y={alto - 8} textAnchor="middle" fontSize="11" fill="var(--muted)" className="num">
                {corta(dd.dia)}
              </text>
            ) : null,
          )}
          {hover != null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={y(0)} stroke="var(--text)" strokeWidth={1} strokeDasharray="3 3" />
              {series.map((s) => (
                <circle key={s.id} cx={x(hover)} cy={y(valor(visibles[hover], s.id))} r={4} fill={COLOR[s.tinta]} stroke="var(--surface)" strokeWidth={2} />
              ))}
            </g>
          )}
          <rect x={padL} y={padT} width={plotW} height={plotH} fill="transparent" onPointerMove={alPasar} onPointerDown={alPasar} onPointerLeave={() => setHover(null)} />
        </svg>
        {d && hover != null && (
          <div
            className="pointer-events-none absolute top-0 rounded-[8px] border border-border bg-surface px-3 py-2 text-[12px] shadow-[0_6px_20px_rgba(0,0,0,0.12)]"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: `translate(${hover > visibles.length / 2 ? "-105%" : "5%"}, 0)` }}
          >
            <p className="num font-medium">{formatDay(d.dia, "long")}</p>
            {series.map((s) => (
              <p key={s.id} className="num mt-0.5 flex items-center gap-2 whitespace-nowrap">
                <span className="size-2 rounded-full" style={{ background: COLOR[s.tinta] }} aria-hidden="true" />
                <span className="text-muted">{s.label}</span>
                <span className="ml-auto pl-3 font-medium">{valor(d, s.id)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ tabla con pestañas */

export interface Pestana {
  id: string;
  label: string;
  cuenta?: number;
  contenido: ReactNode;
}

/** Pestañas: una sola vista a la vez (cada una trae su tarjeta), con su cuenta al lado. */
export function TablaPestanas({ pestanas, label, accion }: { pestanas: Pestana[]; label: string; accion?: ReactNode }) {
  const [activa, setActiva] = useState(pestanas[0]?.id ?? "");
  const actual = pestanas.find((p) => p.id === activa) ?? pestanas[0];
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <Tabs
            items={pestanas.map((p) => ({
              id: p.id,
              label: (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  {p.label}
                  {p.cuenta != null && (
                    <span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--mist-strong)] px-1.5 text-[11px] font-medium text-text">{p.cuenta}</span>
                  )}
                </span>
              ),
            }))}
            value={actual.id}
            onChange={setActiva}
            label={label}
          />
        </div>
        {accion}
      </div>
      <div role="tabpanel" aria-label={actual.label} className="min-w-0">
        {actual.contenido}
      </div>
    </section>
  );
}
