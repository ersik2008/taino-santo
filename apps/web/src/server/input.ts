
import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";
import { locales } from "@/model";
import { PRIVACY_VERSION } from "@/privacy";

const text = (length: number) => z.string().trim().max(length);
const required = (length: number) => text(length).min(1);
const group = z.uuid();
const code = z.string().regex(/^\d{6}$/);
const direction = z.enum(["give","get"]);
const locale = z.enum(locales);
// Avatar strings are persisted in profiles, so accept historical and future IDs as well.
const profile = { name: required(50), avatar: z.string().trim().min(1).max(64) };
const details = text(1000);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d\d:\d\d$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const price = z.number().min(0.01).max(9999999999.99).multipleOf(0.01);
const schedule = {
  title: required(80), budget: price, currency,
  drawAt: localDate, handoffAt: localDate, zone: required(80), capacity: z.int().min(3).max(64)
};
const withGroup = { group };
const command = <Action extends string, Fields extends z.ZodRawShape>(action: Action, fields: Fields) =>
  z.object({ ...fields, action: z.literal(action) });
const link = z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(1000)]);
const person = z.uuid().transform(value => value.toLowerCase());
const replacement = z.object({ first: person, second: person }).refine(pair => pair.first !== pair.second);

export const actions = z.discriminatedUnion("action", [
  command("bootstrap", { group: group.optional(), lastGroup: group.optional(), home: z.boolean().default(false) }),
  command("account", {}), command("list", {}), command("invite", { code }),
  command("privacy_accept", { version: z.literal(PRIVACY_VERSION) }), command("export_data", {}),
  command("join", { code, ...profile }), command("create", { ...schedule, ...profile, details }),
  command("state", withGroup), command("chat", { group, direction }),
  command("schedule", { group, ...schedule }), command("details", { group, details }),
  command("profile", { group, ...profile }), command("ready", { group, ready: z.boolean() }),
  command("remove", { group, member: z.uuid() }), command("leave", withGroup),
  command("wishes", { group, currency, wishes: z.object({
    items: z.array(z.object({ title: required(100), note: text(300), link, estimatedPrice: price })).max(20), sizes: text(250), avoid: text(500)
  }) }),
  command("wish_price", { group, title: text(100), link: z.url({ protocol: /^https?$/ }).max(1000) }),
  command("exclusion", { group, first: person, second: person, enabled: z.boolean(), replaces: replacement.optional() })
    .refine(value => value.first !== value.second && (!value.replaces || value.enabled)),
  command("draw", withGroup), command("open", withGroup),
  command("message", { group, direction, nonce: z.uuid(), body: required(2000) }),
  command("see", { group, direction, message: z.int().nonnegative(), wishes: z.boolean() }),
  command("purchased", withGroup), command("received", withGroup), command("consent", { group, direction, agree: z.boolean() }),
  command("archive", { group, confirmedMissing: z.int().nonnegative().optional() }),
  command("upload", { group, contentType: z.enum(["image/jpeg","image/png","image/webp","audio/wav"]) }),
  command("seal_capsule", { group, body: required(4000).optional(), file: z.uuid().optional() })
    .refine(value => Boolean(value.body) !== Boolean(value.file)),
  command("open_capsule", withGroup),
  command("launch_tree", { group, style: z.enum(["album","credits"]), tasks: z.array(required(160)).min(1).max(20),
    photos: z.array(z.object({ id: z.uuid(), caption: text(140) })).min(1).max(12) }),
  command("complete_task", { group, task: z.uuid() }), command("open_surprise", withGroup),
  command("locale", { locale }), command("telegram_link", { locale }), command("telegram_unlink", {}), command("delete_account", {})
]);

export type Input = z.infer<typeof actions>;

export function scheduleInUtc(input: Extract<Input, {action: "create" | "schedule"}>) {
  const zone = new Intl.DateTimeFormat("en", { timeZone: input.zone }).resolvedOptions().timeZone;
  const instant = (value: string) => Temporal.PlainDateTime.from(value).toZonedDateTime(zone, { disambiguation: "reject" }).toInstant().toString();
  return { ...input, zone, drawAt: instant(input.drawAt), handoffAt: instant(input.handoffAt) };
}
