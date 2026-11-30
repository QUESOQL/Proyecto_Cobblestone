"use client";

import { PaginaAdmin } from "@/components/admin/pagina-admin";
import { PanelTendencias } from "@/components/admin/panel-tendencias";

/** Panel de administración · Tendencias: 4, 8 o 12 semanas, para planificar. */
export default function AdminTendenciasPage() {
  return <PaginaAdmin activa="tendencias">{(demo) => <PanelTendencias demo={demo} />}</PaginaAdmin>;
}
