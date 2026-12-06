
import { exchange } from "@/server/exchange";
import { actions } from "@/server/input";
import { privateHeaders, validOrigin } from "@/server/supabase";

const known = new Set([
  "invalid_input","invalid_invite","account_deleting","auth","setup","not_found","already_started","full","forbidden","schedule",
  "capacity","draw_early","draw_wait","draw_changed","draw_impossible","sealed","archived","handoff_early","peer_unavailable",
  "capsule_closed","capsule_exists","tree_exists","tree_incomplete","invalid_file","upload_failed","telegram_setup","delete_retry","unavailable",
  "wish_currency_changed","exclusion_changed"
]);

export async function POST(request: Request) {
  if (!validOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403, headers: privateHeaders });
  const sample = await request.json().catch(() => null);
  const input = actions.safeParse(sample);
  if (!input.success) return Response.json({ error: "invalid_input" }, { status: 400, headers: privateHeaders });

  try {
    return Response.json(await exchange(input.data), { headers: privateHeaders });
  } catch (error) {
    const message = error instanceof Error && known.has(error.message) ? error.message : "unavailable";
    const status = message === "auth" ? 401 : message === "forbidden" ? 403 :
      ["not_found", "invalid_invite"].includes(message) ? 404 : ["setup", "unavailable"].includes(message) ? 503 : 409;
    return Response.json({ error: message }, { status, headers: privateHeaders });
  }
}
