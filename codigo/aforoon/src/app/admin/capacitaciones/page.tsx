"use client";

import { PaginaAdmin } from "@/components/admin/pagina-admin";
import { PanelCapacitaciones } from "@/components/admin/panel-capacitaciones";

/** Panel de administración · Capacitaciones de máquinas. */
export default function AdminCapacitacionesPage() {
  return <PaginaAdmin activa="capacitaciones">{(demo) => <PanelCapacitaciones demo={demo} />}</PaginaAdmin>;
}
