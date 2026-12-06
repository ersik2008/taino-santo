import type { NextConfig } from "next";
import path from "node:path";

const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Content-Security-Policy", value: [
        "default-src 'self'", "base-uri 'self'", "object-src 'none'", "form-action 'self'",
        "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://t.me",
        "script-src 'self' 'unsafe-inline' https://telegram.org" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
        "style-src 'self' 'unsafe-inline'", "font-src 'self'",
        "img-src 'self' data: blob: https://*.supabase.co", "media-src 'self' blob: https://*.supabase.co",
        "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://telegram.org" + (process.env.NODE_ENV === "development" ? " ws://localhost:* ws://127.0.0.1:*" : ""),
        "frame-src 'self' https://oauth.telegram.org https://web.telegram.org", "worker-src 'self' blob:"
      ].join("; ") },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
      ...(process.env.APP_URL?.startsWith("https:") ? [{key:"Strict-Transport-Security",value:"max-age=31536000"}] : [])
    ] }];
  }
};

export default config;
