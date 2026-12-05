import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
import sharp from "sharp";
const mocks=vi.hoisted(()=>({db:vi.fn(),reserve:vi.fn(),key:"test-image-key"}));
vi.mock("@/lib/db/mongo",()=>({getDb:mocks.db}));
vi.mock("@/lib/football/sportsapi/rest",()=>({reserveSportsApiQuotaBatch:mocks.reserve}));
vi.mock("@/lib/env",()=>({env:{SPORTSAPI_API_KEY:mocks.key}}));
import {getOrDownloadPortrait,portraitBytes} from "@/lib/football/playerPortraits";
describe("request-time portrait cache",()=>{
 let records:Map<string,any>,known:boolean,budget:number,fetchMock:ReturnType<typeof vi.fn>;
 const original=global.fetch;
 beforeEach(()=>{
  vi.stubEnv("LOWBLOCK_PLAYER_PORTRAITS_ON_DEMAND","true");
  vi.stubEnv("LOWBLOCK_PLAYER_PORTRAIT_DAILY_LIMIT","4");
  records=new Map();known=true;budget=0;
  mocks.reserve.mockReset().mockResolvedValue({allowed:true,unavailable:false});
  mocks.db.mockReset().mockResolvedValue({collection:(name:string)=>{
   if(name==="matchDetails")return {findOne:async()=>known?{matchId:"123"}:null};
   if(name==="playerPortraitBudget")return {updateOne:async()=>({}),findOneAndUpdate:async()=>budget<4?{used:++budget}:null};
   return {findOne:async(q:any)=>records.get(q._id)??null,estimatedDocumentCount:async()=>records.size,
    findOneAndUpdate:async(q:any,u:any)=>{const p={...records.get(q._id),...u.$set};records.set(q._id,p);return p},
    updateOne:async(q:any,u:any)=>{const p=records.get(q._id);if(p?.token!==q.token)return {modifiedCount:0};Object.assign(p,u.$set);for(const k of Object.keys(u.$unset??{}))delete p[k];return {modifiedCount:1}}};
  }});
  fetchMock=vi.fn();global.fetch=fetchMock;
 });
 afterEach(()=>{global.fetch=original;vi.unstubAllEnvs()});
 it("downloads once, decodes, stores bytes before returning and serves them on later requests",async()=>{
  const png=await sharp({create:{width:32,height:32,channels:3,background:"#00aa88"}}).png().toBuffer();
  fetchMock.mockResolvedValue(new Response(png,{headers:{"content-type":"image/png"}}));
  const a=await Promise.all([getOrDownloadPortrait("12345"),getOrDownloadPortrait("12345")]);
  expect(a[0].kind).toBe("image");expect(a[1]).toEqual(a[0]);
  expect(fetchMock).toHaveBeenCalledTimes(1);expect(mocks.reserve).toHaveBeenCalledTimes(1);
  expect(records.get("12345").state).toBe("ready");
  const b=portraitBytes(records.get("12345").bytes)!;
  expect((await sharp(b).metadata()).format).toBe("webp");
  expect(await getOrDownloadPortrait("12345")).toEqual({kind:"image",bytes:b});
  expect(fetchMock).toHaveBeenCalledTimes(1);
 });
 it("rejects unknown IDs without a paid request",async()=>{
  known=false;expect((await getOrDownloadPortrait("12346")).kind).toBe("missing");
  expect(fetchMock).not.toHaveBeenCalled();expect(mocks.reserve).not.toHaveBeenCalled();
 });
 it("honors exhausted shared quota and does not call upstream",async()=>{
  mocks.reserve.mockResolvedValue({allowed:false,unavailable:false});
  expect((await getOrDownloadPortrait("12347")).kind).toBe("retry");
  expect(fetchMock).not.toHaveBeenCalled();
 });
 it("backs off an actual missing image and does not download twice",async()=>{
  fetchMock.mockResolvedValue(new Response(null,{status:404}));
  expect((await getOrDownloadPortrait("12348")).kind).toBe("missing");
  expect((await getOrDownloadPortrait("12348")).kind).toBe("missing");
  expect(fetchMock).toHaveBeenCalledTimes(1);
 });
 it("does not cache HTML masquerading as a photo",async()=>{
  fetchMock.mockResolvedValue(new Response("<html>Denied</html>",{headers:{"content-type":"image/webp"}}));
  expect((await getOrDownloadPortrait("12349")).kind).toBe("retry");
  expect(records.get("12349").bytes).toBeUndefined();
 });
});
