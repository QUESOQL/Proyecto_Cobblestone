/**
 * Países para el teléfono y el documento: código ISO, nombre en español y código telefónico.
 * Los datos vienen de libphonenumber-js (metadatos completos, para validar cada país) y las
 * banderas de country-flag-icons, copiadas en public/banderas/<ISO>.svg. El campo de teléfono
 * es src/components/arc/phone-input; aquí queda la lista para el país del documento.
 */
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";

export type { CountryCode };

export interface Pais {
  iso: CountryCode;
  nombre: string;
  codigo: string;
}

export const PAIS_POR_DEFECTO: CountryCode = "CL";

const nombres = new Intl.DisplayNames(["es"], { type: "region" });

/** Sin tildes ni mayúsculas, para buscar "peru" y encontrar "Perú". */
export function sinTildes(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export const PAISES: readonly Pais[] = getCountries()
  .map((iso) => ({ iso, nombre: nombres.of(iso) ?? iso, codigo: `+${getCountryCallingCode(iso)}` }))
  .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

export function paisDe(iso: string): Pais | undefined {
  return PAISES.find((p) => p.iso === iso);
}

/** Busca por nombre, código ISO o código telefónico ("peru", "PE", "+51" o "51"). */
export function buscarPaises(consulta: string): readonly Pais[] {
  const q = sinTildes(consulta.trim());
  if (!q) return PAISES;
  const digitos = q.replace(/^\+/, "");
  return PAISES.filter(
    (p) => sinTildes(p.nombre).includes(q) || p.iso.toLowerCase() === q || (/^\d+$/.test(digitos) && p.codigo.slice(1).startsWith(digitos)),
  );
}

/* ------------------------------------------------------------------ teléfono */

/** true si "+56987654321" es un número válido de su país. */
export function e164Valido(e164: string): boolean {
  return Boolean(e164) && Boolean(parsePhoneNumberFromString(e164)?.isValid());
}

/** Para mostrar: "+56 9 8765 4321". */
export function telefonoLegible(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}
