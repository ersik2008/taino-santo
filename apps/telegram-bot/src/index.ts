
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { handler, telegramSender, telegramAnswer } from "./worker.ts";
import { pollTelegram } from "./polling.ts";

function setting(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw Error("Missing " + name);
  return value;
}

const db = createClient(setting("SUPABASE_URL"),setting("SUPABASE_SERVICE_ROLE_KEY"),{
  auth: { persistSession: false, autoRefreshToken: false }
});
const site = new URL(setting("APP_URL")).origin;
const webhookSecret = setting("TELEGRAM_WEBHOOK_SECRET");
const queueSecret = setting("TELEGRAM_QUEUE_SECRET");
const token = setting("TELEGRAM_BOT_TOKEN");
const send = telegramSender(token);
const port = Number(process.env.PORT || 10000);

const shutdown = new AbortController();
const server = createServer(handler({db,send,site,webhookSecret,queueSecret,answer:telegramAnswer(token)}));
server.listen(port, "0.0.0.0", () => {
  console.log("Telegram web service listening on", port);
  if (process.env.TELEGRAM_POLLING === "true") {
    void pollTelegram({ token, port, webhookSecret, queueSecret, signal: shutdown.signal }).catch(error => {
      console.error(error instanceof Error ? error.message : "Local Telegram startup failed");
      server.close();
      process.exitCode = 1;
    });
  }
});

function stop() {
  shutdown.abort();
  server.close();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
