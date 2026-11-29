/**
 * Documento de identidad: RUT para quien lo tiene, o pasaporte, DNI u otro para cualquier
 * persona. La base guarda el número cifrado y solo devuelve una máscara (0013).
 */
import { paisDe } from "@/lib/paises";

/** "ninguno": solo perfiles creados en recepción (0014); la app siempre pide un documento. */
export type TipoDocumento = "rut" | "pasaporte" | "dni" | "otro" | "ninguno";

export const TIPOS_DOCUMENTO: readonly { id: TipoDocumento; nombre: string }[] = [
  { id: "rut", nombre: "RUT" },
  { id: "pasaporte", nombre: "Pasaporte" },
  { id: "dni", nombre: "DNI o cédula" },
  { id: "otro", nombre: "Otro documento" },
];

export function nombreDocumento(tipo: TipoDocumento): string {
  if (tipo === "ninguno") return "Sin documento";
  return TIPOS_DOCUMENTO.find((t) => t.id === tipo)?.nombre ?? "Documento";
}

/** "RUT 17.482.***-2" o "Pasaporte · Perú · ***456". */
export function documentoLegible(tipo: TipoDocumento, pais: string | null, mascara: string | null): string {
  if (tipo === "ninguno") return "Sin documento";
  if (tipo === "rut") return `RUT ${mascara ?? ""}`.trim();
  const nombrePais = pais ? paisDe(pais)?.nombre : undefined;
  return [nombreDocumento(tipo), nombrePais, mascara].filter(Boolean).join(" · ");
}

/** Letras y números, sin espacios ni guiones, como lo normaliza la base. */
export function documentoNormalizado(numero: string): string {
  return numero.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

export function documentoValido(numero: string): boolean {
  return /^[A-Z0-9]{5,20}$/.test(documentoNormalizado(numero));
}
