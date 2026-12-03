// Carga los datos de ejemplo de AforoON en Supabase.
//
//   node scripts/seed-demo.mjs          (carga)
//   node scripts/seed-demo.mjs --dry    (solo arma las filas, sin escribir)
//
// Usa los mismos generadores que la app (src/lib/data.ts y src/lib/lab.ts), así la base
// cuenta la misma historia que el prototipo. Las fechas son relativas al día en que se
// corre: se puede volver a correr para "mover" la demo a hoy.
//
// Necesita en .env.local: NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (la clave
// secreta salta los permisos por fila; nunca va al navegador).
//
// Solo reemplaza a los socios de ejemplo (personas sin cuenta) y su actividad; las
// personas con cuenta real y sus reservas no se tocan. El catálogo se actualiza en su lugar.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

/* ------------------------------------------------------------------ configuración */

// Con --pruebas usa el proyecto de Supabase de las pruebas (.env.test.local) en vez del de aforoon.com.
const ARCHIVO_ENV = process.argv.includes("--pruebas") ? ".env.test.local" : ".env.local";
const env = Object.fromEntries(
  readFileSync(ARCHIVO_ENV, "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) throw new Error(`Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en ${ARCHIVO_ENV}`);

/* ------------------------------------------------------------------ generadores de la app */

// Compila data.ts y lab.ts a una carpeta temporal para usarlos desde Node.
const out = mkdtempSync(join(tmpdir(), "aforoon-seed-"));
execFileSync(
  process.execPath,
  ["node_modules/typescript/bin/tsc", "src/lib/data.ts", "src/lib/lab.ts", "src/lib/demo-historia.ts", "--outDir", out, "--module", "commonjs", "--target", "es2022", "--skipLibCheck"],
  { stdio: "inherit" },
);
const require = createRequire(import.meta.url);
const data = require(join(out, "data.js"));
const lab = require(join(out, "lab.js"));
const historia = require(join(out, "demo-historia.js"));
rmSync(out, { recursive: true, force: true });

/* ------------------------------------------------------------------ ayudas */

/** UUID estable a partir de un id de la demo, para que correr el script dos veces dé lo mismo. */
function uuidFrom(seed) {
  const h = createHash("sha256").update(`aforoon:${seed}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const pad = (n) => String(n).padStart(2, "0");
const time = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** Día (YYYY-MM-DD) + minutos en hora de Santiago → instante ISO con su desfase. */
function santiagoISO(day, min) {
  const [y, m, d] = day.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60));
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(guess)
      .map((p) => [p.type, p.value]),
  );
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() - (asLocal - guess.getTime())).toISOString();
}

/** Con --dry solo arma las filas y cuenta, sin escribir en Supabase. */
const DRY = process.argv.includes("--dry");

async function api(method, path, body, prefer) {
  if (DRY) return;
  const res = await fetch(`${URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
}

/** Inserta en tandas; con `upsert` actualiza las filas que ya existen. */
async function insert(table, rows, { upsert = false } = {}) {
  for (let i = 0; i < rows.length; i += 500) {
    await api("POST", table, rows.slice(i, i + 500), upsert ? "resolution=merge-duplicates,return=minimal" : "return=minimal");
  }
  console.log(`  ${table}: ${rows.length}`);
}

/* ------------------------------------------------------------------ catálogo */

const memberUuid = (id) => uuidFrom(`socio:${id}`);

console.log("Catálogo");
await insert("zonas", data.ZONES.map((z) => ({ id: z.id, nombre: z.name, edificio: z.building, descripcion: z.description, foto: z.photo })), { upsert: true });
await insert("bloques", data.BLOCKS.map((b) => ({ id: b.id, inicio: b.start, fin: b.end })), { upsert: true });
await insert(
  "unidades",
  data.UNITS.map((u) => ({ id: u.id, zona_id: u.zoneId, nombre: u.name, capacidad: u.capacity, detalle: u.detail, exclusiva: u.exclusive })),
  { upsert: true },
);
await insert(
  "capacitadores",
  data.TRAINERS.map((t) => ({ id: t.id, nombre: t.name, especialidad: t.specialty, bio: t.bio, tono: t.hue, nota: t.rating, opiniones: t.ratings })),
  { upsert: true },
);
await insert(
  "disponibilidad_capacitador",
  data.TRAINERS.flatMap((t) => t.availability.map((a) => ({ capacitador_id: t.id, dia_semana: a.weekday, bloque_id: a.block }))),
  { upsert: true },
);
await insert(
  "espacios_lab",
  Object.values(lab.SPACES).map((s) => ({ id: s.id, nombre: s.name, lugar: s.place, cierre_agenda_min: s.lastStartBeforeClose, cupo_anual: s.yearlyQuota })),
  { upsert: true },
);
await insert(
  "horarios_lab",
  Object.values(lab.SPACES).flatMap((s) => Object.entries(s.hours).map(([wd, h]) => ({ espacio_id: s.id, dia_semana: Number(wd), abre: time(h.open), cierra: time(h.close) }))),
  { upsert: true },
);
await insert(
  "tipos_capacitacion",
  lab.TRAINING_KINDS.map((k) => ({ id: k.id, nombre: k.name, espacio_id: k.space, habilita: k.unlocks })),
  { upsert: true },
);
await insert(
  "maquinas",
  lab.MACHINES.map((m) => ({
    id: m.id,
    nombre: m.name,
    modelo: m.model,
    espacio_id: m.space,
    tipo_capacitacion: m.training,
    detalle: m.detail,
    sigue_de_noche: m.runsOvernight,
  })),
  { upsert: true },
);

/* ------------------------------------------------------------------ socios de ejemplo */

console.log("Socios de ejemplo (se reemplazan)");
// Borrar a los socios sin cuenta arrastra sus reservas, inscripciones y accesos (on delete cascade).
// De a 20: con la historia, borrar a todos de una vez supera el tiempo máximo de una consulta.
if (!DRY) {
  const res = await fetch(`${URL}/rest/v1/personas?user_id=is.null&select=id`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (!res.ok) throw new Error(`socios de ejemplo: ${res.status} ${await res.text()}`);
  const ids = (await res.json()).map((p) => p.id);
  for (let i = 0; i < ids.length; i += 20) await api("DELETE", `personas?id=in.(${ids.slice(i, i + 20).join(",")})`, null, "return=minimal");
  console.log(`  socios de ejemplo borrados: ${ids.length}`);
}
// Perfil de la historia (0019): alta, motivo, país del documento y si lo registró recepción.
const perfiles = historia.perfilesDemo();
const hoyOff = (off) => data.dayKey(off);
await insert(
  "personas",
  data.MEMBERS.map((m) => {
    const p = perfiles.get(m.id);
    const extranjero = !!p.pais;
    return {
      id: memberUuid(m.id),
      nombre: m.name,
      rut_mascara: extranjero ? null : data.maskRut(m.rut),
      documento_tipo: extranjero ? "pasaporte" : "rut",
      documento_pais: p.pais ?? "CL",
      documento_mascara: extranjero ? `***${m.rut.slice(-5, -2)}` : null,
      segmento: m.segment,
      ocupacion: m.occupation,
      motivo: p.motivo,
      origen: p.origen,
      verificada: m.verified,
      tono: m.hue,
      creada_at: santiagoISO(hoyOff(p.alta), 9 * 60),
    };
  }),
);

// RUT de ejemplo cifrados y con huella (0007), para que recepción pueda buscarlos por RUT.
if (DRY) console.log("  ruts de ejemplo: (sin escribir)");
else {
  const res = await fetch(`${URL}/rest/v1/rpc/cargar_ruts_demo`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_datos: data.MEMBERS.filter((m) => !perfiles.get(m.id).pais).map((m) => ({ id: memberUuid(m.id), rut: m.rut })) }),
  });
  if (res.ok) console.log(`  ruts de ejemplo: ${await res.json()}`);
  else console.log(`  ruts de ejemplo: no se cargaron (¿falta aplicar la migración 0007?) ${res.status}`);
}

const HOY = data.dayKey(0);
/** La reserva se hizo con anticipación, pero nunca después de hoy. */
const creadaAt = (day, anticipacion) => {
  const [y, m, d] = day.split("-").map(Number);
  const dia = new Date(Date.UTC(y, m - 1, d - anticipacion)).toISOString().slice(0, 10);
  return santiagoISO(dia < HOY ? dia : HOY, 8 * 60);
};
// Las reservas de cuentas reales (las de ejemplo ya se borraron) ocupan cupo: la demo usa solo
// lo que queda en cada espacio, día y bloque, para no pasarse de la capacidad.
const ocupados = new Map();
if (!DRY) {
  const desde = data.dayKey(-6 - historia.DIAS_HISTORIA);
  const res = await fetch(`${URL}/rest/v1/reservas?dia=gte.${desde}&estado=neq.cancelada&select=unidad_id,dia,bloque_id`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!res.ok) throw new Error(`reservas existentes: ${res.status} ${await res.text()}`);
  for (const r of await res.json()) {
    const k = `${r.unidad_id}|${r.dia}|${r.bloque_id}`;
    ocupados.set(k, (ocupados.get(k) ?? 0) + 1);
  }
}
const cupoDe = (unitId) => {
  const u = data.UNITS.find((x) => x.id === unitId);
  return u.exclusive ? 1 : u.capacity;
};
/** Socio y día de las reservas de ejemplo que no caben: sus accesos tampoco se cargan. */
const sinCupo = new Set();
const reservasDemo = [...historia.reservasHistoria(), ...data.BASE_RESERVATIONS].filter((r) => {
  if (r.status === "cancelada") return true;
  const k = `${r.unitId}|${r.day}|${r.block}`;
  const n = ocupados.get(k) ?? 0;
  if (n >= cupoDe(r.unitId)) {
    sinCupo.add(`${r.memberId}|${r.day}`);
    return false;
  }
  ocupados.set(k, n + 1);
  return true;
});
if (sinCupo.size) console.log(`  reservas de ejemplo que no caben por reservas reales: ${sinCupo.size}`);
await insert(
  "reservas",
  reservasDemo.map((r) => ({
    id: uuidFrom(`reserva:${r.id}`),
    creada_at: creadaAt(r.day, r.anticipacion ?? historia.anticipacionDe(r.id)),
    persona_id: memberUuid(r.memberId),
    unidad_id: r.unitId,
    dia: r.day,
    bloque_id: r.block,
    estado: r.status,
    entrada_at: r.checkInMin !== undefined ? santiagoISO(r.day, r.checkInMin) : null,
    salida_at: r.checkOutMin !== undefined ? santiagoISO(r.day, r.checkOutMin) : null,
    metodo: r.method ?? null,
  })),
);

// Charlas y sesiones: se actualizan en su lugar (sus fechas se mueven a la semana actual).
await insert(
  "charlas",
  data.TALKS.map((t) => ({
    id: t.id,
    titulo: t.title,
    capacitador_id: t.trainerId,
    unidad_id: t.unitId,
    dia: t.day,
    bloque_id: t.block,
    capacidad: t.capacity,
    tema: t.topic,
    asistentes: t.attended ?? null,
    nota: t.rating ?? null,
    // Si alguien canceló una charla de la demo desde el panel, vuelve a quedar programada.
    estado: "programada",
    motivo_cancelacion: null,
    cancelada_at: null,
  })),
  { upsert: true },
);
await insert(
  "inscripciones_charla",
  data.TALKS.flatMap((t) =>
    t.enrolledIds.map((id, i) => ({
      charla_id: t.id,
      persona_id: memberUuid(id),
      asistencia: t.attended == null ? null : i < t.attended ? "asistio" : "no_asistio",
    })),
  ),
);

// Historia (0019): 12 semanas de actividades con su asistencia.
const actividades = historia.actividadesHistoria();
await insert(
  "charlas",
  actividades.map((a) => ({
    id: a.id,
    titulo: a.titulo,
    tipo: a.tipo,
    capacitador_id: a.trainerId,
    responsable: data.TRAINERS.find((t) => t.id === a.trainerId)?.name ?? "",
    unidad_id: a.unitId,
    dia: a.day,
    bloque_id: a.block,
    capacidad: a.capacidad,
    tema: "Historia de la demo",
    estado: "programada",
  })),
  { upsert: true },
);
await insert(
  "inscripciones_charla",
  actividades.flatMap((a) =>
    a.inscripciones.map((i) => ({
      charla_id: a.id,
      persona_id: memberUuid(i.memberId),
      estado: i.estado,
      asistencia: i.asistencia,
      promovida_at: i.subio ? santiagoISO(a.day, 8 * 60) : null,
      cancelada_at: i.estado === "cancelada" ? santiagoISO(a.day, 8 * 60) : null,
    })),
  ),
);

await insert(
  "sesiones_capacitacion",
  lab.TRAINING_SESSIONS.map((s) => ({ id: s.id, tipo_id: s.kind, dia: s.day, inicio: time(s.startMin), fin: time(s.endMin), lugar: s.place, capacidad: s.capacity })),
  { upsert: true },
);
await insert(
  "inscripciones_capacitacion",
  lab.TRAINING_SESSIONS.flatMap((s) => s.enrolledIds.map((id) => ({ sesion_id: s.id, persona_id: memberUuid(id) }))),
);
const sesiones = historia.sesionesHistoria();
await insert(
  "sesiones_capacitacion",
  sesiones.map((s) => ({ id: s.id, tipo_id: s.kind, dia: s.day, inicio: time(s.startMin), fin: time(s.endMin), lugar: s.place, capacidad: s.capacity })),
  { upsert: true },
);
await insert(
  "inscripciones_capacitacion",
  sesiones.flatMap((s) =>
    s.inscritos.map((i) => ({
      sesion_id: s.id,
      persona_id: memberUuid(i.memberId),
      asistio: i.asistio,
      aprobada: i.aprobada,
      aprobada_at: i.aprobada ? santiagoISO(s.day, s.endMin) : null,
    })),
  ),
);

// Las reservas de máquinas de cuentas reales no se tocan: las de ejemplo que chocan con ellas
// (misma máquina, horario superpuesto) se saltan, igual que con los espacios.
const usosReales = [];
if (!DRY) {
  const res = await fetch(`${URL}/rest/v1/reservas_maquina?select=maquina_id,inicio,fin`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (!res.ok) throw new Error(`reservas de máquinas existentes: ${res.status} ${await res.text()}`);
  for (const r of await res.json()) usosReales.push({ maquina: r.maquina_id, inicio: Date.parse(r.inicio), fin: Date.parse(r.fin) });
}
const sinChoque = (fila) => {
  const ini = Date.parse(fila.inicio);
  const fin = Date.parse(fila.fin);
  const choca = usosReales.some((u) => u.maquina === fila.maquina_id && u.inicio < fin && ini < u.fin);
  if (choca) console.log(`  reserva de máquina de ejemplo omitida por choque: ${fila.maquina_id}`);
  return !choca;
};

await insert(
  "reservas_maquina",
  lab.BASE_MACHINE_BOOKINGS.map((b) => {
    const inicio = santiagoISO(b.day, b.startMin);
    return {
      id: uuidFrom(`maquina:${b.id}`),
      maquina_id: b.machineId,
      persona_id: memberUuid(b.memberId),
      inicio,
      horas: b.hours,
      fin: new Date(new Date(inicio).getTime() + b.hours * 3_600_000).toISOString(),
    };
  }).filter(sinChoque),
);

// Usos de máquinas ya pasados (historia) y los accesos en la puerta.
await insert(
  "reservas_maquina",
  historia.usosHistoria().map((u) => {
    const inicio = santiagoISO(u.day, u.startMin);
    return {
      id: uuidFrom(`maquina:${u.id}`),
      maquina_id: u.machineId,
      persona_id: memberUuid(u.memberId),
      inicio,
      horas: u.hours,
      fin: new Date(new Date(inicio).getTime() + u.hours * 3_600_000).toISOString(),
      estado: u.estado === "cancelada" ? "cancelada" : "completada",
      motivo_cancelacion: u.motivo,
      entrada_at: u.entro ? inicio : null,
    };
  }).filter(sinChoque),
);
await insert(
  "accesos",
  historia
    .accesosDemo()
    .filter((a) => !(a.resultado === "aprobado" && sinCupo.has(`${a.memberId}|${a.day}`)))
    .map((a) => ({
    persona_id: memberUuid(a.memberId),
    sentido: a.sentido,
    resultado: a.resultado,
    metodo: a.metodo,
    latencia: a.latencia,
    en_cola: a.enCola,
    ocurrido_at: santiagoISO(a.day, a.min),
  })),
);

console.log("Listo.");
