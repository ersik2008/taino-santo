import { createHmac, timingSafeEqual } from "node:crypto";

export type TelegramUser = {
  id: number; first_name: string; last_name?: string; username?: string;
  language_code?: string; allows_write_to_pm?: boolean;
};

export function verifyTelegramData(raw: string, token: string, now = Date.now()) {
  if (!raw || raw.length > 16384) throw Error("telegram_invalid");
  const data = new URLSearchParams(raw);
  if ([...data.keys()].some(key => data.getAll(key).length !== 1)) throw Error("telegram_invalid");
  const hash = data.get("hash") ?? "";
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("telegram_invalid");
  data.delete("hash");
  data.sort();
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", secret).update([...data].map(([key,value]) => key + "=" + value).join("\n")).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) throw Error("telegram_invalid");
  const issued = Number(data.get("auth_date"));
  const age = now / 1000 - issued;
  if (!Number.isSafeInteger(issued) || issued <= 0 || age < -30 || age > 3600) throw Error("telegram_expired");
  let user: TelegramUser & { is_bot?: boolean };
  try { user = JSON.parse(data.get("user") ?? "null"); } catch { throw Error("telegram_invalid"); }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.first_name !== "string" || user.is_bot) throw Error("telegram_invalid");
  return { user, start: data.get("start_param") ?? "" };
}
