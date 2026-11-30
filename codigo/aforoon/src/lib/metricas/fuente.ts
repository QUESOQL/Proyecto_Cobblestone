"use client";

import { useCallback, useEffect, useState } from "react";
import { TODAY } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { hechosDemo, vivoDemo } from "./demo";
import { decodificar, decodificarVivo, type Hechos, type Vivo } from "./hechos";

/*
 * De dónde salen los hechos del panel: hechos_panel() y vivo_admin() (0019) o, con ?demo=1,
 * los datos de ejemplo. El rango se pide relativo al día del Hub (reloj del servidor).
 */

export interface Rango {
  /** Días antes de hoy (incluidos). */
  antes: number;
  /** Días después de hoy (incluidos). */
  despues?: number;
}

export interface Fuente {
  hechos: Hechos | null;
  vivo: Vivo | null;
  error: string | null;
  cargando: boolean;
  recargar: () => Promise<void>;
}

const MENSAJES: Record<string, string> = {
  sin_permiso: "Esta cuenta ya no tiene permiso de administración.",
  periodo_invalido: "El periodo pedido es demasiado largo.",
};

const sumar = (dia: string, n: number) => {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * Hechos de un rango de días alrededor de hoy (o de un rango fijo `{ desde, hasta }`), con
 * vivo_admin() si `conVivo`. `cadaMs` los vuelve a pedir (Hoy: cada minuto).
 */
export function useHechos(demo: boolean, rango: Rango | { desde: string; hasta: string }, { conVivo = false, cadaMs = 0 } = {}): Fuente {
  const [hechos, setHechos] = useState<Hechos | null>(null);
  const [vivo, setVivo] = useState<Vivo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const clave = JSON.stringify(rango);

  const recargar = useCallback(async () => {
    const r = JSON.parse(clave) as Rango | { desde: string; hasta: string };
    setCargando(true);
    if (demo) {
      const [desde, hasta] = "desde" in r ? [r.desde, r.hasta] : [sumar(TODAY, -r.antes), sumar(TODAY, r.despues ?? 0)];
      setHechos(hechosDemo(desde, hasta));
      if (conVivo) setVivo(vivoDemo());
      setCargando(false);
      return;
    }
    let desde: string;
    let hasta: string;
    if ("desde" in r) [desde, hasta] = [r.desde, r.hasta];
    else {
      const { data: reloj, error: e } = await supabase.rpc("reloj");
      if (e || !reloj) {
        setError("No pudimos cargar el panel. Revisa la conexión.");
        setCargando(false);
        return;
      }
      const hoy = (reloj as { dia: string }).dia;
      [desde, hasta] = [sumar(hoy, -r.antes), sumar(hoy, r.despues ?? 0)];
    }
    const [h, v] = await Promise.all([
      supabase.rpc("hechos_panel", { p_desde: desde, p_hasta: hasta }),
      conVivo ? supabase.rpc("vivo_admin") : Promise.resolve({ data: null, error: null }),
    ]);
    const err = h.error ?? v.error;
    if (err) {
      setError(MENSAJES[err.message] ?? "No pudimos cargar el panel. Revisa la conexión.");
      setCargando(false);
      return;
    }
    setError(null);
    setHechos(decodificar(h.data as Record<string, unknown>));
    if (conVivo && v.data) setVivo(decodificarVivo(v.data as Record<string, unknown>));
    setCargando(false);
  }, [demo, clave, conVivo]);

  useEffect(() => {
    void recargar();
    if (!cadaMs) return;
    const id = setInterval(() => void recargar(), cadaMs);
    return () => clearInterval(id);
  }, [recargar, cadaMs]);

  return { hechos, vivo, error, cargando, recargar };
}
