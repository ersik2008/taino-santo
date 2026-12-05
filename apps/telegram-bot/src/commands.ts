import type { SupabaseClient } from "@supabase/supabase-js";
import type { Sending, SendOptions } from "./worker.ts";
import { rpc } from "./database.ts";

type Locale = "ru" | "kk" | "en";
type Group = { id: string; title: string; code: string; phase: string; budget: number; currency: string;
  capacity: number; members: number; readyCount: number; purchased: number; received: number;
  ready: boolean; organizer: boolean; handoffAt: string; zone: string };
type Dashboard = { locale: Locale; groups: Group[] };
export type TelegramUpdate = {
  update_id?: number;
  message?: { text?: string; write_access_allowed?: object; chat?: { type?: string; id?: number }; from?: { id?: number; language_code?: string } };
  callback_query?: { id?: string; data?: string; from?: { id?: number; language_code?: string }; message?: { chat?: { type?: string; id?: number } } };
};

const copy = {
  welcome: ["🎅 Тайный Санта — обмен подарками для друзей\nСоздайте группу или присоединитесь по коду. В мини-приложении вас ждут вишлист, конверт, анонимные чаты и капсула времени.","🎅 Құпия Санта — достарға арналған сыйлық алмасу\nТоп құрыңыз немесе код арқылы қосылыңыз. Шағын қолданбада тілектер тізімі, конверт, анонимді чаттар және уақыт капсуласы бар.","🎅 Secret Santa — a gift exchange with friends\nCreate a group or join with a code. Open the Mini App for wishlists, your envelope, anonymous chats and time capsules."],
  help: ["/app — открыть приложение\n/create — создать Тайного Санту\n/join 123456 — вступить по коду\n/groups — мои группы\n/status — прогресс подарков\n/wishlist — мой вишлист\n/notifications — уведомления\n/language — язык\n\nЛичные пары и переписка доступны только вам в мини-приложении.","/app — қолданбаны ашу\n/create — Құпия Санта құру\n/join 123456 — кодпен қосылу\n/groups — менің топтарым\n/status — сыйлықтар барысы\n/wishlist — тілектерім\n/notifications — хабарландырулар\n/language — тіл\n\nЖеке жұптар мен хаттар тек шағын қолданбада қолжетімді.","/app — open the app\n/create — create Secret Santa\n/join 123456 — join with a code\n/groups — my groups\n/status — gift progress\n/wishlist — my wishlist\n/notifications — notifications\n/language — language\n\nYour private assignment and conversations stay in the Mini App."],
  open: ["Открыть Тайный Санта","Құпия Сантаны ашу","Open Secret Santa"],
  create: ["Создать Тайного Санту","Құпия Санта құру","Create Secret Santa"],
  join: ["Вступить в группу","Топқа қосылу","Join the group"],
  groups: ["Мои группы","Менің топтарым","My groups"],
  empty: ["Пока нет групп. Создайте Тайного Санту или отправьте /join и шестизначный код приглашения.","Әзірге топтар жоқ. Құпия Санта құрыңыз немесе /join және алты таңбалы кодты жіберіңіз.","No groups yet. Create Secret Santa or send /join followed by a six-digit invitation code."],
  login: ["Откройте мини-приложение, чтобы войти. Если уже играете на сайте, подключите этого бота в настройках аккаунта.","Кіру үшін шағын қолданбаны ашыңыз. Сайтта ойнап жүрсеңіз, аккаунт баптауларында ботты қосыңыз.","Open the Mini App to sign in. If you already play on the website, connect this bot in your account settings."],
  wishlist: ["Заполните пожелания, размеры и что точно не дарить в мини-приложении.","Шағын қолданбада тілектеріңізді, өлшемдерді және қажет емес сыйлықтарды жазыңыз.","Add gift wishes, sizes and things to avoid in the Mini App."],
  notifications: ["Здесь приходят уведомления о жеребьёвке, новых сообщениях, вручении за сутки и открытии капсулы. Управление подключением — в аккаунте.","Мұнда жеребе, жаңа хабарламалар, сыйлық табыстауға бір күн қалғаны және капсуланың ашылуы туралы хабарланады. Байланысты аккаунтта басқарыңыз.","Receive draw results, new-message alerts, a reminder 24 hours before gift giving and capsule-opening alerts. Manage the connection in your account."],
  choose: ["Выберите группу:","Топты таңдаңыз:","Choose a group:"],
  ready: ["Я готов","Мен дайынмын","I’m ready"],
  unready: ["Снять готовность","Дайындықты алып тастау","Not ready yet"],
  bought: ["Подарок куплен","Сыйлық сатып алынды","Gift purchased"],
  received: ["Подарок получен","Сыйлық алынды","Gift received"],
  confirm: ["Подтвердить","Растау","Confirm"],
  confirmStatus: ["Подтвердить этот статус подарка?","Сыйлық мәртебесін растайсыз ба?","Confirm this gift status?"],
  saved: ["Готово! Статус сохранён.","Дайын! Мәртебе сақталды.","Done! Your status is saved."],
  unavailable: ["Действие сейчас недоступно. Откройте группу и проверьте её состояние.","Әрекет қазір қолжетімсіз. Топты ашып, күйін тексеріңіз.","This action is unavailable right now. Open the group to check its state."],
  code: ["Отправьте /join и код из 6 цифр, например /join 123456.","/join және 6 таңбалы кодты жіберіңіз, мысалы /join 123456.","Send /join followed by a six-digit code, for example /join 123456."],
  connected: ["Telegram подключён. Здесь будут уведомления Тайного Санты.","Telegram қосылды. Құпия Санта хабарландырулары осында келеді.","Telegram connected. Secret Santa notifications will appear here."],
  expired: ["Ссылка истекла. Создайте новую в Тайном Санте.","Сілтеменің мерзімі өтті. Құпия Сантада жаңасын жасаңыз.","This link has expired. Request a new one in Secret Santa."],
  linked: ["Привязка занята. Отключите её в Тайном Санте.","Байланыс бос емес. Оны Құпия Сантада ажыратыңыз.","This connection is already in use. Disconnect it in Secret Santa first."],
  lobby: ["Собираем компанию","Топ жинаймыз","Gathering the group"],
  countdown: ["Открываем конверты","Конверттер ашылады","Opening envelopes"],
  preparation: ["Готовим подарки","Сыйлық дайындаймыз","Preparing gifts"],
  handoff: ["Вручаем подарки","Сыйлық табыстаймыз","Giving gifts"],
  archive: ["В архиве","Мұрағатта","Archived"],
  progress: ["Участники: {members}/{capacity} · Готовы: {readyCount}\nКуплено: {purchased} · Получено: {received}","Қатысушылар: {members}/{capacity} · Дайын: {readyCount}\nСатып алынды: {purchased} · Алынды: {received}","Participants: {members}/{capacity} · Ready: {readyCount}\nPurchased: {purchased} · Received: {received}"]
} as const;

function words(locale: Locale) {
  const index = { ru: 0, kk: 1, en: 2 }[locale];
  return (key: keyof typeof copy) => copy[key][index];
}

export function appButton(site: string, text: string, start = "") {
  const url = new URL("/mini", site);
  if (start) url.searchParams.set("start", start);
  return url.protocol === "https:" ? { text, web_app: { url: url.href } } : { text, url: url.href };
}

export async function handleTelegramUpdate({ db, send, site, event, answer }: {
  db: SupabaseClient; send: Sending; site: string; event: TelegramUpdate;
  answer?: (query: string) => Promise<void>;
}) {
  const callback = event.callback_query;
  const message = event.message;
  const from = callback?.from ?? message?.from;
  const chat = callback?.message?.chat ?? message?.chat;
  if (!Number.isSafeInteger(from?.id) || !from?.id || from.id <= 0 || chat?.type !== "private" || chat.id !== from.id) return;
  const chatId = from.id;
  const dashboard = await rpc<Dashboard | null>(db,"taino_telegram_dashboard",{telegram_user:chatId});
  const language = from.language_code?.split("-")[0];
  const locale: Locale = dashboard?.locale ?? (language === "kk" || language === "en" ? language : "ru");
  const t = words(locale);
  const say = async (text: string, options?: SendOptions) => {
    const result = await send(String(chatId),text,options);
    if (result.outcome === "retry") throw Error("Telegram reply needs a retry");
  };
  const open = (text: string, start = "") => say(text, { reply_markup: { inline_keyboard: [[appButton(site,t("open"),start)]] } });

  if (callback) {
    if (callback.id && answer) await answer(callback.id);
    const match = /^(locale|ready1|ready0|bought|received|confirm_bought|confirm_received):([a-f0-9-]{36}|ru|kk|en)$/.exec(callback.data ?? "");
    if (!match || !dashboard) return;
    const [,action,value] = match;
    if (action === "locale") {
      if (!["ru","kk","en"].includes(value)) return;
      await rpc(db,"taino_telegram_action",{telegram_user:chatId,action:"locale",input:{locale:value}});
      await open(words(value as Locale)("welcome"));
      return;
    }
    const group = dashboard.groups.find(group => group.id === value);
    if (!group) return;
    if (action === "bought" || action === "received") {
      await say(t("confirmStatus"), { reply_markup: { inline_keyboard: [[{text:t("confirm"),callback_data:"confirm_"+action+":"+value}]] } });
      return;
    }
    try {
      await rpc(db,"taino_telegram_action",{telegram_user:chatId,
        action:action.startsWith("ready") ? "ready" : action === "confirm_bought" ? "purchased" : "received",
        input:{group:value,...(action.startsWith("ready") ? {ready:action === "ready1"} : {})}});
      await open(t("saved"),"group_"+value);
    } catch { await open(t("unavailable"),"group_"+value); }
    return;
  }

  if (message?.write_access_allowed && dashboard) {
    const actor = await rpc<string>(db,"taino_telegram_user",{telegram_user:chatId});
    await rpc(db,"taino_telegram_enable",{telegram_user:chatId,actor});
    await open(t("connected"));
    return;
  }
  const command = /^\/(\w+)(?:@\w+)?(?:\s+(.+))?$/.exec(message?.text?.trim() ?? "");
  if (!command) { await open(t("help")); return; }
  const [,name,argument] = command;
  if (name === "start" && /^[a-f0-9]{64}$/.test(argument ?? "")) {
    const result = await rpc<Locale | "expired" | "linked">(db,"taino_connect",{token:argument,telegram_chat:chatId});
    const connected = result === "ru" || result === "kk" || result === "en";
    await open(connected ? words(result)("connected") : t(result));
    return;
  }
  if (name === "join" || name === "start" && /^invite_\d{6}$/.test(argument ?? "")) {
    const code = (argument ?? "").replace(/^invite_/,"").replace(/\s/g,"");
    if (!/^\d{6}$/.test(code)) { await say(t("code")); return; }
    await say(t("join"),{reply_markup:{inline_keyboard:[[appButton(site,t("join"),"invite_"+code)]]}});
    return;
  }
  if (name === "start" || name === "app" || name === "create" || name === "help") {
    if (name === "help") { await open(t("help")); return; }
    if (name === "create") { await open(t("create"),"create"); return; }
    await say(t("welcome"),{reply_markup:{inline_keyboard:[
      [appButton(site,t("open"))],[appButton(site,t("create"),"create")],
      ...(dashboard ? [[appButton(site,t("groups"),"groups")]] : [])
    ]}});
    return;
  }
  if (!dashboard) { await open(t("login")); return; }
  if (name === "language") {
    await say("Русский · Қазақша · English",{reply_markup:{inline_keyboard:[[
      {text:"Русский",callback_data:"locale:ru"},{text:"Қазақша",callback_data:"locale:kk"},{text:"English",callback_data:"locale:en"}
    ]]}});
    return;
  }
  if (name === "notifications") { await open(t("notifications"),"account"); return; }
  if (!["groups","status","wishlist"].includes(name)) { await open(t("help")); return; }
  if (!dashboard.groups.length) { await open(t("empty"),"create"); return; }
  for (const group of dashboard.groups) {
    const phase = group.phase as "lobby" | "countdown" | "preparation" | "handoff" | "archive";
    const text = group.title + "\n" + t(phase) + " · " + group.budget + " " + group.currency + "\n" +
      t("progress").replace(/\{(\w+)\}/g,(_all,key: keyof Group) => String(group[key]));
    const keyboard: NonNullable<SendOptions["reply_markup"]>["inline_keyboard"] = [
      [appButton(site,t("open"),"group_"+group.id+(name === "wishlist" ? "_wishlist" : ""))]
    ];
    if (name === "status" && phase === "lobby") keyboard.push([{text:t(group.ready ? "unready" : "ready"),callback_data:(group.ready ? "ready0:" : "ready1:")+group.id}]);
    if (name === "status" && ["preparation","handoff"].includes(phase)) keyboard.push([
      {text:t("bought"),callback_data:"bought:"+group.id},{text:t("received"),callback_data:"received:"+group.id}
    ]);
    await say(name === "wishlist" ? group.title + "\n" + t("wishlist") : text,{reply_markup:{inline_keyboard:keyboard}});
  }
}
