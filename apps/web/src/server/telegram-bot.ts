import "server-only";
import { service } from "./supabase";
import { telegramSender, telegramAnswer } from "@bot/worker";

export function botService() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const site = process.env.APP_URL;
  if (!token || !site || !process.env.TELEGRAM_WEBHOOK_SECRET || !process.env.TELEGRAM_QUEUE_SECRET) throw Error("telegram_setup");
  return { db: service(), site, send: telegramSender(token), answer: telegramAnswer(token) };
}
