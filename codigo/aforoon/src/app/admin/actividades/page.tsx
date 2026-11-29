"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Pencil, Plus, Users, XCircle } from "lucide-react";
import { formatDay, formatMin } from "@/lib/data";
import { ERRORES_ACTIVIDAD, diaDe, horario, nombreTipo, type Actividad } from "@/lib/actividades";
import { supabase, toSantiago } from "@/lib/supabase";
import { Avatar, Button, Pill, TopBar, Wordmark, cx } from "@/components/ui";
import { IngresoAdmin } from "@/components/admin/ingreso-admin";
import { FormActividad } from "@/components/admin/form-actividad";
import { docDe, type PersonaVista } from "@/components/recepcion/persona";

/*
 * Gestión de actividades del Hub (migración 0015): crear, editar y cancelar charlas,
 * talleres y cursos, y ver quiénes se inscribieron. Solo con una cuenta de administración.
 */

const sumarDias = (dia: string, n: number) => {
  const [y, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export default function ActividadesAdminPage() {
  return <IngresoAdmin>{(demo) => (demo ? <SoloConCuenta /> : <Gestion />)}</IngresoAdmin>;
}

function SoloConCuenta() {
  return (
    <div className="min-h-dvh bg-ground">
      <TopBar title={<Wordmark sub="Actividades" />} />
      <p className="px-4 py-10 text-center text-[14px] text-muted">
        Las actividades se gestionan con una cuenta de administración.{" "}
        <Link href="/admin/actividades" className="underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}

type Inscrito = PersonaVista & { inscrita_at: string };

function Gestion() {
  const hoy = toSantiago(new Date().toISOString()).day;
  const [vista, setVista] = useState<"proximas" | "pasadas">("proximas");
  const [lista, setLista] = useState<Actividad[] | null>(null);
  const [editando, setEditando] = useState<Actividad | "nueva" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [inscritos, setInscritos] = useState<Inscrito[] | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");

  const cargar = useCallback(async () => {
    const [desde, hasta] = vista === "proximas" ? [hoy, sumarDias(hoy, 90)] : [sumarDias(hoy, -90), sumarDias(hoy, -1)];
    const { data, error: err } = await supabase.rpc("actividades_admin", { p_desde: desde, p_hasta: hasta });
    if (err) return setError(ERRORES_ACTIVIDAD[err.message] ?? "No pudimos cargar las actividades. Revisa la conexión.");
    const filas = (data ?? []) as Actividad[];
    setLista(vista === "pasadas" ? [...filas].reverse() : filas);
  }, [hoy, vista]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const verInscritos = async (id: string) => {
    if (abierta === id) return setAbierta(null);
    setAbierta(id);
    setInscritos(null);
    const { data } = await supabase.rpc("inscritos_actividad", { p_id: id });
    setInscritos((data ?? []) as Inscrito[]);
  };

  const cancelar = async (a: Actividad) => {
    setError(null);
    const { error: err } = await supabase.rpc("cancelar_actividad", { p_id: a.id, p_motivo: motivo });
    if (err) return setError(ERRORES_ACTIVIDAD[err.message] ?? "No se pudo cancelar.");
    setCancelando(null);
    setMotivo("");
    setAviso(`Cancelaste «${a.titulo}». Quienes estaban inscritos lo verán en la app.`);
    void cargar();
  };

  return (
    <div className="min-h-dvh bg-ground">
      <TopBar
        title={<Wordmark sub="Actividades" />}
        action={
          <Link href="/admin" className="topbar-link press inline-flex items-center gap-1.5">
            <ArrowLeft size={16} aria-hidden="true" /> Panel
          </Link>
        }
      />
      <main className="mx-auto flex max-w-[960px] flex-col gap-5 px-4 py-5 md:px-6 md:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[28px] leading-[1.22]">Charlas, talleres y cursos</h1>
            <p className="mt-1 text-[14px] text-muted">Lo que crees aquí aparece de inmediato en la app de los socios.</p>
          </div>
          {!editando && (
            <Button variant="primary" onClick={() => setEditando("nueva")}>
              <Plus size={16} aria-hidden="true" /> Nueva actividad
            </Button>
          )}
        </div>

        {aviso && (
          <p role="status" className="rounded-card bg-[var(--pill-positive-bg)] p-3 text-[14px] text-[var(--pill-positive-ink)]">
            {aviso}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-card bg-[var(--pill-negative-bg)] p-3 text-[14px] text-[var(--pill-negative-ink)]">
            {error}
          </p>
        )}

        {editando && (
          <FormActividad
            key={editando === "nueva" ? "nueva" : editando.id}
            actividad={editando === "nueva" ? undefined : editando}
            hoy={hoy}
            onCancelar={() => setEditando(null)}
            onGuardada={(texto) => {
              setEditando(null);
              setAviso(texto);
              void cargar();
            }}
          />
        )}

        <div className="toggle self-start" role="tablist" aria-label="Periodo">
          {(
            [
              ["proximas", "Próximas"],
              ["pasadas", "Pasadas"],
            ] as const
          ).map(([id, texto]) => (
            <button key={id} type="button" role="tab" aria-selected={vista === id} onClick={() => setVista(id)} className="toggle-option press">
              {texto}
            </button>
          ))}
        </div>

        <ul className="flex flex-col gap-3" aria-label="Lista de actividades">
          {!lista && <li className="text-[14px] text-muted">Cargando…</li>}
          {lista?.length === 0 && <li className="text-[14px] text-muted">{vista === "proximas" ? "No hay actividades programadas." : "No hubo actividades en los últimos 90 días."}</li>}
          {lista?.map((a) => {
            const cancelada = a.estado === "cancelada";
            const futura = new Date(a.inicio).getTime() > Date.now();
            return (
              <li key={a.id} className="rounded-card border border-border bg-surface p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="num w-[88px] flex-none text-[13px]">
                    <p className="font-medium capitalize">{formatDay(diaDe(a), "short")}</p>
                    <p className="text-muted">{horario(a)}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] text-muted">
                      {nombreTipo(a.tipo)} · {a.gratuita ? "Gratis" : a.precio || "Pagado"}
                    </p>
                    <p className={cx("text-[16px] font-medium leading-[1.3]", cancelada && "text-muted line-through")}>{a.titulo}</p>
                    <p className="text-[13px] text-muted">
                      {a.lugar}
                      {a.responsable && <> · {a.responsable}</>}
                    </p>
                    {cancelada && a.motivo_cancelacion && <p className="mt-1 text-[13px] text-muted">Motivo: {a.motivo_cancelacion}</p>}
                  </div>
                  <div className="flex flex-col items-end gap-1 text-right">
                    {cancelada ? <Pill tone="negative">Cancelada</Pill> : a.inscritos >= a.capacidad ? <Pill tone="warning">Llena</Pill> : null}
                    <p className="num text-[14px]">
                      {a.inscritos}
                      <span className="text-muted"> / {a.capacidad} inscritos</span>
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button onClick={() => void verInscritos(a.id)} aria-expanded={abierta === a.id} aria-label={`Inscritos en ${a.titulo}`}>
                    <Users size={16} aria-hidden="true" /> Inscritos ({a.inscritos})
                  </Button>
                  {!cancelada && futura && (
                    <>
                      <Button onClick={() => setEditando(a)} aria-label={`Editar ${a.titulo}`}>
                        <Pencil size={16} aria-hidden="true" /> Editar
                      </Button>
                      <Button onClick={() => setCancelando(cancelando === a.id ? null : a.id)} aria-label={`Cancelar ${a.titulo}`}>
                        <XCircle size={16} aria-hidden="true" /> Cancelar actividad
                      </Button>
                    </>
                  )}
                </div>

                {cancelando === a.id && (
                  <div className="mt-3 flex flex-col gap-2 rounded-card bg-raised p-3" role="group" aria-label={`Confirmar cancelación de ${a.titulo}`}>
                    <label htmlFor={`motivo-${a.id}`} className="text-[13px] font-medium">
                      Motivo (lo ven los inscritos)
                    </label>
                    <input id={`motivo-${a.id}`} className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} />
                    <div className="flex flex-wrap gap-2">
                      <Button variant="primary" onClick={() => void cancelar(a)}>
                        Sí, cancelar actividad
                      </Button>
                      <Button onClick={() => setCancelando(null)}>Volver</Button>
                    </div>
                  </div>
                )}

                {abierta === a.id && (
                  <div className="mt-3 rounded-card bg-raised p-3">
                    {!inscritos && <p className="text-[13px] text-muted">Cargando…</p>}
                    {inscritos?.length === 0 && <p className="text-[13px] text-muted">Aún no hay inscritos.</p>}
                    {inscritos && inscritos.length > 0 && (
                      <ol className="flex flex-col gap-2" aria-label={`Lista de inscritos en ${a.titulo}`}>
                        {inscritos.map((p, i) => {
                          const t = toSantiago(p.inscrita_at);
                          return (
                            <li key={p.persona_id} className="flex items-center gap-3">
                              <span className="num w-6 text-right text-[12px] text-muted">{i + 1}</span>
                              <Avatar name={p.nombre} hue={p.tono} size={28} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[14px]">{p.nombre}</p>
                                <p className="num text-[12px] text-muted">{docDe(p)}</p>
                              </div>
                              <span className="num text-[12px] text-muted">
                                {formatDay(t.day, "short")} {formatMin(t.min)}
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
