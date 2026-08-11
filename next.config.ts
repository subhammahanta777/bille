import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit a self-contained `.next/standalone` server (only the node_modules
  // this app actually reaches, not the full tree) — see Dockerfile, which
  // copies just that output plus `.next/static` and `public` into the
  // runtime image instead of shipping node_modules wholesale.
  output: "standalone",
};

export default nextConfig;
