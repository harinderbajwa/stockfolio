import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No other site may show ours inside its own page, and links out don't tell where someone came from:
  // some addresses hold a one-time key, such as the link that stops an email.
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000" },
    ],
  }],
  // Price snapshots live outside /public so only signed-in users can read them.
  // Make sure they ship with the serverless function that serves them.
  outputFileTracingIncludes: {
    "/api/prices/[symbol]": ["./data/prices/**/*"],
    "/api/portfolio/signals": ["./data/prices/**/*"],
    "/api/company/[symbol]": ["./data/company-rating/**/*"],
    "/api/insiders/[symbol]": ["./data/company-rating/**/*"],
    "/api/tip/[symbol]": ["./data/company-rating/**/*", "./data/past-cases.json", "./data/prices/**/*"],
    "/api/similar/[symbol]": ["./data/company-rating/**/*", "./data/past-cases.json"],
    "/api/portfolio/inside": ["./data/fund-holdings.json"],
    "/api/about/[symbol]": ["./data/company-rating/**/*"],
    "/api/cron/plans": ["./data/company-rating/**/*"],
    "/api/cron/record": ["./data/company-rating/**/*"],
    "/admin/record": ["./data/company-rating/**/*"],
    "/api/portfolio/ask": ["./data/fund-holdings.json"],
    "/find": ["./data/company-rating/**/*"],
    "/api/cron/scorecard": ["./data/company-rating/**/*"],
    "/admin": ["./data/company-rating/**/*"],
    "/admin/outlooks": ["./data/outlooks/**/*"],
  },
};

export default nextConfig;
