import fs from "node:fs";
import { expect, test } from "@playwright/test";
import {
  cleanup,
  createAdmin,
  createSocio,
  createUser,
  expectNoHorizontalScroll,
  freshStart,
  fotoInscripciones,
  inscribirEnProximaSesion,
  restaurarInscripciones,
  signIn,
} from "./helpers";

test.describe("Pantalla 5 · Dashboard de ocupación", () => {
  test.afterEach(cleanup);

  test("Hoy, Tendencias y Reporte con los datos de ejemplo", async ({ page }) => {
    test.setTimeout(90_000);
    await freshStart(page, "/admin?demo=1");
    await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
    const cifras = page.getByRole("region", { name: "Cifras de hoy" });
    for (const k of ["Personas dentro ahora", "Personas distintas hoy", "Cupos libres ahora"]) await expect(cifras).toContainText(k);
    await expect(page.getByRole("heading", { name: "Para revisar" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reservas y llegadas" })).toBeVisible();
    await page.getByRole("tab", { name: "7 días" }).click();
    await expect(page.getByRole("img", { name: "Reservas y llegadas, 7 días" })).toBeVisible();
    // El centro de mesas está casi lleno de 10:00 a 14:00, pero no del todo.
    const detalle = page.getByRole("region", { name: "Detalle de hoy" });
    await detalle.getByRole("tab", { name: /Reservas por bloque/ }).click();
    const grilla = page.getByRole("region", { name: "Reservas por bloque" });
    await expect(grilla.getByRole("row", { name: /Centro de mesas/ })).not.toContainText("Lleno");
    await grilla.getByRole("button", { name: "Centro de mesas" }).click();
    await expect(grilla).toContainText("Mesas compartidas");
    await detalle.getByRole("tab", { name: /Sin llegada/ }).click();
    await expect(page.getByRole("heading", { name: "Sin llegada en el bloque en curso" })).toBeVisible();
    await detalle.getByRole("tab", { name: /Máquinas/ }).click();
    await expect(page.getByRole("region", { name: "Máquinas hoy" })).toContainText("en mantención");

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar" }).click();
    await page.getByRole("menuitem", { name: "Accesos de hoy (CSV)" }).click();
    expect((await download).suggestedFilename()).toMatch(/^aforoon-accesos-\d{4}-\d{2}-\d{2}\.csv$/);
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: "tests/screenshots/5-dashboard-escritorio.png", fullPage: true });

    // Tendencias: 12 semanas de historia, mapa de calor y perfiles.
    // El menú del panel está en un cajón lateral: se abre con el botón de la barra.
    await page.getByRole("button", { name: "Abrir menú" }).click();
    await page.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Tendencias" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Tendencias" })).toBeVisible();
    await page.getByRole("tab", { name: "12 semanas" }).click();
    await expect(page.getByRole("region", { name: "Uso del periodo" })).toContainText("Personas distintas");
    await expect(page.getByRole("table", { name: /Ocupación real por día/ })).toBeVisible();
    const perfiles = page.getByRole("region", { name: "Quiénes vienen" });
    for (const p of ["Emprendimiento", "Búsqueda de empleo", "Estudiante", "Startup", "Vecino/a", "Empresa"]) await expect(perfiles).toContainText(p);
    await expectNoHorizontalScroll(page);

    // Reporte: solo agregados, con descarga en CSV.
    await page.getByRole("button", { name: "Abrir menú" }).click();
    await page.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Reporte" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Reporte de / })).toBeVisible();
    await expect(page.getByRole("region", { name: "Resumen del mes" })).toContainText("Personas atendidas");
    await expect(page.getByRole("region", { name: "Notas de método" })).toContainText("menos de 5");
    const csv = page.waitForEvent("download");
    await page.getByRole("button", { name: "CSV" }).click();
    expect((await csv).suggestedFilename()).toMatch(/^aforoon-reporte-\d{4}-\d{2}\.csv$/);
    await expectNoHorizontalScroll(page);
  });

  test("solo una cuenta de administración entra al panel con datos reales", async ({
    page,
  }) => {
    // Sin sesión: pide entrar.
    await freshStart(page, "/admin");
    await expect(
      page.getByRole("heading", { level: 1, name: "Panel de administración" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continuar con Google" }),
    ).toBeVisible();

    // Una cuenta sin el rol no ve el panel.
    const vecino = await createUser();
    await page.getByLabel("Correo").fill(vecino.email);
    await page.getByLabel("Contraseña").fill("equivocada");
    await page.getByRole("button", { name: "Entrar al panel" }).click();
    await expect(
      page.getByText("Correo o contraseña incorrectos."),
    ).toBeVisible();
    await page.getByLabel("Contraseña").fill(vecino.password);
    await page.getByRole("button", { name: "Entrar al panel" }).click();
    await expect(
      page.getByText("Esta cuenta no tiene acceso al panel."),
    ).toBeVisible();
    await expect(page.getByText(vecino.email)).toBeVisible();
    await page.getByRole("button", { name: "Entrar con otra cuenta" }).click();

    // La cuenta de administración ve las cifras de la base.
    const equipo = await createAdmin();
    await page.getByLabel("Correo").fill(equipo.email);
    await page.getByLabel("Contraseña").fill(equipo.password);
    await page.getByRole("button", { name: "Entrar al panel" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
    await expect(page.getByText("En vivo", { exact: true })).toBeVisible();
    const cifras = page.getByRole("region", { name: "Cifras de hoy" });
    for (const k of ["Personas dentro ahora", "Personas distintas hoy", "Cupos libres ahora"]) await expect(cifras).toContainText(k);
    // La demo cargada (seed-demo) tiene accesos de hoy: hay gente dentro.
    await expect(cifras).not.toContainText(/Personas dentro ahora\s*0(?!\d)/);
    await page.getByRole("region", { name: "Detalle de hoy" }).getByRole("tab", { name: /Reservas por bloque/ }).click();
    await expect(page.getByRole("region", { name: "Reservas por bloque" })).toContainText("Centro de mesas");

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar" }).click();
    await page.getByRole("menuitem", { name: "Accesos de hoy (CSV)" }).click();
    const archivo = await download;
    expect(archivo.suggestedFilename()).toMatch(
      /^aforoon-accesos-\d{4}-\d{2}-\d{2}\.csv$/,
    );
    const csv = fs.readFileSync(await archivo.path(), "utf8");
    expect(csv.split("\n").length).toBeGreaterThan(10);

    // La sesión sigue al recargar.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.screenshot({
      path: "tests/screenshots/5-panel-real-escritorio.png",
      fullPage: true,
    });

    // Tendencias y Reporte con datos reales (hechos_panel, 0019).
    await page.goto("/admin/tendencias");
    await expect(page.getByRole("region", { name: "Uso del periodo" })).toContainText(/Personas distintas\s*[1-9]/, { timeout: 20_000 });
    await page.goto("/admin/reporte");
    await expect(page.getByRole("region", { name: "Resumen del mes" })).toContainText(/Personas atendidas\s*[1-9]/, { timeout: 20_000 });
  });

  test("capacitaciones: marca la asistencia y aprueba a todos de una vez", async ({
    page,
  }) => {
    const ana = await createSocio("Ana Prueba Lote");
    const beto = await createSocio("Beto Prueba Lote");
    const sesion = await inscribirEnProximaSesion(ana.id);
    // Las personas de la demo inscritas en la misma sesión quedan como estaban al terminar.
    const antes = await fotoInscripciones(sesion);
    await inscribirEnProximaSesion(beto.id, sesion);
    try {
      await signIn(page, await createAdmin());
      await expect(
        page.getByRole("heading", { name: "Tu QR de acceso" }),
      ).toBeVisible();
      await page.goto("/admin/capacitaciones");
      const caja = page.getByRole("region", { name: "Capacitaciones" });
      await caja.locator(`[data-sesion="${sesion}"]`).click();
      const fila = (n: string) =>
        caja.getByRole("row", { name: new RegExp(n) });
      // El buscador filtra la lista de la sesión por nombre.
      await caja.getByRole("searchbox", { name: "Buscar por nombre o RUT" }).fill("ana prueba lote");
      await expect(fila("Beto Prueba Lote")).toBeHidden();
      await expect(fila("Ana Prueba Lote")).toBeVisible();
      await caja.getByRole("button", { name: "Borrar la búsqueda" }).click();
      await expect(fila("Beto Prueba Lote")).toBeVisible();
      await expect(fila("Ana Prueba Lote")).toContainText(
        "Falta la asistencia",
      );
      await expect(
        caja.getByRole("button", { name: /^Aprobar a quienes asistieron/ }),
      ).toBeDisabled();

      // 1. Asistencia a todos de una vez.
      await caja
        .getByRole("button", { name: "Marcar asistencia a todos" })
        .click();
      await expect(caja.getByRole("status")).toContainText(
        /Asistencia marcada a \d+ personas?\./,
      );
      for (const n of ["Ana Prueba Lote", "Beto Prueba Lote"])
        await expect(fila(n).getByRole("checkbox")).toBeChecked();
      await expect(
        caja.getByRole("button", { name: "Marcar asistencia a todos" }),
      ).toBeDisabled();

      // 2. Aprobar a todos: pide un segundo toque para confirmar.
      await caja
        .getByRole("button", { name: /^Aprobar a quienes asistieron \(\d+\)$/ })
        .click();
      await caja
        .getByRole("button", { name: /^Confirmar: aprobar a \d+$/ })
        .click();
      for (const n of ["Ana Prueba Lote", "Beto Prueba Lote"])
        await expect(fila(n)).toContainText("Aprobada");
      await expect(caja.getByRole("status")).toContainText(
        /aprobadas?: ya pueden reservar/,
      );
      await page.screenshot({
        path: "tests/screenshots/5-capacitaciones-escritorio.png",
        fullPage: false,
      });
    } finally {
      await restaurarInscripciones(
        antes.filter((f) => f.persona_id !== ana.id),
      );
    }
  });

  test("la credencial de una cuenta de administración lleva al panel", async ({
    page,
  }) => {
    await signIn(page, await createAdmin());
    await page
      .getByRole("link", { name: "Abrir el panel de administración" })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
  });
});
