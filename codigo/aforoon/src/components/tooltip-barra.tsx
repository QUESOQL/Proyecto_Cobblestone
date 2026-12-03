"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Props = {
  /** Centro de la barra, como fracción del ancho del gráfico (0 a 1). */
  centro: number;
  children: ReactNode;
};

/**
 * Cuadro con el valor exacto sobre la barra tocada. Se centra en la barra, pero si no cabe se
 * corre hasta quedar dentro del gráfico; si es más ancho que el gráfico, el texto baja de línea.
 * El padre tiene que ser `relative`.
 */
export function TooltipBarra({ centro, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<number | null>(null);

  // Antes de pintar: mide el cuadro y el gráfico, y acomoda el borde izquierdo.
  useLayoutEffect(() => {
    const el = ref.current;
    const padre = el?.offsetParent as HTMLElement | null;
    if (!el || !padre) return;
    const ancho = padre.clientWidth;
    const w = el.offsetWidth;
    setLeft(Math.min(Math.max(0, centro * ancho - w / 2), Math.max(0, ancho - w)));
  }, [centro, children]);

  return (
    <div
      ref={ref}
      className="pointer-events-none absolute top-0 w-max max-w-full rounded-[6px] bg-primary px-2 py-1 text-[12px] text-white shadow-[0_4px_12px_rgba(0,0,0,0.15)]"
      style={{ left: left ?? 0, transform: "translateY(-110%)", visibility: left === null ? "hidden" : undefined }}
    >
      <span className="num">{children}</span>
    </div>
  );
}
