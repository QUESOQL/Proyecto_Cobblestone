"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cx } from "@/components/ui";

/*
 * Buscador de una lista de personas por nombre o RUT, con la forma de input-group de shadcn
 * (ícono, campo y botón para borrar en un solo control). El nombre se filtra en la lista sin
 * importar tildes ni mayúsculas. El RUT no está en la lista (solo se muestra enmascarado),
 * así que se busca en la base con buscar_por_documento (0013) y se filtra por esa persona.
 */

const sinTildes = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** "12.345.678-5" o "123456785": parece un RUT (8 o 9 caracteres, el último puede ser K). */
export const pareceRut = (t: string) => /^[0-9.\s]+-?[0-9kK]$/.test(t.trim()) && t.replace(/[^0-9kK]/g, "").length >= 8;

export interface Busqueda {
  texto: string;
  setTexto: (t: string) => void;
  /** ¿Esta persona coincide con lo escrito? Sin texto, todas coinciden. */
  coincide: (p: { persona_id: string; nombre: string }) => boolean;
  /** Mientras se busca un RUT en la base. */
  buscando: boolean;
  aviso: string | null;
}

export function useBusquedaPersonas(): Busqueda {
  const [texto, setTexto] = useState("");
  const [porRut, setPorRut] = useState<string | null | undefined>(undefined);
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    setAviso(null);
    if (!pareceRut(texto)) {
      setPorRut(undefined);
      setBuscando(false);
      return;
    }
    let vigente = true;
    setBuscando(true);
    const id = setTimeout(async () => {
      const { data, error } = await supabase.rpc("buscar_por_documento", { p_tipo: "rut", p_numero: texto.trim() });
      if (!vigente) return;
      setBuscando(false);
      if (error) {
        setPorRut(null);
        setAviso(error.message === "rut_invalido" ? "El RUT no es válido." : "No se pudo buscar el RUT. Revisa la conexión.");
        return;
      }
      const p = data as { persona_id: string } | null;
      setPorRut(p?.persona_id ?? null);
      if (!p) setAviso("No hay nadie registrado con ese RUT.");
    }, 350);
    return () => {
      vigente = false;
      clearTimeout(id);
    };
  }, [texto]);

  const partes = sinTildes(texto).split(/\s+/).filter(Boolean);
  const coincide = (p: { persona_id: string; nombre: string }) => {
    if (!texto.trim()) return true;
    if (porRut !== undefined) return porRut === p.persona_id;
    return partes.every((x) => sinTildes(p.nombre).includes(x));
  };
  return { texto, setTexto, coincide, buscando, aviso };
}

/** El campo: lupa, texto y una X para borrar; debajo, cuántas personas coinciden. */
export function BuscadorPersonas({ busqueda, total, visibles, className }: { busqueda: Busqueda; total: number; visibles: number; className?: string }) {
  const { texto, setTexto, buscando, aviso } = busqueda;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <div className="flex h-10 items-center rounded-control border border-control bg-surface focus-within:border-[var(--text)] focus-within:shadow-[0_0_0_3px_rgba(0,0,0,0.08)]">
        <Search size={16} className="ml-3 flex-none text-muted" aria-hidden="true" />
        <input
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar por nombre o RUT"
          aria-label="Buscar por nombre o RUT"
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-[15px] [&::-webkit-search-cancel-button]:hidden"
          // El contorno de foco global (globals.css, fuera de las capas de Tailwind) gana a las clases: se quita aquí.
          style={{ outline: "none" }}
        />
        {texto && (
          <button
            type="button"
            onClick={() => setTexto("")}
            aria-label="Borrar la búsqueda"
            className="press mr-1 inline-flex size-8 flex-none items-center justify-center rounded-full text-muted hover-raise"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {texto.trim() && (
        <p role="status" className="num text-[12px] text-muted">
          {buscando ? "Buscando el RUT…" : (aviso ?? `${visibles} de ${total}`)}
        </p>
      )}
    </div>
  );
}
