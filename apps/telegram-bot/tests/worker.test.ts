import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handler, telegramSender, type Sending } from "../src/worker.ts";

type Args = Record<string, unknown>;
type Rpc = (name: string, args: Args) => unknown;

async function fixture(t: TestContext, rpc: Rpc, send: Sending) {
  const db = { rpc: async (name: string, args: Args = {}) => ({ data: await rpc(name, args), error: null }) } as unknown as SupabaseClient;
  const server = createServer(handler({ db, send, site: "https://santa.example", webhookSecret: "webhook", queueSecret: "queue" }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return (authorized = true) => fetch(`http://127.0.0.1:${address.port}/jobs`, {
    method: "POST", headers: authorized ? { Authorization: "Bearer queue" } : {}
  });
}

const task = { id: 1, lease: "lease", attempts: 1 };
const delivery = { chatId: "123", locale: "ru", event: "message", group: "group-id", section: "get" };

test("file cleanup failure does not block notifications", async t => {
  const finished: Args[] = [];
  const messages: string[] = [];
  const jobs = await fixture(t, (name, args) => {
    if (name === "taino_discard_files") throw Error("storage unavailable");
    if (name === "taino_claim") return [task];
    if (name === "taino_delivery") return delivery;
    if (name === "taino_finish") finished.push(args);
  }, async (_chat, text) => { messages.push(text); return { outcome: "sent" }; });
  assert.equal((await jobs()).status, 503);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /https:\/\/santa.example\/groups\/group-id#get/);
  assert.equal(finished[0].outcome, "sent");
});

test("temporary failure respects retry_after and finishes the same lease", async t => {
  let finished: Args | undefined;
  const jobs = await fixture(t, (name, args) => {
    if (name === "taino_discard_files") return [];
    if (name === "taino_claim") return [task];
    if (name === "taino_delivery") return delivery;
    if (name === "taino_finish") finished = args;
  }, async () => ({ outcome: "retry", wait: 180 }));
  assert.equal((await jobs()).status, 200);
  assert.deepEqual(finished, { task: 1, claim: "lease", outcome: "retry", delay_seconds: 180 });
});

test("a cancelled delivery never reaches Telegram", async t => {
  let outcome: unknown;
  const jobs = await fixture(t, (name, args) => {
    if (name === "taino_discard_files") return [];
    if (name === "taino_claim") return [task];
    if (name === "taino_delivery") return null;
    if (name === "taino_finish") outcome = args.outcome;
  }, async () => { assert.fail("cancelled notification was sent"); });
  assert.equal((await jobs()).status, 200);
  assert.equal(outcome, "cancelled");
});

test("unauthorized and concurrent queue requests cannot send duplicates", async t => {
  let release!: () => void;
  let started!: () => void;
  const sending = new Promise<void>(resolve => { started = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let claims = 0;
  let sends = 0;
  const jobs = await fixture(t, name => {
    if (name === "taino_discard_files") return [];
    if (name === "taino_claim") { claims++; return [task]; }
    if (name === "taino_delivery") return delivery;
  }, async () => { sends++; started(); await blocked; return { outcome: "sent" }; });
  assert.equal((await jobs(false)).status, 403);
  assert.equal(claims, 0);
  const first = jobs();
  await sending;
  try { assert.equal((await jobs()).status, 202); }
  finally { release(); }
  assert.equal((await first).status, 200);
  assert.equal(claims, 1);
  assert.equal(sends, 1);
});

test("Telegram transport classifies rate limits, server errors and blocked chats", async t => {
  const cases = [
    { status: 200, body: { ok: true }, expected: { outcome: "sent" } },
    { status: 429, body: { ok: false, error_code: 429, parameters: { retry_after: 120 } }, expected: { outcome: "retry", wait: 120 } },
    { status: 503, body: { ok: false }, expected: { outcome: "retry", wait: undefined } },
    { status: 403, body: { ok: false, error_code: 403 }, expected: { outcome: "failed" } }
  ];
  const send = telegramSender("test-token");
  for (const example of cases) {
    const mock = t.mock.method(globalThis, "fetch", async () => Response.json(example.body, { status: example.status }));
    assert.deepEqual(await send("123", "notification"), example.expected);
    mock.mock.restore();
  }
  t.mock.method(globalThis, "fetch", async () => { throw Error("offline"); });
  assert.deepEqual(await send("123", "notification"), { outcome: "retry" });
});
