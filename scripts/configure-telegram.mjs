import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const env = {...parseEnv(readFileSync(new URL("../apps/web/.env.local",import.meta.url),"utf8")),...process.env};
const site = new URL(process.argv[2] || "");
if (site.protocol !== "https:" || site.pathname !== "/" || site.search || site.hash) throw Error("Provide the public HTTPS application origin");
async function call(method,body = {}) {
  const response = await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/"+method,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw Error("Telegram configuration failed: "+method+" ("+response.status+")");
  return result.result;
}
const bot = await call("getMe");
if (bot.username !== env.TELEGRAM_BOT_USERNAME) throw Error("Bot username does not match the configured token");
const descriptions = {
  ru:["Открыть приложение","Создать Тайного Санту","Вступить по коду","Мои группы","Прогресс подарков","Мой вишлист","Уведомления","Выбрать язык","Помощь"],
  kk:["Қолданбаны ашу","Құпия Санта құру","Кодпен қосылу","Менің топтарым","Сыйлықтар барысы","Тілектерім","Хабарландырулар","Тілді таңдау","Көмек"],
  en:["Open the Mini App","Create Secret Santa","Join with an invitation code","My groups","Gift progress","My wishlist","Notifications","Choose language","Help"]
};
const names = ["app","create","join","groups","status","wishlist","notifications","language","help"];
for (const language_code of ["","ru","kk","en"]) {
  const labels = descriptions[language_code || "ru"];
  await call("setMyCommands",{language_code,commands:names.map((command,i)=>({command,description:labels[i]}))});
}
await call("setMyDescription",{description:"🎅 Тайный Санта — обмен подарками для друзей и коллег. Создавайте группы, приглашайте по коду, заполняйте вишлист, открывайте свой конверт и общайтесь анонимно. Всё в Telegram."});
await call("setMyShortDescription",{short_description:"Тайный Санта в Telegram: группы, вишлисты, жеребьёвка, анонимные чаты и уведомления."});
await call("setChatMenuButton",{menu_button:{type:"web_app",text:"🎅 Открыть",web_app:{url:new URL("/mini",site).href}}});
await call("setWebhook",{url:new URL("/api/telegram/webhook",site).href,secret_token:env.TELEGRAM_WEBHOOK_SECRET,
  allowed_updates:["message","callback_query"],max_connections:10});
const webhook = await call("getWebhookInfo");
if (webhook.url !== new URL("/api/telegram/webhook",site).href) throw Error("Webhook verification failed");
console.log("Configured @"+bot.username+": localized commands, Mini App menu and verified HTTPS webhook");
console.log("Pending Telegram updates:",webhook.pending_update_count);
