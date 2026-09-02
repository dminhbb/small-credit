import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Produces .next/standalone: a self-contained server bundle (only the
  // node_modules each page actually needs) that can be copied to another
  // machine and run with `node server.js`, without an `npm install` there.
  // See scripts/build-portable.mjs for the full packaging step.
  output: "standalone",
};

export default nextConfig;
