import { CloudOff, Wifi } from "lucide-react";
import { formatMin } from "@/lib/data";
import { toSantiago } from "@/lib/supabase";

/** Aviso de conexión: solo aparece sin internet o mientras se sube lo que quedó en cola. */
export function EstadoConexion({ enLinea, copia, enCola, sincronizando, descartados }: { enLinea: boolean; copia: { generada_at: string } | null; enCola: number; sincronizando: boolean; descartados: number }) {
  const accesos = (n: number) => `${n} ${n === 1 ? "acceso" : "accesos"}`;
  if (enLinea && !enCola && !descartados) return null;
  if (enLinea) {
    return (
      <p role="status" className="mb-4 flex items-center gap-2 rounded-card border border-border bg-surface px-4 py-3 text-[14px]">
        <Wifi size={16} aria-hidden="true" className="flex-none" />
        {enCola
          ? `${sincronizando ? "Subiendo" : "Por subir"}: ${accesos(enCola)} registrados sin internet.`
          : `Volvió la conexión. ${accesos(descartados)} sin internet no se pudieron subir (eran de otro día o con datos inválidos).`}
      </p>
    );
  }
  return (
    <div role="status" className="mb-4 flex items-start gap-2 rounded-card bg-[var(--pill-warning-bg)] px-4 py-3 text-[14px] text-[var(--pill-warning-ink)]">
      <CloudOff size={16} aria-hidden="true" className="mt-0.5 flex-none" />
      <p>
        <span className="font-medium">Sin internet.</span>{" "}
        {copia
          ? `Se valida con la copia del día (descargada a las ${formatMin(toSantiago(copia.generada_at).min)}). ${enCola ? `${accesos(enCola)} en cola: se suben solos` : "Los accesos se guardan y se suben solos"} cuando vuelva la conexión.`
          : "No hay copia del día en este teléfono: no se puede validar hasta que vuelva la conexión."}
      </p>
    </div>
  );
}
