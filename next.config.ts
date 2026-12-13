import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Framing is controlled in middleware with a per-employee CSP
  // frame-ancestors policy, which X-Frame-Options cannot express.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), geolocation=(), microphone=(self)",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep the browser's origin on auth redirects. Next's default normalizer
  // rewrites 127.0.0.1 to localhost and strands the original session cookies.
  skipMiddlewareUrlNormalize: true,
  // Five MiB of file content plus the multipart form and action metadata.
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
