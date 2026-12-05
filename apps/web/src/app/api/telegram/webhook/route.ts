import { botService } from "@/server/telegram-bot";
import { privateHeaders } from "@/server/supabase";
import { equal } from "@bot/worker";
import { handleTelegramUpdate, type TelegramUpdate } from "@bot/commands";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!process.env.TELEGRAM_WEBHOOK_SECRET || !equal(request.headers.get("x-telegram-bot-api-secret-token") ?? undefined,process.env.TELEGRAM_WEBHOOK_SECRET)) {
    return new Response(null,{status:403,headers:privateHeaders});
  }
  try {
    const raw = await request.text();
    if (raw.length > 65536) return new Response(null,{status:413,headers:privateHeaders});
    const event = JSON.parse(raw) as TelegramUpdate;
    if (!event || typeof event !== "object") return new Response(null,{status:400,headers:privateHeaders});
    await handleTelegramUpdate({...botService(),event});
    return new Response("ok",{headers:privateHeaders});
  } catch {
    console.error("Telegram webhook processing failed");
    return new Response(null,{status:503,headers:privateHeaders});
  }
}
