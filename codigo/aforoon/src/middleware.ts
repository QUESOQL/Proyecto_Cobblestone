import { NextResponse, type NextRequest } from "next/server";

/*
 * Una app instalable por subdominio, cada una con su propia sesión (el navegador no comparte
 * cookies ni almacenamiento entre orígenes): así un mismo teléfono tiene abiertas la cuenta del
 * socio (aforoon.com), la del terminal (recepcion.aforoon.com) y la del admin (panel.aforoon.com).
 * En un subdominio solo se abre su app; las demás rutas van a su dominio. El dominio principal
 * (y aforo-on.vercel.app, localhost) sigue abriendo todo como antes.
 */
const APPS = { recepcion: "/recepcion", panel: "/admin" } as const;
type App = keyof typeof APPS;

function esApp(nombre: string): nombre is App {
  return Object.hasOwn(APPS, nombre);
}

/** La app de una ruta; nula para las páginas del socio y la portada. */
function appDeRuta(ruta: string): App | null {
  for (const app of Object.keys(APPS) as App[]) {
    const base = APPS[app];
    if (ruta === base || ruta.startsWith(`${base}/`)) return app;
  }
  return null;
}

/*
 * Acceso privado: el sitio es un prototipo académico, no un servicio del Hub. Si en Vercel está la
 * variable ACCESO_PRIVADO ("usuario:clave"), toda página pide esas credenciales (HTTP Basic). Sin
 * la variable (desarrollo y pruebas) el sitio queda abierto como antes.
 */
// Tolera lo que suele colarse al pegar en Vercel: espacios, saltos de línea y comillas.
const ACCESO = (process.env.ACCESO_PRIVADO ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
// Sin "usuario:" en la variable, basta la clave (el usuario puede ser cualquiera).
const SOLO_CLAVE = !ACCESO.includes(":");
const NO_INDEXAR = "noindex, nofollow";

/** Compara sin cortar en la primera diferencia, para no dar pistas por el tiempo de respuesta. */
function iguales(a: string, b: string): boolean {
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return dif === 0;
}

function autorizado(req: NextRequest): boolean {
  const cabecera = req.headers.get("authorization") ?? "";
  if (!cabecera.startsWith("Basic ")) return false;
  try {
    // El navegador manda "usuario:clave" en UTF-8 y en base64; se decodifica para aceptar tildes y ñ.
    const bytes = Uint8Array.from(atob(cabecera.slice(6).trim()), (c) => c.charCodeAt(0));
    const dado = new TextDecoder().decode(bytes);
    if (!SOLO_CLAVE) return iguales(dado.trim(), ACCESO);
    return iguales(dado.slice(dado.indexOf(":") + 1).trim(), ACCESO);
  } catch {
    return false; // base64 mal formado
  }
}

function sinAcceso(): NextResponse {
  return new NextResponse("AforoON es un prototipo académico y no está abierto al público.", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="AforoON", charset="UTF-8"',
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": NO_INDEXAR,
    },
  });
}

export function middleware(req: NextRequest) {
  if (ACCESO && !autorizado(req)) return sinAcceso();
  const respuesta = dirigir(req);
  respuesta.headers.set("X-Robots-Tag", NO_INDEXAR);
  return respuesta;
}

function dirigir(req: NextRequest): NextResponse {
  const host = req.headers.get("host") ?? "";
  const sub = host.split(".")[0];
  if (!esApp(sub)) return NextResponse.next();

  const { pathname, search, protocol } = req.nextUrl;
  if (pathname === "/") return NextResponse.redirect(new URL(`${APPS[sub]}${search}`, `${protocol}//${host}`));

  const destino = appDeRuta(pathname);
  if (destino === sub) return NextResponse.next();

  const principal = host.slice(sub.length + 1);
  const otroHost = destino ? `${destino}.${principal}` : principal;
  return NextResponse.redirect(new URL(`${pathname}${search}`, `${protocol}//${otroHost}`));
}

// Solo páginas: sin los archivos de Next ni los públicos (íconos, manifiestos, sw.js).
export const config = { matcher: ["/((?!_next/|.*\\..*).*)"] };
