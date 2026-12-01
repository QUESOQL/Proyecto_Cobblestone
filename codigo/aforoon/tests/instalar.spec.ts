import { devices, expect, test } from "@playwright/test";
import { expectNoHorizontalScroll } from "./helpers";

/*
 * App instalable (PWA): los manifiestos, el botón de Android (beforeinstallprompt) y los pasos
 * de iPhone (Safari no tiene ese evento: se instala desde Compartir).
 */

test("el manifiesto abre la app a pantalla completa en /inicio", async ({ request }) => {
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m.display).toBe("standalone");
  expect(m.start_url).toBe("/inicio");
  expect(m.icons.length).toBeGreaterThanOrEqual(3);
});

test("recepción tiene su propio manifiesto y abre en el terminal", async ({ page, request }) => {
  const m = await (await request.get("/recepcion.webmanifest")).json();
  expect(m.display).toBe("standalone");
  expect(m.start_url).toBe("/recepcion");
  expect(m.id).not.toBe("/");

  await page.goto("/recepcion?demo=1");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/recepcion.webmanifest");
});

test("en Android el botón abre el diálogo de instalación del navegador", async ({ page }) => {
  await page.goto("/inicio");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Instalar" })).toHaveCount(0);

  // Chrome dispara beforeinstallprompt cuando la app se puede instalar: se simula.
  await page.evaluate(() => {
    const e = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
    (window as unknown as Record<string, number>).__pedidos = 0;
    e.prompt = async () => {
      (window as unknown as Record<string, number>).__pedidos++;
    };
    e.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(e);
  });

  const boton = page.getByRole("button", { name: "Instalar" });
  await expect(boton).toBeVisible();
  await boton.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Record<string, number>).__pedidos)).toBe(1);
  // Aceptada la instalación, el aviso desaparece.
  await expect(boton).toHaveCount(0);
});

test.describe("en iPhone", () => {
  // Solo el userAgent y la pantalla del iPhone: el navegador sigue siendo el Chrome del proyecto.
  const { userAgent, viewport } = devices["iPhone 13"];
  test.use({ userAgent, viewport });

  test("muestra los pasos para agregar la app a la pantalla de inicio", async ({ page }) => {
    await page.goto("/inicio");
    await page.getByRole("button", { name: "Instalar" }).click();
    const hoja = page.getByRole("dialog", { name: "Instalar en iPhone" });
    await expect(hoja).toBeVisible();
    await expect(hoja).toContainText("Compartir");
    await expect(hoja).toContainText("Agregar a inicio");
    await expectNoHorizontalScroll(page);
  });

  test("la portada también ofrece instalar la app", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Instalar la app" }).click();
    await expect(page.getByRole("dialog", { name: "Instalar en iPhone" })).toBeVisible();
  });
});
