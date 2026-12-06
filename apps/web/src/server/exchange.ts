
import type { Account, Group, ListedGroup } from "@/model";
import { drawAssignments, type Exclusion } from "./draw";
import { type Input, scheduleInUtc } from "./input";
import { authConfigured, service, session, currentUser } from "./supabase";
import { validateUploads } from "./media";
import { checkWishlistPrices, previewWishPrice } from "./wish-prices";
import type { User } from "@supabase/supabase-js";

export type Database = ReturnType<typeof service>;

export async function rpc<T>(db: Database, name: string, parameters: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, parameters);
  if (error?.code === "P0001") throw new Error(error.message);
  if (error) {
    console.error("Database operation failed", name, error.code);
    throw new Error("unavailable");
  }
  return data as T;
}

export async function exchange(input: Input, verifiedUser?: User) {
  const user = verifiedUser ?? await currentUser();
  const actor = user?.id ?? null;
  if (!actor && (input.action === "account" || input.action === "bootstrap")) {
    const account = { configured: authConfigured(), signedIn: false, locale: "ru", linked: false };
    return input.action === "bootstrap" ? { account, groups: [], group: null } : account;
  }
  if (!actor && input.action !== "invite") throw new Error(authConfigured() ? "auth" : "setup");
  const db = service();
  const lobby = <T>(action: string, payload: object = input) => rpc<T>(db, "taino_lobby", { actor, action, input: payload });
  const extra = <T>(action: string, payload: object = input) => rpc<T>(db, "taino_extras", { actor, action, input: payload });

  const identity = {
    configured: true, signedIn: true,
    displayName: String(user?.user_metadata.full_name || user?.user_metadata.name || user?.user_metadata.preferred_username || ""),
    provider: String(user?.app_metadata.provider || "")
  };
  const accountView = async (): Promise<Account> => ({
    ...await extra<{ locale: Account["locale"]; linked: boolean }>("account"), ...identity
  });

  switch (input.action) {
    case "bootstrap": {
      const data = await rpc<{account:Account;groups:ListedGroup[];group:Group | null}>(db,"taino_bootstrap",{
        actor,target_group:input.group ?? null,last_group:input.lastGroup ?? null,home:input.home
      });
      return {...data,account:{...data.account,...identity}};
    }
    case "create":
    case "schedule": {
      let schedule;
      try { schedule = scheduleInUtc(input); } catch { throw new Error("schedule"); }
      return lobby(input.action, schedule);
    }
    case "draw": {
      const draw = await lobby<{ countdownUntil: string } | { members: string[]; exclusions: Exclusion[] }>("draw_input");
      if ("countdownUntil" in draw) return draw;
      const pairs = drawAssignments(draw.members, draw.exclusions);
      if (!pairs) throw new Error("draw_impossible");
      return lobby("draw_commit", { group: input.group, pairs });
    }
    case "wish_price":
    case "wishes": {
      const { currency, archivedAt } = await lobby<Pick<Group, "currency" | "archivedAt">>("state");
      if (archivedAt) throw new Error("archived");
      if (input.action === "wish_price") return previewWishPrice(input.link, input.title, currency);
      if (currency !== input.currency) throw new Error("wish_currency_changed");
      const wishes = await checkWishlistPrices(input.wishes, currency);
      return rpc(db, "taino_save_wishes", { actor, target_group: input.group, currency, wishes });
    }
    case "exclusion":
      if (input.replaces) return rpc(db, "taino_replace_exclusion", { actor, input });
      return lobby(input.action);
    case "upload": {
      const file = await extra<{ id: string }>("upload");
      const { data, error } = await db.storage.from("taino-private").createSignedUploadUrl(file.id, { upsert: false });
      if (error) throw new Error("upload_failed");
      return { id: file.id, url: data.signedUrl };
    }
    case "seal_capsule":
      if (input.file) await validateUploads(db, actor!, input.group, "audio", [input.file]);
      return extra(input.action);
    case "launch_tree":
      await validateUploads(db, actor!, input.group, "photo", input.photos.map(photo => photo.id));
      return extra(input.action);
    case "account":
      return accountView();
    case "telegram_link": {
      const bot = process.env.TELEGRAM_BOT_USERNAME;
      if (!bot || !/^[A-Za-z0-9_]{5,32}$/.test(bot)) throw new Error("telegram_setup");
      const { token } = await extra<{ token: string }>("telegram_link");
      return { url: "https://t.me/" + bot + "?start=" + token };
    }
    case "delete_account": {
      const { files } = await extra<{ files: string[] }>("delete_account");
      if (files.length) {
        const result = await db.storage.from("taino-private").remove(files);
        if (result.error) throw new Error("delete_retry");
      }
      const { error } = await db.auth.admin.deleteUser(actor!);
      if (error && error.status !== 404) throw new Error("delete_retry");
      await (await session()).auth.signOut({ scope: "local" });
      return {};
    }
    case "open_capsule":
    case "complete_task":
    case "open_surprise":
    case "locale":
    case "telegram_unlink":
      return extra(input.action);
    default:
      return lobby(input.action);
  }
}
