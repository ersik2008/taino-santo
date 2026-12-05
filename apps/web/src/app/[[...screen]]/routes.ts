export function screenFor(path: string) {
  if (path === "/") return { kind: "home" } as const;
  if (path === "/create") return { kind: "create" } as const;
  if (path === "/mini") return { kind: "mini" } as const;
  const invite = /^\/invite\/(\d{6})$/.exec(path)?.[1];
  if (invite) return { kind: "invite", code: invite } as const;
  const group = /^\/groups\/([a-f0-9-]{36})$/.exec(path)?.[1];
  if (group) return { kind: "group", id: group } as const;
  return { kind: "missing" } as const;
}
