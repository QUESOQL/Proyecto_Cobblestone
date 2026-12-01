import { expect, test } from "@playwright/test";
import {
  abrirTurno,
  borrarActividadAlTerminar,
  cleanup,
  crearActividadHoy,
  inscribirEnActividad,
  createAdmin,
  createRecepcionista,
  createSocio,
  createTerminal,
  createVecino,
  expectNoHorizontalScroll,
  freshStart,
  signIn,
} from "./helpers";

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
    // El menú del panel también está aquí (en el cajón lateral), con Actividades marcada.
    await page.getByRole("button", { name: "Abrir menú" }).click();
    const menu = page.getByRole("navigation", { name: "Administración" });
    await expect(menu.getByRole("link", { name: "Actividades" })).toHaveAttribute("aria-current", "page");
    await expect(menu.getByRole("link", { name: "Hoy" })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar menú" }).click();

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
    await expect(page.getByRole("list", { name: `Lista de ${titulo}` })).toContainText("Marta Prueba Actividad");
    // Editar se abre dentro de la misma actividad y cierra la lista de inscritos.
    await fila.getByRole("button", { name: `Editar ${titulo}` }).click();
    await expect(page.getByRole("list", { name: `Lista de ${titulo}` })).toBeHidden();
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

  test("lista de espera con promoción automática, inscripción en recepción y asistencia", async ({ page, browser }) => {
    // Taller de hoy a las 11:00 con un solo cupo: con el reloj de la demo (10:24) todavía se
    // puede inscribir y la lista de asistencia ya está abierta (desde una hora antes).
    const titulo = `Taller con espera ${Date.now().toString().slice(-6)}`;
    await crearActividadHoy(titulo, { inicio: "11:00", fin: "12:30", capacidad: 1 });
    const fila = (p: typeof page) => p.getByRole("list", { name: "Actividades" }).getByRole("listitem").filter({ hasText: titulo });

    // 1. Ana toma el único cupo desde su teléfono.
    const ana = await createVecino("Ana Prueba Espera");
    const ctxAna = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const telAna = await ctxAna.newPage();
    await signIn(telAna, ana);
    await expect(telAna.getByRole("heading", { name: "Tu QR de acceso" })).toBeVisible();
    await telAna.goto("/inicio");
    await fila(telAna).getByRole("button", { name: `Inscribirme en ${titulo}` }).click();
    await expect(fila(telAna).getByRole("button", { name: `Inscrita en ${titulo}` })).toBeVisible();

    // 2. Beto llega tarde: entra a la lista de espera y ve su puesto.
    const beto = await createVecino("Beto Prueba Espera");
    const ctxBeto = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const telBeto = await ctxBeto.newPage();
    await signIn(telBeto, beto);
    await expect(telBeto.getByRole("heading", { name: "Tu QR de acceso" })).toBeVisible();
    await telBeto.goto("/inicio");
    await expect(fila(telBeto)).toContainText("Sin cupos");
    await fila(telBeto).getByRole("button", { name: `Unirme a la lista de espera de ${titulo}` }).click();
    await expect(telBeto.getByText("quedaste en la lista de espera", { exact: false })).toBeVisible();
    await expect(fila(telBeto)).toContainText("Estás en el puesto 1 de la lista de espera");
    await expectNoHorizontalScroll(telBeto);
    await telBeto.screenshot({ path: "tests/screenshots/9-lista-espera-telefono.png", fullPage: true });

    // 3. En recepción, Carla (sin cuenta en la app) se anota: queda segunda en la fila.
    const carla = await createSocio("Carla Prueba Presencial");
    const terminal = await createTerminal();
    await createRecepcionista("4821");
    await abrirTurno(page, terminal, "4821");
    await page.getByRole("textbox", { name: "RUT" }).fill(carla.rut);
    await page.getByRole("button", { name: "Buscar RUT" }).click();
    await page.getByRole("button", { name: "Actividades de Carla Prueba Presencial" }).click();
    const suyas = page.getByRole("region", { name: "Actividades de Carla Prueba Presencial" });
    await suyas.getByRole("button", { name: `Inscribir a Carla Prueba Presencial en ${titulo}` }).click();
    await expect(suyas.getByText(`Carla Prueba Presencial quedó en la lista de espera de «${titulo}».`)).toBeVisible();
    await expect(suyas.getByRole("listitem").filter({ hasText: titulo })).toContainText("En espera · 2°");

    // 4. Ana cancela: el cupo pasa solo a Beto, el primero de la fila.
    await fila(telAna).getByRole("button", { name: `Inscrita en ${titulo}` }).click();
    await expect(telAna.getByText("Tu cupo pasa a la siguiente persona", { exact: false })).toBeVisible();
    await telBeto.reload();
    await expect(fila(telBeto).getByRole("button", { name: `Inscrita en ${titulo}` })).toBeVisible();

    // 5. Recepción pasa la lista: Beto asistió y Carla entra como excepción.
    await page.reload();
    const hoy = page.getByRole("list", { name: "Actividades de hoy" }).getByRole("listitem").filter({ hasText: titulo });
    await expect(hoy).toContainText("1 / 1 inscritos · 1 en espera");
    await hoy.getByRole("button", { name: `Lista de ${titulo}` }).click();
    const lista = page.getByRole("list", { name: `Lista de ${titulo}` });
    const filaBeto = lista.getByRole("listitem").filter({ hasText: "Beto Prueba Espera" });
    await expect(filaBeto).toContainText("Subió de la lista");
    // Buscar en la lista por nombre (sin tildes ni mayúsculas) deja solo a esa persona.
    await page.getByRole("searchbox", { name: "Buscar por nombre o RUT" }).fill("beto prueba");
    await expect(lista.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Borrar la búsqueda" }).click();
    await expect(lista.getByRole("listitem")).not.toHaveCount(1);
    await filaBeto.getByRole("button", { name: "Asistió", exact: true }).click();
    await expect(filaBeto.getByRole("button", { name: "Asistió", exact: true })).toHaveAttribute("aria-pressed", "true");
    await lista.getByRole("button", { name: "Dejar entrar a Carla Prueba Presencial como excepción" }).click();
    await expect(lista.getByRole("listitem").filter({ hasText: "Carla Prueba Presencial" })).toContainText("Excepcional");
    await expect(lista.getByRole("listitem").filter({ hasText: "Ana Prueba Espera" })).toContainText("Canceló");
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: "tests/screenshots/9-asistencia-recepcion.png", fullPage: true });

    // 6. Administración ve el resultado.
    const equipo = await createAdmin();
    const ctxAdmin = await browser.newContext();
    const panel = await ctxAdmin.newPage();
    await freshStart(panel, "/admin/actividades");
    await panel.getByLabel("Correo").fill(equipo.email);
    await panel.getByLabel("Contraseña").fill(equipo.password);
    await panel.getByRole("button", { name: "Entrar al panel" }).click();
    const tarjeta = panel.getByRole("list", { name: "Lista de actividades" }).getByRole("listitem").filter({ hasText: titulo }).first();
    await expect(panel.getByRole("heading", { name: "Charlas, talleres y cursos" })).toBeVisible();
    await expect(tarjeta).toContainText("1 asistió · 1 canceló · 1 excepcional", { timeout: 15_000 });
    await Promise.all([ctxAna.close(), ctxBeto.close(), ctxAdmin.close()]);
  });

  test("en la puerta: la inscripción deja entrar y marca la asistencia; la lista de espera pide excepción", async ({ page }) => {
    // Taller a las 10:30: con el reloj de la demo (10:24) ya abre la puerta (10 minutos antes).
    const titulo = `Taller en la puerta ${Date.now().toString().slice(-6)}`;
    const id = await crearActividadHoy(titulo, { inicio: "10:30", fin: "11:30", capacidad: 1 });
    const ana = await createSocio("Ana Prueba Puerta");
    const beto = await createSocio("Beto Prueba Puerta");
    await inscribirEnActividad(id, ana.id, "inscrita");
    await inscribirEnActividad(id, beto.id, "espera");

    const terminal = await createTerminal();
    await createRecepcionista("4821");
    await abrirTurno(page, terminal, "4821");
    const buscar = async (rut: string) => {
      await page.getByRole("textbox", { name: "RUT" }).fill(rut);
      await page.getByRole("button", { name: "Buscar RUT" }).click();
    };

    // 1. Ana no tiene reserva de espacio, pero sí cupo en el taller: pasa y queda con asistencia.
    await buscar(ana.rut);
    await page.getByRole("list", { name: "Personas encontradas" }).getByRole("button", { name: "Registrar entrada" }).click();
    await expect(page.getByText("Habilitado · pasa")).toBeVisible();
    await expect(page.getByText(`Va a ${titulo} · Sala de capacitación piso 2, 10:30–11:30. Asistencia marcada.`)).toBeVisible();
    await page.getByRole("button", { name: "Listo" }).click();

    // 2. Beto está en la lista de espera: no pasa solo; el guardia lo deja entrar como excepción.
    await buscar(beto.rut);
    await page.getByRole("list", { name: "Personas encontradas" }).getByRole("button", { name: "Registrar entrada" }).click();
    await expect(page.getByText("Denegado · no pasa")).toBeVisible();
    await expect(page.getByText(`Está en la lista de espera de «${titulo}» (10:30–11:30), puesto 1.`, { exact: false })).toBeVisible();
    await page.getByRole("button", { name: `Dejar entrar a «${titulo}» (excepción)` }).click();
    await expect(page.getByText("Habilitado · ingreso por excepción")).toBeVisible();

    // 3. La lista del taller ya los tiene marcados.
    const hoy = page.getByRole("list", { name: "Actividades de hoy" }).getByRole("listitem").filter({ hasText: titulo });
    await hoy.getByRole("button", { name: `Lista de ${titulo}` }).click();
    const lista = page.getByRole("list", { name: `Lista de ${titulo}` });
    const filaAna = lista.getByRole("listitem").filter({ hasText: "Ana Prueba Puerta" });
    await expect(filaAna).toContainText("Llegó con documento");
    await expect(filaAna.getByRole("button", { name: "Asistió", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(lista.getByRole("listitem").filter({ hasText: "Beto Prueba Puerta" })).toContainText("Excepcional");
    await expectNoHorizontalScroll(page);
    await page.screenshot({ path: "tests/screenshots/10-asistencia-en-puerta.png", fullPage: true });
  });
});
