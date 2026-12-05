import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleTelegramUpdate, type TelegramUpdate } from "../src/commands.ts";
import type { SendOptions } from "../src/worker.ts";

const groupId = "11111111-2222-4333-8444-555555555555";
const group = {id:groupId,title:"Friends",phase:"lobby",budget:1000,currency:"KZT",capacity:3,members:3,readyCount:2,purchased:0,received:0,ready:false};
function fixture(dashboard: unknown = {locale:"en",groups:[group]}) {
  const calls: {name:string;args:Record<string,unknown>}[] = [];
  const messages: {text:string;options?:SendOptions}[] = [];
  const db = {rpc:async (name:string,args:Record<string,unknown>) => {
    calls.push({name,args});
    return {data:name === "taino_telegram_dashboard" ? dashboard : {},error:null};
  }} as unknown as SupabaseClient;
  return {calls,messages,run:(event:TelegramUpdate) => handleTelegramUpdate({
    db,site:"https://santa.example",event,
    send:async (_chat,text,options) => {messages.push({text,options});return {outcome:"sent"};}
  })};
}
const message = (text:string):TelegramUpdate => ({message:{text,from:{id:123},chat:{type:"private",id:123}}});
const callback = (data:string):TelegramUpdate => ({callback_query:{id:"query",data,from:{id:123},message:{chat:{type:"private",id:123}}}});

test("start and invitations open the Mini App at the right screen", async () => {
  const {messages,run} = fixture(null);
  await run(message("/start"));
  assert.equal(messages[0].options?.reply_markup?.inline_keyboard[0][0].web_app?.url,"https://santa.example/mini");
  await run(message("/join 123456"));
  assert.match(messages[1].options?.reply_markup?.inline_keyboard[0][0].web_app?.url ?? "",/start=invite_123456/);
});

test("group status contains progress and requires confirmation for gift statuses", async () => {
  const {calls,messages,run} = fixture();
  await run(message("/status"));
  assert.match(messages[0].text,/Participants: 3\/3/);
  await run(callback("bought:"+groupId));
  assert.match(messages[1].text,/Confirm/);
  assert.equal(calls.filter(call => call.name === "taino_telegram_action").length,0);
  await run(callback("confirm_bought:"+groupId));
  assert.equal(calls.at(-1)?.args.action,"purchased");
});

test("repeated readiness callbacks keep the same desired state", async () => {
  const {calls,run} = fixture();
  await run(callback("ready1:"+groupId));
  await run(callback("ready1:"+groupId));
  const actions = calls.filter(call => call.name === "taino_telegram_action");
  assert.equal(actions.length,2);
  for (const call of actions) assert.deepEqual(call.args.input,{group:groupId,ready:true});
});

test("forged callbacks and group chats cannot perform actions", async () => {
  const {calls,messages,run} = fixture();
  await run(callback("confirm_bought:99999999-2222-4333-8444-555555555555"));
  await run({message:{text:"/status",from:{id:123},chat:{type:"group",id:123}}});
  await run({message:{text:"/status",from:{id:124},chat:{type:"private",id:123}}});
  assert.equal(messages.length,0);
  assert.equal(calls.filter(call => call.name === "taino_telegram_action").length,0);
});

test("language selection is persisted in the user's account", async () => {
  const {calls,messages,run} = fixture();
  await run(callback("locale:kk"));
  assert.deepEqual(calls.at(-1)?.args,{telegram_user:123,action:"locale",input:{locale:"kk"}});
  assert.match(messages[0].text,/Құпия Санта/);
});
