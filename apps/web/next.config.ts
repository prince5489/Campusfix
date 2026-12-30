import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  async headers() {
    return [{
      source: "/CampusFix.apk",
      headers: [
        { key: "Content-Type", value: "application/vnd.android.package-archive" },
        { key: "Content-Disposition", value: 'attachment; filename="CampusFix.apk"' },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }];
  },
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
