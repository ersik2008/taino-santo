import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { readJson, RequestError, sameOrigin } from "../src/server/http";
import { sanitizePhoto, validWav } from "../src/server/media-file";

function request(body: string, headers: Record<string,string> = {}) {
  return new Request("https://example.com/api/exchange",{method:"POST",headers:{"Content-Type":"application/json",...headers},body});
}
const status = (value:number) => (error:unknown) => error instanceof RequestError && error.status === value;

test("JSON limits apply to bytes, missing content-length and chunked streams",async()=>{
  assert.deepEqual(await readJson(request('{"ok":true}'),11),{ok:true});
  await assert.rejects(readJson(request('"ééé"'),7),status(413));
  await assert.rejects(readJson(request("{}",{"Content-Length":"100000"}),64),status(413));
  let cancelled = false;
  const stream = new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(40));},cancel(){cancelled=true;}});
  const chunked = new Request("https://example.com",{method:"POST",headers:{"Content-Type":"application/json"},body:stream,duplex:"half"} as RequestInit);
  await assert.rejects(readJson(chunked,64),status(413));
  assert.equal(cancelled,true);
});

test("malformed and cross-site form requests are rejected",async()=>{
  await assert.rejects(readJson(request('{')),status(400));
  await assert.rejects(readJson(request('{}',{"Content-Type":"text/plain"})),status(415));
  assert.equal(sameOrigin(request('{}',{"Origin":"https://evil.test"}),"https://example.com"),false);
  assert.equal(sameOrigin(request('{}',{"Sec-Fetch-Site":"cross-site"}),"https://example.com"),false);
  assert.equal(sameOrigin(request('{}',{"Origin":"null"}),"https://example.com"),false);
  assert.equal(sameOrigin(request('{}',{"Origin":"https://example.com"}),"https://example.com"),true);
});

test("photos are re-encoded without personal metadata",async()=>{
  const jpeg = await sharp({create:{width:32,height:24,channels:3,background:"red"}})
    .withExif({IFD0:{Artist:"Private test author"}}).jpeg().toBuffer();
  assert.ok((await sharp(jpeg).metadata()).exif);
  const clean = await sanitizePhoto(jpeg,"image/jpeg");
  const metadata = await sharp(clean).metadata();
  assert.equal(metadata.format,"jpeg");
  for (const key of ["exif","iptc","xmp","icc"] as const) assert.equal(metadata[key],undefined);
  assert.equal(clean.includes(Buffer.from("Private test author")),false);
  for (const format of ["png","webp"] as const) {
    const source = await sharp(jpeg).toFormat(format).toBuffer();
    assert.equal((await sharp(await sanitizePhoto(source,"image/"+format)).metadata()).format,format);
  }
});

test("false MIME types, SVG, corrupt images and invalid audio are rejected",async()=>{
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  await assert.rejects(sanitizePhoto(svg,"image/png"));
  await assert.rejects(sanitizePhoto(svg,"image/svg+xml"));
  const jpeg = await sharp({create:{width:1,height:1,channels:3,background:"red"}}).jpeg().toBuffer();
  await assert.rejects(sanitizePhoto(jpeg,"image/png"));
  await assert.rejects(sanitizePhoto(jpeg.subarray(0,10),"image/jpeg"));
  assert.equal(validWav(Buffer.from("not audio")),false);
});
