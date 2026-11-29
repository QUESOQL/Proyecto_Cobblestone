"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Sheet, cx } from "@/components/ui";
import { buscarPaises, paisDe, type CountryCode } from "@/lib/paises";

export function Bandera({ iso, className }: { iso: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- SVG estático y diminuto: no necesita next/image.
  return <img src={`/banderas/${iso}.svg`} alt="" width={24} height={16} loading="lazy" className={cx("h-4 w-6 flex-none rounded-[2px] object-cover shadow-[0_0_0_1px_var(--hair)]", className)} />;
}

type Props = {
  value: CountryCode;
  onChange: (iso: CountryCode) => void;
  /** Muestra el código telefónico (+56) junto a la bandera y en la lista. */
  conCodigo?: boolean;
  /** Nombre accesible del botón, por ejemplo "País del teléfono". */
  etiqueta: string;
  className?: string;
};

/**
 * Botón con la bandera que abre una hoja con buscador de países. Se maneja con el teclado:
 * flechas para moverse por la lista, Enter para elegir y Escape para cerrar.
 */
export function SelectorPais({ value, onChange, conCodigo = false, etiqueta, className }: Props) {
  const [abierto, setAbierto] = useState(false);
  const actual = paisDe(value);

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`${etiqueta}: ${actual?.nombre ?? value}${conCodigo && actual ? ` ${actual.codigo}` : ""}`}
        className={cx("press flex h-12 flex-none items-center gap-2 border border-control bg-surface px-3 text-[15px]", className)}
      >
        <Bandera iso={value} />
        {conCodigo ? <span className="num">{actual?.codigo}</span> : <span className="truncate">{actual?.nombre ?? value}</span>}
        <ChevronDown size={16} className="ml-auto flex-none text-muted" aria-hidden="true" />
      </button>
      <Sheet open={abierto} onClose={() => setAbierto(false)} title={etiqueta}>
        {abierto && (
          <ListaPaises
            titulo={etiqueta}
            actual={value}
            conCodigo={conCodigo}
            onElegir={(iso) => {
              onChange(iso);
              setAbierto(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

function ListaPaises({ titulo, actual, conCodigo, onElegir }: { titulo: string; actual: CountryCode; conCodigo: boolean; onElegir: (iso: CountryCode) => void }) {
  const [consulta, setConsulta] = useState("");
  const [activo, setActivo] = useState(0);
  const buscador = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const id = useId();
  const paises = buscarPaises(consulta);
  const elegido = Math.min(activo, paises.length - 1);

  useEffect(() => {
    buscador.current?.focus();
  }, []);

  useEffect(() => {
    lista.current?.querySelector<HTMLElement>(`[data-indice="${elegido}"]`)?.scrollIntoView({ block: "nearest" });
  }, [elegido]);

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") setActivo((i) => Math.min(i + 1, paises.length - 1));
    else if (e.key === "ArrowUp") setActivo((i) => Math.max(i - 1, 0));
    else if (e.key === "Enter" && paises[elegido]) onElegir(paises[elegido].iso);
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-[17px] font-medium">{titulo}</h2>
      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input
          ref={buscador}
          className="input !pl-10"
          placeholder={conCodigo ? "Busca por país o código (+54)" : "Busca un país"}
          value={consulta}
          onChange={(e) => {
            setConsulta(e.target.value);
            setActivo(0);
          }}
          onKeyDown={teclas}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-lista`}
          aria-activedescendant={paises[elegido] ? `${id}-${paises[elegido].iso}` : undefined}
          aria-label="Buscar país"
        />
      </div>
      <ul ref={lista} id={`${id}-lista`} role="listbox" aria-label="Países" className="-mx-1 max-h-[50dvh] overflow-y-auto">
        {paises.map((p, i) => (
          <li
            key={p.iso}
            id={`${id}-${p.iso}`}
            role="option"
            aria-selected={p.iso === actual}
            data-indice={i}
            onClick={() => onElegir(p.iso)}
            onMouseMove={() => setActivo(i)}
            className={cx("flex h-11 cursor-pointer items-center gap-3 rounded-control px-2 text-[15px]", i === elegido && "bg-raised", p.iso === actual && "font-medium")}
          >
            <Bandera iso={p.iso} />
            <span className="min-w-0 flex-1 truncate">{p.nombre}</span>
            {conCodigo && <span className="num text-muted">{p.codigo}</span>}
          </li>
        ))}
        {paises.length === 0 && <li className="px-2 py-3 text-[14px] text-muted">No encontramos ese país.</li>}
      </ul>
    </div>
  );
}
