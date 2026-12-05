import { privateHeaders, service, validOrigin } from "@/server/supabase";
import { telegramAccount, setTelegramSession } from "@/server/telegram-auth";
import { verifyTelegramData } from "@/telegram/init-data";
import { telegramDestination } from "@/telegram/links";
import { cookies } from "next/headers";
import { exchange } from "@/server/exchange";

export async function POST(request: Request) {
  if (!validOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403, headers: privateHeaders });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return Response.json({ error: "telegram_setup" }, { status: 503, headers: privateHeaders });
  try {
    const raw = await request.text();
    if (raw.length > 20000) throw Error("telegram_invalid");
    const body = JSON.parse(raw) as { initData?: unknown; notifications?: boolean; start?: string; lastGroup?: string };
    if (typeof body.initData !== "string") throw Error("telegram_invalid");
    const { user, start } = verifyTelegramData(body.initData, token);
    const id = await telegramAccount(user);
    if (process.env.APP_URL?.startsWith("https://")) {
      (await cookies()).set("taino-mini-app","1",{path:"/",httpOnly:true,secure:true,sameSite:"none",partitioned:true,maxAge:31536000});
    }
    const verifiedUser = await setTelegramSession(id);
    if (user.allows_write_to_pm || body.notifications === true) {
      const result = await service().rpc("taino_telegram_enable", { telegram_user: user.id, actor: id });
      if (result.error) throw Error("unavailable");
    }
    const next = telegramDestination(start || (typeof body.start === "string" ? body.start : ""));
    const pathname = next.split(/[?#]/)[0];
    const group = /^\/groups\/([a-f0-9-]{36})$/.exec(pathname)?.[1];
    const lastGroup = typeof body.lastGroup === "string" && /^[a-f0-9-]{36}$/.test(body.lastGroup) ? body.lastGroup : undefined;
    const bootstrap = await exchange({action:"bootstrap",group,lastGroup,home:pathname === "/"},verifiedUser);
    return Response.json({ next, bot: process.env.TELEGRAM_BOT_USERNAME, bootstrap }, { headers: privateHeaders });
  } catch (error) {
    const code = error instanceof Error && ["telegram_invalid", "telegram_expired"].includes(error.message) ? error.message : "unavailable";
    return Response.json({ error: code }, { status: code === "unavailable" ? 503 : 401, headers: privateHeaders });
  }
}
