import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: { root: process.cwd() },
  // Scan Bill sends a (browser-shrunk) photo to a server action.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async redirects() {
    return [{ source: "/", destination: "/admin", permanent: false }];
  },
};

export default nextConfig;
