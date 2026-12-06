export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export function sameOrigin(request: Request, origin: string) {
  return request.headers.get("sec-fetch-site") !== "cross-site"
    && (!request.headers.has("origin") || request.headers.get("origin") === origin);
}

export async function readJson(request: Request, limit = 65536): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new RequestError("invalid_input",415);
  if (Number(request.headers.get("content-length")) > limit) throw new RequestError("body_too_large",413);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("invalid_input",400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw new RequestError("body_too_large",413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)); }
  catch { throw new RequestError("invalid_input",400); }
}
