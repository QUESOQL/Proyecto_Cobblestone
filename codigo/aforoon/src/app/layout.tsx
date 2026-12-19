import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { AppInstalable } from "@/components/instalar-app";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "AforoON",
  description: "Control de aforo, reservas y check-in con carnet para el hub de coworking de Providencia.",
  applicationName: "AforoON",
  // Prototipo académico: que los buscadores no lo muestren como un servicio real del Hub.
  robots: { index: false, follow: false },
  // App instalable del socio (public/manifest.webmanifest): abre a pantalla completa en /inicio.
  // /recepcion lo reemplaza por el suyo (src/app/recepcion/layout.tsx).
  manifest: "/manifest.webmanifest",
  // Instalada en iPhone: se abre a pantalla completa con la barra de estado negra (el contenido queda debajo).
  appleWebApp: { capable: true, title: "AforoON", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-CL">
      <body className={`${inter.variable} antialiased`}>
        {children}
        <AppInstalable />
        {/* Visitas y páginas vistas en Vercel (sin cookies ni datos personales). */}
        <Analytics />
      </body>
    </html>
  );
}
