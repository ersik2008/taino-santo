
import { timingSafeEqual } from "node:crypto";
import { type IncomingMessage, type ServerResponse } from "node:http";
import type { SupabaseClient } from "@supabase/supabase-js";
import { rpc } from "./database.ts";
import { appButton, handleTelegramUpdate, type TelegramUpdate } from "./commands.ts";

type Event = "draw" | "message" | "handoff" | "capsule";
type Locale = "ru" | "kk" | "en";
type Delivery = { chatId: string; locale: Locale; event: Event; group: string; section: "give" | "get" | "capsule" | null };
type Task = { id: number; lease: string; attempts: number };
export type SendOptions = { reply_markup?: { inline_keyboard: ({ text: string; url?: string; web_app?: { url: string }; callback_data?: string })[][] } };
export type Sending = (chat: string, text: string, options?: SendOptions) => Promise<{ outcome: "sent" | "failed" | "retry"; wait?: number }>;

const notifications: Record<Locale, Record<Event,string>> = {
  ru: { draw: "Жеребьёвка прошла. Ваш конверт ждёт!", message: "У вас новое сообщение в обмене.", handoff: "Скоро вручение подарков!", capsule: "Ваша капсула времени открылась!" },
  kk: { draw: "Жеребе өтті. Конвертіңіз сізді күтеді!", message: "Алмасуда жаңа хабарлама бар.", handoff: "Жақында сыйлық табыстайсыз!", capsule: "Уақыт капсулаңыз ашылды!" },
  en: { draw: "The draw is complete. Your envelope is waiting!", message: "You have a new message in your exchange.", handoff: "The gift exchange is coming up!", capsule: "Your time capsule is ready to open!" }
};

export function telegramSender(token: string): Sending {
  return async (chat, text, options) => {
    try {
      const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "POST", signal: AbortSignal.timeout(12000), headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text, ...options, link_preview_options: { is_disabled: true } })
      });
      const result = await response.json() as { ok?: boolean; error_code?: number; parameters?: { retry_after?: number } };
      if (response.ok && result.ok) return { outcome: "sent" };
      const code = result.error_code ?? response.status;
      if (code === 429 || code === 408 || code >= 500) return { outcome: "retry", wait: result.parameters?.retry_after };
      return { outcome: "failed" };
    } catch { return { outcome: "retry" }; }
  };
}

async function processBatch(db: SupabaseClient, send: Sending, site: string) {
  const tasks = await rpc<Task[]>(db,"taino_claim");
  await Promise.all(tasks.map(async task => {
    const delivery = await rpc<Delivery | null>(db,"taino_delivery",{task:task.id,claim:task.lease});
    const result = delivery ? await send(delivery.chatId, notifications[delivery.locale][delivery.event] + "\n" +
      new URL("/groups/" + delivery.group + (delivery.section ? "#" + delivery.section : ""),site).href,
      { reply_markup: { inline_keyboard: [[appButton(site, {ru:"Тайный Санта",kk:"Құпия Санта",en:"Secret Santa"}[delivery.locale], "group_" + delivery.group + (delivery.section ? "_" + delivery.section : ""))]] } })
      : { outcome: "cancelled", wait: 0 };
    await rpc(db,"taino_finish",{
      task:task.id,claim:task.lease,outcome:result.outcome,
      delay_seconds:Math.max(result.wait ?? 0, Math.min(3600, 30 * 2 ** Math.min(task.attempts,7)))
    });
  }));
  return tasks.length;
}

async function clearFiles(db: SupabaseClient) {
  const files = await rpc<string[]>(db,"taino_discard_files");
  if (files.length) {
    const result = await db.storage.from("taino-private").remove(files);
    if (result.error) throw Error("storage cleanup failed");
    await rpc(db,"taino_files_discarded",{files});
  }
}

export async function processJobs(db: SupabaseClient, send: Sending, site: string, batches = 5) {
  let cleaned = true;
  try { await clearFiles(db); }
  catch { cleaned = false; console.warn("File cleanup will be retried"); }
  for (let batch = 0; batch < batches; batch++) if (await processBatch(db,send,site) < 5) break;
  return cleaned;
}

export function telegramAnswer(token: string) {
  return async (query: string) => {
    const result = await fetch("https://api.telegram.org/bot" + token + "/answerCallbackQuery", {
      method: "POST", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callback_query_id: query })
    });
    if (!result.ok) console.warn("Telegram callback acknowledgement failed");
  };
}

export function equal(provided: string | string[] | undefined, expected: string) {
  if (typeof provided !== "string") return false;
  const a = Buffer.from(provided), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a,b);
}

async function update(request: IncomingMessage) {
  const body: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 65536) return null;
    body.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(body).toString()) as TelegramUpdate;
  } catch { return null; }
}

export function handler({ db, send, site, webhookSecret, queueSecret, answer }: {
  db: SupabaseClient; send: Sending; site: string; webhookSecret: string; queueSecret: string; answer?: (query: string) => Promise<void>
}) {
  let running = false;
  return async (request: IncomingMessage, response: ServerResponse) => {
    const finish = (status: number, body = "") => {
      response.writeHead(status,{ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      response.end(body);
    };
    try {
      if (request.method === "GET" && request.url === "/healthz") return finish(200,"ok");
      if (request.method !== "POST") return finish(404);
      if (request.url === "/jobs") {
        if (!equal(request.headers.authorization,"Bearer " + queueSecret)) return finish(403);
        if (running) return finish(202);
        running = true;
        try {
          const cleaned = await processJobs(db,send,site);
          return finish(cleaned ? 200 : 503, cleaned ? "ok" : "retry cleanup");
        } finally { running = false; }
      }
      if (request.url !== "/webhook") return finish(404);
      if (!equal(request.headers["x-telegram-bot-api-secret-token"],webhookSecret)) return finish(403);
      const event = await update(request);
      if (!event) return finish(400);
      await handleTelegramUpdate({db,send,site,event,answer});
      return finish(200,"ok");
    } catch (error) {
      console.error("Bot operation failed",error instanceof Error ? error.message : "");
      return finish(503);
    }
  };
}
