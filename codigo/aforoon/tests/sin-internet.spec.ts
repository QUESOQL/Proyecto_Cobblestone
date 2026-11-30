import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { firmarAF2, leerAF2, nuevoPar, periodo } from "../src/lib/af2";
import { buscarEnCopia, huellaTarjeta, pendientesEnCopia, reconocerQR, validarLocal, type CopiaDia, type HoraHub } from "../src/lib/sin-internet";
import type { PersonaVista } from "../src/components/recepcion/persona";
import { abrirTurno, accesosDe, cleanup, createRecepcionista, createTerminal, createVecino, expectNoHorizontalScroll, reservarBloqueActual } from "./helpers";

/*
 * Fase 6 · validar sin internet. Primero las reglas con una copia del día armada a mano (sin
 * navegador); después el terminal real: se corta la red, valida con la copia, y al volver la
 * conexión el acceso queda en la base con en_cola.
 */

const DIA = "2026-12-03";
const en = (hm: string) => new Date(`${DIA}T${hm}:00-03:00`).toISOString();
const hora = (hm: string): HoraHub => ({ dia: DIA, minuto: Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)), ms: new Date(en(hm)).getTime() });
const persona = (id: string, nombre: string, verificada = true): PersonaVista => ({
  persona_id: id,
  nombre,
  rut_mascara: "11.111.***-1",
  documento_tipo: "rut",
  documento_pais: "CL",
  documento_mascara: "11.111.***-1",
  tono: 200,
  segmento: "Startup",
  verificada,
});

function copiaDePrueba(): CopiaDia {
  return {
    generada_at: en("10:00"),
    servidor_ms: 0,
    recibida_ms: 0,
    reloj: { dia: DIA, minuto: 600, demo: false },
    bloques: [
      { id: "b10", inicio: "10:00", fin: "12:00" },
      { id: "b12", inicio: "12:00", fin: "14:00" },
    ],
    reservas: [
      { persona_id: "ana", bloque_id: "b10", destino: "Mesas compartidas", zona_id: "cowork", entro: false },
      { persona_id: "ana", bloque_id: "b12", destino: "Sala 1", zona_id: "cowork", entro: false },
    ],
    maquinas: [
      { persona_id: "beto", destino: "Cortadora láser", inicio: en("10:00"), fin: en("12:00"), horario: "10:00–12:00", entro: false, capacitada: true },
      { persona_id: "eva", destino: "Torno", inicio: en("10:30"), fin: en("11:30"), horario: "10:30–11:30", entro: false, capacitada: false },
    ],
    actividades: [
      { persona_id: "carla", id: "c1", titulo: "Taller CV", lugar: "Sala 2", inicio: en("10:30"), fin: en("11:30"), horario: "10:30–11:30", estado: "inscrita", puesto: null },
      { persona_id: "dani", id: "c1", titulo: "Taller CV", lugar: "Sala 2", inicio: en("10:30"), fin: en("11:30"), horario: "10:30–11:30", estado: "espera", puesto: 2 },
    ],
    qr: [],
    tarjetas: [],
    personas: [persona("ana", "Ana Núñez"), persona("beto", "Beto"), persona("carla", "Carla"), persona("dani", "Dani"), persona("eva", "Eva"), persona("fede", "Fede", false)],
  };
}

test.describe("Fase 6 · reglas con la copia del día", () => {
  test("con reserva pasa, queda en cola y deja de estar por llegar", () => {
    const c = copiaDePrueba();
    const r = validarLocal(c, "ana", "rut", "entrada", hora("10:24"))!;
    expect(r.vista.resultado).toBe("aprobado");
    expect(r.vista.destino).toBe("Mesas compartidas");
    expect(r.vista.detalle_destino).toBe("10:00–12:00");
    expect(r.vista.proxima).toEqual({ destino: "Sala 1", horario: "12:00–14:00" });
    expect(r.acceso).toMatchObject({ persona_id: "ana", metodo: "rut", resultado: "aprobado", ocurrido_at: en("10:24") });
    expect(pendientesEnCopia(c, 624).pendientes.map((p) => p.persona.nombre)).toContain("Ana Núñez");
    expect(pendientesEnCopia(r.copia, 624).pendientes.map((p) => p.persona.nombre)).not.toContain("Ana Núñez");
    expect(c.reservas[0].entro).toBe(false);
  });

  test("la actividad abre la puerta 10 minutos antes; la lista de espera no", () => {
    const c = copiaDePrueba();
    expect(validarLocal(c, "carla", "qr", "entrada", hora("10:19"))!.vista.resultado).toBe("sin_reserva");
    const carla = validarLocal(c, "carla", "qr", "entrada", hora("10:21"))!.vista;
    expect(carla.resultado).toBe("aprobado");
    expect(carla.actividad?.titulo).toBe("Taller CV");
    const dani = validarLocal(c, "dani", "qr", "entrada", hora("10:24"))!.vista;
    expect(dani.resultado).toBe("sin_reserva");
    expect(dani.espera).toMatchObject({ titulo: "Taller CV", puesto: 2 });
  });

  test("máquina: retraso de 20 minutos, capacitación y sin enrolar", () => {
    const c = copiaDePrueba();
    const tarde = validarLocal(c, "beto", "nfc", "entrada", hora("10:24"))!;
    expect(tarde.vista.resultado).toBe("atrasado");
    expect(tarde.copia.maquinas.some((m) => m.persona_id === "beto")).toBe(false);
    expect(validarLocal(c, "beto", "nfc", "entrada", hora("10:15"))!.vista.resultado).toBe("aprobado");
    expect(validarLocal(c, "eva", "nfc", "entrada", hora("10:24"))!.vista.resultado).toBe("sin_capacitacion");
    expect(validarLocal(c, "fede", "rut", "entrada", hora("10:24"))!.vista.resultado).toBe("no_enrolado");
    expect(validarLocal(c, "dani", "rut", "salida", hora("10:24"))!.vista.resultado).toBe("aprobado");
    expect(validarLocal(c, "nadie", "rut", "entrada", hora("10:24"))).toBeNull();
  });

  test("QR: firma, periodo de 30 s y un solo uso, sin internet", async () => {
    const { par, publica } = await nuevoPar();
    const otro = await nuevoPar();
    const ahora = Date.now();
    const c = { ...copiaDePrueba(), qr: [{ cid: "ABCDEFGHJK", persona_id: "ana", clave: publica, ultimo_t: 0 }] };
    const qr = leerAF2(await firmarAF2(par.privateKey, "ABCDEFGHJK", periodo(ahora)))!;
    const r = await reconocerQR(c, qr, ahora);
    expect(r).toMatchObject({ personaId: "ana" });
    if (!("copia" in r)) throw new Error("debía reconocerlo");
    expect(await reconocerQR(r.copia, qr, ahora)).toEqual({ rechazo: "qr_reutilizado" });
    expect(await reconocerQR(c, qr, ahora + 5 * 30_000)).toEqual({ rechazo: "qr_vencido" });
    const falso = leerAF2(await firmarAF2(otro.par.privateKey, "ABCDEFGHJK", periodo(ahora)))!;
    expect(await reconocerQR(c, falso, ahora)).toEqual({ rechazo: "firma_invalida" });
    const ajeno = leerAF2(await firmarAF2(par.privateKey, "ZZZZZZZZZZ", periodo(ahora)))!;
    expect(await reconocerQR(c, ajeno, ahora)).toEqual({ rechazo: "qr_desconocido" });
  });

  test("tarjeta: la misma huella que huella_copia() en la base; búsqueda sin tildes", async () => {
    const esperada = createHash("sha256").update("aforoon-uid:E3A9EEE3").digest("hex");
    expect(await huellaTarjeta("e3:a9:ee:e3")).toBe(esperada);
    expect(await huellaTarjeta("E3A9")).toBeNull();
    expect(buscarEnCopia(copiaDePrueba(), "ana nunez").map((p) => p.persona_id)).toEqual(["ana"]);
  });
});

test.describe("Fase 6 · terminal sin internet", () => {
  test.afterEach(cleanup);

  test("se corta la red: valida con la copia del día y sube la cola al volver", async ({ page, context }) => {
    test.setTimeout(90_000);
    const terminal = await createTerminal();
    await createRecepcionista("4821");
    const n = Date.now().toString().slice(-6);
    const nombre = `Ignacia Sin Internet ${n}`;
    const socia = await createVecino(nombre);
    await reservarBloqueActual(socia.persona);

    await abrirTurno(page, terminal, "4821");
    // La copia del día ya está en el teléfono, con la socia que tiene reserva.
    await page.waitForFunction((x) => (localStorage.getItem("aforoon.terminal.copia") ?? "").includes(x), nombre);

    await context.setOffline(true);
    await page.getByLabel(/^Buscar por:/).click();
    await page.getByRole("menuitem", { name: "Nombre" }).click();
    await page.getByLabel("Nombre o apellido").fill(`ignacia ${n}`);
    await page.getByRole("button", { name: "Buscar nombre" }).click();
    await page.getByRole("button", { name: "Registrar entrada", exact: true }).click();

    await expect(page.getByText("Habilitado · pasa")).toBeVisible();
    await expect(page.getByText(/^Va a Mesas/)).toBeVisible();
    await expect(page.getByText(/· sin internet/)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Sin internet." })).toContainText("1 acceso en cola");
    await expect(page.getByRole("list", { name: "Personas por llegar" })).not.toContainText(nombre);
    await expectNoHorizontalScroll(page);
    // Sin internet el turno no se cierra: los accesos en cola quedarían sin autor.
    await page.getByRole("button", { name: "Cerrar turno" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "sin subir" })).toBeVisible();
    expect((await accesosDe(socia.persona)).accesos).toHaveLength(0);

    await context.setOffline(false);
    await expect(page.getByRole("status").filter({ hasText: /Sin internet|Por subir|Subiendo/ })).toHaveCount(0, { timeout: 20_000 });
    const { accesos, reservas } = await accesosDe(socia.persona);
    expect(accesos).toEqual([{ resultado: "aprobado", metodo: "rut", en_cola: true }]);
    expect(reservas[0].estado).toBe("completada");
  });
});
