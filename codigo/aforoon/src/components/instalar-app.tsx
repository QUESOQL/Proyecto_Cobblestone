"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import {
  iniciarInstalacion,
  leerInstalacion,
  leerInstalacionServidor,
  pedirInstalacion,
  suscribirInstalacion,
} from "@/lib/instalar";
import { Sheet, cx } from "@/components/ui";

/** Registra el service worker y escucha el aviso de instalación desde que abre la app. Va en el layout raíz. */
export function AppInstalable() {
  useEffect(() => {
    iniciarInstalacion();
    // En desarrollo no: estorbaría a la recarga en caliente.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);
  return null;
}

/** "android": Chrome dio el aviso y se abre su diálogo. "ios": se muestran los pasos. "nada": no se ofrece. */
function useInstalar(): "android" | "ios" | "nada" {
  useEffect(iniciarInstalacion, []);
  const { pedido, instalada, ios } = useSyncExternalStore(suscribirInstalacion, leerInstalacion, leerInstalacionServidor);
  if (instalada) return "nada";
  if (pedido) return "android";
  return ios ? "ios" : "nada";
}

const OCULTO = "aforoon-instalar-oculto";

type Props = {
  /** "tarjeta": aviso en /inicio que se puede cerrar. "boton": botón suelto (portada). */
  variante: "tarjeta" | "boton";
  className?: string;
};

export function InstalarApp({ variante, className }: Props) {
  const modo = useInstalar();
  const [pasos, setPasos] = useState(false);
  const [oculto, setOculto] = useState(true);

  useEffect(() => setOculto(localStorage.getItem(OCULTO) === "1"), []);

  if (modo === "nada" || (variante === "tarjeta" && oculto)) return null;

  const instalar = () => (modo === "android" ? void pedirInstalacion() : setPasos(true));
  const cerrar = () => {
    localStorage.setItem(OCULTO, "1");
    setOculto(true);
  };

  return (
    <>
      {variante === "tarjeta" ? (
        <div className={cx("flex items-center gap-3 rounded-card border border-border p-4", className)}>
          <img src="/icons/icon-192.png" alt="" width={40} height={40} className="size-10 flex-none rounded-[10px]" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-medium">Instala AforoON</p>
            <p className="text-[12px] text-muted">Ábrela desde tu pantalla de inicio.</p>
          </div>
          <button type="button" onClick={instalar} className="press h-9 flex-none rounded-control bg-primary px-3 text-[13px] font-medium text-white">
            Instalar
          </button>
          <button type="button" onClick={cerrar} aria-label="No mostrar de nuevo" className="press -mr-2 grid size-9 flex-none place-items-center text-muted">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={instalar}
          className={cx("press inline-flex h-11 items-center gap-2 self-start rounded-control border border-border px-4 text-[14px] font-medium", className)}
        >
          <Download size={17} aria-hidden="true" /> Instalar la app
        </button>
      )}

      <Sheet open={pasos} onClose={() => setPasos(false)} title="Instalar en iPhone">
        <h2 className="text-[18px] font-medium">Instalar en iPhone</h2>
        <p className="mt-1 text-[13px] text-muted">En Safari, en tres pasos:</p>
        <ol className="mt-4 space-y-3 text-[14px]">
          <li className="flex items-center gap-3">
            <Share size={20} aria-hidden="true" className="flex-none" />
            <span>
              Toca <b className="font-medium">Compartir</b> en la barra de Safari.
            </span>
          </li>
          <li className="flex items-center gap-3">
            <SquarePlus size={20} aria-hidden="true" className="flex-none" />
            <span>
              Elige <b className="font-medium">Agregar a inicio</b>. Si no aparece, desliza la lista hacia abajo.
            </span>
          </li>
          <li className="flex items-center gap-3">
            <img src="/icons/icon-192.png" alt="" width={20} height={20} className="size-5 flex-none rounded-[5px]" />
            <span>
              Toca <b className="font-medium">Agregar</b>. AforoON queda en tu pantalla de inicio.
            </span>
          </li>
        </ol>
        <button type="button" onClick={() => setPasos(false)} className="press mt-5 h-11 w-full rounded-control bg-primary text-[14px] font-medium text-white">
          Entendido
        </button>
      </Sheet>
    </>
  );
}
