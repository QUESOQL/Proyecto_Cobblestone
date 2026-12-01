import type { Metadata } from "next";

// El panel se instala como app aparte (public/panel.webmanifest): abre directo en /admin.
// En panel.aforoon.com además tiene su propia sesión (src/middleware.ts).
export const metadata: Metadata = {
  manifest: "/panel.webmanifest",
  appleWebApp: { capable: true, title: "Panel", statusBarStyle: "black" },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
