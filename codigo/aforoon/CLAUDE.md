# AforoON — guía para Claude

Credencial digital, reservas y control de aforo del **Hub Providencia** (Los Jesuitas 881, espacio
municipal y gratuito). Prototipo del Equipo Cobblestone, Capstone 2026, Universidad Mayor.
Publicado en https://aforoon.com (también responde aforo-on.vercel.app). Se habla en **español**: mensajes de commit,
comentarios y respuestas al usuario. Los **textos que ve el usuario** (app y landing) van en
**español neutro, sin chilenismos**: "de inmediato" y no "al tiro", "teléfono" y no "celular",
"retraso" y no "atraso". Se mantienen los términos propios del Hub o legales: RUT, comuna, cupo, vecinos.

## Stack

- Next.js 15 (App Router) + React 19 + TypeScript + Tailwind 4. Estado del cliente: Zustand
  (`src/lib/store.ts`, `useAforo`, `useHydrated`).
- Supabase: Postgres + Auth (correo y Google) + RLS. Toda escritura pasa por funciones SQL
  `security definer` que fallan con un código (`falla('sin_permiso')`); la app traduce ese código.
- Pruebas e2e con Playwright contra un Supabase de pruebas aparte (`.env.test.local`, reloj fijo en 10:24; `npm run test:e2e`, puerto 3100).
- Firmware del lector: `firmware/lector-esp32` (PlatformIO, ESP32 + PN532 + anillo WS2812, BLE).

## Mapa

| Ruta | Qué es |
|---|---|
| `/` | Landing (`src/app/page.tsx`, `src/components/landing/*`, `src/app/landing.css`) |
| `/registro`, `/credencial` | Cuenta, datos únicos y credencial con QR firmado AF2 |
| `/inicio`, `/reservar`, `/maquinas`, `/capacitaciones` | App del socio |
| `/recepcion` | Terminal del guardia: QR por cámara, RUT, lector BLE (`?demo=1` = simulación) |
| `/admin` | Panel de administración, solo rol admin: Hoy, `/admin/tendencias`, `/admin/reporte`, `/admin/capacitaciones`, `/admin/actividades` (`?demo=1` = datos de ejemplo) |
| `/hub/[slug]`, `/privacidad`, `/terminos`, `/avance` | Páginas informativas |

- **Tres apps instalables (PWA), cada una con su sesión:** `aforoon.com` (socio, abre en `/inicio`),
  `recepcion.aforoon.com` (`/recepcion`) y `panel.aforoon.com` (`/admin`). Cada subdominio es otro
  origen, así que no comparten cookies de Supabase. `src/middleware.ts` lleva la raíz de cada
  subdominio a su pantalla y manda las rutas de otra app a su dominio; `aforoon.com` abre todo.
  Manifiestos en `public/*.webmanifest` (enlazados desde `src/app/layout.tsx` y los layouts de
  `admin/` y `recepcion/`); botón de instalar en `src/components/instalar-app.tsx` y `src/lib/instalar.ts`.
  El DNS lo maneja Vercel. En pruebas se usa `panel.aforoon.localhost` (`tests/subdominios.spec.ts`):
  con `localhost` a secas Next deja relativa la redirección y se forma un bucle.
- `public/sw.js`: lo registra toda la app; guarda la última copia de `/recepcion` y de las páginas del
  socio (son de cliente, sin datos personales en el HTML) para abrir con mala señal.
- `src/lib/data.ts`: catálogo del Hub, bloques de 2 h y el **reloj del Hub** (`NOW_MIN`, `TODAY`): la app lo toma de `reloj()` del servidor. Con `ajustes.hora_demo` el servidor da las 10:24 (demo); sin él, la hora real. `?demo=1` se queda en las 10:24.
- `src/lib/af2.ts`, `src/lib/credencial-qr.ts`: QR firmado (ECDSA P-256 en el navegador del socio).
- `src/lib/metricas/*`: cifras del panel (mismas funciones para la base y la demo); `src/lib/demo-historia.ts`: 12 semanas de historia de la demo.
- `src/lib/sin-internet.ts`, `src/components/recepcion/use-sin-internet.ts`: fase 6, validar con la copia del día y subir la cola.
- `src/lib/lector/*`: protocolo BLE del lector (mismos valores que `firmware/.../config.h`).
- `supabase/migrations/0001…0019`: esquema y reglas. Detalle en `docs/backend.md`.
- `scripts/equipo.mjs`: cuentas del equipo, terminales, PIN y lectores. `scripts/seed-demo.mjs`: datos de ejemplo.
- `docs/informe-hardware.md` y el informe v4 (PDF del usuario): diseño de QR, lector y fases.

## Estado (noviembre de 2026)

Fases del plan de hardware: 1 publicar ✅ · 2 recepción por RUT y panel ✅ · 3 QR firmado + cámara ✅
(probado en teléfonos reales) · 4 lector ESP32 por BLE ✅ (probado con el lector armado: PN532 a 4 cables,
tarjetas por UID con la 0012) · 5 cerrada con las tarjetas por UID (el llavero y la tarjeta del PN532; NTAG 424 DNA queda como trabajo futuro, el UID se puede copiar) · 6 sin internet ✅ (copia del día, cola y `public/sw.js`) · 7 tag de puerta · 8 piloto: pendientes. Plan de mejoras (etapas 1–5) completo. Panel reordenado en Hoy, Tendencias y Reporte (0019); su menú es un cajón lateral ("Abrir menú").
Google OAuth en producción (fuera del modo Prueba). App instalable y subdominios publicados (1 de diciembre).

Pendientes conocidos: borrar `hora_demo` en producción después de la presentación del jueves 3 de diciembre (la app ya sigue el reloj del servidor), completar los "Por confirmar" legales,
descarga de datos (Ley 21.719), pantallas Socios / Espacios / Charlas del panel.

## Reglas de trabajo

- **No commitear ni subir sin que el usuario lo pida.** "Súbelo" = commit en `master`, `git push
  personal master:main` (Vercel publica desde ahí) y merge subtree en `codigo/aforoon` del repo del
  equipo (`origin`, QUESOQL/Proyecto_Cobblestone) desde un worktree temporal, **sin forzar**.
  Verificar que la carpeta quede idéntica y que no cambie nada fuera de ella.
- **Secretos:** nunca mostrar ni pedir por chat claves, PIN ni contraseñas. `.env*` no se sube nunca;
  la clave de servicio de Supabase no va a Vercel. Las claves de terminales y lectores quedan en
  `.env.terminal.local` y `.env.lector.local`.
- **Migraciones:** el usuario las aplica pegándolas en el SQL Editor de Supabase, en los dos proyectos (producción y pruebas). Antes, probarlas
  localmente (PGlite); después, verificar por REST sin imprimir valores. No modificar migraciones ya
  aplicadas: siempre una nueva.
- **Commits:** dejar fuera `tests/screenshots/` regeneradas por las pruebas y las imágenes del usuario
  que no son parte del trabajo. Las fotos originales van a `assets/fotos-originales/` (ignorada).
- **Pruebas:** crean cuentas `@aforoon.test` y las borran solas. Si fallan por fechas (los datos de
  ejemplo son relativos al día en que se cargan), correr `node scripts/seed-demo.mjs --pruebas`. Usar un solo
  servidor de desarrollo a la vez; `next.config.ts` ya excluye `tests/` del vigilante de archivos.
- **Diseño:** estilo sobrio de Uber (ver el comentario al inicio de `src/app/globals.css`): negro, blanco y grises; color solo
  para estados (verde habilitado, rojo denegado o lleno). Revisar en teléfono (390 px) y escritorio,
  sin scroll horizontal.
