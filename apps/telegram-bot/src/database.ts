import type { SupabaseClient } from "@supabase/supabase-js";

export async function rpc<T>(db: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await db.rpc(name,args);
  if (result.error) throw Error(name + " " + result.error.code);
  return result.data as T;
}
