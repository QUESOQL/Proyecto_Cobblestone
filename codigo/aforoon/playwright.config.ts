import { defineConfig, devices } from "@playwright/test";
import { entornoPruebas } from "./tests/entorno";

// Servidor propio para las pruebas, apuntando al Supabase de pruebas (no al de aforoon.com).
const PUERTO = 3100;
const pruebas = entornoPruebas();

/**
 * Pruebas end-to-end de las cinco pantallas.
 * Usa el Chrome instalado en el equipo (channel: "chrome"), sin descargar navegadores.
 *   npm run test:e2e
 */
export default defineConfig({
  testDir: "./tests",
  // Las pruebas usan el Supabase de .env.test.local: antes y después se borran las cuentas de prueba.
  globalSetup: "./tests/limpieza.ts",
  globalTeardown: "./tests/limpieza.ts",
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "tests/report" }]],
  use: {
    baseURL: `http://localhost:${PUERTO}`,
    channel: "chrome",
    locale: "es-CL",
    timezoneId: "America/Santiago",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "telefono", use: { ...devices["Pixel 7"], channel: "chrome" }, testMatch: /(registro|reservar|inicio|maquinas|qr|instalar)\.spec\.ts/ },
    { name: "tablet", use: { viewport: { width: 1024, height: 768 }, hasTouch: true }, testMatch: /(recepcion|lector|sin-internet)\.spec\.ts/ },
    { name: "escritorio", use: { viewport: { width: 1440, height: 900 } }, testMatch: /(admin|portada|capturas|hub|actividades|metricas|subdominios)\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next dev -p ${PUERTO}`,
    url: `http://localhost:${PUERTO}`,
    // Las variables del proceso mandan sobre .env.local: la app de pruebas usa el Supabase de pruebas.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: pruebas.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: pruebas.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    },
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
