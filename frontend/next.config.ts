import type { NextConfig } from "next";

const api = process.env.API_URL ?? "http://localhost:8080";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  // The browser only ever talks to this origin. The session cookie stays first-party and there is no CORS to get wrong.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  // Addresses from before, still in mails and bookmarks.
  async redirects() {
    return [
      ...["/checks", "/controls"].flatMap((was) => [{ source: was, destination: "/guardrails", permanent: true }, { source: `${was}/:id`, destination: "/guardrails/:id", permanent: true }]),
      { source: "/posture/standards", destination: "/posture", permanent: true },
      { source: "/alerts", destination: "/notifications/alerts", permanent: true }, { source: "/behaviour", destination: "/genome", permanent: true }, { source: "/behaviour/:id", destination: "/genome/:id", permanent: true },
    ];
  },
  async headers() {
    const csp = [
      "default-src 'self'",
      // Next.js writes small inline scripts for hydration; everything else must come from this origin.
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self'${process.env.NODE_ENV === "development" ? " ws:" : ""}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      { source: "/:path*", headers: [...common, { key: "Content-Security-Policy", value: csp }, { key: "X-Frame-Options", value: "DENY" }] },
    ];
  },
};

export default nextConfig;
