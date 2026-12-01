import { NextResponse } from "next/server";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const maxBytes=64*1024;

export function playerPortraitDirectory():string {
  // Reuse the persistent volume already mounted for team logos. Production
  // app has a read-only mount; only the offline media importer writes.
  return process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR || path.join(process.cwd(),"assets","team-logos","player-portraits");
}
function missing(status=404) {
  return new NextResponse(null,{status,headers:{"Cache-Control":"public, max-age=60","X-Content-Type-Options":"nosniff"}});
}
export async function GET(request:Request,{params}:{params:Promise<{playerId:string}>}) {
  const id=(await params).playerId.replace(/\.png$/i,"");
  if(!/^[1-9]\d{0,12}$/.test(id))return missing();
  const filename=path.join(playerPortraitDirectory(),id+".webp");
  try {
    const info=await stat(filename);
    if(!info.isFile()||info.size<16||info.size>maxBytes)return missing();
    const bytes=await readFile(filename);
    if(bytes.length>maxBytes||bytes.length<16||bytes.toString("ascii",0,4)!=="RIFF"||bytes.toString("ascii",8,12)!=="WEBP"||bytes.readUInt32LE(4)+8!==bytes.length)return missing();
    const etag='"'+createHash("sha256").update(bytes).digest("hex")+'"';
    const headers={"Content-Type":"image/webp","Cache-Control":"public, max-age=86400, stale-while-revalidate=604800","ETag":etag,"X-Content-Type-Options":"nosniff"};
    if(request.headers.get("if-none-match")?.split(",").some(x=>x.trim()===etag))return new NextResponse(null,{status:304,headers});
    return new NextResponse(bytes,{status:200,headers});
  } catch {
    return missing();
  }
}
