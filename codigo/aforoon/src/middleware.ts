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

export function middleware(req: NextRequest) {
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
