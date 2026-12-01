import { NextResponse } from "next/server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
type Entry={body:Uint8Array;type:string;until:number};
const cache=new Map<string,Entry>();
const pending=new Map<string,Promise<Entry|null>>();
const missing=new Map<string,number>();
const LIMIT=256,MAX_BYTES=512*1024;
function imageType(b:Uint8Array):string|null {
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return "image/png";
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return "image/jpeg";
 if(b.length>=12&&Buffer.from(b.subarray(0,4)).toString()==="RIFF"&&Buffer.from(b.subarray(8,12)).toString()==="WEBP")return "image/webp";
 return null;
}
async function load(id:string):Promise<Entry|null>{
 // Fixed public image endpoint only. Respect upstream denial; no arbitrary URLs or redirects.
 const response=await fetch("https://img.sofascore.com/api/v1/player/"+id+"/image",{headers:{accept:"image/png,image/jpeg,image/webp"},redirect:"error",signal:AbortSignal.timeout(5000),cache:"no-store"});
 if(!response.ok||!response.body)return null;
 if(Number(response.headers.get("content-length")??0)>MAX_BYTES)return null;
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>MAX_BYTES){await reader.cancel();return null}chunks.push(value)}}finally{reader.releaseLock()}
 const body=new Uint8Array(length);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length}
 const type=imageType(body);if(!type)return null;
 return {body,type,until:Date.now()+86400000};
}
export async function GET(_request:Request,{params}:{params:Promise<{playerId:string}>}){
 const id=(await params).playerId.replace(/\.png$/i,"");
 if(!/^[1-9]\d{0,12}$/.test(id))return new NextResponse(null,{status:404});
 let found=cache.get(id);
 if(found&&found.until<=Date.now()){cache.delete(id);found=undefined}
 if(!found&&!(Number(missing.get(id)??0)>Date.now())){
  let request=pending.get(id);
  if(!request&&pending.size<8){
   request=load(id).catch(()=>null).finally(()=>pending.delete(id));
   pending.set(id,request);
  }
  if(request){
   const entry=await request;
   if(entry){found=entry;cache.delete(id);cache.set(id,entry);while(cache.size>LIMIT)cache.delete(cache.keys().next().value!)}
   else{missing.set(id,Date.now()+300000);while(missing.size>LIMIT)missing.delete(missing.keys().next().value!)}
  }
 }
 if(!found)return new NextResponse(null,{status:404,headers:{"Cache-Control":"public, max-age=60","X-Content-Type-Options":"nosniff"}});
 return new NextResponse(Buffer.from(found.body),{headers:{"Content-Type":found.type,"Cache-Control":"public, max-age=86400, stale-while-revalidate=3600","X-Content-Type-Options":"nosniff"}});
}
