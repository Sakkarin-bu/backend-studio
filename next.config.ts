import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["@libsql/client", "pg", "mysql2"],
  // The SQLite WASM binary lives in /public/sqlite3.wasm (copied on install by
  // scripts/copy-sqlite-wasm.mjs). The worker loads it via `locateFile`, so the
  // bundler never needs to resolve the binary itself.
  async headers() {
    return [
      {
        source: "/mock-sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/sqlite3.wasm",
        headers: [
          { key: "Content-Type", value: "application/wasm" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
};

export default nextConfig;
