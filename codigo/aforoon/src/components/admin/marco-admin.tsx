"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { BarChart3, ChevronsUpDown, DoorOpen, GraduationCap, LayoutGrid, LogOut, Menu, Mic, Settings, Smartphone, Users, X } from "lucide-react";
import { HUB } from "@/lib/data";
import { Avatar, TopBar, Wordmark, cx } from "@/components/ui";

/*
 * Marco común de las pantallas de administración: barra negra, menú lateral (en el teléfono
 * se abre con el botón de la barra) y el contenido. La sección activa queda marcada.
 */

export interface Usuario {
  nombre: string;
  correo: string;
  salir: () => void;
}

export type SeccionAdmin = "ocupacion" | "actividades";

type Props = {
  activa: SeccionAdmin;
  demo?: boolean;
  usuario?: Usuario;
  children: ReactNode;
};

export function MarcoAdmin({ activa, demo = false, usuario, children }: Props) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="min-h-dvh bg-ground">
      <TopBar
        title={<Wordmark sub="Administración" />}
        action={
          <button onClick={() => setMenu(true)} aria-label="Abrir menú" className="topbar-link press inline-flex size-11 justify-center !p-0 lg:hidden">
            <Menu size={20} aria-hidden="true" />
          </button>
        }
      />
      {menu && (
        <div className="enter fixed inset-0 z-50 overflow-y-auto bg-ground lg:hidden">
          <div className="topbar flex h-[var(--bar)] items-center justify-end px-4">
            <button onClick={() => setMenu(false)} aria-label="Cerrar menú" className="topbar-link press inline-flex size-11 justify-center !p-0">
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <BarraLateral className="flex" onNavigate={() => setMenu(false)} activa={activa} demo={demo} usuario={usuario} />
        </div>
      )}
      <div className="lg:grid lg:grid-cols-[230px_minmax(0,1fr)]">
        <BarraLateral className="hidden lg:flex" activa={activa} demo={demo} usuario={usuario} />
        {children}
      </div>
    </div>
  );
}

function BarraLateral({
  className,
  onNavigate,
  activa,
  demo,
  usuario,
}: {
  className?: string;
  onNavigate?: () => void;
  activa: SeccionAdmin;
  demo: boolean;
  usuario?: Usuario;
}) {
  const panel = demo ? "/admin?demo=1" : "/admin";
  const nav = [
    { href: panel, label: "Ocupación", icon: BarChart3, active: activa === "ocupacion" },
    { href: "/admin/actividades", label: "Actividades", icon: Mic, active: activa === "actividades" },
    { href: activa === "ocupacion" ? "#capacitaciones" : `${panel}#capacitaciones`, label: "Capacitaciones", icon: GraduationCap, active: false },
    { href: demo ? "/recepcion?demo=1" : "/recepcion", label: "Terminal de acceso", icon: DoorOpen, active: false },
    { href: "/inicio", label: "App del socio", icon: Smartphone, active: false },
  ];
  const soon = [
    { label: "Socios", icon: Users },
    { label: "Espacios y aforo", icon: LayoutGrid },
  ];
  return (
    <aside className={cx("min-h-full flex-col px-3 py-5 lg:sticky lg:top-[var(--bar)] lg:h-[calc(100dvh-var(--bar))] lg:min-h-0 lg:self-start lg:overflow-y-auto", className)}>
      <div className="flex h-10 items-center justify-between rounded-control border border-border bg-surface px-3">
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">{HUB.name}</span>
          <span className="block text-[12px] text-muted">2 edificios</span>
        </span>
        <ChevronsUpDown size={14} className="text-muted" aria-hidden="true" />
      </div>
      <nav aria-label="Administración" className="mt-5 flex flex-col">
        {nav.map(({ href, label, icon: Icon, active }) => (
          <Link
            key={label}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cx("press mb-0.5 flex h-10 items-center gap-2.5 rounded-[8px] px-2.5 text-[14px]", active ? "bg-[var(--raised)] text-text" : "text-muted hover-raise")}
          >
            <Icon size={16} strokeWidth={active ? 2 : 1.6} aria-hidden="true" /> {label}
          </Link>
        ))}
        <p className="mt-6 px-2.5 text-[12px] text-muted">Próximas pantallas</p>
        {soon.map(({ label, icon: Icon }) => (
          <span key={label} className="flex h-8 items-center gap-2.5 px-2.5 text-[14px] text-muted" aria-disabled="true">
            <Icon size={16} strokeWidth={1.6} aria-hidden="true" /> {label}
          </span>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-1 pt-6">
        <span className="flex h-8 items-center gap-2.5 px-2.5 text-[14px] text-muted">
          <Settings size={16} strokeWidth={1.6} aria-hidden="true" /> Configuración
        </span>
        <div className="mt-2 flex items-center gap-2.5 px-2">
          <Avatar name={usuario?.nombre ?? "Administración Hub"} hue={200} size={28} />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium">{usuario?.nombre ?? "Administración"}</p>
            <p className="truncate text-[12px] text-muted">{usuario?.correo ?? "Municipalidad de Providencia"}</p>
          </div>
        </div>
        {usuario ? (
          <button onClick={usuario.salir} className="press mt-2 flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] text-muted hover-raise">
            <LogOut size={16} strokeWidth={1.6} aria-hidden="true" /> Cerrar sesión
          </button>
        ) : (
          <Link href="/admin" className="press mt-2 flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] text-muted hover-raise">
            Entrar con tu cuenta
          </Link>
        )}
      </div>
    </aside>
  );
}
