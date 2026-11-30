import { formatMin } from "@/lib/data";
import { toSantiago } from "@/lib/supabase";
import type { Resultado, Sentido } from "@/lib/sin-internet";
import { Pill } from "@/components/ui";
import { COPIA } from "./textos-acceso";

export interface AccesoReciente {
  id: string;
  ocurrido_at: string;
  sentido: Sentido;
  resultado: Resultado;
  metodo: string;
  nombre: string;
  /** Validado sin internet y todavía sin subir. */
  en_cola?: boolean;
}

/** Los últimos accesos del día, con los que esperan subirse arriba. */
export function RegistroAccesos({ ultimos }: { ultimos: AccesoReciente[] | null }) {
  return (
  <section aria-labelledby="registro-titulo">
    <h2 id="registro-titulo" className="text-[18px]">
      Registro de accesos
    </h2>
    <ul className="mt-2 overflow-hidden rounded-card border border-border bg-surface">
      {ultimos?.length === 0 && <li className="px-4 py-5 text-[13px] text-muted">Aún no hay accesos hoy.</li>}
      {ultimos?.map((a) => (
        <li key={a.id} className="flex items-center gap-3 border-b border-rule px-4 py-2.5 last:border-b-0">
          <span className="num w-11 flex-none text-[13px] text-muted">{formatMin(toSantiago(a.ocurrido_at).min)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{a.nombre}</p>
            <p className="text-[12px] text-muted">
              {a.sentido === "entrada" ? "Entrada" : "Salida"} · {a.metodo.toUpperCase()}
              {a.en_cola && " · sin subir"}
            </p>
          </div>
          <Pill tone={COPIA[a.resultado].tono}>{a.resultado === "aprobado" ? "OK" : a.resultado === "excepcion" ? "Excepción" : "Denegado"}</Pill>
        </li>
      ))}
    </ul>
  </section>
  );
}
