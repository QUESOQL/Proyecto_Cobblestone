/** Lo que recepción ve de una persona (persona_vista en 0007, 0013 y 0014). */
import { documentoLegible, type TipoDocumento } from "@/lib/documento";

export interface PersonaVista {
  persona_id: string;
  nombre: string;
  rut_mascara: string | null;
  documento_tipo: TipoDocumento;
  documento_pais: string | null;
  documento_mascara: string | null;
  tono: number;
  segmento: string;
  verificada: boolean;
  origen?: "app" | "recepcion";
  con_cuenta?: boolean;
  con_tarjeta?: boolean;
}

/** "RUT 17.482.***-2", "Pasaporte · Perú · ***456" o "Sin documento". */
export function docDe(p: PersonaVista): string {
  return documentoLegible(p.documento_tipo ?? "rut", p.documento_pais, p.documento_mascara ?? p.rut_mascara);
}

/** Mensajes para los códigos de error de las funciones de personas y tarjetas. */
export const ERRORES_PERSONA: Record<string, string> = {
  sin_turno: "El turno se cerró. Vuelve a ingresar tu PIN.",
  sin_permiso: "Esta cuenta no puede registrar personas.",
  nombre_vacio: "Escribe el nombre.",
  sin_consentimiento: "Confirma que la persona aceptó el tratamiento de sus datos.",
  telefono_invalido: "Revisa el teléfono.",
  rut_invalido: "El RUT no es válido.",
  documento_invalido: "Revisa el número: entre 5 y 20 letras o números.",
  pais_invalido: "Elige el país del documento.",
  busqueda_corta: "Escribe al menos 3 letras del nombre.",
  cuenta_inexistente: "No hay ninguna cuenta con ese correo. La persona debe crearla primero en aforoon.com/registro.",
  cuenta_con_perfil: "Esa cuenta ya tiene sus datos registrados con otro perfil.",
  persona_con_cuenta: "Esta persona ya tiene una cuenta vinculada.",
  tarjeta_en_uso: "Esa tarjeta ya es de otra persona.",
  uid_invalido: "No se pudo leer el número de la tarjeta.",
};
