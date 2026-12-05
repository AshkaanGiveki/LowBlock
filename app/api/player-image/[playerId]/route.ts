import { NextResponse } from "next/server";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { getOrDownloadPortrait,isValidPortrait } from "@/lib/football/playerPortraits";
export const dynamic="force-dynamic";
export const runtime="nodejs";
function playerPortraitDirectory(){
 return process.env.LOWBLOCK_PLAYER_PORTRAIT_DIR||path.join(process.cwd(),"assets","team-logos","player-portraits");
}
function missing(status=404,retryAfter=60){
 return new NextResponse(null,{status,headers:{"Cache-Control":status===404?"public, max-age=60":"no-store","Retry-After":String(retryAfter),"X-Content-Type-Options":"nosniff"}});
}
function serve(request:Request,bytes:Buffer){
 const etag='"'+createHash("sha256").update(bytes).digest("hex")+'"';
 const headers={"Content-Type":"image/webp","Cache-Control":"public, max-age=86400, stale-while-revalidate=604800","ETag":etag,"X-Content-Type-Options":"nosniff"};
 if(request.headers.get("if-none-match")?.split(",").some(x=>x.trim()===etag))return new NextResponse(null,{status:304,headers});
 return new NextResponse(new Uint8Array(bytes),{status:200,headers});
}
export async function GET(request:Request,{params}:{params:Promise<{playerId:string}>}){
 const id=(await params).playerId.replace(/\.png$/i,"");
 if(!/^[1-9]\d{0,12}$/.test(id))return missing();
 try{
  const file=path.join(playerPortraitDirectory(),id+".webp"),info=await stat(file);
  if(info.isFile()&&info.size>=16&&info.size<=65536){
   const bytes=await readFile(file);
   if(isValidPortrait(bytes))return serve(request,bytes);
  }
 }catch{/* missing local file; acquire on demand below */}
 const result=await getOrDownloadPortrait(id,new URL(request.url).searchParams.get("matchId")??undefined);
 return result.kind==="image"?serve(request,result.bytes):missing(result.kind==="missing"?404:503,result.retryAfter);
}
