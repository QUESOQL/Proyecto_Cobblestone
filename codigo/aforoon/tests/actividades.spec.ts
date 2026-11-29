import { expect, test } from "@playwright/test";
import { borrarActividadAlTerminar, cleanup, createAdmin, createVecino, expectNoHorizontalScroll, freshStart, signIn } from "./helpers";

/*
 * Etapa 3: actividades en la base (migración 0015). Administración crea, edita y cancela;
 * el socio se inscribe desde la app y ve el aviso cuando se cancela.
 */

const enSantiago = (desde: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(Date.now() + desde));

test.describe("Actividades · panel y app del socio", () => {
  test.afterEach(cleanup);

  test("administración crea un taller, un socio se inscribe y después lo ve cancelado", async ({ page, browser }) => {
    const titulo = `Taller de ventas prueba ${Date.now().toString().slice(-6)}`;
    borrarActividadAlTerminar(titulo);
    const manana = enSantiago(86_400_000);

    // 1. Administración entra y crea el taller.
    const equipo = await createAdmin();
    await freshStart(page, "/admin/actividades");
    await page.getByLabel("Correo").fill(equipo.email);
    await page.getByLabel("Contraseña").fill(equipo.password);
    await page.getByRole("button", { name: "Entrar al panel" }).click();
    await expect(page.getByRole("heading", { name: "Charlas, talleres y cursos" })).toBeVisible();
    // El menú del panel también está aquí, con Actividades marcada.
    const menu = page.getByRole("navigation", { name: "Administración" });
    await expect(menu.getByRole("link", { name: "Actividades" })).toHaveAttribute("aria-current", "page");
    await expect(menu.getByRole("link", { name: "Ocupación" })).toBeVisible();

    await page.getByRole("button", { name: "Nueva actividad" }).click();
    const form = page.getByRole("form", { name: "Nueva actividad" });
    await form.getByLabel(/^Tipo:/).click();
    await page.getByRole("menuitem", { name: "Taller" }).click();
    await form.getByLabel("Nombre").fill(titulo);
    await form.getByLabel("Descripción").fill("Practica tu discurso de venta con otros emprendedores.");
    await form.getByLabel("Expositor o responsable").fill("Pedro Soto");
    await form.getByLabel(/^Lugar:/).click();
    await page.getByRole("menuitem", { name: "Sala de capacitación piso 2" }).click();
    await form.getByLabel("Fecha").fill(manana);
    await form.getByLabel("Inicio").fill("20:00");
    await form.getByLabel("Término").fill("21:00");
    await form.getByLabel("Cupo").fill("30");
    await form.getByLabel("Gratuita").uncheck();
    await form.getByLabel("Valor").fill("$2.000 materiales");
    await form.getByLabel("Requisitos para participar").fill("Traer notebook");
    await form.getByRole("button", { name: "Crear actividad" }).click();
    await expect(form.getByRole("alert")).toHaveText("El cupo supera la capacidad del lugar.");
    await form.getByLabel("Cupo").fill("2");
    await form.getByRole("button", { name: "Crear actividad" }).click();
    await expect(page.getByText(`Actividad creada: ${titulo}.`, { exact: false })).toBeVisible();
    const fila = page.getByRole("list", { name: "Lista de actividades" }).getByRole("listitem").filter({ hasText: titulo });
    await expect(fila).toContainText("0 / 2 inscritos");
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: "tests/screenshots/8-actividades-admin.png", fullPage: true });

    // 2. Un socio, desde su teléfono, ve el taller con sus datos y se inscribe.
    const socio = await createVecino("Marta Prueba Actividad");
    const contexto = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const tel = await contexto.newPage();
    await signIn(tel, socio);
    await expect(tel.getByRole("heading", { name: "Tu QR de acceso" })).toBeVisible();
    await tel.goto("/inicio");
    const item = tel.getByRole("list", { name: "Actividades" }).getByRole("listitem").filter({ hasText: titulo });
    await expect(item).toContainText("Taller · $2.000 materiales");
    await expect(item).toContainText("20:00–21:00");
    await expect(item).toContainText("Sala de capacitación piso 2 · Pedro Soto");
    await expect(item).toContainText("Requisitos: Traer notebook");
    await expect(item).toContainText("Quedan 2 de 2");
    await item.getByRole("button", { name: `Inscribirme en ${titulo}` }).click();
    await expect(item.getByRole("button", { name: `Inscrita en ${titulo}` })).toBeVisible();
    await expect(item).toContainText("Quedan 1 de 2");
    await expectNoHorizontalScroll(tel);

    // 3. Administración ve quién se inscribió y baja el cupo a 1: queda llena.
    await page.reload();
    await fila.getByRole("button", { name: `Inscritos en ${titulo}` }).click();
    await expect(page.getByRole("list", { name: `Lista de inscritos en ${titulo}` })).toContainText("Marta Prueba Actividad");
    // Editar se abre dentro de la misma actividad y cierra la lista de inscritos.
    await fila.getByRole("button", { name: `Editar ${titulo}` }).click();
    await expect(page.getByRole("list", { name: `Lista de inscritos en ${titulo}` })).toBeHidden();
    const edicion = fila.getByRole("form", { name: "Editar actividad" });
    await expect(edicion).toBeInViewport();
    await expect(edicion.getByLabel("Nombre")).toHaveValue(titulo);
    await expect(edicion.getByLabel("Inicio")).toHaveValue("20:00");
    await edicion.getByLabel("Cupo").fill("1");
    await edicion.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText(`Cambios guardados: ${titulo}.`, { exact: false })).toBeVisible();
    await expect(fila).toContainText("Llena");

    // 4. La cancela con un motivo: el socio lo ve en la app.
    await fila.getByRole("button", { name: `Editar ${titulo}` }).click();
    await expect(fila.getByRole("form", { name: "Editar actividad" })).toBeVisible();
    // Abrir "Cancelar actividad" cierra la edición.
    await fila.getByRole("button", { name: `Cancelar ${titulo}` }).click();
    await expect(fila.getByRole("form", { name: "Editar actividad" })).toBeHidden();
    await page.getByLabel("Motivo (lo ven los inscritos)").fill("El relator se enfermó");
    await page.getByRole("button", { name: "Sí, cancelar actividad" }).click();
    await expect(fila).toContainText("Cancelada");
    await expect(fila).toContainText("Motivo: El relator se enfermó");

    await tel.reload();
    await expect(item).toContainText("Cancelada");
    await expect(item).toContainText("El relator se enfermó");
    await tel.screenshot({ path: "tests/screenshots/8-actividades-socio.png", fullPage: true });
    await contexto.close();
  });
});
