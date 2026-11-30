"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

/*
 * Gráficos y piezas del panel que no están en components/charts.tsx. Siguen el estilo del
 * Hub: negro, blanco y grises; el color solo para estados. Cada gráfico tiene su texto
 * alternativo y, al pasar el cursor o tocar, el valor exacto.
 */

/** Porcentaje legible o, con una base chica, el conteo ("3 de 12"). */
export function proporcion(parte: number, base: number, minima = 20): string {
  if (!base) return "—";
  if (base < minima) return `${parte} de ${base}`;
  return `${Math.round((parte / base) * 100)} %`;
}

export const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)} %`);

function useAncho<T extends HTMLElement>(inicial = 640) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(inicial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function paso(max: number) {
  const raw = max / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

export interface Serie {
  id: string;
  label: string;
  /** Tinta de la serie: la principal en negro, la secundaria en gris. */
  tinta: "fuerte" | "suave";
}

const TINTA = { fuerte: "var(--text)", suave: "var(--inactive)" } as const;

/** Barras apiladas (dos series a lo más), con leyenda y valor al pasar el cursor. */
export function BarrasApiladas({
  grupos,
  series,
  alto = 200,
  ariaLabel,
}: {
  grupos: { label: string; valores: Record<string, number>; titulo?: string }[];
  series: Serie[];
  alto?: number;
  ariaLabel: string;
}) {
  const [ref, W] = useAncho<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const totales = grupos.map((g) => series.reduce((a, s) => a + (g.valores[s.id] ?? 0), 0));
  const top = Math.max(1, ...totales);
  const st = paso(top);
  const maxTick = Math.ceil((top * 1.08) / st) * st;
  const ticks = Array.from({ length: Math.round(maxTick / st) + 1 }, (_, i) => i * st);
  const padL = 34;
  const padT = 8;
  const padB = 26;
  const plotH = alto - padT - padB;
  const slot = (W - padL - 8) / Math.max(1, grupos.length);
  const barW = Math.min(36, slot * 0.6);
  const y = (v: number) => padT + plotH - (v / maxTick) * plotH;
  const cadaEtiqueta = Math.ceil(grupos.length / Math.max(1, Math.floor(W / 56)));

  return (
    <div>
      <Leyenda series={series.map((s) => ({ label: s.label, color: TINTA[s.tinta] }))} />
      <div className="relative mt-2" ref={ref}>
        <svg viewBox={`0 0 ${W} ${alto}`} width={W} height={alto} role="img" aria-label={ariaLabel} className="block max-w-full overflow-visible">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - 8} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--inactive)" : "var(--border)"} strokeWidth={1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--muted)" className="num">
                {t}
              </text>
            </g>
          ))}
          {grupos.map((g, i) => {
            const x = padL + slot * i + (slot - barW) / 2;
            let base = 0;
            return (
              <g key={g.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}>
                <rect x={padL + slot * i} y={padT} width={slot} height={plotH} fill="transparent" />
                {series.map((s) => {
                  const v = g.valores[s.id] ?? 0;
                  if (v <= 0) return null;
                  const y0 = y(base);
                  const encima = base > 0;
                  base += v;
                  const y1 = y(base);
                  // 2 px de superficie entre segmentos.
                  return <rect key={s.id} x={x} y={y1} width={barW} height={Math.max(0, y0 - y1 - (encima ? 2 : 0))} fill={TINTA[s.tinta]} opacity={hover === null || hover === i ? 1 : 0.55} />;
                })}
                {i % cadaEtiqueta === 0 && (
                  <text x={x + barW / 2} y={alto - 8} textAnchor="middle" fontSize="11" fill="var(--muted)" className="num">
                    {g.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-0 rounded-[6px] bg-primary px-2 py-1 text-[12px] text-white shadow-[0_4px_12px_rgba(0,0,0,0.15)]"
            style={{ left: `${((padL + slot * hover + slot / 2) / W) * 100}%`, transform: "translate(-50%, -110%)" }}
          >
            <span className="num whitespace-nowrap">
              {grupos[hover].titulo ?? grupos[hover].label}: {series.map((s) => `${s.label.toLowerCase()} ${grupos[hover].valores[s.id] ?? 0}`).join(" · ")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function Leyenda({ series }: { series: { label: string; color: string; borde?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
      {series.map((s) => (
        <span key={s.label} className="flex items-center gap-1.5">
          <span className={cx("size-2.5 rounded-[2px]", s.borde && "border border-border")} style={{ background: s.color }} aria-hidden="true" /> {s.label}
        </span>
      ))}
    </div>
  );
}

/** Tono de una celda: escala de un solo gris, de casi blanco (0 %) a negro (100 %). */
function tono(x: number) {
  const l = 97 - Math.min(1, Math.max(0, x)) * 80;
  return `oklch(${l}% 0 0)`;
}

/**
 * Mapa de calor: filas por día de la semana, columnas por bloque. Cada celda muestra su
 * porcentaje; las vacías (cerrado o sin datos) quedan con trama.
 */
export function MapaCalor({
  filas,
  columnas,
  ariaLabel,
  detalle,
}: {
  filas: { label: string; valores: (number | null)[] }[];
  columnas: string[];
  ariaLabel: string;
  detalle?: (fila: number, col: number) => string;
}) {
  const [sel, setSel] = useState<[number, number] | null>(null);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[360px] border-separate border-spacing-[2px] text-[12px]" aria-label={ariaLabel}>
          <thead>
            <tr>
              <th className="w-10" />
              {columnas.map((c) => (
                <th key={c} scope="col" className="num pb-1 text-center font-normal text-muted">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={f.label}>
                <th scope="row" className="whitespace-nowrap pr-2 text-left font-normal text-muted">
                  {f.label}
                </th>
                {f.valores.map((v, j) => {
                  const activo = sel?.[0] === i && sel?.[1] === j;
                  return (
                    <td key={j} className="p-0">
                      {v == null ? (
                        <span className="block h-9 rounded-[4px] bg-[repeating-linear-gradient(135deg,var(--rule)_0_4px,transparent_4px_8px)]" title="Cerrado o sin datos" />
                      ) : (
                        <button
                          type="button"
                          onMouseEnter={() => setSel([i, j])}
                          onMouseLeave={() => setSel(null)}
                          onFocus={() => setSel([i, j])}
                          onClick={() => setSel([i, j])}
                          className={cx("num block h-9 w-full rounded-[4px] text-center", activo && "ring-2 ring-[var(--text)] ring-offset-1")}
                          style={{ background: tono(v), color: v > 0.55 ? "var(--white)" : "var(--text)" }}
                          aria-label={detalle ? detalle(i, j) : `${f.label} ${columnas[j]}: ${Math.round(v * 100)} %`}
                        >
                          {Math.round(v * 100)}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
        <span className="flex items-center gap-1.5">
          0 %
          <span className="inline-block h-2 w-24 rounded-full" style={{ background: `linear-gradient(90deg, ${tono(0)}, ${tono(1)})` }} aria-hidden="true" />
          100 %
        </span>
        <span className="num" aria-live="polite">
          {!sel
            ? "Toca una celda para ver el detalle."
            : detalle
              ? detalle(sel[0], sel[1])
              : `${filas[sel[0]].label} · ${columnas[sel[1]]}: ${Math.round((filas[sel[0]].valores[sel[1]] ?? 0) * 100)} %`}
        </span>
      </div>
    </div>
  );
}

/** Filas con una barra fina, el valor y, si se da, la base ("x de n" o porcentaje con n visible). */
export function ListaBarras({
  filas,
  total,
  vacio = "Sin datos en el periodo.",
}: {
  filas: { label: string; value: number; base?: number; nota?: ReactNode }[];
  total?: number;
  vacio?: string;
}) {
  const valor = (f: { value: number; base?: number }) => (f.base != null ? f.value / Math.max(1, f.base) : f.value);
  const max = Math.max(1e-9, ...filas.map(valor));
  if (!filas.length || filas.every((f) => f.value === 0 && !f.base)) return <p className="py-2 text-[13px] text-muted">{vacio}</p>;
  return (
    <ul className="flex flex-col">
      {filas.map((f, i) => (
        <li key={f.label} className="py-2">
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate">{f.label}</span>
            <span className="num flex-none">
              {f.base != null ? proporcion(f.value, f.base) : f.value}
              {f.base != null && f.base >= 20 && <span className="ml-1.5 text-[12px] text-muted">n = {f.base}</span>}
              {f.base == null && total ? <span className="ml-1.5 text-[12px] text-muted">{Math.round((f.value / total) * 100)} %</span> : null}
            </span>
          </div>
          <div className="mt-1.5 h-[3px] w-full">
            <div className="h-full rounded-full" style={{ width: `${(valor(f) / max) * 88}%`, background: i === 0 ? "var(--text)" : "var(--inactive-soft)" }} />
          </div>
          {f.nota && <p className="mt-1 text-[12px] text-muted">{f.nota}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Tarjeta de sección del panel: título, subtítulo, acción opcional y contenido. */
export function Seccion({ id, titulo, sub, accion, children, className }: { id: string; titulo: string; sub?: ReactNode; accion?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cx("min-w-0 rounded-card border border-border bg-surface p-5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="text-[18px] font-normal">
          {titulo}
        </h2>
        {accion}
      </div>
      {sub && <p className="num mt-0.5 text-[13px] text-muted">{sub}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Cifra grande con su rótulo y una línea de contexto. */
export function Cifra({ label, valor, nota, alerta }: { label: string; valor: ReactNode; nota?: ReactNode; alerta?: boolean }) {
  return (
    <div className="bg-surface p-5">
      <p className="text-[14px] text-muted">{label}</p>
      <p className={cx("num mt-1 text-[28px] font-medium leading-[34px]", alerta && "text-[var(--negative)]")}>{valor}</p>
      {nota && <p className="num mt-1 text-[12px] leading-[16px] text-muted">{nota}</p>}
    </div>
  );
}

/** Varias cifras en un solo contenedor dividido por líneas finas (la separación es el borde). */
export function FilaCifras({ children, label, columnas = 3 }: { children: ReactNode; label: string; columnas?: 3 | 4 }) {
  return (
    <section
      aria-label={label}
      className={cx("grid grid-cols-1 gap-px overflow-hidden rounded-card border border-border bg-[var(--border)]", columnas === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2 xl:grid-cols-4")}
    >
      {children}
    </section>
  );
}
