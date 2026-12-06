
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { chromium, type BrowserContext, type Page } from "playwright";
import { Client } from "pg";
import QRCode from "qrcode";
import sharp from "sharp";
import { handler, type Sending } from "../../telegram-bot/src/worker";
import type { Chat, Group, Invite, OpenCapsule } from "../src/model";
import { translate, type Translate } from "../src/components/words";

function environment(name: string, fallback = "") {
  const result = process.env[name] || fallback;
  assert.ok(result, name + " is required");
  return result;
}

function local(name: string, fallback?: string) {
  const result = environment(name,fallback);
  assert.ok(["localhost","127.0.0.1","[::1]"].includes(new URL(result).hostname), name + " must be local");
  return result;
}

const site = local("APP_URL", "http://localhost:3000");
const supabase = local("NEXT_PUBLIC_SUPABASE_URL");
const publishable = environment("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const supabaseKey = environment("SUPABASE_SERVICE_ROLE_KEY");
const database = new Client({ connectionString: local("TEST_DATABASE_URL","postgresql://postgres:postgres@127.0.0.1:54322/postgres") });
const admin = createClient(supabase,supabaseKey,{auth:{ autoRefreshToken:false, persistSession:false }});
const groupIds: string[] = [];
const userIds: string[] = [];
const fileIds: string[] = [];
const suffix = randomUUID().slice(0,8);

async function call<T = Record<string, never>>(action: string, input: object = {}, headers: Record<string,string> = {}, expected = 200) {
  const response = await fetch(site + "/api/exchange", {
    method:"POST", headers:{ "Content-Type":"application/json", ...headers }, body:JSON.stringify({action,...input})
  });
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const body = await response.json();
  assert.equal(response.status,expected,action + " " + JSON.stringify(body));
  return body as T;
}

async function actor(name: string) {
  const email = name.toLowerCase() + "-" + suffix + "@example.com";
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({email,password,email_confirm:true});
  assert.ifError(created.error);
  const id = created.data.user!.id;
  userIds.push(id);
  const jar = new Map<string,string>();
  const session = createServerClient(supabase,publishable,{cookies:{
    getAll:() => Array.from(jar,([name,value]) => ({name,value})),
    setAll:values => values.forEach(({name,value}) => { if (value) jar.set(name,value); else jar.delete(name); })
  }});
  const login = await session.auth.signInWithPassword({email,password});
  await session.auth.dispose();
  assert.ifError(login.error);
  const cookies = Array.from(jar,([name,value]) => ({name,value}));
  const headers = {Cookie:cookies.map(({name,value}) => name + "=" + value).join("; ")};
  await call("privacy_accept",{version:"2026-12-06"},headers);
  const data = createClient(supabase,publishable,{
    global:{headers:{Authorization:"Bearer " + login.data.session!.access_token}},
    auth:{ autoRefreshToken:false, persistSession:false }
  });
  return {
    id,cookies,headers,data,name,
    call: <T = Record<string, never>>(action: string, input: object = {}, status = 200) => call<T>(action,input,headers,status)
  };
}

type Actor = Awaited<ReturnType<typeof actor>>;
const now = () => Date.now();
const utcLocal = (time: number) => new Date(time).toISOString().slice(0,16);
function options(title: string, changes: Partial<{zone:string; capacity:number; drawAt:string; handoffAt:string}> = {}) {
  return {
    title, budget:2500, currency:"KZT", drawAt:utcLocal(now() - 3600000), handoffAt:utcLocal(now() + 3600000),
    zone:"UTC", capacity:3, ...changes
  };
}

async function create(person: Actor, title: string, settings = options(title)) {
  const {id} = await person.call<{id:string}>("create",{ ...settings, name:person.name, avatar:"🦊", details:"Central café" });
  groupIds.push(id);
  return state(person,id);
}

function state(person: Actor, group: string) {
  return person.call<Group>("state",{group});
}

function chat(person: Actor, group: string, direction: "give" | "get") {
  return person.call<Chat>("chat",{group,direction});
}

async function failure(person: Actor, action: string, input: object, code: string, status = 409) {
  assert.deepEqual(await person.call(action,input,status),{error:code});
}

async function join(person: Actor, code: string, status = 200) {
  return person.call<{id:string;error?:string}>("join",{code,name:person.name,avatar:"🐧"},status);
}

async function upload(person: Actor, group: string, blob: Blob) {
  const { id, url } = await person.call<{id:string;url:string}>("upload",{group,contentType:blob.type});
  fileIds.push(id);
  const form = new FormData();
  form.append("cacheControl","0");
  form.append("",blob);
  const response = await fetch(url,{method:"PUT",headers:{"x-upsert":"false"},body:form});
  assert.ok(response.ok,await response.text());
  return id;
}

function wav(seconds: number) {
  const bytes = Buffer.alloc(44 + 16000 * 2 * seconds);
  bytes.write("RIFF",0); bytes.writeUInt32LE(bytes.length-8,4); bytes.write("WAVEfmt ",8);
  bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22); bytes.writeUInt32LE(16000,24);
  bytes.writeUInt32LE(32000,28); bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34);
  bytes.write("data",36); bytes.writeUInt32LE(bytes.length-44,40);
  return new Blob([new Uint8Array(bytes)],{type:"audio/wav"});
}

async function media(person: Actor | null, group: string, id: string, status: number) {
  const response = await fetch(site + "/api/media/" + group + "/" + id,{headers:person?.headers,redirect:"manual"});
  assert.equal(response.status,status);
  if (status === 307) {
    const storage = await fetch(response.headers.get("location")!);
    assert.equal(storage.status,200);
    return await storage.arrayBuffer();
  }
}

async function browserContext(person: Actor | null, context: BrowserContext) {
  if (person) await context.addCookies(person.cookies.map(cookie => ({...cookie,url:site,httpOnly:true,sameSite:"Lax"})));
  return context.newPage();
}

async function visible(page: Page, text: string) {
  await page.getByText(text,{exact:true}).first().waitFor({state:"visible",timeout:12000});
}

async function mobile(page: Page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
}

async function localized(page: Page, verify: (t: Translate) => Promise<void>) {
  for (const [locale, name] of [["kk","Қазақша"],["en","English"],["ru","Русский"]] as const) {
    await page.locator(".language-trigger").click();
    await page.getByRole("menuitemradio",{name}).click();
    await page.locator("html[lang=" + locale + "]").waitFor({state:"attached"});
    await verify(translate(locale));
    await mobile(page);
  }
}

async function capture(page: Page, name: string, fullPage = true) {
  if (process.env.TEST_CAPTURE_DIR) await page.screenshot({path:process.env.TEST_CAPTURE_DIR + "/" + name + ".png",fullPage});
}

test("local acceptance through Next.js, Supabase Auth, PostgreSQL, Storage and the bot", {timeout:240000}, async t => {
  await database.connect();
  t.after(async () => {
    if (fileIds.length) await admin.storage.from("taino-private").remove(fileIds);
    await database.query("delete from private.exchanges where id=any($1::uuid[])",[groupIds]);
    for (const id of userIds) await admin.auth.admin.deleteUser(id);
    await admin.auth.dispose();
    await database.end();
  });
  const browser = await chromium.launch({
    channel: process.env.TEST_BROWSER === "chromium" ? undefined : process.env.TEST_BROWSER || "chrome",
    args: ["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]
  });
  t.after(() => browser.close());
  const mobileOptions = {viewport:{width:320,height:830},reducedMotion:"reduce" as const,locale:"ru"};
  const organizer = await actor("Alice");
  const dana = await actor("Dana");
  const c = await actor("Sasha");
  const d = await actor("Mira");
  const people = [organizer,dana,c];
  let group: Group;
  let spare: Group;
  let organizerPage: Page;
  let danaPage: Page;
  let photo: string;
  let audio: string;
  let textRecipient: Actor;
  let voiceRecipient: Actor;
  let botUrl = "";
  const traffic: {chat:string;text:string; outcome:string}[] = [];
  let transient = true;
  const send: Sending = async (chat,text) => {
    const outcome = transient && text.includes("/groups/") ? "retry" : "sent";
    traffic.push({chat,text,outcome});
    return {outcome};
  };
  const bot = createServer(handler({db:admin,send,site,webhookSecret:"local-webhook",queueSecret:"local-queue"}));

  try {
    await t.test("invitations, QR image, independent groups, and the final place", async () => {
      group = await create(organizer,"Winter household",options("Winter household",{drawAt:utcLocal(now()+20*60000)}));
      spare = await create(organizer,"Another exchange");
      organizerPage = await browserContext(organizer,await browser.newContext(mobileOptions));
      danaPage = await browserContext(dana,await browser.newContext({...mobileOptions,permissions:["microphone"]}));

      await organizerPage.goto(site + "/groups/" + group.id);
      await visible(organizerPage,"Winter household");
      await organizerPage.getByRole("button",{name:"Показать QR"}).click();
      await organizerPage.getByRole("img",{name:"Показать QR"}).waitFor();
      await organizerPage.getByRole("button",{name:"Закрыть",exact:true}).click();
      await mobile(organizerPage);

      await danaPage.goto(site);
      await danaPage.getByRole("button",{name:"Сканировать QR",exact:true}).click();
      await danaPage.locator('input[type="file"]').setInputFiles({
        name:"invite.png",mimeType:"image/png",buffer:await QRCode.toBuffer(site + "/invite/" + group.code)
      });
      await danaPage.getByLabel(translate("ru")("profileNickname")).fill(dana.name);
      await danaPage.getByRole("button",{name:"Вступить в группу"}).click();
      await danaPage.waitForURL("**/groups/" + group.id);
      await visible(organizerPage,"Dana");
      await localized(danaPage,t => visible(danaPage,t("participants")));
      assert.equal(await danaPage.locator(".snow i").first().evaluate(flake => getComputedStyle(flake).animationName),"none");
      assert.equal(await danaPage.locator(".lobby-action button").evaluate(button => button.getBoundingClientRect().bottom < innerHeight),true);
      await capture(organizerPage,"lobby");

      assert.equal((await join(c,group.code!)).id,group.id);
      assert.equal((await join(d,group.code!,409)).error,"full");
      assert.equal((await join(dana,group.code!)).id,group.id);
      const guest = await browserContext(null,await browser.newContext(mobileOptions));
      await guest.goto(site);
      await guest.getByLabel("Код или ссылка приглашения").fill(group.code!.slice(0,3) + " " + group.code!.slice(3));
      await guest.getByRole("button",{name:"Войти в группу",exact:true}).click();
      await guest.waitForURL("**/invite/" + group.code);
      await guest.getByRole("link",{name:"Войти через Google"}).waitFor();
      const escape = await fetch(site + "/auth/google?next=" + encodeURIComponent("/invite/" + group.code),{redirect:"manual"});
      const authorize = new URL(escape.headers.get("location")!);
      assert.equal(authorize.searchParams.get("provider"),"google");
      assert.match(escape.headers.get("set-cookie") ?? "",/taino-auth-next=/);
      const telegramOAuth = await fetch(site + "/auth/telegram?next=/create",{redirect:"manual"});
      assert.equal(new URL(telegramOAuth.headers.get("location")!).searchParams.get("provider"),"custom:telegram");
      const failedAuth = await fetch(site + "/auth/callback?error=access_denied",{
        redirect:"manual",headers:{cookie:"taino-auth-next=" + encodeURIComponent("/invite/" + group.code)}
      });
      assert.equal(new URL(failedAuth.headers.get("location")!).pathname,"/invite/" + group.code);
      assert.equal(new URL(failedAuth.headers.get("location")!).searchParams.get("authError"),"1");
      assert.equal((await join(dana,spare.code!)).id,spare.id);
      assert.equal((await dana.call<{id:string}[]>("list")).length,2);
      const race = await Promise.all([join(c,spare.code!).catch(() => null),join(d,spare.code!).catch(() => null)]);
      assert.equal(race.filter(result => result?.id === spare.id).length,1);
      const winner = race[0] ? c : d;
      const loser = race[0] ? d : c;
      const lastMember = (await state(organizer,spare.id)).people.find(member => member.name === winner.name);
      assert.ok(lastMember);
      await organizer.call("remove",{group:spare.id,member:lastMember.id});
      await failure(winner,"state",{group:spare.id},"not_found",404);
      assert.equal((await join(loser,spare.code!)).id,spare.id);
      await loser.call("leave",{group:spare.id});
      assert.equal((await join(winner,spare.code!)).id,spare.id);
      const invalid = await database.query<{code:string}>("select candidate as code from (values('000000'),('999999')) t(candidate) where not exists(select 1 from private.exchanges where code=candidate) limit 1");
      assert.deepEqual(await call("invite",{code:invalid.rows[0].code},{},404),{error:"invalid_invite"});
    });

    await t.test("wishlist, readiness, exclusion failure, concurrent draw and countdown", async () => {
      const id = group.id;
      await danaPage.getByRole("button",{name:translate("ru")("editWishes")}).click();
      await danaPage.getByRole("button",{name:"Добавить желание"}).click();
      await danaPage.getByLabel("Название подарка").fill("Mint tea");
      await danaPage.getByLabel("Комментарий").fill("Loose leaf");
      await danaPage.getByLabel("Ссылка",{exact:true}).fill("https://example.com/tea");
      await danaPage.getByLabel("Предполагаемая стоимость").fill("1200");
      await danaPage.getByLabel("Размеры").fill("M");
      await danaPage.getByLabel("Что точно не дарить").fill("Perfume");
      await danaPage.getByRole("button",{name:"Сохранить",exact:true}).click();
      await danaPage.getByRole("button",{name:"Я готов",exact:true}).click();
      await visible(organizerPage,"Готовы 1 из 3");
      const wishlistState = await state(dana,id);
      assert.equal(wishlistState.self.wishes.items[0].title,"Mint tea");
      assert.equal(wishlistState.self.wishes.items[0].status,"unconfirmed");
      assert.equal(wishlistState.wishReview,null);
      assert.equal((await state(organizer,id)).wishReview?.[0].items[0].estimatedPrice,1200);
      assert.equal((await state(dana,spare.id)).self.wishes.items.length,0);
      await failure(organizer,"draw",{group:id},"draw_early");
      await organizer.call("schedule",{group:id,...options(group.title,{capacity:4})});
      await failure(organizer,"draw",{group:id},"draw_wait");
      await organizer.call("schedule",{group:id,...options(group.title)});
      await organizer.call("ready",{group:id,ready:true});
      await failure(organizer,"draw",{group:id},"draw_wait");
      await c.call("ready",{group:id,ready:true});
      const before = await state(organizer,id);
      const [first,second] = before.people.map(member => member.id);
      await organizer.call("exclusion",{group:id,first,second,enabled:true});
      await failure(organizer,"draw",{group:id},"draw_impossible");
      assert.equal((await state(organizer,id)).phase,"lobby");
      assert.equal(Number((await database.query("select count(*) from private.assignments where exchange_id=$1",[id])).rows[0].count),0);
      await organizer.call("exclusion",{group:id,first,second,enabled:false});
      const results = await Promise.all([organizer.call("draw",{group:id}),organizer.call("draw",{group:id})]);
      assert.deepEqual(results[0],results[1]);
      assert.equal(Number((await database.query("select count(*) from private.assignments where exchange_id=$1",[id])).rows[0].count),3);
      await danaPage.reload();
      await visible(danaPage,"Открываем жеребьёвку");
      const sealed = await state(dana,id);
      assert.equal(sealed.give,null); assert.equal(sealed.get,null);
      await failure(dana,"chat",{group:id,direction:"give"},"sealed");
      await visible(danaPage,"Ваш конверт");
      await danaPage.reload();
      await visible(danaPage,"Ваш конверт");
      await localized(danaPage,t => visible(danaPage,t("envelope")));
      await capture(danaPage,"envelope");
      assert.equal((await join(dana,group.code!)).id,id);
      assert.equal((await join(d,group.code!,409)).error,"already_started");
      await failure(d,"state",{group:id},"not_found",404);
      await failure(d,"chat",{group:id,direction:"get"},"not_found",404);
      assert.ok((await dana.data.schema("private").from("assignments").select("*")).error);
      assert.ok((await dana.data.from("messages").select("*")).error);
      assert.ok((await dana.data.rpc("taino_lobby",{actor:organizer.id,action:"draw_input",input:{group:id}})).error);
    });

    await t.test("both chat roles, unread, server anonymity, purchase and early receipt", async () => {
      const id = group.id;
      await organizer.call("open",{group:id});
      const outgoing = (await state(organizer,id)).give;
      const receiver = people.find(person => person.name === outgoing?.person.name);
      assert.ok(receiver);
      const nonce = randomUUID();
      await organizer.call("message",{group:id,direction:"give",nonce,body:"A present is on the way 🎁"});
      await organizer.call("message",{group:id,direction:"give",nonce,body:"A present is on the way 🎁"});
      assert.equal((await chat(organizer,id,"give")).messages?.length,1);
      await failure(receiver,"chat",{group:id,direction:"get"},"sealed");
      await danaPage.getByRole("button",{name:"Открыть конверт"}).click();
      await danaPage.getByRole("button",{name:/Дарю/}).waitFor();
      await c.call("open",{group:id});
      const incoming = await chat(receiver,id,"get");
      assert.deepEqual(incoming.person,{available:true});
      assert.deepEqual(Object.keys(incoming.messages![0]).sort(),["body","id","mine","sentAt"]);
      assert.equal(incoming.messages?.[0].body,"A present is on the way 🎁");
      assert.equal(incoming.unread,1);
      await receiver.call("see",{group:id,direction:"get",message:incoming.messages![0].id,wishes:false});
      assert.equal((await chat(receiver,id,"get")).unread,0);
      await receiver.call("message",{group:id,direction:"get",nonce:randomUUID(),body:"When shall we meet?"});
      assert.equal((await chat(organizer,id,"give")).messages?.at(-1)?.body,"When shall we meet?");
      assert.equal((await chat(organizer,id,"get")).messages?.length,0);
      await receiver.call("wishes",{group:id,currency:"KZT",wishes:{items:[],sizes:"XL",avoid:"Perfume"}});
      assert.equal((await chat(organizer,id,"give")).wishes?.sizes,"XL");
      assert.equal((await chat(organizer,id,"give")).wishesChanged,true);
      await organizerPage.getByRole("button",{name:"Отметить покупку"}).click();
      await visible(organizerPage,"Подарок куплен");
      const receiverPage = receiver === dana ? danaPage : await browserContext(receiver,await browser.newContext(mobileOptions));
      await receiverPage.goto(site + "/groups/" + id + "#get");
      await receiverPage.getByRole("button",{name:"Подтвердить получение"}).click();
      await visible(receiverPage,"Подарок получен");
      assert.deepEqual((await state(organizer,id)).progress,{purchased:1,received:1,total:3});
      assert.equal((await state(receiver,id)).progress,null);
      await failure(receiver,"consent",{group:id,direction:"get",agree:true},"handoff_early");
      await localized(danaPage,async t => {
        for (const direction of ["give","get"] as const) {
          const tab = danaPage.getByRole("button",{name:new RegExp("^" + t(direction))}).first();
          await tab.click();
          assert.equal(await tab.getAttribute("aria-pressed"),"true");
          await danaPage.getByRole("textbox",{name:t("message"),exact:true}).waitFor();
          await mobile(danaPage);
        }
      });
      await capture(danaPage,"chat");
    });

    await t.test("tree tasks, private preview, public-to-members surprise and deduplication", async () => {
      const id = group.id;
      const png = await sharp({create:{width:40,height:40,channels:3,background:"#185fea"}}).png().toBuffer();
      photo = await upload(organizer,id,new Blob([new Uint8Array(png)],{type:"image/png"}));
      const invalidPhoto = await upload(organizer,id,new Blob(["1234"],{type:"image/png"}));
      await failure(organizer,"launch_tree",{group:id,style:"album",tasks:["Riddle"],photos:[{id:invalidPhoto,caption:"Bogus"}]},"invalid_file");
      await organizer.call("launch_tree",{group:id,style:"credits",tasks:["Solve the riddle","Draw a snowflake"],photos:[{id:photo,caption:"Winter photo"}]});
      const initial = (await state(dana,id)).tree!;
      assert.equal(initial.tasks.filter(task => task.done).length,0);
      assert.equal(initial.photos,null);
      assert.ok(await media(organizer,id,photo,307));
      await media(dana,id,photo,404);
      await media(d,id,photo,404);
      await failure(dana,"open_surprise",{group:id},"tree_incomplete");
      await failure(dana,"complete_task",{group:id,task:initial.tasks[0].id},"forbidden",403);
      await organizer.call("complete_task",{group:id,task:initial.tasks[0].id});
      await organizer.call("complete_task",{group:id,task:initial.tasks[0].id});
      assert.equal((await state(dana,id)).tree?.tasks.filter(task => task.done).length,1);
      await organizer.call("complete_task",{group:id,task:initial.tasks[1].id});
      await danaPage.getByRole("button",{name:"Ёлка группы"}).click();
      await danaPage.getByRole("button",{name:"Открыть сюрприз"}).click();
      await visible(danaPage,"Winter photo");
      await localized(danaPage,t => visible(danaPage,t("tree")));
      await capture(danaPage,"tree");
      assert.ok(await media(dana,id,photo,307));
      await media(d,id,photo,404);
    });

    await t.test("capsule date, hidden content and direct Storage protection", async () => {
      const id = group.id;
      const giver = await state(organizer,id);
      textRecipient = people.find(person => person.name === giver.give?.person.name)!;
      const voice = await state(dana,id);
      voiceRecipient = people.find(person => person.name === voice.give?.person.name)!;
      const fakeAudio = await upload(dana,id,new Blob([new Uint8Array(48)],{type:"audio/wav"}));
      await failure(dana,"seal_capsule",{group:id,file:fakeAudio},"invalid_file");
      const oversizedAudio = await upload(dana,id,wav(61));
      await failure(dana,"seal_capsule",{group:id,file:oversizedAudio},"invalid_file");
      await danaPage.goto(site + "/groups/" + id);
      await danaPage.getByRole("button",{name:/^Дарю/}).click();
      await danaPage.locator("summary").filter({hasText:"Капсула времени"}).click();
      await danaPage.getByRole("button",{name:"Голос",exact:true}).click();
      await danaPage.getByRole("button",{name:"Начать запись"}).click();
      await danaPage.getByRole("button",{name:/Остановить запись · 1/}).waitFor();
      await danaPage.getByRole("button",{name:/Остановить запись/}).click();
      await danaPage.locator("main audio[controls]").waitFor();
      await danaPage.getByRole("button",{name:"Запечатать капсулу"}).click();
      await danaPage.getByRole("dialog",{name:"Запечатать капсулу"}).getByRole("button",{name:"Подтвердить",exact:true}).click();
      await visible(danaPage,"Капсула запечатана");
      const fixture = await database.query<{file_id:string}>(
        "select c.file_id from private.capsules c join private.assignments p on p.id=c.assignment_id join private.members m on m.id=p.giver where p.exchange_id=$1 and m.account_id=$2",
        [id,dana.id]
      );
      audio = fixture.rows[0].file_id;
      fileIds.push(audio);
      await organizer.call("seal_capsule",{group:id,body:"See you next winter, little fox!"});
      if (textRecipient !== dana) await c.call("seal_capsule",{group:id,body:"Happy holidays from your secret Santa."});
      await failure(dana,"seal_capsule",{group:id,body:"Duplicate"},"capsule_exists");
      const date = (await state(textRecipient,id)).get?.capsule;
      assert.ok(date);
      assert.equal(date.available,false);
      assert.deepEqual(Object.keys(date).sort(),["available","opensAt"]);
      const dates = await database.query("select private.next_capsule_date('2026-11-30T18:59:00Z','Asia/Qyzylorda')::text before, private.next_capsule_date('2026-11-30T19:00:00Z','Asia/Qyzylorda')::text after");
      assert.match(dates.rows[0].before,/2026-11-30 19:00/);
      assert.match(dates.rows[0].after,/2027-11-30 19:00/);
      await failure(textRecipient,"open_capsule",{group:id},"capsule_closed");
      await media(voiceRecipient,id,audio,404);
      await media(null,id,audio,401);
      assert.ok((await voiceRecipient.data.storage.from("taino-private").download(audio)).error);
      assert.ok((await voiceRecipient.data.storage.from("taino-private").createSignedUrl(audio,45)).error);
    });

    await t.test("Telegram webhook, one-time connection and retries without private contents", async () => {
      const id = group.id;
      await new Promise<void>(resolve => bot.listen(0,"127.0.0.1",resolve));
      const address = bot.address();
      assert.ok(address && typeof address !== "string");
      botUrl = "http://127.0.0.1:" + address.port;
      assert.equal((await fetch(botUrl + "/healthz")).status,200);
      assert.equal((await fetch(botUrl + "/jobs",{method:"POST"})).status,403);
      assert.equal((await fetch(botUrl + "/webhook",{method:"POST"})).status,403);
      const {url} = await dana.call<{url:string}>("telegram_link",{locale:"en"});
      const token = new URL(url).searchParams.get("start");
      const chatId = 10000000 + parseInt(suffix.slice(0,6),16);
      const webhook = {method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"local-webhook"},body:JSON.stringify({
        message:{text:"/start " + token,chat:{type:"private",id:chatId},from:{id:chatId}}
      })};
      assert.equal((await fetch(botUrl + "/webhook",webhook)).status,200);
      assert.equal((await dana.call<{linked:boolean}>("account")).linked,true);
      assert.equal((await fetch(botUrl + "/webhook",webhook)).status,200);
      assert.match(traffic.at(-1)!.text,/expired/);
      const clash = await organizer.call<{url:string}>("telegram_link",{locale:"ru"});
      const clashToken = new URL(clash.url).searchParams.get("start");
      assert.equal((await fetch(botUrl + "/webhook",{...webhook,body:webhook.body.replace(token!,clashToken!)})).status,200);
      assert.equal((await organizer.call<{linked:boolean}>("account")).linked,false);
      for (const person of people) {
        if ((await state(person,id)).give?.person.name === dana.name) {
          await person.call("message",{group:id,direction:"give",nonce:randomUUID(),body:"Keep these plans secret."});
        }
      }
      const jobs = {method:"POST",headers:{Authorization:"Bearer local-queue"}};
      assert.equal((await fetch(botUrl + "/jobs",jobs)).status,200);
      assert.ok(traffic.some(event => event.outcome === "retry"));
      const retry = await database.query("select status, attempts from private.notifications where exchange_id=$1 and account_id=$2 and event='draw'",[id,dana.id]);
      assert.equal(retry.rows[0].status,"pending"); assert.equal(retry.rows[0].attempts,1);
      await database.query("update private.notifications set due_at=now()-interval '1 second' where exchange_id=$1 and account_id=$2 and attempts>0",[id,dana.id]);
      transient = false;
      assert.equal((await fetch(botUrl + "/jobs",jobs)).status,200);
      const delivered = await database.query("select status,attempts from private.notifications where exchange_id=$1 and account_id=$2 and event='draw'",[id,dana.id]);
      assert.equal(delivered.rows[0].status,"sent"); assert.equal(delivered.rows[0].attempts,2);
      assert.ok(traffic.some(event => event.outcome === "sent" && event.text.includes("draw is complete")));
      assert.ok(traffic.some(event => event.outcome === "sent" && event.text.includes("gift exchange is coming up")));
      assert.ok(traffic.some(event => event.outcome === "sent" && event.text.includes("new message") && event.text.endsWith("#get")));
      assert.ok(traffic.filter(event => event.text.includes("/groups/")).every(event => !/Alice|Dana|Sasha|on the way|meet\?|these plans/.test(event.text)));
    });

    await t.test("mutual reveal, archive, unlocked capsules and account deletion", async () => {
      const id = group.id;
      await database.query("update private.exchanges set draw_at=now()-interval '2 hours',handoff_at=now()-interval '1 hour' where id=$1",[id]);
      assert.equal((await state(organizer,id)).phase,"handoff");
      await organizer.call("consent",{group:id,direction:"give",agree:true});
      assert.deepEqual((await chat(textRecipient,id,"get")).person,{available:true});
      await textRecipient.call("consent",{group:id,direction:"get",agree:true});
      assert.equal((await chat(textRecipient,id,"get")).person.name,organizer.name);
      const missing = await organizer.call<{missing:number}>("archive",{group:id});
      assert.equal(missing.missing,2);
      await organizer.call("archive",{group:id,confirmedMissing:2});
      assert.equal((await state(organizer,id)).phase,"archive");
      await failure(organizer,"message",{group:id,direction:"give",nonce:randomUUID(),body:"Archived"},"archived");
      await failure(organizer,"consent",{group:id,direction:"give",agree:false},"archived");
      await failure(organizer,"received",{group:id},"archived");
      assert.equal((await chat(textRecipient,id,"get")).person.name,organizer.name);
      assert.ok(await media(dana,id,photo,307));
      await database.query("update private.capsules c set opens_at=now()-interval '1 second' from private.assignments p where c.assignment_id=p.id and p.exchange_id=$1",[id]);
      await database.query("update private.notifications set due_at=now()-interval '1 second' where exchange_id=$1 and event='capsule'",[id]);
      assert.equal((await textRecipient.call<OpenCapsule>("open_capsule",{group:id})).body,"See you next winter, little fox!");
      assert.equal((await voiceRecipient.call<OpenCapsule>("open_capsule",{group:id})).file,audio);
      assert.ok(await media(voiceRecipient,id,audio,307));
      await media(dana,id,audio,404);
      await media(d,id,audio,404);
      assert.equal((await fetch(botUrl + "/jobs",{method:"POST",headers:{Authorization:"Bearer local-queue"}})).status,200);
      assert.ok(traffic.some(event => event.text.includes("#capsule")));
      await danaPage.goto(site + "/groups/" + id + "#capsule");
      await visible(danaPage,"Обмен завершён. История доступна для чтения.");
      await localized(danaPage,t => visible(danaPage,t("openCapsule")));
      await danaPage.getByRole("button",{name:"Открыть капсулу",exact:true}).click();
      await visible(danaPage,textRecipient === dana ? "See you next winter, little fox!" : "Happy holidays from your secret Santa.");
      await capture(danaPage,"capsule");
      await organizer.call("delete_account");
      assert.equal((await organizer.call<{signedIn:boolean}>("account")).signedIn,false);
      assert.equal((await state(dana,id)).organizer,true);
      assert.equal((await chat(textRecipient,id,"get")).messages?.some(message => !message.mine),false);
      assert.equal((await chat(textRecipient,id,"get")).person.available,false);
      assert.deepEqual((await state(dana,id)).progress,{purchased:1,received:1,total:3});
      await failure(textRecipient,"open_capsule",{group:id},"not_found",404);
    });

    await t.test("a full 17-person exchange saves complete assignments with exclusions", async () => {
      const large = await create(d,"Seventeen participants",options("Seventeen participants",{capacity:17}));
      const others = [dana,c];
      for (let index = 0; index < 14; index++) others.push(await actor("Guest" + index));
      for (const person of others) await join(person,large.code!);
      const roster = (await state(d,large.id)).people;
      assert.equal(roster.length,17);
      for (let index = 0; index < 17; index++) assert.equal(roster[index].ready,false);
      for (let index = 0; index < 17; index++) await d.call("exclusion",{
        group:large.id,first:roster[index].id,second:roster[(index+1)%17].id,enabled:true
      });
      await Promise.all([d,...others].map(person => person.call("ready",{group:large.id,ready:true})));
      await d.call("draw",{group:large.id});
      const stats = await database.query(
        "select count(*) as total, count(distinct giver) as givers, count(distinct recipient) as recipients, count(e.first_id) as excluded from private.assignments p left join private.exclusions e on e.exchange_id=p.exchange_id and e.first_id=least(p.giver,p.recipient) and e.second_id=greatest(p.giver,p.recipient) where p.exchange_id=$1",
        [large.id]
      );
      assert.deepEqual(stats.rows[0],{total:"17",givers:"17",recipients:"17",excluded:"0"});
    });

    await t.test("custom controls save the schedule and support group settings", async () => {
      const words = translate("ru");
      const context = await browser.newContext({ ...mobileOptions, viewport:{width:390,height:844}, timezoneId:"UTC" });
      try {
        const page = await browserContext(d,context);
        await page.goto(site + "/create");
        const title = "Custom schedule " + suffix;
        await page.getByLabel(words("groupName")).fill(title);
        await page.getByLabel(words("budget")).fill("50");
        const currency = page.getByRole("button",{name:new RegExp("^" + words("currency"))});
        await currency.focus();
        await page.keyboard.press("ArrowDown");
        const currencies = page.getByRole("listbox",{name:words("currency")});
        await currencies.getByRole("option",{name:words("currencyTenge")}).waitFor();
        await capture(page,"picker-currency",false);
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        assert.match((await currency.textContent()) ?? "", /Доллары/);
        await currency.click();
        await page.keyboard.press("Escape");
        await currencies.waitFor({state:"hidden"});
        assert.equal(await currency.evaluate(element => element === document.activeElement),true);
        await page.getByRole("button",{name:words("setupNext")}).click();

        const draw = page.getByRole("group",{name:words("drawDate")});
        const date = draw.getByRole("button",{name:new RegExp("^" + words("calendarDay"))});
        const before = await date.textContent();
        await date.click();
        const grid = page.getByRole("grid");
        await grid.waitFor();
        await capture(page,"picker-calendar",false);
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
        assert.notEqual(await date.textContent(),before);

        const time = draw.getByRole("button",{name:new RegExp("^" + words("calendarTime"))});
        await time.click();
        const clock = page.getByRole("dialog",{name:words("calendarTime")});
        const minutes = clock.getByRole("listbox",{name:words("timeMinutes")});
        await minutes.waitFor();
        assert.equal(await minutes.evaluate(list => {
          const style = getComputedStyle(list);
          const pageStyle = getComputedStyle(document.documentElement);
          return list.scrollHeight > list.clientHeight && style.scrollbarWidth === "thin" && style.scrollbarColor === pageStyle.scrollbarColor;
        }),true);
        await capture(page,"picker-time",false);
        const hours = clock.getByRole("listbox",{name:words("timeHours")});
        const selectedHour = hours.locator('[aria-selected="true"]');
        await selectedHour.press("End");
        await page.keyboard.press("Enter");
        await minutes.getByRole("option",{name:"05",exact:true}).click();
        await clock.getByRole("button",{name:words("confirm")}).click();
        assert.equal(await time.textContent(),"23:05");
        await mobile(page);

        await page.getByRole("button",{name:words("setupNext")}).click();
        await page.getByRole("button",{name:words("create"),exact:true}).click();
        await page.waitForURL("**/groups/*");
        const id = new URL(page.url()).pathname.split("/").at(-1)!;
        groupIds.push(id);
        const saved = await state(d,id);
        assert.equal(saved.title,title);
        assert.equal(saved.currency,"USD");
        assert.match(saved.drawAt,/T23:05:00/);

        await join(c,saved.code!);
        await join(dana,saved.code!);
        await page.setViewportSize({width:1440,height:960});
        await page.locator("summary").filter({hasText:words("exclusions")}).click();
        await page.getByRole("button",{name:new RegExp("^" + words("firstPerson"))}).click();
        await page.getByRole("option",{name:c.name,exact:true}).click();
        await page.getByRole("button",{name:new RegExp("^" + words("secondPerson"))}).click();
        assert.equal(await page.getByRole("option",{name:c.name,exact:true}).count(),0);
        await page.getByRole("option",{name:dana.name,exact:true}).click();
        await page.getByRole("button",{name:words("addPair")}).click();
        await page.getByText(c.name + " · " + dana.name,{exact:true}).or(page.getByText(dana.name + " · " + c.name,{exact:true})).waitFor();

        await page.getByRole("button",{name:words("tree"),exact:true}).click();
        await page.getByRole("button",{name:new RegExp("^" + words("surprise"))}).click();
        await page.getByRole("option",{name:words("credits")}).click();
        await page.getByRole("button",{name:new RegExp("^" + words("surprise") + " " + words("credits"))}).waitFor();
      } finally {
        await context.close();
      }
    });
  } finally {
    if (bot.listening) await new Promise<void>(resolve => bot.close(() => resolve()));
  }
});
