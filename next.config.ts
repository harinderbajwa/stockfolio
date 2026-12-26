import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Price snapshots live outside /public so only signed-in users can read them.
  // Make sure they ship with the serverless function that serves them.
  outputFileTracingIncludes: {
    "/api/prices/[symbol]": ["./data/prices/**/*"],
    "/api/portfolio/signals": ["./data/prices/**/*"],
    "/api/company/[symbol]": ["./data/company-rating/**/*"],
    "/api/similar/[symbol]": ["./data/company-rating/**/*", "./data/past-cases.json"],
    "/api/portfolio/inside": ["./data/fund-holdings.json"],
    "/api/about/[symbol]": ["./data/company-rating/**/*"],
    "/api/cron/plans": ["./data/company-rating/**/*"],
    "/api/cron/record": ["./data/company-rating/**/*"],
    "/admin/record": ["./data/company-rating/**/*"],
    "/admin/outlooks": ["./data/outlooks/**/*"],
  },
};

export default nextConfig;
