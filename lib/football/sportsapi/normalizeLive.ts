import type { LiveLineups, LiveLineupPlayer, LiveStatGroup, LiveMatchScore } from "./matchMonitor";

const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const safeKey=(k:string)=>!["__proto__","constructor","prototype"].includes(k);
const text=(v:unknown)=>typeof v==="string"&&v.trim()?v.trim():undefined;
const personName=(v:unknown):string|undefined=>{
  if(typeof v==="string")return text(v);
  if(Array.isArray(v))return personName(v[0]);
  if(!record(v))return undefined;
  return text(v.name??v.shortName??v.fullName??v.displayName??v.person?.name??v.coach?.name??v.manager?.name);
};
const num=(v:unknown):number|null=>{
  if(typeof v==="string"&&/^\d+$/.test(v))v=Number(v);
  return typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
};
function merge(a:Record<string,any>,b:Record<string,any>){
  for(const [k,v] of Object.entries(b))if(safeKey(k))a[k]=record(a[k])&&record(v)?merge(a[k],v):v;
  return a;
}
/** Provider sends dotted changes as well as nested snapshots. Merge both,
 * reject dangerous object keys and never treat a malformed packet as a score. */
export function expandLiveDelta(value:any,depth=0):any {
  if(depth>20)return undefined;
  if(Array.isArray(value))return value.map(x=>expandLiveDelta(x,depth+1));
  if(!record(value))return value;
  const out:Record<string,any>={};
  for(const [key,raw] of Object.entries(value)){
    const parts=key.split(".");
    if(parts.some(k=>!k||!safeKey(k)))continue;
    const v=expandLiveDelta(raw,depth+1);
    let cursor=out;
    for(const k of parts.slice(0,-1)){if(!record(cursor[k]))cursor[k]={};cursor=cursor[k]}
    const k=parts.at(-1)!;
    cursor[k]=record(cursor[k])&&record(v)?merge(cursor[k],v):v;
  }
  return out;
}
export function canonicalLiveStatus(event:any):string|null {
  const s=event?.status,code=num(s?.code),type=String(s?.type??"").toLowerCase().replace(/[\s_-]/g,"");
  const description=String(s?.description??event?.statusDescription??(typeof s==="string"?s:"")).trim().toUpperCase();
  if(type==="finished"||code===100||/^(FT|AET|AP|ENDED|AFTER ET|AFTER PENALTIES|FULL TIME)$/.test(description))return "FINISHED";
  if(type==="canceled"||type==="cancelled"||/CANCELLED|CANCELED/.test(description))return "CANCELLED";
  if(type==="postponed"||/POSTPONED/.test(description))return "POSTPONED";
  if(type==="interrupted"||type==="suspended"||type==="abandoned"||/SUSPENDED|INTERRUPTED|ABANDONED/.test(description))return "SUSPENDED";
  if(type==="inprogress"||[6,7,31,32,41,42,43,50].includes(code??-1)||/^(LIVE|IN PROGRESS|INPROGRESS|1ST HALF|2ND HALF|FIRST HALF|SECOND HALF|HALFTIME|HALF TIME|EXTRA TIME|PENALTIES|PENALTY SHOOTOUT)$/.test(description))return "LIVE";
  if(type==="notstarted"||code===0||/^(SCHEDULED|NOT STARTED)$/.test(description))return "SCHEDULED";
  return null;
}
export function scoreNumber(value:any,fallback:number|null):number|null {
  return num(record(value)?value.display??value.current??value.normaltime:value)??fallback;
}
export function normalizeStats(input:any):LiveStatGroup[]{
  const d=input?.data??input;
  const source=d?.statistics??d?.periods??d?.groups??d;
  const list:any[]=Array.isArray(source)?source:Array.isArray(source?.periods)?source.periods:Array.isArray(source?.groups)?source.groups:[];
  // ALL is the aggregate; do not sum or present three copies of the same stat.
  const all=list.find(x=>String(x?.period??"").toUpperCase()==="ALL");
  const unlabeled=list.length===1&&!list[0]?.period&&Array.isArray(list[0]?.groups)?list[0].groups:null;
  const groups=all?.groups??unlabeled??(list.every(x=>Array.isArray(x?.statisticsItems??x?.items))?list:[]);
  if(!Array.isArray(groups))return [];
  const valid=(v:any)=>typeof v==="number"&&Number.isFinite(v)||typeof v==="string"&&v.trim()!=="";
  return groups.slice(0,30).flatMap(g=>{
    const items=g?.statisticsItems??g?.items;
    if(!Array.isArray(items))return [];
    const parsed=items.slice(0,100).flatMap((i:any)=>{
      const name=text(i?.name??i?.label),home=i?.home??i?.homeValue,away=i?.away??i?.awayValue;
      if(!name||!valid(home)||!valid(away))return [];
      return [{name,home,away,homeValue:typeof i.homeValue==="number"?i.homeValue:undefined,awayValue:typeof i.awayValue==="number"?i.awayValue:undefined}];
    });
    return parsed.length?[{groupName:text(g.groupName??g.name)??"Statistics",items:parsed}]:[];
  });
}
export function normalizeLineups(input:any,prior:LiveLineups|null):LiveLineups|null {
  const d=input?.data??input, root=d?.lineups??d;
  if(!record(root))return prior;
  const side=(key:"home"|"away")=>{
    const x=root[key],old=prior?.[key];
    // SportsAPI has emitted manager metadata in several lineup revisions:
    // directly on the side, nested under team/coach, and in root managers
    // or coaches maps. Accept all of them without changing the public shape.
    const rootPerson = root?.managers?.[key] ?? root?.coaches?.[key] ?? d?.managers?.[key] ?? d?.coaches?.[key];
    const managerName = personName(x?.managerName) ?? personName(x?.manager) ?? personName(x?.coach)
      ?? personName(x?.team?.manager) ?? personName(x?.team?.coach) ?? personName(rootPerson) ?? old?.managerName;
    const manager = managerName ? { managerName } : {};
    const list=Array.isArray(x?.players)?x.players:[];
    const players:LiveLineupPlayer[]=[], subs:LiveLineupPlayer[]=[];
    const seen=new Set<number>();
    function add(item:any,sub:boolean){
      const p=item?.player??item,id=num(p?.id??item?.playerId),name=text(p?.name??item?.name);
      if(!id||!name||seen.has(id))return;
      seen.add(id);
      const player={id,name,shortName:text(p?.shortName??item?.shortName),number:item?.shirtNumber??item?.jerseyNumber??p?.jerseyNumber??p?.shirtNumber??item?.number,position:text(item?.position??p?.position),substitute:sub};
      (sub?subs:players).push(player);
    }
    for(const item of list.slice(0,60))add(item,item?.substitute===true);
    if(Array.isArray(x?.substitutes))for(const item of x.substitutes.slice(0,60))add(item,true);
    // Empty frames and one-sided refreshes must not erase a real lineup.
    if(!players.length)return {...(old??{players:[],substitutes:[]}),...manager};
    return {formation:text(x?.formation)??old?.formation,...manager,players,substitutes:subs.length?subs:old?.substitutes??[]};
  };
  const home=side("home"),away=side("away");
  return home.players.length||away.players.length?{confirmed:root.confirmed===true||prior?.confirmed===true,home,away}:prior;
}
export function preserveFinalScore(previous:LiveMatchScore,nextStatus:string|null):boolean {
  return ["FINISHED","FT","AET","CANCELLED","POSTPONED","VOID"].includes(previous.status)&&nextStatus!=="FINISHED";
}
