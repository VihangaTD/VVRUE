import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Extra origins for self-hosted or mocked services (e.g. the e2e Cloudinary mock). */
function extraOrigins() {
  const origins = new Set<string>();
  const cloudinary = process.env.CLOUDINARY_API_BASE_URL;
  if (cloudinary) {
    try {
      const origin = new URL(cloudinary).origin;
      if (origin !== "https://api.cloudinary.com") origins.add(origin);
    } catch {
      // Invalid values are reported by env validation.
    }
  }
  return [...origins].join(" ");
}

/**
 * Content-Security-Policy. Nonces aren't used because they rule out static
 * and partially prerendered pages (see Next.js CSP guide); instead the policy
 * limits where scripts, frames, and connections may come from: this site,
 * Stripe (card payments), PayPal (PayPal button), and Cloudinary (media and
 * direct uploads). Violations are reported to /api/csp-report.
 */
function contentSecurityPolicy() {
  const extra = extraOrigins();
  const stripe = "https://js.stripe.com https://*.js.stripe.com https://*.stripe.com";
  const paypal = "https://*.paypal.com https://*.paypalobjects.com";
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval' " : ""}${stripe} ${paypal}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://res.cloudinary.com https://*.stripe.com ${paypal} ${extra}`,
    `media-src 'self' blob: https://res.cloudinary.com ${extra}`,
    "font-src 'self' data:",
    `connect-src 'self' https://api.cloudinary.com https://api.stripe.com https://*.stripe.com ${paypal} ${extra}${isDev ? " ws: wss:" : ""}`,
    `frame-src 'self' ${stripe} https://hooks.stripe.com ${paypal}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${paypal}`,
    "frame-ancestors 'none'",
    "report-uri /api/csp-report",
  ];
  return directives.map((directive) => directive.replace(/\s+/g, " ").trim()).join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Catalog URLs moved in the catalog stage; keep old links and bookmarks working.
  async redirects() {
    return [
      { source: "/new", destination: "/new-arrivals", permanent: true },
      { source: "/shop/tees", destination: "/collections/t-shirts", permanent: true },
      { source: "/collections/tees", destination: "/collections/t-shirts", permanent: true },
      { source: "/shop/:slug", destination: "/collections/:slug", permanent: true },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
