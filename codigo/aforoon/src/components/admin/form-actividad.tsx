"use client";

import { useState } from "react";
import { UNITS, formatMin, unitById } from "@/lib/data";
import { ERRORES_ACTIVIDAD, TIPOS_ACTIVIDAD, diaDe, nombreTipo, type Actividad, type TipoActividad } from "@/lib/actividades";
import { desdeSantiago, supabase, toSantiago } from "@/lib/supabase";
import { Button, Field } from "@/components/ui";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";

const aMin = (hhmm: string) => (/^\d{2}:\d{2}$/.test(hhmm) ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) : NaN);

type Props = {
  /** Sin actividad: crear una nueva. */
  actividad?: Actividad;
  /** Fecha sugerida para una nueva (hoy en Santiago). */
  hoy: string;
  onGuardada: (aviso: string) => void;
  onCancelar: () => void;
};

/** Crear o editar una actividad (guardar_actividad, migración 0015). */
export function FormActividad({ actividad, hoy, onGuardada, onCancelar }: Props) {
  const a = actividad;
  const [tipo, setTipo] = useState<TipoActividad>(a?.tipo ?? "charla");
  const [titulo, setTitulo] = useState(a?.titulo ?? "");
  const [descripcion, setDescripcion] = useState(a?.descripcion ?? "");
  const [responsable, setResponsable] = useState(a?.responsable ?? "");
  const [lugar, setLugar] = useState(a?.unidad_id ?? "charlas");
  const [dia, setDia] = useState(a ? diaDe(a) : hoy);
  const [inicio, setInicio] = useState(a ? formatMin(toSantiago(a.inicio).min) : "18:00");
  const [fin, setFin] = useState(a ? formatMin(toSantiago(a.fin).min) : "19:30");
  const [capacidad, setCapacidad] = useState(String(a?.capacidad ?? unitById("charlas").capacity));
  const [gratuita, setGratuita] = useState(a?.gratuita ?? true);
  const [precio, setPrecio] = useState(a?.precio ?? "");
  const [requisitos, setRequisitos] = useState(a?.requisitos ?? "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sala = unitById(lugar);
  const salas = UNITS.filter((u) => u.id !== "mesas");

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const mi = aMin(inicio);
    const mf = aMin(fin);
    if (!titulo.trim()) return setError(ERRORES_ACTIVIDAD.titulo_vacio);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(mi) || Number.isNaN(mf) || mf <= mi) return setError(ERRORES_ACTIVIDAD.horario_invalido);
    setEnviando(true);
    const { data, error: err } = await supabase.rpc("guardar_actividad", {
      p_id: a?.id ?? null,
      p_datos: {
        tipo,
        titulo: titulo.trim(),
        descripcion: descripcion.trim(),
        responsable: responsable.trim(),
        unidad_id: lugar,
        inicio: desdeSantiago(dia, mi),
        fin: desdeSantiago(dia, mf),
        capacidad: Number(capacidad),
        gratuita,
        precio: gratuita ? "" : precio.trim(),
        requisitos: requisitos.trim(),
      },
    });
    setEnviando(false);
    if (err) return setError(ERRORES_ACTIVIDAD[err.message] ?? "No se pudo guardar. Revisa la conexión e inténtalo de nuevo.");
    const r = data as { id: string; reservas_en_conflicto: number };
    const conflicto =
      r.reservas_en_conflicto > 0
        ? ` Ojo: hay ${r.reservas_en_conflicto} ${r.reservas_en_conflicto === 1 ? "reserva" : "reservas"} de ${sala.name} en ese horario; avísales o cámbialas de lugar.`
        : "";
    onGuardada(`${a ? "Cambios guardados" : "Actividad creada"}: ${titulo.trim()}.${conflicto}`);
  };

  return (
    <form onSubmit={guardar} noValidate aria-label={a ? "Editar actividad" : "Nueva actividad"} className="enter flex flex-col gap-4 rounded-card border border-border bg-surface p-4 md:p-5">
      <h2 className="text-[18px]">{a ? "Editar actividad" : "Nueva actividad"}</h2>
      <div className="grid gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <span className="text-[14px] font-medium">Tipo</span>
          <DropdownMenu
            field
            aria-label={`Tipo: ${nombreTipo(tipo)}`}
            label={nombreTipo(tipo)}
            items={TIPOS_ACTIVIDAD.map((t) => ({ label: t.nombre, selected: t.id === tipo, onSelect: () => setTipo(t.id) }))}
          />
        </div>
        <Field label="Nombre">
          <input className="input" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} />
        </Field>
      </div>
      <Field label="Descripción">
        <textarea className="input !h-24 py-2.5" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={600} />
      </Field>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Expositor o responsable">
          <input className="input" value={responsable} onChange={(e) => setResponsable(e.target.value)} maxLength={120} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-[14px] font-medium">Lugar</span>
          <DropdownMenu
            field
            aria-label={`Lugar: ${sala.name}`}
            label={sala.name}
            items={salas.map((u) => ({
              label: u.name,
              selected: u.id === lugar,
              onSelect: () => {
                setLugar(u.id);
                if (Number(capacidad) > u.capacity && u.capacity > 1) setCapacidad(String(u.capacity));
              },
            }))}
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <Field label="Fecha">
          <input type="date" className="input num" value={dia} min={hoy} onChange={(e) => setDia(e.target.value)} />
        </Field>
        <Field label="Inicio">
          <input type="time" className="input num" value={inicio} step={900} onChange={(e) => setInicio(e.target.value)} />
        </Field>
        <Field label="Término">
          <input type="time" className="input num" value={fin} step={900} onChange={(e) => setFin(e.target.value)} />
        </Field>
        <Field label="Cupo" hint={sala.capacity > 1 ? `Máximo ${sala.capacity} en ${sala.name}.` : undefined}>
          <input type="number" inputMode="numeric" className="input num" min={1} max={sala.capacity > 1 ? sala.capacity : undefined} value={capacidad} onChange={(e) => setCapacidad(e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2.5 text-[14px] font-medium">
            <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={gratuita} onChange={(e) => setGratuita(e.target.checked)} />
            Gratuita
          </label>
          {!gratuita && (
            <Field label="Valor">
              <input className="input" placeholder="Ej.: $2.000 para materiales" value={precio} onChange={(e) => setPrecio(e.target.value)} maxLength={80} />
            </Field>
          )}
        </div>
        <Field label="Requisitos para participar">
          <input className="input" placeholder="Ej.: traer notebook" value={requisitos} onChange={(e) => setRequisitos(e.target.value)} maxLength={200} />
        </Field>
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-negative">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={enviando}>
          {enviando ? "Guardando…" : a ? "Guardar cambios" : "Crear actividad"}
        </Button>
        <Button type="button" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
