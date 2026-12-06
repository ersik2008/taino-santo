
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { originFor, privateHeaders, session, validOrigin } from "@/server/supabase";
import { service } from "@/server/supabase";
import { setTelegramSession } from "@/server/telegram-auth";
import { PRIVACY_VERSION } from "@/privacy";

type Route = { params: Promise<{ action: string }> };

function destination(value: string | null) {
  return value && /^\/(create|invite\/\d{6}|groups\/[a-f0-9-]{36})$/.test(value) ? value : "/";
}

export async function GET(request: Request, { params }: Route) {
  const { action } = await params;
  const { searchParams } = new URL(request.url);
  const origin = originFor(request);
  const next = destination(action === "callback" ? (await cookies()).get("taino-auth-next")?.value ?? null : searchParams.get("next"));
  const bounce = (error = false) => {
    const response = NextResponse.redirect(new URL(next + (error ? "?authError=1" : ""), origin), { headers: privateHeaders });
    if (action === "callback") response.cookies.delete("taino-auth-next");
    return response;
  };
  try {
    if ((await cookies()).get("taino-privacy-consent")?.value !== PRIVACY_VERSION) return bounce(true);
    const auth = (await session()).auth;
    if (action === "callback") {
      const code = searchParams.get("code");
      if (!code) return bounce(true);
      const { error } = await auth.exchangeCodeForSession(code);
      if (!error) {
        const { data } = await auth.getUser();
        let actor = data.user?.id;
        const identity = data.user?.identities?.find(item => ["custom:telegram","telegram"].includes(item.provider));
        const telegramId = Number(identity?.identity_data?.sub);
        if (Number.isSafeInteger(telegramId) && telegramId > 0) {
          const mapped = await service().rpc("taino_telegram_user",{telegram_user:telegramId});
          if (mapped.error) throw Error("unavailable");
          if (mapped.data && mapped.data !== data.user?.id) { await setTelegramSession(mapped.data); actor = mapped.data; }
        }
        if (!actor) throw Error("auth");
        const consent = await service().rpc("taino_privacy",{actor,action:"accept",version:PRIVACY_VERSION});
        if (consent.error) throw Error("unavailable");
      }
      return bounce(Boolean(error));
    }
    const provider = action === "google" ? "google" : action === "telegram" ? "custom:telegram" : null;
    if (!provider) return bounce(true);
    const callback = new URL("/auth/callback", origin);
    const { data, error } = await auth.signInWithOAuth({ provider, options: { redirectTo: callback.href } });
    if (error || !data.url) return bounce(true);
    const response = NextResponse.redirect(data.url, { headers: privateHeaders });
    response.cookies.set("taino-auth-next", next, {
      path: "/", httpOnly: true, sameSite: "lax", secure: callback.protocol === "https:", maxAge: 900
    });
    return response;
  } catch {
    return bounce(true);
  }
}

export async function POST(request: Request, { params }: Route) {
  if ((await params).action !== "logout" || !validOrigin(request)) return new Response(null, { status: 403, headers: privateHeaders });
  const { error } = await (await session()).auth.signOut({ scope: "local" });
  if (error) return Response.json({ error: "unavailable" }, { status: 503, headers: privateHeaders });
  return new Response(null, { status: 204, headers: privateHeaders });
}
