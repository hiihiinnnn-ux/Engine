import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  async rewrites() {
    if (!process.env.VERCEL) return [];
    const backend = process.env.ENGINE_PUBLIC_URL;
    if (!backend || new URL(backend).protocol !== "https:") return [];
    const origin = new URL(backend).origin;
    return [
      "/health/live",
      "/health/ready",
      "/openapi.json",
      "/v1/chat/completions",
      "/v1/capabilities",
    ].map((source) => ({ source, destination: origin + source }));
  },
};
export default config;
