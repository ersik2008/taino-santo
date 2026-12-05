import { setTimeout as delay } from "node:timers/promises";

type Update = { update_id: number; message?: unknown };

export async function pollTelegram({ token, port, webhookSecret, queueSecret, signal }: {
  token: string; port: number; webhookSecret: string; queueSecret: string; signal?: AbortSignal
}) {
  const telegram = "https://api.telegram.org/bot" + token;
  const local = "http://127.0.0.1:" + port;
  const requestSignal = (milliseconds: number) => signal
    ? AbortSignal.any([signal, AbortSignal.timeout(milliseconds)])
    : AbortSignal.timeout(milliseconds);
  async function pause() {
    try { await delay(5000, undefined, { signal }); } catch {}
  }

  // A temporary outage during startup must not stop the notification service.
  while (!signal?.aborted) {
    let response: Response;
    let info: { ok: boolean; result?: { url: string } };
    try {
      response = await fetch(telegram + "/getWebhookInfo", { signal: requestSignal(15000) });
      info = await response.json() as typeof info;
      if (response.status === 429 || response.status === 408 || response.status >= 500) throw Error("Telegram unavailable");
    } catch {
      if (signal?.aborted) return;
      console.warn("Could not reach Telegram; retrying startup in 5 seconds");
      await pause();
      continue;
    }
    if (!response.ok || !info.ok) throw Error("Telegram rejected the bot configuration");
    if (info.result?.url) throw Error("Disable local polling while a Telegram webhook is configured");
    break;
  }
  if (signal?.aborted) return;

  async function receiveCommands() {
    let offset = 0;
    while (!signal?.aborted) {
      try {
        const response = await fetch(telegram + "/getUpdates", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: requestSignal(35000),
          body: JSON.stringify({ offset, timeout: 25, allowed_updates: ["message","callback_query"] })
        });
        const batch = await response.json() as { ok: boolean; result?: Update[] };
        if (!response.ok || !batch.ok) throw Error("Telegram polling request failed");

        for (const update of batch.result ?? []) {
          const delivered = await fetch(local + "/webhook", {
            method: "POST", signal: requestSignal(30000),
            headers: { "Content-Type": "application/json", "x-telegram-bot-api-secret-token": webhookSecret },
            body: JSON.stringify(update)
          });
          if (!delivered.ok) throw Error("Telegram command processing failed");
          offset = update.update_id + 1;
        }
        if (batch.result?.length) console.log("Telegram commands processed:", batch.result.length);
      } catch {
        if (signal?.aborted) return;
        console.warn("Local Telegram connection interrupted; retrying in 5 seconds");
        await pause();
      }
    }
  }

  async function deliverNotifications() {
    while (!signal?.aborted) {
      try {
        const response = await fetch(local + "/jobs", {
          method: "POST", headers: { Authorization: "Bearer " + queueSecret }, signal: requestSignal(60000)
        });
        if (!response.ok) console.warn("Telegram notification queue will be retried");
      } catch {
        if (signal?.aborted) return;
        console.warn("Telegram notification queue unavailable; retrying in 5 seconds");
      }
      await pause();
    }
  }

  console.log("Local Telegram polling started");
  await Promise.all([receiveCommands(), deliverNotifications()]);
}
