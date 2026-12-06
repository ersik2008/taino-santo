import "server-only";
import { createHmac } from "node:crypto";
import type { Database } from "./exchange";

export class RateLimitError extends Error {
  constructor(public retryAfter: number) { super("rate_limited"); }
}

export function clientAddress(request: Request) {
  return process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "unknown" : "local";
}

export async function guard(db: Database, scope: string, subject: string, max: number, seconds: number, actor: string | null = null, consent = false) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw Error("setup");
  const key = createHmac("sha256",secret).update(scope + ":" + subject).digest("hex");
  const {data,error} = await db.rpc("taino_guard",{actor,scope,subject:key,max_hits:max,window_seconds:seconds,require_consent:consent});
  if (error) throw Error(error.code === "P0001" && error.message === "privacy_required" ? "privacy_required" : "unavailable");
  if (!data.allowed) throw new RateLimitError(Math.max(1,Number(data.retryAfter) || seconds));
}
