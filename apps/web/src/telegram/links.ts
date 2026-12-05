export function telegramDestination(start: string | null) {
  if (start === "create") return "/create";
  if (start === "account") return "/?account=1";
  if (start === "groups") return "/?groups=1";
  const invite = /^invite_(\d{6})$/.exec(start ?? "");
  if (invite) return "/invite/" + invite[1];
  const group = /^group_([a-f0-9-]{36})(?:_(give|get|capsule|wishlist|tree))?$/.exec(start ?? "");
  if (group) return "/groups/" + group[1] + (group[2] ? "#" + group[2] : "");
  return "/";
}

export function miniAppInvite(bot: string, code: string) {
  return "https://t.me/" + bot + "?startapp=invite_" + code;
}
