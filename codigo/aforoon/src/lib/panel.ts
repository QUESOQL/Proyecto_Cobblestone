/*
 * Exportación de los accesos de hoy en el modo demo (?demo=1) del panel. Con datos reales la
 * exporta exportar_dia() (migración 0009). Las cifras del panel están en src/lib/metricas.
 */

import { TODAY, blockLabel, formatMin, memberById, unitById } from "@/lib/data";
import { allReservations, type useAforo } from "@/lib/store";

type Estado = ReturnType<typeof useAforo.getState>;

/** Filas del CSV de la demo: reservas de hoy con su llegada y salida. */
export function exportarDemo(state: Pick<Estado, "myReservations" | "overrides" | "profile">): string[][] {
  return allReservations(state)
    .filter((r) => r.status !== "cancelada" && r.day === TODAY)
    .map((r) => {
      const m = memberById(r.memberId);
      return [
        r.day,
        blockLabel(r.block),
        unitById(r.unitId).name,
        m?.name ?? state.profile?.name ?? "",
        m?.segment ?? state.profile?.segment ?? "",
        r.status,
        r.checkInMin !== undefined ? formatMin(r.checkInMin) : "",
        r.checkOutMin !== undefined ? formatMin(r.checkOutMin) : "",
        r.method ?? "",
      ];
    });
}
