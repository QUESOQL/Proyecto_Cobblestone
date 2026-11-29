import { expect, test } from "@playwright/test";
import { cleanup, createUser, enroll, expectNoHorizontalScroll, freshStart, signIn, testRut } from "./helpers";

test.describe("Pantalla 1 · Enrolamiento único y credencial", () => {
  test.afterEach(cleanup);

  test("entra con su cuenta, valida el RUT y no deja continuar sin consentimiento", async ({ page }) => {
    await freshStart(page, "/registro");
    await expect(page.getByRole("heading", { name: "Entra al Hub sin llenar el formulario" })).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Contraseña equivocada: el mensaje es claro y no entra.
    const user = await createUser();
    await page.getByRole("tab", { name: "Ya tengo cuenta" }).click();
    await page.getByLabel("Correo").fill(user.email);
    await page.getByLabel("Contraseña").fill("no-es-esta");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText("Correo o contraseña incorrectos.")).toBeVisible();

    await signIn(page, user);
    await expect(page.getByRole("heading", { name: "Tus datos, una sola vez" })).toBeVisible();

    // Dígito verificador incorrecto.
    const wrong = testRut().slice(0, -1) + (testRut().endsWith("1") ? "2" : "1");
    await page.getByLabel("RUT", { exact: true }).fill(wrong);
    await expect(page.getByText("El dígito verificador no coincide.")).toBeVisible();

    await page.getByLabel("RUT", { exact: true }).fill(testRut());
    await expect(page.getByText("RUT válido")).toBeVisible();
    await expect(page.getByLabel("RUT", { exact: true })).toHaveValue("17.482.395-" + testRut().slice(-1));

    // Sin consentimiento ni perfil, no se crea la credencial.
    await page.getByRole("button", { name: "Crear mi credencial" }).click();
    await expect(page.getByText("Necesitamos tu consentimiento para crear la credencial.")).toBeVisible();
    await expect(page.getByText("Elige un perfil.")).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test("una persona extranjera se registra con pasaporte y teléfono de su país, y edita sus datos", async ({ page }) => {
    const user = await createUser();
    await signIn(page, user);
    await expect(page.getByRole("heading", { name: "Tus datos, una sola vez" })).toBeVisible();
    await page.getByLabel("Nombre completo").fill("Lucía Quispe Mamani");

    // Pasaporte peruano: país con buscador, número sin dígito verificador.
    await page.getByLabel("Tipo de documento").click();
    await expect(page.getByRole("menuitem", { name: "Pasaporte" })).toBeVisible();
    await page.screenshot({ path: "tests/screenshots/1-registro-menu-documento.png" });
    await page.getByRole("menuitem", { name: "Pasaporte" }).click();
    await expect(page.getByLabel("Tipo de documento")).toContainText("Pasaporte");
    await page.getByRole("button", { name: /País del documento/ }).click();
    await page.getByRole("combobox", { name: "Buscar país", exact: true }).fill("peru");
    await page.getByRole("option", { name: /Perú/ }).click();
    await expect(page.getByRole("button", { name: "País del documento: Perú" })).toBeVisible();
    const pasaporte = `PE${Date.now().toString().slice(-7)}`;
    await page.getByLabel("Número de pasaporte").fill(pasaporte.toLowerCase());

    // Teléfono: se busca el país por su código y el número se valida para ese país.
    await page.getByRole("button", { name: /País del teléfono/ }).click();
    await page.getByRole("combobox", { name: "Buscar país del teléfono" }).fill("+51");
    await page.screenshot({ path: "tests/screenshots/1-registro-pais-telefono.png" });
    await page.getByRole("option", { name: /Perú/ }).click();
    await page.getByLabel("Teléfono", { exact: true }).fill("123");
    await page.getByRole("button", { name: "Emprendimiento" }).click();
    await page.getByLabel("Ocupación").fill("Artesana textil");
    await page.getByRole("button", { name: "Emprendimiento" }).screenshot({ path: "tests/screenshots/1-registro-perfil-elegido.png" });
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Crear mi credencial" }).click();
    await expect(page.getByText("Revisa el número para el país elegido.")).toBeVisible();
    await page.getByLabel("Teléfono", { exact: true }).fill("987654321");
    await expect(page.getByLabel("Teléfono", { exact: true })).toHaveValue("987 654 321");
    await page.getByLabel("Teléfono", { exact: true }).blur();
    await page.locator('label[for="phone"]').locator("..").screenshot({ path: "tests/screenshots/1-registro-telefono.png" });
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Crear mi credencial" }).click();

    // La credencial muestra el documento enmascarado y el teléfono internacional.
    await expect(page.getByRole("heading", { name: "Tu QR de acceso" })).toBeVisible();
    await expect(page.getByText(`Pasaporte · Perú · ***${pasaporte.slice(-3)}`)).toBeVisible();
    await expect(page.getByText("+51 987 654 321")).toBeVisible();

    // Editar: el documento queda igual si el número se deja vacío.
    await page.getByRole("button", { name: "Editar mis datos" }).click();
    await expect(page.getByRole("heading", { name: "Editar mis datos" })).toBeVisible();
    await expect(page.getByText(`Déjalo vacío para mantener ***${pasaporte.slice(-3)}.`)).toBeVisible();
    await page.getByLabel("Ocupación").fill("Diseñadora textil");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Emprendimiento · Diseñadora textil")).toBeVisible();
    await expect(page.getByText(`Pasaporte · Perú · ***${pasaporte.slice(-3)}`)).toBeVisible();
  });

  test("crea la credencial con su QR firmado, y la sesión se mantiene", async ({ page }) => {
    await enroll(page);
    await expect(page.getByRole("heading", { name: "Valentina Muñoz Rojas" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Código QR de tu credencial" })).toBeVisible();
    // La tarjeta NFC todavía no existe: la credencial no la promete como activa.
    await expect(page.getByRole("heading", { name: "Tarjeta y tag de la puerta" })).toBeVisible();
    await expect(page.getByText("Pronto", { exact: true })).toBeVisible();
    await expect(page.getByText(/Cambia en \d+ s/)).toBeVisible();
    // El RUT se muestra enmascarado: el completo nunca sale de la base.
    await expect(page.getByText(/\d{2}\.\d{3}\.\*\*\*-[\dK]/)).toBeVisible();

    // La sesión persiste al recargar.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Tu QR de acceso" })).toBeVisible();
    await page.screenshot({ path: "tests/screenshots/1-credencial-telefono.png", fullPage: true });

    // Cerrar sesión vuelve a la pantalla de entrada.
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByRole("heading", { name: "Entra al Hub sin llenar el formulario" })).toBeVisible();
  });
});
