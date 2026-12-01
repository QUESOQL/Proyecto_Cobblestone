import { expect, test } from "@playwright/test";

/*
 * Tres apps instalables en el mismo teléfono, cada una con su sesión: aforoon.com (socio),
 * recepcion.aforoon.com (terminal) y panel.aforoon.com (administración). Cada subdominio es
 * otro origen para el navegador, así que no comparte cookies ni almacenamiento.
 * Chrome resuelve *.localhost al equipo: aforoon.localhost:3100 hace de aforoon.com y
 * panel.aforoon.localhost:3100 de panel.aforoon.com, en el mismo servidor de pruebas. (No se usa
 * localhost a secas como dominio principal: Next deja relativa una redirección a su propia
 * dirección local, y en producción eso no ocurre.)
 */

const PUERTO = 3100;
const servidor = `http://localhost:${PUERTO}`;
const principal = `http://aforoon.localhost:${PUERTO}`;
const recepcion = `http://recepcion.aforoon.localhost:${PUERTO}`;
const panel = `http://panel.aforoon.localhost:${PUERTO}`;

test("recepcion.<dominio> abre el terminal con su manifiesto", async ({ page }) => {
  await page.goto(`${recepcion}/?demo=1`);
  await expect(page).toHaveURL(`${recepcion}/recepcion?demo=1`);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/recepcion.webmanifest");
});

test("panel.<dominio> abre la administración con su propio manifiesto", async ({ page }) => {
  await page.goto(`${panel}/?demo=1`);
  await expect(page).toHaveURL(`${panel}/admin?demo=1`);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/panel.webmanifest");
  const m = await (await page.request.get(`${servidor}/panel.webmanifest`)).json();
  expect(m.start_url).toBe("/admin");
  expect(m.display).toBe("standalone");
});

test("cada subdominio solo muestra su app: lo demás va a donde corresponde", async ({ page }) => {
  await page.goto(`${panel}/inicio`);
  await expect(page).toHaveURL(`${principal}/inicio`);

  await page.goto(`${recepcion}/admin/tendencias?demo=1`);
  await expect(page).toHaveURL(`${panel}/admin/tendencias?demo=1`);

  await page.goto(`${panel}/recepcion?demo=1`);
  await expect(page).toHaveURL(`${recepcion}/recepcion?demo=1`);
});

test("el dominio principal sigue abriendo todas las pantallas", async ({ page }) => {
  await page.goto(`${principal}/admin?demo=1`);
  await expect(page).toHaveURL(`${principal}/admin?demo=1`);
  await page.goto(`${principal}/recepcion?demo=1`);
  await expect(page).toHaveURL(`${principal}/recepcion?demo=1`);
});

test("las apps no comparten lo que guarda el navegador", async ({ page }) => {
  await page.goto(`${principal}/inicio`);
  await page.evaluate(() => localStorage.setItem("prueba-subdominio", "socio"));
  await page.goto(`${panel}/admin?demo=1`);
  expect(await page.evaluate(() => localStorage.getItem("prueba-subdominio"))).toBeNull();
  await page.goto(`${principal}/inicio`);
  await page.evaluate(() => localStorage.removeItem("prueba-subdominio"));
});
