
export type Locale = "ru" | "kk" | "en";
export type Direction = "give" | "get";
export type Phase = "lobby" | "countdown" | "preparation" | "handoff" | "archive";
export type Person = { available: boolean; name?: string | null; avatar?: string | null };
export type Member = Person & { id: string; ready: boolean; organizer: boolean };
export type WishBudgetStatus = "within_budget" | "over_budget" | "unconfirmed";
export type PriceQuote = { title: string; amount: number };
export type WishPrice = { estimatedPrice?: number | null; status?: WishBudgetStatus; linkQuote?: PriceQuote | null; marketPrice?: number | null; linkMismatch?: boolean };
export type WishInput = { title: string; note: string; link: string; estimatedPrice: number };
export type Wishlist = { items: ({ title: string; note: string; link: string } & WishPrice)[]; sizes: string; avoid: string };
export type WishlistInput = { items: WishInput[]; sizes: string; avoid: string };
export type WishPricePreview = { quote: PriceQuote | null; matches: boolean };
export type Capsule = { opensAt: string; available: boolean };
export type OpenCapsule = { body: string | null; file: string | null; person: Person };
export type Message = { id: number; mine: boolean; body: string; sentAt: string };
export type Chat = {
  person: Person; wishes: Wishlist | null; wishesChanged: boolean; purchased: boolean | null;
  received: boolean | null; consent: boolean; unread: number; messages: Message[] | null; capsule: Capsule | null;
};
export type Photo = { id: string; caption: string };
export type Tree = { opened: boolean; tasks: { id: string; title: string; done: boolean }[]; style: "album" | "credits" | null; photos: Photo[] | null };
export type Group = {
  id: string; title: string; code: string | null; budget: number; currency: string; drawAt: string; handoffAt: string;
  zone: string; capacity: number; details: string; now: string; countdownUntil: string | null; archivedAt: string | null;
  phase: Phase; organizer: boolean; self: Person & { id: string; ready: boolean; opened: boolean; wishes: Wishlist };
  people: Member[]; exclusions: [string,string][] | null; progress: { purchased: number; received: number; total: number } | null;
  wishReview?: { member: string; items: ({ title: string; hasLink: boolean } & WishPrice)[] }[] | null;
  give: Chat | null; get: Chat | null; tree: Tree | null;
};
export type Account = { signedIn: boolean; configured: boolean; linked: boolean; locale: Locale; displayName?: string; provider?: string; privacyAccepted?: boolean };
export type Invite = { title: string; code: string; id: string | null; status: "open" | "full" | "started" | "member" };
export type ListedGroup = { id: string; title: string; archived: boolean };
export type Schedule = { title: string; budget: number; currency: string; drawAt: string; handoffAt: string; zone: string; capacity: number };
export const avatars = ["nutcracker","elf-postal","gingerbread","lantern-snowman","snow-fairy","festive-gnome","penguin-musician","bell-reindeer","winter-owl","star-keeper","living-ornament","surprise-gift"] as const;
export type AvatarId = typeof avatars[number];
export const legacyAvatars = ["🦊","🐻","🐧","🦌","🐰","🦉","⛄","🎄","🧸","🦝","🐿️","🎅"] as const;
const legacyAvatarFallbacks: Record<typeof legacyAvatars[number], AvatarId> = {
  "🦊": "nutcracker", "🐻": "festive-gnome", "🐧": "penguin-musician", "🦌": "bell-reindeer",
  "🐰": "gingerbread", "🦉": "winter-owl", "⛄": "lantern-snowman", "🎄": "living-ornament",
  "🧸": "surprise-gift", "🦝": "elf-postal", "🐿️": "snow-fairy", "🎅": "star-keeper"
};
export function avatarId(value?: string | null): AvatarId {
  return avatars.includes(value as AvatarId) ? value as AvatarId
    : legacyAvatarFallbacks[value as typeof legacyAvatars[number]] ?? "surprise-gift";
}
export function avatarSrc(value?: string | null) { return `/art/avatars/${avatarId(value)}.webp`; }
export const locales: Locale[] = ["ru","kk","en"];

export type Bootstrap = { account: Account; groups: ListedGroup[]; group: Group | null };
