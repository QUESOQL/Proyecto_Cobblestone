"use client";

import { useState } from "react";
import { SEGMENTS, rutDv } from "@/lib/data";
import { TIPOS_DOCUMENTO, documentoValido, nombreDocumento, type TipoDocumento } from "@/lib/documento";
import { PAIS_POR_DEFECTO, e164Valido, type CountryCode } from "@/lib/paises";
import { supabase } from "@/lib/supabase";
import { Button, Field, cx } from "@/components/ui";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";
import { PhoneInput } from "@/components/arc/phone-input/phone-input";
import { SelectorPais } from "@/components/selector-pais";
import { ERRORES_PERSONA, type PersonaVista } from "./persona";

const TIPOS: readonly { id: TipoDocumento; nombre: string }[] = [...TIPOS_DOCUMENTO, { id: "ninguno", nombre: "Sin documento" }];

function rutValido(v: string): boolean {
  const c = v.replace(/[^0-9kK]/g, "").toUpperCase();
  return c.length >= 8 && rutDv(Number(c.slice(0, -1))) === c.slice(-1);
}

type Props = {
  onCreada: (persona: PersonaVista, existia: boolean) => void;
  onCancelar: () => void;
};

/**
 * Registro en el mesón de alguien sin cuenta (adultos mayores, visitas, quien solo necesita
 * una tarjeta). Solo el nombre y el consentimiento son obligatorios; con documento, la base
 * evita duplicados y devuelve a la persona si ya estaba.
 */
export function NuevaPersona({ onCreada, onCancelar }: Props) {
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState<TipoDocumento>("rut");
  const [pais, setPais] = useState<CountryCode>(PAIS_POR_DEFECTO);
  const [numero, setNumero] = useState("");
  const [telefono, setTelefono] = useState("");
  const [segmento, setSegmento] = useState("Vecino/a");
  const [consentimiento, setConsentimiento] = useState(false);
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const docOk = tipo === "ninguno" || (tipo === "rut" ? rutValido(numero) : documentoValido(numero));
  const telOk = !telefono || e164Valido(telefono);
  const listo = nombre.trim().length > 2 && docOk && telOk && consentimiento;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntento(true);
    setError(null);
    if (!listo) return;
    setEnviando(true);
    const { data, error: err } = await supabase.rpc("crear_persona_recepcion", {
      p_nombre: nombre.trim(),
      p_doc_tipo: tipo,
      p_doc_pais: tipo === "rut" ? "CL" : pais,
      p_doc_numero: tipo === "ninguno" ? null : numero,
      p_telefono: telefono || null,
      p_segmento: segmento,
      p_consentimiento: consentimiento,
    });
    setEnviando(false);
    if (err) return setError(ERRORES_PERSONA[err.message] ?? "No se pudo registrar. Revisa la conexión e inténtalo de nuevo.");
    const r = data as { persona: PersonaVista; existia: boolean };
    onCreada(r.persona, r.existia);
  };

  const errorDoc = intento && !docOk ? (tipo === "rut" ? "Revisa el RUT y su dígito verificador." : "Entre 5 y 20 letras o números.") : undefined;

  return (
    <form onSubmit={enviar} className="enter mt-4 flex flex-col gap-4 border-t border-rule pt-4" noValidate aria-label="Registrar persona nueva">
      <Field label="Nombre completo">
        <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" aria-invalid={intento && nombre.trim().length <= 2} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Documento</span>
          <DropdownMenu
            field
            aria-label={`Documento: ${nombreDocumento(tipo)}`}
            label={nombreDocumento(tipo)}
            items={TIPOS.map((t) => ({
              label: t.nombre,
              selected: t.id === tipo,
              onSelect: () => {
                setTipo(t.id);
                setNumero("");
              },
            }))}
          />
        </div>
        {tipo !== "ninguno" && (
          <div className="flex flex-col gap-1.5">
            <Field label={tipo === "rut" ? "RUT de la persona" : "Número del documento"}>
              <input
                className="input num"
                autoComplete="off"
                placeholder={tipo === "rut" ? "12.345.678-5" : "AB1234567"}
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
                aria-invalid={Boolean(errorDoc)}
              />
            </Field>
            {errorDoc && <p className="text-[12px] text-negative">{errorDoc}</p>}
          </div>
        )}
      </div>
      {tipo !== "rut" && tipo !== "ninguno" && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">País del documento</span>
          <SelectorPais value={pais} onChange={setPais} etiqueta="País del documento" className="w-full rounded-control sm:w-[280px]" />
        </div>
      )}
      {tipo === "ninguno" && <p className="-mt-2 text-[13px] text-muted">Sin documento no se pueden detectar duplicados: busca antes por nombre.</p>}

      <PhoneInput
        label="Teléfono (opcional)"
        value={telefono}
        onValueChange={(v) => setTelefono(v)}
        defaultCountry={PAIS_POR_DEFECTO}
        error={intento && !telOk ? "Revisa el número o déjalo vacío." : undefined}
      />

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">¿Cómo usa el Hub?</legend>
        <div className="flex flex-wrap gap-2">
          {SEGMENTS.map((s) => (
            <button
              type="button"
              key={s.id}
              aria-pressed={segmento === s.id}
              onClick={() => setSegmento(s.id)}
              className={cx(
                "press h-9 rounded-full border px-3.5 text-[14px]",
                segmento === s.id ? "border-[var(--charcoal)] bg-[var(--charcoal)] font-medium text-white" : "border-control bg-surface",
              )}
            >
              {s.id}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="flex gap-3 rounded-card bg-raised p-3.5">
        <input
          type="checkbox"
          className="mt-0.5 size-5 flex-none accent-[var(--accent)]"
          checked={consentimiento}
          onChange={(e) => setConsentimiento(e.target.checked)}
        />
        <span className="text-[13px] leading-[19px]">
          <span className="font-medium">La persona aceptó el tratamiento de sus datos.</span>{" "}
          <span className="text-muted">Explícale que su documento se guarda cifrado, que solo se usa para su ingreso y que puede pedir que se borren.</span>
        </span>
      </label>
      {intento && !consentimiento && <p className="-mt-2 text-[12px] text-negative">Sin su consentimiento no se puede registrar.</p>}

      {error && (
        <p role="alert" className="text-[13px] text-negative">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={enviando}>
          {enviando ? "Registrando…" : "Registrar persona"}
        </Button>
        <Button type="button" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
