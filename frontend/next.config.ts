import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  // Addresses from before, still in mails and bookmarks.
  async redirects() {
    return [
      ...["/checks", "/controls"].flatMap((was) => [{ source: was, destination: "/guardrails", permanent: true }, { source: `${was}/:id`, destination: "/guardrails/:id", permanent: true }]),
      { source: "/posture/standards", destination: "/posture", permanent: true },
      { source: "/genome/unusual", destination: "/genome?show=unusual", permanent: true }, { source: "/genome/sign-ins", destination: "/genome?show=sign-ins", permanent: true },
      { source: "/investigations/:id", destination: "/investigations?case=:id", permanent: false },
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
      // Large log files may go straight from the browser to the store of the assessment service: only to this address, and only if it is given.
      `connect-src 'self'${process.env.ASSESSMENT_S3_ORIGIN ? ` ${process.env.ASSESSMENT_S3_ORIGIN}` : ""}${process.env.NODE_ENV === "development" ? " ws:" : ""}`,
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
