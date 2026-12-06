import sharp from "sharp";

const wavRate = 16000;

export function validWav(bytes: Buffer) {
  return bytes.length > 44 && bytes.length <= 44 + wavRate * 2 * 60 && (bytes.length - 44) % 2 === 0
    && bytes.toString("ascii",0,4) === "RIFF" && bytes.readUInt32LE(4) === bytes.length - 8
    && bytes.toString("ascii",8,16) === "WAVEfmt " && bytes.readUInt32LE(16) === 16
    && bytes.readUInt16LE(20) === 1 && bytes.readUInt16LE(22) === 1 && bytes.readUInt32LE(24) === wavRate
    && bytes.readUInt32LE(28) === wavRate * 2 && bytes.readUInt16LE(32) === 2 && bytes.readUInt16LE(34) === 16
    && bytes.toString("ascii",36,40) === "data" && bytes.readUInt32LE(40) === bytes.length - 44;
}

export async function sanitizePhoto(bytes: Buffer, contentType: string) {
  const jpeg = contentType === "image/jpeg" && bytes.subarray(0,3).equals(Buffer.from([255,216,255]));
  const png = contentType === "image/png" && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp = contentType === "image/webp" && bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP";
  if (!jpeg && !png && !webp) throw Error("invalid_file");
  const image = sharp(bytes,{limitInputPixels:16_000_000,failOn:"warning"});
  const info = await image.metadata();
  if (!info.width || !info.height || (info.pages ?? 1) > 1) throw Error("invalid_file");
  // Re-encode, rather than publishing the original: strips EXIF/GPS and other metadata.
  const clean = await image.rotate().resize({width:2048,height:2048,fit:"inside",withoutEnlargement:true})
    .toFormat(jpeg ? "jpeg" : png ? "png" : "webp").toBuffer();
  if (clean.length > 5 * 1024 * 1024) throw Error("invalid_file");
  return clean;
}
