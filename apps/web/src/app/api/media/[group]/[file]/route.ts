
import { z } from "zod";
import { rpc } from "@/server/exchange";
import { privateHeaders, service, userId } from "@/server/supabase";

type Route = { params: Promise<{ group: string; file: string }> };

export async function GET(_request: Request, { params }: Route) {
  const { group, file } = await params;
  if (!z.uuid().safeParse(group).success || !z.uuid().safeParse(file).success) return new Response(null, { status: 404, headers: privateHeaders });
  try {
    const actor = await userId();
    if (!actor) return new Response(null, { status: 401, headers: privateHeaders });
    const db = service();
    await rpc(db, "taino_extras", { actor, action: "read_file", input: { group, file } });
    const response = await db.storage.from("taino-private").createSignedUrl(file, 45);
    if (response.error) throw Error("not_found");
    return new Response(null, { status: 307, headers: { ...privateHeaders, Location: response.data.signedUrl } });
  } catch {
    return new Response(null, { status: 404, headers: privateHeaders });
  }
}
