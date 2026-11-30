/*
 * Lo que el terminal de recepción dice de cada acceso: el título del resultado, el motivo en
 * una frase, el color del anillo del lector y los mensajes de rechazo y de error.
 */

import type { Color } from "@/lib/lector/protocolo-ble";
import type { Metodo, Resultado, VistaAcceso } from "@/lib/sin-internet";

export const SIN_COPIA = "Sin internet y sin la copia del día: no se puede validar. Revisa la conexión del teléfono.";
export const FUERA_DE_COPIA =
  "Esta persona no está en la copia del día (no tiene reserva, actividad ni credencial hoy). Sin internet solo puede entrar como excepción si la conoces.";

export const COPIA: Record<Resultado, { titulo: string; pasa: boolean; tono: "positive" | "negative" | "warning" | "accent" }> = {
  aprobado: { titulo: "Habilitado · pasa", pasa: true, tono: "positive" },
  excepcion: { titulo: "Habilitado · ingreso por excepción", pasa: true, tono: "accent" },
  sin_reserva: { titulo: "Denegado · no pasa", pasa: false, tono: "negative" },
  no_enrolado: { titulo: "Denegado · no pasa", pasa: false, tono: "warning" },
  sin_capacitacion: { titulo: "Denegado · no pasa", pasa: false, tono: "negative" },
  atrasado: { titulo: "Denegado · no pasa", pasa: false, tono: "negative" },
};

/** Lo que el guardia necesita saber, en una frase. */
export function motivo(v: VistaAcceso): string {
  switch (v.resultado) {
    case "aprobado": {
      if (v.sentido === "salida") return "Salida registrada.";
      const act = v.actividad ? `${v.actividad.titulo} · ${v.actividad.lugar}, ${v.actividad.horario}. Asistencia marcada.` : null;
      if (v.destino) return `Va a ${v.destino} · ${v.detalle_destino}${act ? `. También a ${act}` : ""}`;
      return act ? `Va a ${act}` : "Entrada registrada.";
    }
    case "excepcion":
      return "Ingreso registrado como excepción, a nombre de tu turno.";
    case "sin_reserva":
      if (v.espera) return `Está en la lista de espera de «${v.espera.titulo}» (${v.espera.horario}), puesto ${v.espera.puesto}. Sin cupo no pasa: puedes dejarla entrar como excepción.`;
      return v.proxima ? `Sin reserva en este bloque. Su próxima reserva hoy: ${v.proxima.destino}, ${v.proxima.horario}.` : "Sin reserva en este bloque.";
    case "no_enrolado":
      return "Debe completar su enrolamiento en la app.";
    case "sin_capacitacion":
      return `Falta la capacitación de ${v.destino ?? "esta máquina"}.`;
    case "atrasado":
      return "Llegó más de 20 minutos tarde: su reserva de máquina se canceló.";
  }
}

export const METODO: Record<Metodo, string> = { qr: "QR", rut: "RUT", nfc: "Tarjeta" };

/** Un QR que no sirve: el guardia ve rojo y qué pedirle a la persona. */
export const RECHAZOS: Record<string, string> = {
  no_af2: "No es un QR de AforoON. Pídele que abra su credencial en la app.",
  firma_invalida: "El código no es válido. Pídele que abra de nuevo su credencial.",
  qr_desconocido: "El código no es válido. Pídele que abra de nuevo su credencial.",
  qr_vencido: "El código venció. Pídele que muestre el QR actualizado (cambia cada 30 segundos).",
  qr_reutilizado: "Ese código ya se usó. Pídele que muestre el QR actualizado.",
  qr_revocado: "Esa credencial se reemplazó en otro teléfono. Pídele que abra la app en su teléfono actual.",
  qr_desconocido_sin_red: "Sin internet no se reconoce este código: puede ser una credencial creada después de descargar la copia del día. Búscala por nombre.",
};

/** El color que se enciende en el anillo del lector para un resultado. */
export function colorDe(v: VistaAcceso): Color {
  if (!COPIA[v.resultado].pasa) return "rojo";
  return v.sentido === "salida" ? "salida" : "verde";
}

export const ERRORES: Record<string, string> = {
  sin_turno: "El turno se cerró. Vuelve a ingresar tu PIN.",
  sin_permiso: "Esta cuenta no puede registrar accesos.",
  rut_invalido: "El RUT no es válido.",
  documento_invalido: "Revisa el número: entre 5 y 20 letras o números.",
};
