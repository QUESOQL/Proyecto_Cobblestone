import type { Metadata } from "next";

// La tablet del guardia instala el terminal aparte: abre directo en /recepcion (public/recepcion.webmanifest).
export const metadata: Metadata = {
  manifest: "/recepcion.webmanifest",
  appleWebApp: { capable: true, title: "Recepción", statusBarStyle: "black" },
};

export default function RecepcionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
