
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { sameOrigin } from "./http";

export function authConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

export async function session() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("setup");
  const jar = await cookies();
  const embedded = jar.get("taino-mini-app")?.value === "1" && process.env.APP_URL?.startsWith("https://");
  const policy = { secure: Boolean(process.env.APP_URL?.startsWith("https:")), ...(embedded ? { sameSite:"none" as const,partitioned:true } : {}) };
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: list => list.forEach(({ name, value, options }) => jar.set(name, value, { ...options, ...policy, httpOnly: true }))
    }
  });
}

export function service() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("setup");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, options) => fetch(url, { ...options, cache: "no-store" }) }
  });
}

export async function currentUser() {
  if (!authConfigured()) return null;
  const { data, error } = await (await session()).auth.getUser();
  if (error && error.status !== undefined && ![400, 401, 403, 404].includes(error.status)) throw new Error("unavailable");
  return data.user ?? null;
}

export async function userId() {
  return (await currentUser())?.id ?? null;
}

export function originFor(request: Request) {
  return new URL(process.env.APP_URL || request.url).origin;
}

export function validOrigin(request: Request) {
  return sameOrigin(request,originFor(request));
}

export const privateHeaders = { "Cache-Control": "private, no-store", "Vary": "Cookie" };
