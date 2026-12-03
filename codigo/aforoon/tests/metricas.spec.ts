import { expect, test } from "@playwright/test";
import { MEMBERS, TODAY } from "../src/lib/data";
import { hechosDemo, vivoDemo } from "../src/lib/metricas/demo";
import { decodificar, sumarDias, type AccesoH } from "../src/lib/metricas/hechos";
import { calcularHoy, personasDentro } from "../src/lib/metricas/hoy";
import { mapaCalor, noShow, visitas } from "../src/lib/metricas/periodo";
import { calcularReporte, filasCsv, suprimir } from "../src/lib/metricas/reporte";
import { proporcion } from "../src/components/admin/graficos";

/*
 * Las cifras del panel (src/lib/metricas) sin navegador: se calculan igual con los datos de
 * la base y con los de la demo, así que basta probarlas con la demo y con casos armados.
 */

test.describe("Métricas del panel", () => {
  test("decodifica las filas compactas de hechos_panel()", () => {
    const h = decodificar({
      reloj: { dia: "2026-12-01", minuto: 624, demo: true },
      desde: "2026-11-24",
      hasta: "2026-12-01",
      zonas: [["mesas", "Centro de mesas"]],
      unidades: [["mesas", "mesas", "Mesas compartidas", 40, false]],
      bloques: [["b10", "10:00", "12:00"]],
      personas: [["p1", "Startup", "Charlas", "recepcion", false, "VE", "2026-11-02", true]],
      reservas: [["p1", "mesas", "2026-12-01", "b10", "completada", 605, null, "2026-11-30", "qr"]],
      accesos: [["p1", "2026-12-01", 605, "entrada", "aprobado", "qr", 1.4, false, "Puerta", "t1"]],
      maquinas: [],
      usos: [],
      actividades: [],
      inscripciones: [],
      sesiones: [],
      capacitados: [],
      por_vencer: [],
    });
    expect(h.personas[0]).toMatchObject({ id: "p1", origen: "recepcion", pais: "VE", conCuenta: false });
    expect(h.reservas[0]).toMatchObject({ entrada: 605, salida: null, metodo: "qr" });
    expect(h.accesos[0]).toMatchObject({ minuto: 605, latencia: 1.4, terminal: "Puerta" });
  });

  test("personas dentro: la última marca del día manda y los rechazos no cuentan", () => {
    const a = (persona: string, minuto: number, sentido: "entrada" | "salida", resultado: AccesoH["resultado"] = "aprobado"): AccesoH => ({
      persona,
      dia: "2026-12-01",
      minuto,
      sentido,
      resultado,
      metodo: "qr",
      latencia: 1,
      enCola: false,
      terminal: null,
      turno: null,
    });
    const accesos = [a("ana", 600, "entrada"), a("ana", 700, "salida"), a("ana", 720, "entrada"), a("beto", 610, "entrada"), a("beto", 650, "salida"), a("eva", 630, "entrada", "sin_reserva"), a("fede", 640, "entrada", "excepcion")];
    expect(personasDentro(accesos, "2026-12-01", 800).sort()).toEqual(["ana", "fede"]);
    // A las 11:50 Ana ya había salido.
    expect(personasDentro(accesos, "2026-12-01", 710).sort()).toEqual(["fede"]);
  });

  test("Hoy con la demo: casi lleno, sin llegada después de la gracia, incidencias y máquinas", () => {
    const d = calcularHoy(hechosDemo(sumarDias(TODAY, -7), sumarDias(TODAY, 2)), vivoDemo());
    const mesas = d.grilla.find((z) => z.zona === "mesas")!;
    const b10 = mesas.celdas.find((c) => c.bloque === "b10")!;
    expect(b10.reservados).toBeGreaterThanOrEqual(b10.capacidad * 0.8);
    expect(b10.reservados).toBeLessThan(b10.capacidad);
    expect(b10.momento).toBe("actual");
    expect(d.bloqueActual?.id).toBe("b10");
    // 10:24: ya pasaron los 20 minutos de gracia del bloque de las 10:00.
    expect(d.porLlegar).toBe(0);
    expect(d.sinLlegada.length).toBeGreaterThan(0);
    expect(d.sinLlegada.every((p) => p.nombre !== "Persona")).toBe(true);
    expect(d.dentro.n).toBeGreaterThan(0);
    expect(d.distintas.hoy).toBeGreaterThan(0);
    expect(d.incidencias.flatMap((g) => g.filas).length).toBeGreaterThan(0);
    expect(d.maquinas.noDisponibles.map((m) => m.estado)).toContain("mantencion");
    expect(d.puerta.terminales.every((t) => t.enLinea)).toBe(true);
  });

  test("Tendencias: el sábado cierra a las 14:00 y la anticipación larga falla más", () => {
    const h = hechosDemo(sumarDias(TODAY, -83), TODAY);
    const p = { desde: sumarDias(TODAY, -83), hasta: TODAY };
    const sabado = mapaCalor(h, p).filas.find((f) => f.wd === 6)!;
    expect(sabado.celdas.find((c) => c.bloque === "b14")!.real).toBeNull();
    expect(sabado.celdas.find((c) => c.bloque === "b08")!.real).not.toBeNull();
    const ns = noShow(h, p).porAnticipacion;
    const tasa = (i: number) => ns[i].faltas / Math.max(1, ns[i].n);
    expect(tasa(3)).toBeGreaterThan(tasa(0));
    expect(visitas(h, p).personas).toBeGreaterThan(100);
  });

  test("Reporte: suprime los grupos de menos de 5 y no trae nombres", () => {
    expect(suprimir(0)).toBe(0);
    expect(suprimir(3)).toBe("menos de 5");
    expect(suprimir(5)).toBe(5);
    expect(proporcion(3, 12)).toBe("3 de 12");
    expect(proporcion(30, 120)).toBe("25 %");
    const mes = sumarDias(TODAY, -40).slice(0, 7);
    const h = hechosDemo(`${sumarDias(`${mes}-01`, -1).slice(0, 7)}-01`, TODAY);
    const r = calcularReporte(h, mes);
    expect(r.resumen.personas).toBeGreaterThan(0);
    for (const x of r.quienes.paises) expect(typeof x.value === "string" || x.value >= 5).toBe(true);
    const csv = filasCsv(r).flat().join(" ");
    expect(MEMBERS.slice(0, 50).some((m) => csv.includes(m.name))).toBe(false);
  });
});
