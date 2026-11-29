import { expect, test } from "@playwright/test";
import { abrirTurno, borrarAlTerminar, cleanup, createRecepcionista, createSocio, createTerminal, createUser, expectNoHorizontalScroll, freshStart, personaOf } from "./helpers";

test.describe("Pantalla 4 · Terminal de acceso", () => {
  test.afterEach(cleanup);

  test("valida, rechaza, permite excepciones y funciona sin conexión", async ({ page }) => {
    // Lecturas simuladas: el modo demo salta la cuenta del terminal y el PIN.
    await freshStart(page, "/recepcion?demo=1");
    await expect(page.getByRole("heading", { name: "Acerca el teléfono o muestra el QR" })).toBeVisible();
    const insideText = await page.getByRole("heading", { name: "Dentro del Hub ahora" }).locator("..").innerText();
    const insideBefore = Number(insideText.match(/(\d+)\s*personas/)![1]);

    const queue = page.getByRole("list").filter({ has: page.getByRole("button", { name: /Acercar NFC/ }) });

    // 1. Socio con reserva: verde.
    await queue.getByRole("button", { name: /Acercar NFC/ }).first().click();
    await expect(page.getByText("Acceso validado")).toBeVisible();
    await expect(page.getByText("Habilitado · pasa")).toBeVisible();
    const latency = await page.getByText(/\d+(,\d)? s · NFC/).innerText();
    expect(parseFloat(latency.replace(",", "."))).toBeLessThan(7);
    await expect(page.getByRole("heading", { name: "Dentro del Hub ahora" }).locator("..")).toContainText(`${insideBefore + 1}`);

    // 2. Alguien sin reserva en este bloque: rojo, y recepción permite la excepción.
    const rows = queue.getByRole("listitem");
    const n = await rows.count();
    let sawDenied = false;
    for (let i = 0; i < n && !sawDenied; i++) {
      await queue.getByRole("button", { name: /Leer QR/ }).nth(Math.min(i, (await queue.getByRole("button", { name: /Leer QR/ }).count()) - 1)).click();
      await expect(page.getByText(/Habilitado · pasa|Denegado · no pasa/)).toBeVisible();
      if (await page.getByText("Sin reserva para este bloque").isVisible()) {
        sawDenied = true;
        await expect(page.getByText("Denegado · no pasa")).toBeVisible();
        await page.getByRole("button", { name: "Permitir como excepción" }).click();
        await expect(page.getByText("Ingreso por excepción", { exact: true })).toBeVisible();
      }
    }
    expect(sawDenied, "la fila de la puerta incluye a alguien sin reserva").toBe(true);
    await expect(page.getByRole("heading", { name: "Registro de accesos" }).locator("../..")).toContainText("Excepción");

    // 3. Sin conexión: la lectura queda en cola y se sincroniza al volver.
    await page.getByRole("button", { name: "En línea" }).click();
    await queue.getByRole("button", { name: /Acercar NFC/ }).first().click();
    await expect(page.getByText(/Habilitado · pasa|Denegado · no pasa/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Sin conexión · 1 en cola/ })).toBeVisible();
    await expect(page.getByText("En cola para sincronizar")).toBeVisible();
    await page.getByRole("button", { name: /Sin conexión/ }).click();
    await expect(page.getByRole("button", { name: "En línea" })).toBeVisible();

    // 4. Salida.
    await page.getByRole("tab", { name: "salida" }).click();
    await expect(page.getByRole("heading", { name: "Saliendo" })).toBeVisible();
    await queue.getByRole("button", { name: /Acercar NFC/ }).first().click();
    await expect(page.getByText("Acceso validado")).toBeVisible();

    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: "tests/screenshots/4-terminal-tablet.png", fullPage: true });
  });

  test("el celular del guardia entra con su cuenta y abre el turno con PIN", async ({ page }) => {
    const terminal = await createTerminal();
    await createRecepcionista("4821");
    await freshStart(page, "/recepcion");

    // Una sola vez por celular: la cuenta del terminal.
    await expect(page.getByRole("heading", { name: "Registrar este teléfono como terminal" })).toBeVisible();
    await page.getByLabel("Correo del terminal").fill(terminal.email);
    await page.getByLabel("Contraseña del terminal").fill(terminal.password);
    await page.getByRole("button", { name: "Registrar terminal" }).click();

    // En cada turno: el PIN. Uno equivocado no entra.
    await expect(page.getByRole("heading", { name: "Iniciar turno" })).toBeVisible();
    await page.getByLabel("PIN").fill("1111");
    await page.getByRole("button", { name: "Iniciar turno" }).click();
    await expect(page.getByText("PIN incorrecto.")).toBeVisible();
    await page.getByLabel("PIN").fill("4821");
    await page.getByRole("button", { name: "Iniciar turno" }).click();
    await expect(page.getByText("Rocío Recepción (prueba)")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Buscar persona" })).toBeVisible();

    // La sesión del terminal y el turno siguen al recargar.
    await page.reload();
    await expect(page.getByText("Rocío Recepción (prueba)")).toBeVisible();

    // Cerrar el turno vuelve a pedir PIN, pero no la cuenta del terminal.
    await page.getByRole("button", { name: "Cerrar turno" }).click();
    await expect(page.getByRole("heading", { name: "Iniciar turno" })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
  test("recepción real: busca por RUT, deja pasar con reserva y permite excepciones", async ({ page }) => {
    const terminal = await createTerminal();
    await createRecepcionista("4821");
    const conReserva = await createSocio("Camila Prueba Reserva", { conReserva: true });
    const sinReserva = await createSocio("Tomás Prueba Sin Reserva");
    await abrirTurno(page, terminal, "4821");

    // Quien tiene reserva aparece en la lista del bloque.
    await expect(page.getByRole("list", { name: "Personas por llegar" })).toContainText("Camila Prueba Reserva");

    // 1. Con reserva: verde, con su destino. El RUT nunca se muestra completo.
    await page.getByLabel("RUT", { exact: true }).fill(conReserva.rut);
    await page.getByRole("button", { name: "Buscar RUT" }).click();
    await page.getByRole("button", { name: "Registrar entrada", exact: true }).click();
    await expect(page.getByText("Habilitado · pasa")).toBeVisible();
    await expect(page.getByText(/^Va a Mesas/)).toBeVisible();
    const cuerpo = conReserva.rut.slice(0, -1);
    const dv = conReserva.rut.slice(-1);
    await expect(page.locator("body")).toContainText(`***-${dv}`);
    await expect(page.locator("body")).not.toContainText(`${cuerpo.slice(-3)}-${dv}`);
    await expect(page.getByRole("list", { name: "Personas por llegar" })).not.toContainText("Camila Prueba Reserva");
    await page.getByRole("button", { name: "Listo" }).click();

    // 2. Sin reserva: rojo, y el guardia permite la excepción.
    await page.getByLabel("RUT", { exact: true }).fill(sinReserva.rut);
    await page.getByRole("button", { name: "Buscar RUT" }).click();
    await page.getByRole("button", { name: "Registrar entrada", exact: true }).click();
    await expect(page.getByText("Denegado · no pasa")).toBeVisible();
    await expect(page.getByText(/Sin reserva en este bloque/)).toBeVisible();
    await page.getByRole("button", { name: "Permitir como excepción" }).click();
    await expect(page.getByText("Habilitado · ingreso por excepción")).toBeVisible();

    // El registro muestra ambos accesos.
    const registro = page.getByRole("heading", { name: "Registro de accesos" }).locator("..");
    await expect(registro).toContainText("Camila Prueba Reserva");
    await expect(registro).toContainText("Excepción");

    // 3. Un RUT sin persona.
    await page.getByLabel("RUT", { exact: true }).fill("9.876.543-3");
    await page.getByRole("button", { name: "Buscar RUT" }).click();
    await expect(page.getByText("No hay nadie registrado con ese RUT.")).toBeVisible();

    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: "tests/screenshots/4-terminal-real.png", fullPage: true });
  });

  test("recepción registra a una persona sin cuenta, evita duplicados, la encuentra por nombre y vincula su cuenta", async ({ page }) => {
    const terminal = await createTerminal();
    await createRecepcionista("4821");
    await abrirTurno(page, terminal, "4821");
    const n = Date.now().toString().slice(-6);
    const nombre = `Rosa Pérez Prueba ${n}`;
    const pasaporte = `PR${n}`;

    // 1. Alta con pasaporte, sin cuenta ni teléfono. Sin consentimiento no se registra.
    await page.getByRole("button", { name: "Registrar persona nueva" }).click();
    const form = page.getByRole("form", { name: "Registrar persona nueva" });
    await form.getByLabel("Nombre completo").fill(nombre);
    await form.getByLabel(/^Documento:/).click();
    await page.getByRole("menuitem", { name: "Pasaporte" }).click();
    await form.getByLabel("Número del documento").fill(pasaporte);
    await form.getByRole("button", { name: "Registrar persona" }).click();
    await expect(form.getByText("Sin su consentimiento no se puede registrar.")).toBeVisible();
    await form.getByRole("checkbox", { name: /La persona aceptó/ }).check();
    await expectNoHorizontalScroll(page);
    await form.getByRole("button", { name: "Registrar persona" }).click();
    await expect(page.getByText(`${nombre} quedó registrada.`, { exact: false })).toBeVisible();
    await borrarAlTerminar(nombre);
    const encontradas = page.getByRole("list", { name: "Personas encontradas" });
    await expect(encontradas).toContainText(nombre);
    await expect(encontradas).toContainText("Sin cuenta");
    await expect(encontradas).toContainText(`***${pasaporte.slice(-3)}`);

    // 2. El mismo pasaporte otra vez: no se duplica.
    await page.getByRole("button", { name: "Registrar persona nueva" }).click();
    await form.getByLabel("Nombre completo").fill("Rosa P.");
    await form.getByLabel(/^Documento:/).click();
    await page.getByRole("menuitem", { name: "Pasaporte" }).click();
    await form.getByLabel("Número del documento").fill(pasaporte.toLowerCase());
    await form.getByRole("checkbox", { name: /La persona aceptó/ }).check();
    await form.getByRole("button", { name: "Registrar persona" }).click();
    await expect(page.getByText("ya estaba registrada con ese documento", { exact: false })).toBeVisible();
    await expect(encontradas).toContainText(nombre);

    // 3. Por nombre, sin tildes: registra su entrada (sin reserva, el guardia decide).
    await page.getByLabel(/^Buscar por:/).click();
    await page.getByRole("menuitem", { name: "Nombre" }).click();
    await page.getByLabel("Nombre o apellido").fill(`rosa perez ${n}`);
    await page.getByRole("button", { name: "Buscar nombre" }).click();
    await expect(encontradas.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Registrar entrada", exact: true }).click();
    await expect(page.getByText("Denegado · no pasa")).toBeVisible();
    await page.getByRole("button", { name: "Permitir como excepción" }).click();
    await expect(page.getByText("Habilitado · ingreso por excepción")).toBeVisible();
    await page.getByRole("button", { name: "Listo" }).click();

    // 4. Después crea su cuenta en la app: el guardia la vincula con su correo.
    const cuenta = await createUser();
    await page.getByLabel("Nombre o apellido").fill(`rosa perez ${n}`);
    await page.getByRole("button", { name: "Buscar nombre" }).click();
    await page.getByRole("button", { name: `Vincular cuenta de ${nombre}` }).click();
    await page.getByLabel("Correo de la cuenta que creó en la app").fill("nadie-" + cuenta.email);
    await page.getByRole("button", { name: "Vincular", exact: true }).click();
    await expect(page.getByText("No hay ninguna cuenta con ese correo.", { exact: false })).toBeVisible();
    await page.getByLabel("Correo de la cuenta que creó en la app").fill(cuenta.email);
    await page.getByRole("button", { name: "Vincular", exact: true }).click();
    await expect(encontradas).not.toContainText("Sin cuenta");
    expect(await personaOf(cuenta)).toBeTruthy();

    // 5. Alguien sin documento.
    const sinDoc = `Don Luis Prueba ${n}`;
    await page.getByRole("button", { name: "Registrar persona nueva" }).click();
    await form.getByLabel("Nombre completo").fill(sinDoc);
    await form.getByLabel(/^Documento:/).click();
    await page.getByRole("menuitem", { name: "Sin documento" }).click();
    await expect(form.getByText("Sin documento no se pueden detectar duplicados", { exact: false })).toBeVisible();
    await form.getByRole("checkbox", { name: /La persona aceptó/ }).check();
    await form.getByRole("button", { name: "Registrar persona" }).click();
    await expect(page.getByText(`${sinDoc} quedó registrada.`, { exact: false })).toBeVisible();
    await borrarAlTerminar(sinDoc);
    await expect(encontradas).toContainText("Sin documento");
    await page.screenshot({ path: "tests/screenshots/4-terminal-alta-persona.png", fullPage: true });

    // En el teléfono del guardia: la ficha no se monta sobre el documento y no hay scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalScroll(page);
    await encontradas.screenshot({ path: "tests/screenshots/4-ficha-persona-telefono.png" });
    // Con el dedo, el menú se abre al tocarlo (no al apoyar el dedo para deslizar).
    await page.getByLabel(/^Buscar por:/).tap();
    await expect(page.getByRole("menuitem", { name: "Pasaporte" })).toBeVisible();
    // Un segundo toque en el mismo botón lo cierra; con el mouse, igual.
    await page.getByLabel(/^Buscar por:/).tap();
    await expect(page.getByRole("menuitem", { name: "Pasaporte" })).toBeHidden();
    await page.getByLabel(/^Buscar por:/).click();
    await expect(page.getByRole("menuitem", { name: "Pasaporte" })).toBeVisible();
    await page.getByLabel(/^Buscar por:/).click();
    await expect(page.getByRole("menuitem", { name: "Pasaporte" })).toBeHidden();
  });
});
