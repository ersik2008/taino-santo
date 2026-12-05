import "server-only";
import { service, session } from "./supabase";
import type { TelegramUser } from "@/telegram/init-data";

export async function telegramAccount(user: TelegramUser) {
  const db = service();
  const resolve = async () => {
    const result = await db.rpc("taino_telegram_user", { telegram_user: user.id });
    if (result.error) throw Error("unavailable");
    return result.data as string | null;
  };
  let id = await resolve();
  if (!id) {
    const created = await db.auth.admin.createUser({
      email: "telegram." + user.id + "@users.taino.invalid", email_confirm: true,
      app_metadata: { telegram_user_id: String(user.id) },
      user_metadata: { full_name: [user.first_name, user.last_name].filter(Boolean).join(" ").slice(0,100), provider: "telegram" }
    });
    // A concurrent request may have already created this Telegram account.
    id = await resolve();
    if (!id || created.error && !["email_exists", "email_exists_or_phone_exists"].includes(created.error.code ?? "")) throw Error("unavailable");
    const locale = user.language_code?.startsWith("kk") ? "kk" : user.language_code?.startsWith("ru") ? "ru" : "en";
    const saved = await db.rpc("taino_extras", { actor: id, action: "locale", input: { locale } });
    if (saved.error) throw Error("unavailable");
  }
  return id;
}

export async function setTelegramSession(id: string) {
  const client = await session();
  const current = await client.auth.getUser();
  if (current.data.user?.id === id) return current.data.user;
  const db = service();
  const existing = await db.auth.admin.getUserById(id);
  if (existing.error || !existing.data.user) throw Error("unavailable");
  let email = existing.data.user.email;
  if (!email) {
    email = "account." + id + "@users.taino.invalid";
    const updated = await db.auth.admin.updateUserById(id, { email, email_confirm: true });
    if (updated.error) throw Error("unavailable");
  }
  const link = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error || link.data.user.id !== id) throw Error("unavailable");
  const verified = await client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "email" });
  if (verified.error || verified.data.user?.id !== id) throw Error("unavailable");
  return verified.data.user;
}
