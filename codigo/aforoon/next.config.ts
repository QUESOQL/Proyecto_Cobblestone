import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Las pruebas abren aforoon.localhost y sus subdominios panel. y recepcion. (src/middleware.ts):
  // en desarrollo Next solo sirve sus archivos a orígenes permitidos.
  allowedDevOrigins: ["*.localhost", "*.aforoon.localhost"],
  // En desarrollo, las pruebas escriben capturas y resultados dentro del proyecto. Si el
  // servidor las vigila, se recompila a mitad de una petición y a veces responde 500
  // ("Unexpected end of JSON input"). Esas carpetas no son código: no se vigilan.
  webpack(config, { dev }) {
    if (dev) {
      config.watchOptions = {
        ...config.watchOptions,
        ignored: ["**/node_modules/**", "**/.git/**", "**/.next/**", "**/tests/**", "**/test-results/**", "**/.playwright-mcp/**", "**/firmware/**", "**/assets/**"],
      };
    }
    return config;
  },
};

export default nextConfig;
