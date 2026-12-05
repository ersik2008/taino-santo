import assert from "node:assert/strict";
import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseEnv } from "node:util";

const require = createRequire(new URL("../apps/web/package.json",import.meta.url));
const { createClient } = require("@supabase/supabase-js");
const env = { ...parseEnv(readFileSync(new URL("../apps/web/.env.local",import.meta.url),"utf8")), ...process.env };
const origin = new URL(process.argv[2] || env.APP_URL).origin;
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const telegramId = 4000000000000 + randomInt(1000000000);
const marker = "Telegram integration check " + telegramId;
const fields = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:telegramId,first_name:marker,language_code:"en"}),start_param:"invite_123456"});
fields.sort();
const secret = createHmac("sha256","WebAppData").update(env.TELEGRAM_BOT_TOKEN).digest();
fields.set("hash",createHmac("sha256",secret).update([...fields].map(([key,value])=>key+"="+value).join("\n")).digest("hex"));
let cookie = "";
const jar = new Map();
async function post(path,body) {
  const result = await fetch(origin+path,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
  const saved = result.headers.getSetCookie();
  for (const value of saved) {
    const pair = value.split(";")[0];
    jar.set(pair.slice(0,pair.indexOf("=")),pair);
  }
  cookie = [...jar.values()].join("; ");
  return result;
}

try {
  assert.equal((await fetch(origin+"/mini")).status,200);
  for (const route of ["webhook","jobs"]) assert.equal((await post("/api/telegram/"+route,{})).status,403);
  assert.equal((await post("/api/telegram/session",{initData:"invalid"})).status,401);
  const loginStart = performance.now();
  const login = await post("/api/telegram/session",{initData:fields.toString()});
  const data = await login.json();
  assert.equal(login.status,200,JSON.stringify(data));
  console.log("New-account entry and bootstrap:",Math.round(performance.now()-loginStart),"ms");
  assert.equal(data.next,"/invite/123456");
  assert.equal(data.bootstrap.account.signedIn,true,"first response must include the signed-in account");
  assert.ok(cookie.includes("auth-token"),"Supabase session cookie was not saved");
  if (origin.startsWith("https://")) {
    const authCookie = login.headers.getSetCookie().find(value=>value.includes("auth-token"));
    assert.match(authCookie ?? "",/SameSite=none/i);
    assert.match(authCookie ?? "",/Partitioned/i);
    assert.match(authCookie ?? "",/Secure/i);
  }
  for (let i=0;i<2;i++) {
    const response = await post("/api/exchange",{action:"account"});
    const account = await response.json();
    assert.equal(response.status,200);
    assert.equal(account.signedIn,true);
    assert.equal(account.displayName,marker);
  }
  const repeatStart = performance.now();
  const repeat = await post("/api/telegram/session",{initData:fields.toString()});
  assert.equal(repeat.status,200,"repeat entry failed");
  console.log("Existing-session entry and bootstrap:",Math.round(performance.now()-repeatStart),"ms");
  assert.equal((await (await post("/api/exchange",{action:"account"})).json()).signedIn,true,"repeat entry lost the session");
  console.log("PASS: Mini App entry, signature rejection, private endpoints, invitation and persistent Supabase session");
} finally {
  const resolved = await db.rpc("taino_telegram_user",{telegram_user:telegramId});
  if (resolved.data) {
    const check = await db.auth.admin.getUserById(resolved.data);
    assert.equal(check.data.user?.app_metadata.telegram_user_id,String(telegramId));
    assert.equal(check.data.user?.user_metadata.full_name,marker);
    const removed = await db.auth.admin.deleteUser(resolved.data);
    if (removed.error) throw Error("Temporary Telegram test account cleanup failed");
    console.log("Temporary Telegram test account removed");
  }
}
