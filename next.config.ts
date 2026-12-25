import type { NextConfig } from "next";

import { version } from "./package.json";

// The map needs OpenStreetMap tiles and its own inline styles/scripts
// (Next.js hydration, Tailwind); nothing else is loaded from the network.
// Dev-only additions: Turbopack/React's dev-mode debugging uses eval(), and
// the HMR client needs a websocket back to the dev server — neither applies
// to a production build, so both are kept out of the deployed policy.
//
// `script-src` keeps 'unsafe-inline' on purpose. The alternative is a nonce per
// request, which takes a proxy.ts and rendering every page on demand; the app
// never renders HTML it was given, so there is little for it to stop here.
const isDev = process.env.NODE_ENV === "development";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://tile.openstreetmap.org",
  `connect-src 'self'${isDev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
  "font-src 'self' data:",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self)",
  },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
  {
    // Only takes effect over HTTPS; harmless on plain HTTP deployments.
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  // The about dialog shows the version, and package.json is where it is
  // actually set. Inlining it at build time keeps the number in one place
  // rather than in two that drift apart across a release.
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
  },
  reactCompiler: true,
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;

