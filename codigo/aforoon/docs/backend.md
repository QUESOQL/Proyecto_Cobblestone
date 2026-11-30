# Backend de AforoON

La app usa una base de datos real en **Supabase** (PostgreSQL + inicio de sesión + permisos
por fila). Las reglas viven en funciones SQL; la app solo las llama.

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Base de datos | PostgreSQL en Supabase (región São Paulo) | El bloqueo de cupos del Master Plan (`SELECT … FOR UPDATE`) funciona tal cual; si la municipalidad pide su propio servidor, se migra sin reescribir. |
| Reglas críticas | Funciones SQL (`reservar`, `reservar_maquina`, `inscribir_capacitacion`, …) | Ocurren completas o no ocurren: dos personas nunca toman el último cupo. La app no puede saltárselas. |
| Choque de máquinas | Restricción de exclusión (`btree_gist`) sobre el rango de horas | Ni siquiera un error de la app puede reservar la misma máquina dos veces a la misma hora. |
| Permisos | RLS: cada persona ve lo suyo; recepción y administración, según su rol | Minimización de datos (Ley 21.719). |
| RUT | Cifrado con `pgcrypto` (clave en Supabase Vault) + huella para buscar + máscara para mostrar | Recepción nunca ve el RUT completo. |
| Hora | Siempre `America/Santiago` en el servidor | El navegador no decide qué bloque "ya pasó". |
| Inicio de sesión | Supabase Auth: correo (ya activo) y luego Google | Sin construir login propio. |
| Socios de la demo | Filas en `personas` sin cuenta (`user_id` nulo) | La demo sigue contando la misma historia que `data.ts`. |

## Tablas (`supabase/migrations/0001_esquema.sql`)

- **Personas y roles:** `personas` (perfil, rol `vecino` / `recepcion` / `admin`, RUT cifrado).
- **Espacios:** `zonas`, `unidades`, `bloques`.
- **Reservas de espacios:** `reservas` (una por persona y bloque, índice único parcial).
- **Charlas:** `capacitadores`, `charlas`, `inscripciones_charla`.
- **Lab881 y textil:** `espacios_lab`, `horarios_lab`, `tipos_capacitacion`, `maquinas`
  (con `estado`: disponible / mantencion / fuera_de_servicio), `sesiones_capacitacion`,
  `inscripciones_capacitacion` (asistió, aprobada, vence), `reservas_maquina`.
- **Puerta:** `accesos` (cada lectura, con resultado, método, latencia y si quedó en cola).

## Reglas (`0002_reglas.sql`)

Cada función revisa quién la llama (`auth.uid()`), aplica la regla y devuelve un código de
error que la app ya sabe mostrar (`cupo_agotado`, `sin_capacitacion`, `cupo_anual`, …):

- `registrar_persona` — valida el RUT (módulo 11) y lo cifra.
- `reservar`, `cancelar_reserva` — ventana de 7 días, horario, no superposición, máximo 3 activas, aforo con bloqueo de fila.
- `inscribir_charla`, `salir_charla`.
- `inscribir_capacitacion`, `salir_capacitacion`; `marcar_asistencia`, `aprobar_capacitacion` (solo administración).
- `reservar_maquina`, `cancelar_reserva_maquina` — capacitación aprobada y vigente, horario, 18 h máximo, cupo anual por tramo, máquina disponible.
- `registrar_acceso` (solo recepción) — valida en la puerta, cancela por atraso de 20 min.

## Permisos (`0003_seguridad.sql`)

- Catálogo (zonas, unidades, máquinas, sesiones, charlas): lectura pública.
- Reservas, inscripciones, accesos: cada persona lee las suyas; recepción y administración leen todo.
- Nadie escribe tablas directamente: toda escritura pasa por las funciones de reglas.
- Ocupación agregada (cupos por bloque) por funciones que no exponen quién reservó.

## Migraciones posteriores

Cada una se aplica pegándola completa en Supabase → **SQL Editor** → **New query** → **Run**, en orden.

| Migración | Qué agrega |
|---|---|
| `0004_reloj_demo.sql` | Reloj de la demo (`ajustes.hora_demo` = 10:24): app y servidor ven la misma hora. |
| `0005_borrar_personas.sql` | Borrar una persona no rompe lo que aprobó o registró (quedan sin autor). |
| `0006_terminales_turnos.sql` | Cuenta del celular del guardia (`terminales`), PIN de turno por recepcionista, `iniciar_turno` / `cerrar_turno`; cada acceso queda con autor y terminal. |
| `0007_recepcion_real.sql` | `buscar_por_rut` (por huella, sin exponer el RUT), `puerta_ahora` (bloque, por llegar, dentro, últimos), `vista_acceso`, `cargar_ruts_demo`; las reservas aceptan el método `rut`. |
| `0008_panel_admin.sql` | `panel_admin()`: todas las cifras del panel en una llamada; `exportar_dia()` para el CSV. Solo rol admin. |
| `0009_orden_accesos.sql` | `accesos.registrado_at` para ordenar los accesos aunque el reloj de la demo esté fijo; `estado_real()`: una reserva confirmada sin llegada con el bloque terminado cuenta como "no llegó". |
| `0010_qr_firmado.sql` | QR firmado AF2: tabla `credenciales` (solo la clave pública, hasta 2 teléfonos por persona), `enrolar_credencial_qr`, `estado_credencial_qr` (hora del servidor y si el cid sigue activo), `clave_qr` y `acceso_qr` (credencial activa, ±30 s y un solo uso, en la misma transacción que el registro). |
| `0011_lectores.sql` | Lectores ESP32 por Bluetooth: tabla `lectores` (la clave HMAC de cada uno, en Vault), `crear_lector` (solo con la clave secreta, vía `equipo.mjs lector`) y `clave_lector` para que el celular del guardia responda el desafío del lector. |
| `0012_tarjetas_uid.sql` | Tarjetas NFC por UID (puente hasta las NTAG 424): huella HMAC del UID, `enrolar_tarjeta` y `acceso_tarjeta`. |
| `0013_documento_internacional.sql` | Documento a elección (RUT, pasaporte, DNI u otro, con país), `guardar_persona` y `buscar_por_documento`. |
| `0014_personas_recepcion.sql` | Recepción registra personas sin cuenta (`crear_persona_recepcion`), busca por nombre, vincula cuentas y gestiona tarjetas (`quitar_tarjetas`, `reasignar_tarjeta`). |
| `0015_actividades.sql` | Actividades (charlas, talleres, cursos) con horario propio, tipo, estado y cancelación; `guardar_actividad`, `actividades()`, `actividades_admin`; una sala con actividad no se reserva. |
| `0016_inscripcion_asistencia.sql` | Estado de cada inscripción (inscrita, espera, cancelada, excepcional), lista de espera con promoción automática (al cancelar o subir el cupo), inscripción y bajas desde recepción (`inscribir_persona`, `quitar_inscripcion`, `actividades_persona`), asistencia (`asistencia_actividad`, `asistencia_excepcional`, `cerrar_asistencia`; desde una hora antes) y el resultado en `actividades_admin`. `inscribir_charla` ahora devuelve en qué estado quedó. |
| `0017_asistencia_en_puerta.sql` | La inscripción con cupo vale como reserva desde 10 minutos antes del inicio hasta el término: `registrar_acceso` (y con ella `acceso_qr` y `acceso_tarjeta`) deja pasar y marca la asistencia, también si además había reserva; `accesos.charla_id`. `vista_acceso` muestra la actividad o, para quien está en lista de espera, su puesto. |
| `0018_sin_internet.sql` | Fase 6. `copia_del_dia()` (solo terminal con turno): reservas, máquinas, actividades, claves públicas de los QR activos, tarjetas por `huella_copia` (SHA-256 del UID, que el terminal puede calcular) y las personas que pueden llegar hoy, sin RUT ni UID en claro. `sincronizar_acceso()` sube lo validado sin internet: idempotente por el id que genera el terminal, aplica las reglas a la hora en que ocurrió y deja `en_cola = true`. `enrolar_tarjeta`, `reasignar_tarjeta` y `acceso_tarjeta` guardan la `huella_copia`. |
| `0019_panel_hechos.sql` | Panel en tres pantallas. `hechos_panel(desde, hasta)` (solo admin, hasta 200 días) entrega los hechos del periodo en filas compactas y sin nombres; `vivo_admin()` agrega nombre y avatar de quienes tienen algo hoy y el estado de los terminales; `latido_terminal()` lo llama `/recepcion` cada minuto. Las cifras se calculan en `src/lib/metricas`. |

## Base de pruebas

Las pruebas e2e no tocan el Supabase de aforoon.com: usan un proyecto aparte, con el reloj de la
demo fijo en las 10:24 (`ajustes.hora_demo`), para que den lo mismo a cualquier hora.

- Claves en `.env.test.local` (mismas tres variables que `.env.local`; no se sube a git).
  `tests/entorno.ts` se niega a correr si apunta al mismo proyecto que `.env.local`.
- Cada migración nueva se aplica en los dos proyectos.
- Demo de pruebas: `node scripts/seed-demo.mjs --pruebas` (y `equipo.mjs … --pruebas`).
- `npm run test:e2e` levanta su propio servidor en el puerto 3100 con las claves de pruebas.

## Cuentas del equipo

Con `scripts/equipo.mjs` (usa la clave secreta de `.env.local`; corre en el computador, nunca en Vercel):

- `node scripts/equipo.mjs lista` — cuentas con rol de recepción o administración, y terminales.
- `node scripts/equipo.mjs rol <correo> admin` — da acceso al panel `/admin` (la persona debe haber entrado una vez a la app).
- `node scripts/equipo.mjs rol <correo> recepcion` y `pin <correo> <PIN>` — recepcionista con PIN de turno.
- `node scripts/equipo.mjs terminal "<nombre>"` — cuenta para el celular del guardia (la contraseña queda en `.env.terminal.local`).
- `node scripts/equipo.mjs lector AforoON-Lector-01` — da de alta un lector ESP32 o le cambia la clave (queda en `.env.lector.local`; cómo grabarla en `firmware/lector-esp32/README.md`).

**Entrar al panel:** `/admin` pide entrar con Google o correo y solo muestra el panel a cuentas con rol admin
(la base igual rechaza a cualquier otra). `/admin?demo=1` y `/recepcion?demo=1` muestran las versiones con datos de ejemplo.

## Estado

- Hecho: migraciones 0001–0011, demo cargada, app del socio conectada, inicio con Google, terminal con PIN de
  turno, recepción real por RUT, panel de administración con datos reales, QR firmado AF2 en la credencial
  (`/registro` y `/credencial`) leído con la cámara del celular del guardia (`/recepcion` → Escanear QR), firmware del lector ESP32 + PN532
  (`firmware/lector-esp32`) y su enlace por Bluetooth con `/recepcion` (Conectar lector).
- Fase 6: validar sin internet con la copia del día (ver abajo).
- Siguiente: fase 7, tag de puerta; fase 8, piloto.

## QR firmado (fase 3)

- El formato es el del informe v4, sección 4.1: `AF2.<cid>.<t>.<firma>`, 127 caracteres (`src/lib/af2.ts`).
- El teléfono del socio crea un par ECDSA P-256 con la clave privada no exportable, lo guarda en IndexedDB y
  registra solo la pública (`src/lib/credencial-qr.ts`). Si la credencial se revocó o se borraron los datos del
  navegador, se vuelve a enrolar sola al abrir la credencial con internet.
- **Diferencia con el informe:** la firma la verifica el celular del guardia con la clave pública, no una Edge
  Function. El terminal ya puede registrar a cualquier persona por RUT, así que no se le da más confianza; la base
  revisa lo que no puede quedar en sus manos (credencial activa, hora y uso único). No hay nada que desplegar
  aparte de la migración, y es lo mismo que necesita la fase 6 para validar sin internet.
- La cámara usa `BarcodeDetector` (Chrome en Android) o `jsqr` donde no existe
  (`src/components/recepcion/lector-qr.tsx`). Necesita HTTPS: funciona en Vercel, no por IP local.

## Sin internet (fase 6)

- Con el turno abierto, `/recepcion` descarga `copia_del_dia()` al entrar y cada 2 minutos, y la guarda en el
  teléfono (`aforoon.terminal.copia`). Si una llamada falla por red (o tarda más de 4 s), el terminal valida con la
  copia y las mismas reglas de `registrar_acceso` (`src/lib/sin-internet.ts`): QR (firma, periodo de 30 s y un solo
  uso), tarjeta (por `huella_copia`), búsqueda por nombre y la lista del bloque. La excepción también funciona.
- Cada acceso queda en una cola (`aforoon.terminal.cola`); al volver la conexión se sube en orden con
  `sincronizar_acceso()` (`src/components/recepcion/use-sin-internet.ts`). El turno no se cierra con accesos sin subir.
  Al cerrarlo, la copia y la cola se borran del teléfono.
- `public/sw.js` guarda `/recepcion` y los archivos de Next para que la página abra sin internet (solo en producción).
  El turno abierto se recuerda en el teléfono, así una recarga sin internet sigue en el terminal.
- Límites: sin internet no se busca por documento, no se registran personas nuevas ni se asignan tarjetas, y no se
  reconoce un QR o una tarjeta creados después de la última copia. Dos terminales sin internet no comparten qué QR
  ya se usó (el periodo de 30 s acota el riesgo). Las tarjetas asignadas antes de la 0018 se reconocen sin internet
  después de leerse una vez con internet.

## Panel de administración (0019)

- `/admin` (Hoy), `/admin/tendencias`, `/admin/reporte` y `/admin/capacitaciones`, todas también con `?demo=1`.
- Las cifras salen de `src/lib/metricas` (hechos.ts, hoy.ts, periodo.ts, reporte.ts) y se calculan igual con los datos
  de la base (`hechos_panel`, `vivo_admin`) y con los de la demo (`metricas/demo.ts` + `src/lib/demo-historia.ts`, 12
  semanas de historia que también carga `scripts/seed-demo.mjs`).
- Reglas: bases de menos de 20 casos se muestran como conteo ("3 de 12"); el reporte muestra "menos de 5" en vez del
  número de cualquier grupo chico y no trae nombres ni documentos. Visita = día-persona con una entrada aprobada o por
  excepción.

## Después del backend


- Lista de espera, recordatorios, ficha con atrasos y sanciones, vencimiento de capacitaciones.
- Pantallas del admin: Socios, Espacios y aforo, Charlas.
- Descarga y borrado de datos personales (Ley 21.719).
- CI en GitHub Actions.
