"use client";

import { useState } from "react";
import { CalendarDays, Link2, Nfc, UserCheck, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Avatar, Button, Pill } from "@/components/ui";
import { ERRORES_PERSONA, docDe, type PersonaVista } from "./persona";
import { ActividadesPersona } from "./actividades-persona";

type Props = {
  persona: PersonaVista;
  sentido: "entrada" | "salida";
  ocupado: boolean;
  /** Texto del botón de tarjeta: "Asignar tarjeta" o "Asignar la tarjeta leída". */
  textoTarjeta: string;
  onRegistrar: (p: PersonaVista) => void;
  onAsignarTarjeta: (p: PersonaVista) => void;
  onActualizada: (p: PersonaVista) => void;
};

/**
 * Una persona encontrada en recepción: registrar su entrada o salida, asignarle una tarjeta
 * y, si no tiene cuenta, vincularla con la que creó en la app (por su correo). También
 * inscribirla en actividades o marcar su asistencia.
 */
export function FichaPersona({ persona, sentido, ocupado, textoTarjeta, onRegistrar, onAsignarTarjeta, onActualizada }: Props) {
  const [vinculando, setVinculando] = useState(false);
  const [correo, setCorreo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [quitando, setQuitando] = useState(false);
  const [actividades, setActividades] = useState(false);

  /** Deja la tarjeta libre para entregarla a otra persona (0014: quitar_tarjetas). */
  const quitarTarjeta = async () => {
    setError(null);
    setEnviando(true);
    const { error: err } = await supabase.rpc("quitar_tarjetas", { p_persona: persona.persona_id });
    setEnviando(false);
    setQuitando(false);
    if (err) return setError(ERRORES_PERSONA[err.message] ?? "No se pudo quitar la tarjeta. Inténtalo de nuevo.");
    onActualizada({ ...persona, con_tarjeta: false });
  };

  const vincular = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    const { data, error: err } = await supabase.rpc("vincular_cuenta", { p_persona: persona.persona_id, p_correo: correo });
    setEnviando(false);
    if (err) return setError(ERRORES_PERSONA[err.message] ?? "No se pudo vincular. Inténtalo de nuevo.");
    setVinculando(false);
    setCorreo("");
    onActualizada(data as PersonaVista);
  };

  return (
    <li className="rounded-card bg-raised p-3">
      <div className="flex items-start gap-3">
        <Avatar name={persona.nombre} hue={persona.tono} size={40} />
        <div className="min-w-0 flex-1">
          <p className="break-words text-[15px] font-medium leading-[1.3]">{persona.nombre}</p>
          <p className="num break-words text-[12px] text-muted">{docDe(persona)}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {persona.con_cuenta === false && <Pill>Sin cuenta</Pill>}
            {persona.con_tarjeta && <Pill tone="positive">Con tarjeta</Pill>}
          </div>
        </div>
      </div>
      {/* Las acciones van en su propia fila: en el teléfono no tapan el nombre ni el documento. */}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => onRegistrar(persona)} disabled={ocupado} className="w-full sm:w-auto">
          <UserCheck size={16} aria-hidden="true" /> Registrar {sentido}
        </Button>
        <Button onClick={() => onAsignarTarjeta(persona)} disabled={ocupado} aria-label={`${textoTarjeta} a ${persona.nombre}`}>
          <Nfc size={16} aria-hidden="true" /> {textoTarjeta}
        </Button>
        <Button onClick={() => setActividades((v) => !v)} aria-expanded={actividades} aria-label={`Actividades de ${persona.nombre}`}>
          <CalendarDays size={16} aria-hidden="true" /> Actividades
        </Button>
        {persona.con_tarjeta && !quitando && (
          <Button onClick={() => setQuitando(true)} disabled={ocupado || enviando} aria-label={`Quitar tarjeta de ${persona.nombre}`}>
            <X size={16} aria-hidden="true" /> Quitar tarjeta
          </Button>
        )}
        {persona.con_cuenta === false && !vinculando && (
          <Button onClick={() => setVinculando(true)} disabled={ocupado} aria-label={`Vincular cuenta de ${persona.nombre}`}>
            <Link2 size={16} aria-hidden="true" /> Vincular cuenta
          </Button>
        )}
      </div>
      {actividades && <ActividadesPersona persona={persona} />}
      {quitando && (
        <div className="mt-3 flex flex-col gap-2 rounded-card border border-border bg-surface p-3" role="group" aria-label="Confirmar quitar tarjeta">
          <p className="text-[13px]">
            La tarjeta de {persona.nombre} dejará de abrirle el paso y quedará libre para asignarla a otra persona.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void quitarTarjeta()} disabled={enviando}>
              {enviando ? "Quitando…" : "Sí, quitar tarjeta"}
            </Button>
            <Button onClick={() => setQuitando(false)}>Cancelar</Button>
          </div>
        </div>
      )}
      {error && !vinculando && (
        <p role="alert" className="mt-2 text-[13px] text-negative">
          {error}
        </p>
      )}
      {vinculando && (
        <form onSubmit={vincular} className="mt-3 flex flex-col gap-2">
          <label htmlFor={`correo-${persona.persona_id}`} className="text-[13px] font-medium">
            Correo de la cuenta que creó en la app
          </label>
          <p className="text-[12px] text-muted">Revisa su documento antes de vincular: la cuenta podrá usar este perfil y su tarjeta.</p>
          <div className="flex gap-2">
            <input
              id={`correo-${persona.persona_id}`}
              type="email"
              inputMode="email"
              autoComplete="off"
              className="input min-w-0 flex-1"
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
            />
            <Button type="submit" variant="primary" disabled={enviando || !/.+@.+\..+/.test(correo)}>
              {enviando ? "Vinculando…" : "Vincular"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-[13px] text-negative">
              {error}
            </p>
          )}
          <button type="button" onClick={() => setVinculando(false)} className="press self-start text-[13px] text-muted underline">
            Cancelar
          </button>
        </form>
      )}
    </li>
  );
}
