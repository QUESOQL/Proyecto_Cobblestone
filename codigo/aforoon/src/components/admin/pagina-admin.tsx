"use client";

import type { ReactNode } from "react";
import { HUB, formatDay, formatMin } from "@/lib/data";
import { useAforo } from "@/lib/store";
import { Pill } from "@/components/ui";
import { IngresoAdmin } from "./ingreso-admin";
import { MarcoAdmin, type SeccionAdmin } from "./marco-admin";

/*
 * Una pantalla de administración: pide la cuenta (o ?demo=1), dibuja el marco con la sección
 * activa y entrega a la pantalla si está en modo demo.
 */

export function PaginaAdmin({ activa, children }: { activa: SeccionAdmin; children: (demo: boolean) => ReactNode }) {
  return (
    <IngresoAdmin>
      {(demo) => (
        <Marco activa={activa} demo={demo}>
          {children(demo)}
        </Marco>
      )}
    </IngresoAdmin>
  );
}

function Marco({ activa, demo, children }: { activa: SeccionAdmin; demo: boolean; children: ReactNode }) {
  const profile = useAforo((s) => s.profile);
  const signOut = useAforo((s) => s.signOut);
  const usuario = !demo && profile ? { nombre: profile.name, correo: profile.email, salir: () => void signOut() } : undefined;
  return (
    <MarcoAdmin activa={activa} demo={demo} usuario={usuario}>
      <main className="min-w-0 px-4 pb-12 pt-5 md:px-8 lg:pt-8">{children}</main>
    </MarcoAdmin>
  );
}

/** Título de la pantalla, con la insignia de demo o la hora de actualización. */
export function Encabezado({
  titulo,
  demo,
  dia,
  minuto,
  actualizado,
  sub,
  acciones,
}: {
  titulo: string;
  demo: boolean;
  dia?: string;
  minuto?: number;
  /** Instante (ms) de la última carga: si pasan más de 3 minutos, la insignia pasa a gris. */
  actualizado?: number | null;
  sub?: ReactNode;
  acciones?: ReactNode;
}) {
  const desactualizado = actualizado != null && Date.now() - actualizado > 3 * 60_000;
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[28px] font-normal leading-[1.22]">{titulo}</h1>
          {demo ? (
            <Pill tone="warning">Datos de ejemplo</Pill>
          ) : actualizado != null ? (
            <Pill tone={desactualizado ? "neutral" : "positive"}>{desactualizado ? "Sin actualizar" : "En vivo"}</Pill>
          ) : null}
        </div>
        {(dia || sub) && (
          <p className="mt-1 text-[14px] text-muted">
            {dia && (
              <span className="num">
                {formatDay(dia, "long")}
                {minuto != null && ` · ${formatMin(minuto)}`}
              </span>
            )}
            {dia && sub ? " · " : ""}
            {sub}
          </p>
        )}
      </div>
      {acciones}
    </div>
  );
}

/** Pie de cada pantalla: de dónde salen los datos. */
export function Pie({ demo, texto }: { demo: boolean; texto?: string }) {
  return (
    <p className="mt-8 text-[12px] text-muted">
      {demo ? "Datos de ejemplo generados para la demo." : "Datos de AforoON."} {texto} {HUB.name} · {HUB.address}.
    </p>
  );
}

/** Aviso de carga o de error mientras no hay datos. */
export function Estado({ error }: { error: string | null }) {
  return (
    <p role={error ? "alert" : "status"} className="py-10 text-center text-[14px] text-muted">
      {error ?? "Cargando…"}
    </p>
  );
}
