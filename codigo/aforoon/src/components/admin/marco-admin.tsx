"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Activity, DoorOpen, FileText, GraduationCap, LayoutGrid, LineChart, LogOut, Menu, Mic, PanelLeftClose, PanelLeftOpen, Settings, Smartphone, Users, X } from "lucide-react";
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

export type SeccionAdmin = "hoy" | "tendencias" | "reporte" | "actividades" | "capacitaciones";

type Props = {
  activa: SeccionAdmin;
  demo?: boolean;
  usuario?: Usuario;
  children: ReactNode;
};

export function MarcoAdmin({ activa, demo = false, usuario, children }: Props) {
  const [menu, setMenu] = useState(false);
  // En el computador la barra lateral se puede ocultar (como el sidebar de shadcn); se recuerda.
  const [lateral, setLateral] = useState(true);
  useEffect(() => setLateral(localStorage.getItem(CLAVE_LATERAL) !== "oculta"), []);
  const cerrar = useCallback(() => setMenu(false), []);
  const alternar = () => {
    if (!window.matchMedia("(min-width: 1024px)").matches) return setMenu(true);
    setLateral((v) => {
      localStorage.setItem(CLAVE_LATERAL, v ? "oculta" : "visible");
      return !v;
    });
  };
  return (
    <div className="min-h-dvh bg-ground">
      <TopBar
        className="print:hidden"
        title={<Wordmark sub="Administración" />}
        action={
          <button
            onClick={alternar}
            aria-label="Abrir o cerrar el menú"
            aria-expanded={menu}
            className="topbar-link press inline-flex size-11 justify-center !p-0"
          >
            <Menu size={20} aria-hidden="true" className="lg:hidden" />
            {lateral ? <PanelLeftClose size={20} aria-hidden="true" className="hidden lg:block" /> : <PanelLeftOpen size={20} aria-hidden="true" className="hidden lg:block" />}
          </button>
        }
      />
      <CajonMenu abierto={menu} onCerrar={cerrar}>
        <BarraLateral className="flex" onNavigate={cerrar} activa={activa} demo={demo} usuario={usuario} />
      </CajonMenu>
      <div
        className={cx(
          "transition-[grid-template-columns] duration-300 ease-[var(--ease-out)] motion-reduce:transition-none lg:grid print:block",
          lateral ? "lg:grid-cols-[230px_minmax(0,1fr)]" : "lg:grid-cols-[0px_minmax(0,1fr)]",
        )}
      >
        <div className={cx("hidden min-w-0 overflow-x-clip lg:block print:hidden", !lateral && "invisible")} aria-hidden={!lateral || undefined}>
          <BarraLateral className="flex w-[230px]" activa={activa} demo={demo} usuario={usuario} />
        </div>
        {children}
      </div>
    </div>
  );
}

const CLAVE_LATERAL = "aforoon.admin.lateral";

/**
 * Menú del teléfono como cajón lateral (al estilo del drawer de shadcn): entra desde la
 * derecha, junto al botón, con un fondo oscuro detrás. Se cierra al tocar afuera, con Escape,
 * con la X o deslizándolo hacia la derecha. Mientras está abierto la página no se desplaza.
 */
function CajonMenu({ abierto, onCerrar, children }: { abierto: boolean; onCerrar: () => void; children: ReactNode }) {
  const reducido = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const previo = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", tecla);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", tecla);
      previo?.focus();
    };
  }, [abierto, onCerrar]);
  const t = reducido ? { duration: 0 } : { type: "spring" as const, stiffness: 420, damping: 40 };
  return (
    <AnimatePresence>
      {abierto && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <motion.div
            className="absolute inset-0 bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducido ? 0 : 0.2 }}
            onClick={onCerrar}
            aria-hidden="true"
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label="Menú de administración"
            tabIndex={-1}
            className="absolute inset-y-0 right-0 flex w-[84vw] max-w-[320px] flex-col overflow-y-auto rounded-l-[16px] bg-ground shadow-[-8px_0_32px_rgba(0,0,0,0.18)] outline-none"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={t}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={{ left: 0, right: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.x > 80 || info.velocity.x > 500) onCerrar();
            }}
          >
            <div className="flex h-14 flex-none items-center justify-between pl-5 pr-2">
              <span className="text-[15px] font-medium">Menú</span>
              <button onClick={onCerrar} aria-label="Cerrar menú" className="press inline-flex size-11 items-center justify-center rounded-full hover-raise">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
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
  const q = demo ? "?demo=1" : "";
  const nav = [
    { href: `/admin${q}`, label: "Hoy", icon: Activity, active: activa === "hoy" },
    { href: `/admin/tendencias${q}`, label: "Tendencias", icon: LineChart, active: activa === "tendencias" },
    { href: `/admin/reporte${q}`, label: "Reporte", icon: FileText, active: activa === "reporte" },
    { href: "/admin/actividades", label: "Actividades", icon: Mic, active: activa === "actividades" },
    { href: `/admin/capacitaciones${q}`, label: "Capacitaciones", icon: GraduationCap, active: activa === "capacitaciones" },
    { href: `/recepcion${q}`, label: "Terminal de acceso", icon: DoorOpen, active: false },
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
        <Link href="/inicio" onClick={onNavigate} className="press flex h-8 items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] text-muted hover-raise">
          <Smartphone size={16} strokeWidth={1.6} aria-hidden="true" /> App del socio
        </Link>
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
