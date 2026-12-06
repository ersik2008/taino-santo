
import type { Database } from "./exchange";
import { sanitizePhoto, validWav } from "./media-file";

export async function validateUploads(db: Database, actor: string, group: string, kind: "photo" | "audio", files: string[]) {
  if (new Set(files).size !== files.length) throw Error("invalid_file");
  for (const file of files) {
    const permission = await db.rpc("taino_extras", { actor, action: "check_upload", input: { group, file, kind } });
    if (permission.error) throw Error(permission.error.code === "P0001" ? permission.error.message : "unavailable");
    const { contentType } = permission.data as { contentType: string };
    const { data, error } = await db.storage.from("taino-private").download(file);
    if (error || !data || data.size > 5 * 1024 * 1024 || data.size === 0 || data.type !== contentType) throw Error("invalid_file");
    try {
      const bytes = Buffer.from(await data.arrayBuffer());
      if (kind === "audio") {
        if (!validWav(bytes)) throw Error();
      } else {
        const clean = await sanitizePhoto(bytes,contentType);
        const saved = await db.storage.from("taino-private").update(file,clean,{contentType,cacheControl:"0"});
        if (saved.error) throw Error();
      }
    } catch { throw Error("invalid_file"); }
  }
}
