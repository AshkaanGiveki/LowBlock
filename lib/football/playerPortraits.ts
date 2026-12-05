import { Binary, type Db } from "mongodb";
import { createHash, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db/mongo";
import { reserveSportsApiQuotaBatch } from "@/lib/football/sportsapi/rest";
import { env } from "@/lib/env";
import sharp from "sharp";

const MAX_BYTES=64*1024,MAX_INPUT=512*1024;
const pending=new Map<string,Promise<PortraitResult>>();
const SOURCE="https://api.sportsapipro.com/v2/football/images/players/";
type PortraitResult={kind:"image";bytes:Buffer}|{kind:"missing"|"retry";retryAfter:number};
const retry=(seconds=60):PortraitResult=>({kind:"retry",retryAfter:seconds});
const missing=(seconds=604800):PortraitResult=>({kind:"missing",retryAfter:seconds});
export function isValidPortrait(bytes:Buffer):boolean {
 return bytes.length>=16&&bytes.length<=MAX_BYTES&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"&&bytes.readUInt32LE(4)+8===bytes.length;
}
export function portraitBytes(value:unknown):Buffer|null {
 const b=Buffer.isBuffer(value)?value:value instanceof Binary?Buffer.from(value.value()):null;
 return b&&isValidPortrait(b)?b:null;
}
function nextUtcDay(now:Date){return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1))}
function secondsUntil(d:Date){return Math.max(1,Math.ceil((d.getTime()-Date.now())/1000))}
async function readBounded(response:Response):Promise<Buffer>{
 if(!response.body||Number(response.headers.get("content-length")??0)>MAX_INPUT)throw Error("Invalid image size");
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_INPUT){await reader.cancel();throw Error("Image too large")}parts.push(value)}
 }finally{reader.releaseLock()}
 return Buffer.concat(parts,size);
}
async function normalizeImage(response:Response):Promise<Buffer>{
 if(!/^image\/(?:png|jpeg|webp)(?:;|$)/i.test(response.headers.get("content-type")??""))throw Error("Unexpected image content type");
 const input=await readBounded(response);
 const picture=sharp(input,{limitInputPixels:4_000_000,failOn:"error"});
 const info=await picture.metadata();
 if(!info.width||!info.height||!["png","jpeg","webp"].includes(info.format??"")||(info.pages??1)>1)throw Error("Unsupported portrait raster");
 const output=await picture.rotate().resize(128,128,{fit:"inside",withoutEnlargement:true}).webp({quality:80}).toBuffer();
 if(!isValidPortrait(output))throw Error("Invalid normalized portrait");
 return output;
}
async function knownPlayer(db:Db,id:string,matchId?:string):Promise<boolean>{
 const paths=["home.players","away.players","home.substitutes","away.substitutes"];
 const q:any={provider:"sportsapi",$or:paths.map(p=>({["lineups."+p+".id"]:{$in:[Number(id),id]}}))};
 if(matchId&&/^\d{1,20}$/.test(matchId))q.matchId=matchId;
 const match=await db.collection("matchDetails").findOne(q,{projection:{_id:0,matchId:1},maxTimeMS:1200});
 // Do not allow a public portrait URL to enumerate upstream player IDs.
 return !!match;
}
async function reserveMediaAttempt(db:Db,now:Date):Promise<boolean>{
 // Separate media ceiling leaves room for fixture and match-detail acquisition.
 // All metered image requests ALSO reserve the existing shared football quota.
 const limit=Math.min(20,Math.max(0,Number(process.env.LOWBLOCK_PLAYER_PORTRAIT_DAILY_LIMIT??4)||0));
 if(limit<1)return false;
 const day=now.toISOString().slice(0,10),id="portrait:"+day;
 const col=db.collection<any>("playerPortraitBudget");
 try{await col.updateOne({_id:id},{$setOnInsert:{used:0,createdAt:now}},{upsert:true})}
 catch(e:any){if(e?.code!==11000)throw e}
 const slot=await col.findOneAndUpdate({_id:id,used:{$lt:limit}},{$inc:{used:1},$set:{updatedAt:now}},{returnDocument:"after"});
 return !!slot;
}
async function acquire(id:string,matchId?:string):Promise<PortraitResult>{
 const db=await getDb(),col=db.collection<any>("playerPortraits"),now=new Date();
 const prior=await col.findOne({_id:id});
 const existing=portraitBytes(prior?.bytes);
 if(existing)return {kind:"image",bytes:existing};
 if(prior?.retryAt instanceof Date&&prior.retryAt>now)return prior.state==="missing"?missing(secondsUntil(prior.retryAt)):retry(secondsUntil(prior.retryAt));
 if(!await knownPlayer(db,id,matchId))return missing(300);
 if(!env.SPORTSAPI_API_KEY)return retry(60);
 // Unique _id lease coalesces misses across app processes. No failed claimant
 // may overwrite a completed image. Bytes are stored on the same Mongo server
 // as match details, independently of the read-only scheduled file cache.
 const token=randomUUID();
 let claim;
 try{
  claim=await col.findOneAndUpdate({_id:id,state:{$ne:"ready"},$and:[{$or:[{leaseUntil:{$exists:false}},{leaseUntil:{$lte:now}}]},{$or:[{retryAt:{$exists:false}},{retryAt:{$lte:now}}]}]},{$set:{state:"fetching",token,leaseUntil:new Date(now.getTime()+20000),updatedAt:now},$setOnInsert:{createdAt:now}},{upsert:true,returnDocument:"after"});
 }catch(e:any){if(e?.code===11000)return retry(10);throw e}
 if(!claim||claim.token!==token)return retry(10);
 async function finish(state:"retry"|"missing",at:Date):Promise<PortraitResult>{
  await col.updateOne({_id:id,token},{$set:{state,retryAt:at,updatedAt:new Date()},$unset:{token:"",leaseUntil:""}});
  return state==="missing"?missing(secondsUntil(at)):retry(secondsUntil(at));
 }
 try{
  // At 64 KiB maximum, 30k images would occupy at most ~1.9 GiB.
  if(await col.estimatedDocumentCount()>=30000)return await finish("retry",nextUtcDay(now));
  if(!await reserveMediaAttempt(db,now))return await finish("retry",nextUtcDay(now));
  const reservation=await reserveSportsApiQuotaBatch(1,"player-portrait-cache-miss");
  if(!reservation.allowed)return await finish("retry",reservation.unavailable?new Date(Date.now()+60000):nextUtcDay(now));
  const response=await fetch(SOURCE+id,{headers:{"x-api-key":env.SPORTSAPI_API_KEY,accept:"image/webp,image/png,image/jpeg"},redirect:"error",signal:AbortSignal.timeout(8000),cache:"no-store"});
  if(!response.ok){
   await response.body?.cancel();
   if(response.status===404)return await finish("missing",new Date(Date.now()+7*86400000));
   return await finish("retry",response.status===429?nextUtcDay(now):new Date(Date.now()+60000));
  }
  const bytes=await normalizeImage(response);
  const saved=await col.updateOne({_id:id,token},{$set:{state:"ready",bytes:new Binary(bytes),sha256:createHash("sha256").update(bytes).digest("hex"),contentType:"image/webp",source:"sportsapi-v2",updatedAt:new Date()},$unset:{retryAt:"",token:"",leaseUntil:""}});
  if(!saved.modifiedCount)return retry(10);
  // The very first successful response is already permanently cached.
  return {kind:"image",bytes};
 }catch{
  return await finish("retry",new Date(Date.now()+60000));
 }
}

export async function getOrDownloadPortrait(id:string,matchId?:string):Promise<PortraitResult>{
 if(process.env.LOWBLOCK_PLAYER_PORTRAITS_ON_DEMAND!=="true")return missing(60);
 if(!/^[1-9]\d{0,12}$/.test(id))return missing(300);
 const current=pending.get(id);
 if(current)return current;
 if(pending.size>=8)return retry(10);
 const task=acquire(id,matchId).catch(()=>retry(60)).finally(()=>pending.delete(id));
 pending.set(id,task);
 return task;
}
