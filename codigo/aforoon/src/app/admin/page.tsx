"use client";

import { PaginaAdmin } from "@/components/admin/pagina-admin";
import { PanelHoy } from "@/components/admin/panel-hoy";

/** Panel de administración · Hoy: operación en vivo (las cifras de la semana están en Tendencias). */
export default function AdminHoyPage() {
  return <PaginaAdmin activa="hoy">{(demo) => <PanelHoy demo={demo} />}</PaginaAdmin>;
}
