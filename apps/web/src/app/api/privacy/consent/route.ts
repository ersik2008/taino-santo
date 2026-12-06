import { cookies } from "next/headers";
import { PRIVACY_VERSION } from "@/privacy";
import { readJson, RequestError } from "@/server/http";
import { privateHeaders, validOrigin } from "@/server/supabase";

export async function POST(request: Request) {
  if (!validOrigin(request)) return Response.json({error:"forbidden"},{status:403,headers:privateHeaders});
  try {
    const body = await readJson(request,1024) as {agreed?: unknown; version?: unknown} | null;
    if (body?.agreed !== true || body.version !== PRIVACY_VERSION) throw new RequestError("invalid_input",400);
    (await cookies()).set("taino-privacy-consent",PRIVACY_VERSION,{path:"/",httpOnly:true,sameSite:"lax",secure:process.env.APP_URL?.startsWith("https:"),maxAge:31536000});
    return Response.json({ok:true},{headers:privateHeaders});
  } catch (error) {
    return Response.json({error:error instanceof RequestError ? error.message : "invalid_input"},{status:error instanceof RequestError ? error.status : 400,headers:privateHeaders});
  }
}
