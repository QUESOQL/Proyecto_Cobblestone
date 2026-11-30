/*
 * Reporte mensual para la municipalidad: solo agregados. Ningún grupo de menos de 5 personas
 * se muestra con su número (se ve "menos de 5") y no se cruzan más de dos dimensiones.
 */

import { abiertoEl, cuposDe, diaSemana, esEntrada, llego, ocupa, percentiles, zonasDeBloque, type Hechos } from "./hechos";
import { actividades, capacitaciones, diasAbiertos, maquinas, noShow, nuevas, puerta, quienes, visitas, type Periodo } from "./periodo";

/** Grupos de menos de esto no se muestran con su número. */
export const MINIMO_PERSONAS = 5;

export type Conteo = number | "menos de 5";
export const suprimir = (n: number): Conteo => (n > 0 && n < MINIMO_PERSONAS ? "menos de 5" : n);

/** "2026-11" → periodo del mes (hasta hoy si es el mes en curso). */
export function periodoDelMes(mes: string, hoy: string): Periodo {
  const [y, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { desde: `${mes}-01`, hasta: ultimo < hoy ? ultimo : hoy };
}

export const mesAnterior = (mes: string) => {
  const [y, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

const NOMBRE_PAIS: Record<string, string> = {
  VE: "Venezuela",
  PE: "Perú",
  CO: "Colombia",
  AR: "Argentina",
  HT: "Haití",
  BO: "Bolivia",
  EC: "Ecuador",
  BR: "Brasil",
  CU: "Cuba",
  DO: "República Dominicana",
  US: "Estados Unidos",
  ES: "España",
};
export const nombrePais = (iso: string) => NOMBRE_PAIS[iso] ?? iso;

/** Horas de uso estimadas: suma de la permanencia (entrada a salida) de las reservas con llegada. */
function horasDeUso(h: Hechos, p: Periodo): number {
  let min = 0;
  for (const r of h.reservas) {
    if (r.dia < p.desde || r.dia > p.hasta || r.entrada == null) continue;
    if (r.salida != null && r.salida > r.entrada) min += r.salida - r.entrada;
    else {
      // Sin salida marcada se cuenta hasta el fin del bloque.
      const b = h.bloques.find((x) => x.id === r.bloque);
      if (b) min += Math.max(0, Number(b.fin.slice(0, 2)) * 60 + Number(b.fin.slice(3)) - r.entrada);
    }
  }
  return Math.round(min / 60);
}

/** Ocupación real por zona y día de la semana (llegadas sobre cupos abiertos). */
function ocupacionZonaDia(h: Hechos, p: Periodo) {
  const dias = diasAbiertos(h, p);
  return zonasDeBloque(h).map((z) => {
    const unidades = h.unidades.filter((u) => u.zona === z.id);
    const ids = new Set(unidades.map((u) => u.id));
    const cuposBloque = unidades.reduce((a, u) => a + cuposDe(u), 0);
    return {
      zona: z.nombre,
      valores: [1, 2, 3, 4, 5, 6].map((wd) => {
        const delDia = dias.filter((d) => diaSemana(d) === wd && d < h.reloj.dia);
        const cupos = delDia.reduce((a, d) => a + h.bloques.filter((b) => abiertoEl(d, b.inicio)).length * cuposBloque, 0);
        if (!cupos) return null;
        const set = new Set(delDia);
        const n = h.reservas.filter((r) => set.has(r.dia) && ids.has(r.unidad) && ocupa(r) && llego(r)).length;
        return n / cupos;
      }),
    };
  });
}

export function calcularReporte(h: Hechos, mes: string) {
  const p = periodoDelMes(mes, h.reloj.dia);
  const pa = periodoDelMes(mesAnterior(mes), h.reloj.dia);
  const v = visitas(h, p);
  const va = visitas(h, pa);
  const q = quienes(h, p);
  const personas = new Map(h.personas.map((x) => [x.id, x]));

  // Países: los de menos de 5 personas se agrupan.
  const extranjeros = q.pais.filter((x) => x.label !== "CL");
  const visibles = extranjeros.filter((x) => x.value >= MINIMO_PERSONAS).map((x) => ({ label: nombrePais(x.label), value: x.value }));
  const otros = extranjeros.filter((x) => x.value < MINIMO_PERSONAS).reduce((a, x) => a + x.value, 0);

  // Inclusión.
  const enMesonNuevas = h.personas.filter((x) => x.origen === "recepcion" && x.alta >= p.desde && x.alta <= p.hasta).length;
  const sinTelefono = new Set(h.accesos.filter((a) => a.dia >= p.desde && a.dia <= p.hasta && esEntrada(a) && a.metodo !== "qr").map((a) => a.persona));
  const atendidasEnMeson = [...v.porPersona.keys()].filter((id) => personas.get(id)?.origen === "recepcion").length;

  const ns = noShow(h, p);
  const pu = puerta(h, p);
  const enCola = h.accesos.filter((a) => a.dia >= p.desde && a.dia <= p.hasta && a.enCola).length;
  const lecturas = h.accesos.filter((a) => a.dia >= p.desde && a.dia <= p.hasta).length;

  const maq = maquinas(h, p);
  const porTipo = new Map<string, number>();
  for (const m of maq) porTipo.set(m.tipo, (porTipo.get(m.tipo) ?? 0) + m.usadas);

  return {
    mes,
    periodo: p,
    anterior: pa,
    /** El mes todavía no termina: las cifras van hasta hoy. */
    enCurso: mes === h.reloj.dia.slice(0, 7),
    resumen: {
      personas: v.personas,
      personasAnt: va.personas,
      visitas: v.diasPersona,
      visitasAnt: va.diasPersona,
      nuevas: nuevas(h, p).size,
      nuevasAnt: nuevas(h, pa).size,
      horas: horasDeUso(h, p),
      horasAnt: horasDeUso(h, pa),
    },
    quienes: {
      segmento: q.segmento.map((x) => ({ label: x.label, value: suprimir(x.value) })),
      motivo: q.motivo.map((x) => ({ label: x.label, value: suprimir(x.value) })),
      paises: [...visibles.map((x) => ({ ...x, value: suprimir(x.value) })), ...(otros ? [{ label: "Otros países", value: suprimir(otros) }] : [])],
      extranjeros: suprimir(extranjeros.reduce((a, x) => a + x.value, 0)),
      total: v.personas,
    },
    espacios: ocupacionZonaDia(h, p),
    actividades: actividades(h, p),
    lab: {
      horasUsadas: maq.reduce((a, m) => a + m.usadas, 0),
      porTipo: [...porTipo].map(([tipo, horas]) => ({ tipo, horas })),
      capacitaciones: capacitaciones(h, p).map((c) => ({ ...c, aprobados: suprimir(c.aprobados) })),
    },
    inclusion: {
      registradasEnMeson: suprimir(enMesonNuevas),
      atendidasRegistradasEnMeson: suprimir(atendidasEnMeson),
      sinTelefono: suprimir(sinTelefono.size),
    },
    calidad: {
      noShow: ns.total,
      latencia: percentiles(h.accesos.filter((a) => a.dia >= p.desde && a.dia <= p.hasta && a.latencia != null && !a.enCola).map((a) => a.latencia!)),
      sobreMeta: pu.latencia.total.sobreMeta,
      conLatencia: pu.latencia.total.n,
      enCola,
      lecturas,
    },
  };
}

export type Reporte = ReturnType<typeof calcularReporte>;

/** Filas del CSV del reporte (solo agregados, ya suprimidos). */
export function filasCsv(r: Reporte): string[][] {
  const filas: string[][] = [["seccion", "indicador", "valor", "mes_anterior"]];
  const f = (s: string, i: string, v: unknown, a: unknown = "") => filas.push([s, i, String(v), String(a)]);
  f("resumen", "personas_atendidas", r.resumen.personas, r.resumen.personasAnt);
  f("resumen", "visitas_dias_persona", r.resumen.visitas, r.resumen.visitasAnt);
  f("resumen", "personas_nuevas", r.resumen.nuevas, r.resumen.nuevasAnt);
  f("resumen", "horas_de_uso_estimadas", r.resumen.horas, r.resumen.horasAnt);
  for (const x of r.quienes.segmento) f("perfil", x.label, x.value);
  for (const x of r.quienes.motivo) f("motivo", x.label, x.value);
  for (const x of r.quienes.paises) f("pais", x.label, x.value);
  for (const z of r.espacios) z.valores.forEach((v, i) => f("ocupacion_real", `${z.zona} · ${["lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][i]}`, v == null ? "" : Math.round(v * 100) + "%"));
  f("actividades", "actividades", r.actividades.actividades);
  f("actividades", "asistentes_unicos", suprimir(r.actividades.asistentesUnicos));
  f("actividades", "asistencias", r.actividades.asistencias);
  f("actividades", "inscritos_con_cupo", r.actividades.conCupo);
  f("lab", "horas_de_maquina_usadas", r.lab.horasUsadas);
  for (const c of r.lab.capacitaciones) f("capacitaciones", `${c.tipo} · habilitadas`, c.aprobados);
  f("inclusion", "registradas_en_el_meson", r.inclusion.registradasEnMeson);
  f("inclusion", "entraron_con_tarjeta_o_rut", r.inclusion.sinTelefono);
  f("calidad", "no_show", `${r.calidad.noShow.faltas} de ${r.calidad.noShow.n}`);
  f("calidad", "latencia_mediana_s", r.calidad.latencia.mediana ?? "");
  f("calidad", "lecturas_sin_internet", `${r.calidad.enCola} de ${r.calidad.lecturas}`);
  return filas;
}
