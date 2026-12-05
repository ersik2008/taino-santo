
import { randomInt } from "node:crypto";

export type Pair = { giver: string; recipient: string };
export type Exclusion = readonly [string, string];

function shuffle<T>(values: readonly T[]) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function drawAssignments(members: readonly string[], exclusions: readonly Exclusion[]): Pair[] | null {
  if (members.length < 3 || new Set(members).size !== members.length) return null;
  const givers = shuffle(members);
  if (!exclusions.length) return givers.map((giver, index) => ({ giver, recipient: givers[(index + 1) % givers.length] }));

  const blocked = new Map(members.map(member => [member, new Set([member])]));
  for (const [first, second] of exclusions) {
    blocked.get(first)?.add(second);
    blocked.get(second)?.add(first);
  }
  const candidates = new Map(givers.map(giver => [giver, shuffle(members.filter(member => !blocked.get(giver)?.has(member)))]));
  const recipientToGiver = new Map<string, string>();
  function assign(giver: string, visited: Set<string>): boolean {
    for (const recipient of candidates.get(giver) ?? []) {
      if (visited.has(recipient)) continue;
      visited.add(recipient);
      const current = recipientToGiver.get(recipient);
      if (current && !assign(current, visited)) continue;
      recipientToGiver.set(recipient, giver);
      return true;
    }
    return false;
  }
  if (!givers.every(giver => assign(giver, new Set()))) return null;
  return Array.from(recipientToGiver, ([recipient, giver]) => ({ giver, recipient }));
}
