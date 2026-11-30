"use client";

import { useEffect, useState } from "react";
import { TODAY } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { Estado, PaginaAdmin } from "@/components/admin/pagina-admin";
import { PanelReporte } from "@/components/admin/panel-reporte";

/** Panel de administración · Reporte mensual para la municipalidad. */
export default function AdminReportePage() {
  return <PaginaAdmin activa="reporte">{(demo) => <ConHoy demo={demo} />}</PaginaAdmin>;
}

/** El reporte necesita saber qué día es en el Hub para ofrecer los meses. */
function ConHoy({ demo }: { demo: boolean }) {
  const [hoy, setHoy] = useState<string | null>(demo ? TODAY : null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (demo) return;
    void supabase.rpc("reloj").then(({ data, error }) => {
      if (error || !data) setError("No pudimos cargar el reporte. Revisa la conexión.");
      else setHoy((data as { dia: string }).dia);
    });
  }, [demo]);
  return hoy ? <PanelReporte demo={demo} hoy={hoy} /> : <Estado error={error} />;
}
