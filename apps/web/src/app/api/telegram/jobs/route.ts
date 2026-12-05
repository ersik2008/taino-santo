import { botService } from "@/server/telegram-bot";
import { privateHeaders } from "@/server/supabase";
import { equal, processJobs } from "@bot/worker";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!process.env.TELEGRAM_QUEUE_SECRET || !equal(request.headers.get("authorization") ?? undefined,"Bearer " + process.env.TELEGRAM_QUEUE_SECRET)) {
    return new Response(null,{status:403,headers:privateHeaders});
  }
  try {
    const {db,send,site} = botService();
    const cleaned = await processJobs(db,send,site,3);
    return new Response(cleaned ? "ok" : "retry cleanup",{status:cleaned ? 200 : 503,headers:privateHeaders});
  } catch {
    console.error("Telegram queue processing failed");
    return new Response(null,{status:503,headers:privateHeaders});
  }
}
