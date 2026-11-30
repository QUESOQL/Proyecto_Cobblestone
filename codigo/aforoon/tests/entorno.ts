import { existsSync, readFileSync } from "node:fs";

/*
 * Las pruebas corren contra un proyecto de Supabase aparte (el de .env.test.local), con el
 * reloj de la demo fijo en las 10:24. Nunca contra el de aforoon.com (.env.local): si ambos
 * apuntan al mismo proyecto, las pruebas se niegan a correr.
 */

type Entorno = Record<string, string>;

function leer(archivo: string): Entorno {
  return Object.fromEntries(
    readFileSync(archivo, "utf8")
      .split(/\r?\n/)
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );
}

export function entornoPruebas(): Entorno {
  if (!existsSync(".env.test.local")) {
    throw new Error("Falta .env.test.local con el proyecto de Supabase de pruebas (ver docs/backend.md, «Base de pruebas»).");
  }
  const pruebas = leer(".env.test.local");
  for (const clave of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    if (!pruebas[clave]) throw new Error(`Falta ${clave} en .env.test.local.`);
  }
  if (existsSync(".env.local") && leer(".env.local").NEXT_PUBLIC_SUPABASE_URL === pruebas.NEXT_PUBLIC_SUPABASE_URL) {
    throw new Error(".env.test.local apunta al mismo Supabase que aforoon.com: las pruebas necesitan su propio proyecto.");
  }
  return pruebas;
}
