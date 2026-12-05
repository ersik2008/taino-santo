import assert from "node:assert/strict";
import { test } from "node:test";
import { pollTelegram } from "../src/polling.ts";

test("the notification queue runs while Telegram is waiting for commands", { timeout: 3000 }, async t => {
  const stop = new AbortController();
  t.after(() => stop.abort());
  let waitingForCommands = false;
  let jobs = 0;
  t.mock.method(globalThis, "fetch", async (input: string, options?: RequestInit) => {
    if (input.endsWith("/getWebhookInfo")) return Response.json({ ok: true, result: { url: "" } });
    if (input.endsWith("/getUpdates")) {
      waitingForCommands = true;
      return new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(Error("aborted")), { once: true });
      });
    }
    assert.ok(input.endsWith("/jobs"));
    assert.equal(waitingForCommands, true);
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer queue");
    jobs++;
    stop.abort();
    return new Response("ok");
  });
  await pollTelegram({ token: "test-token", port: 10000, webhookSecret: "webhook", queueSecret: "queue", signal: stop.signal });
  assert.equal(jobs, 1);
});

test("local polling refuses to compete with a production webhook", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true, result: { url: "https://bot.example/webhook" } }));
  await assert.rejects(pollTelegram({ token: "test-token", port: 10000, webhookSecret: "webhook", queueSecret: "queue" }), /webhook is configured/);
});

test("startup distinguishes invalid credentials from a temporary outage", async t => {
  const response = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: false }, { status: 401 }));
  await assert.rejects(pollTelegram({ token: "test-token", port: 10000, webhookSecret: "webhook", queueSecret: "queue" }), /bot configuration/);
  response.mock.restore();
  const stop = new AbortController();
  t.mock.method(globalThis, "fetch", async () => {
    stop.abort();
    throw Error("offline");
  });
  await pollTelegram({ token: "test-token", port: 10000, webhookSecret: "webhook", queueSecret: "queue", signal: stop.signal });
});
