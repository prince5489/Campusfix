import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  async rewrites() {
    const origin = process.env.API_ORIGIN;
    return origin ? [{ source: "/api/v1/:path*", destination: origin + "/api/v1/:path*" }] : [];
  },
  devIndicators: false,
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ["@campusfix/shared"],
};

export default nextConfig;
