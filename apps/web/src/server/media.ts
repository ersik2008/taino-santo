
import sharp from "sharp";
import type { Database } from "./exchange";

const wavRate = 16000;

function validWav(bytes: Buffer) {
  return bytes.length > 44 && bytes.length <= 44 + wavRate * 2 * 60 && (bytes.length - 44) % 2 === 0
    && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.readUInt32LE(4) === bytes.length - 8
    && bytes.toString("ascii", 8, 16) === "WAVEfmt " && bytes.readUInt32LE(16) === 16
    && bytes.readUInt16LE(20) === 1 && bytes.readUInt16LE(22) === 1 && bytes.readUInt32LE(24) === wavRate
    && bytes.readUInt32LE(28) === wavRate * 2 && bytes.readUInt16LE(32) === 2 && bytes.readUInt16LE(34) === 16
    && bytes.toString("ascii", 36, 40) === "data" && bytes.readUInt32LE(40) === bytes.length - 44;
}

async function validPhoto(bytes: Buffer, contentType: string) {
  const image = sharp(bytes, { limitInputPixels: 30_000_000, failOn: "warning" });
  const info = await image.metadata();
  if (!info.format || "image/" + info.format !== contentType || !info.width || !info.height || (info.pages ?? 1) > 1) return false;
  await image.resize({ width: 32, withoutEnlargement: true }).raw().toBuffer();
  return true;
}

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
      const valid = kind === "audio" ? validWav(bytes) : await validPhoto(bytes, contentType);
      if (!valid) throw Error();
    } catch { throw Error("invalid_file"); }
  }
}
