import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { verifyTelegramData } from "../src/telegram/init-data";
import { telegramDestination, miniAppInvite } from "../src/telegram/links";

const token = "123:test-bot-token";
const now = Date.UTC(2026,11,5);
function signed(values: Record<string,string> = {}, secret = token) {
  const fields = new URLSearchParams({ auth_date: String(now / 1000), user: JSON.stringify({id:12345,first_name:"Tester"}), ...values });
  fields.sort();
  const key = createHmac("sha256","WebAppData").update(secret).digest();
  const hash = createHmac("sha256",key).update([...fields].map(([name,value]) => name + "=" + value).join("\n")).digest("hex");
  fields.set("hash",hash);
  return fields.toString();
}

test("Mini App authenticates signed users and invitations", () => {
  const data = verifyTelegramData(signed({start_param:"invite_123456"}),token,now);
  assert.equal(data.user.id,12345);
  assert.equal(telegramDestination(data.start),"/invite/123456");
});

test("Mini App rejects tampering, another bot and duplicate fields", () => {
  assert.throws(() => verifyTelegramData(signed().replace("12345","54321"),token,now),/telegram_invalid/);
  assert.throws(() => verifyTelegramData(signed({},"other-bot"),token,now),/telegram_invalid/);
  assert.throws(() => verifyTelegramData(signed()+"&auth_date=1",token,now),/telegram_invalid/);
  assert.throws(() => verifyTelegramData("",token,now),/telegram_invalid/);
});

test("Mini App rejects old, future and malformed identities", () => {
  for (const timestamp of [now/1000-3601,now/1000+31,0]) {
    assert.throws(() => verifyTelegramData(signed({auth_date:String(timestamp)}),token,now),/telegram_expired/);
  }
  for (const user of ["null","{}",'{"id":-1,"first_name":"Fake"}','{"id":12345,"first_name":"Bot","is_bot":true}']) {
    assert.throws(() => verifyTelegramData(signed({user}),token,now),/telegram_invalid/);
  }
});

test("Mini App navigation stays within known application screens", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  assert.equal(telegramDestination("group_"+id+"_get"),"/groups/"+id+"#get");
  assert.equal(telegramDestination("group_"+id+"_wishlist"),"/groups/"+id+"#wishlist");
  assert.equal(telegramDestination("create"),"/create");
  for (const value of ["https://evil.example","//evil.example","invite_12345","group_../../admin",null]) assert.equal(telegramDestination(value),"/");
  assert.equal(miniAppInvite("TainoSantoBot","123456"),"https://t.me/TainoSantoBot?startapp=invite_123456");
});
