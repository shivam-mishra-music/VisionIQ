import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  devIndicators: false,
  poweredByHeader: false,
};

export default config;
