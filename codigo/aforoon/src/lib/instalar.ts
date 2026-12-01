/*
 * AforoON como app instalable (PWA). Chrome en Android avisa con beforeinstallprompt que la
 * app se puede instalar; ese evento llega una sola vez y a veces antes de que se monte el botón,
 * así que se escucha desde el inicio (AppInstalable, en el layout raíz) y se guarda aquí.
 * Safari en iPhone no tiene ese evento: se instala desde Compartir → Agregar a inicio.
 */

export interface PedidoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface EstadoInstalacion {
  /** El aviso de Chrome guardado; nulo si el navegador no lo dio (o ya se usó). */
  pedido: PedidoInstalacion | null;
  /** Abierta como app (pantalla completa) o recién instalada. */
  instalada: boolean;
  /** iPhone o iPad: se muestran los pasos de Compartir. */
  ios: boolean;
}

/** En el servidor no se sabe nada del dispositivo: no se muestra el botón. */
const EN_SERVIDOR: EstadoInstalacion = { pedido: null, instalada: true, ios: false };

let estado: EstadoInstalacion = EN_SERVIDOR;
let iniciado = false;
const oyentes = new Set<() => void>();

function cambiar(parte: Partial<EstadoInstalacion>) {
  estado = { ...estado, ...parte };
  oyentes.forEach((avisar) => avisar());
}

function abiertaComoApp(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia("(display-mode: standalone)").matches;
}

function esIos(): boolean {
  // El iPad con iPadOS se presenta como Mac: se distingue por la pantalla táctil.
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Empieza a escuchar los avisos del navegador. Se puede llamar varias veces. */
export function iniciarInstalacion(): void {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  cambiar({ instalada: abiertaComoApp(), ios: esIos() });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // sin la barra propia de Chrome: se ofrece con el botón de la app
    cambiar({ pedido: e as PedidoInstalacion });
  });
  window.addEventListener("appinstalled", () => cambiar({ pedido: null, instalada: true }));
}

export function suscribirInstalacion(avisar: () => void): () => void {
  oyentes.add(avisar);
  return () => oyentes.delete(avisar);
}

export const leerInstalacion = (): EstadoInstalacion => estado;
export const leerInstalacionServidor = (): EstadoInstalacion => EN_SERVIDOR;

/** Abre el diálogo de instalación de Chrome. El aviso sirve una sola vez. */
export async function pedirInstalacion(): Promise<void> {
  const { pedido } = estado;
  if (!pedido) return;
  cambiar({ pedido: null });
  await pedido.prompt();
  const { outcome } = await pedido.userChoice;
  if (outcome === "accepted") cambiar({ instalada: true });
}
