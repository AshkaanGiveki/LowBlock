import type {LiveLineups,LiveStatGroup,LiveIncident} from "./matchMonitor";

/** Preserve a previously received starting XI against a partial/empty refresh.
 * Do not union different starting lineups: that could invent an XI. */
export function mergeArchivedLineups(previous:LiveLineups|null|undefined,incoming:LiveLineups|null|undefined):LiveLineups|null {
 if(!incoming)return previous??null;
 if(!previous)return incoming;
 const choose=(side:"home"|"away")=>{
   const old=previous[side],next=incoming[side];
   const managerName=next?.managerName??old?.managerName;
   const manager=managerName?{managerName}:{};
   if(!next?.players?.length)return {...old,...manager};
   if(!old?.players?.length)return {...next,...manager};
   if(next.players.length<old.players.length || (previous.confirmed&&!incoming.confirmed&&old.players.length>=11))return {...old,...manager};
   const ids=new Set(next.players.map(p=>p.id));
   return {...next,...manager,formation:next.formation??old.formation,substitutes:(next.substitutes?.length?next.substitutes:old.substitutes??[]).filter(p=>!ids.has(p.id))};
 };
 return {confirmed:previous.confirmed||incoming.confirmed,home:choose("home"),away:choose("away")};
}
/** Aggregate statistics may be refreshed a group or item at a time. */
export function mergeArchivedStats(previous:LiveStatGroup[]=[],incoming:LiveStatGroup[]=[]):LiveStatGroup[]{
 const groups=new Map<string,LiveStatGroup>();
 for(const group of [...previous,...incoming]){
  if(!group?.groupName||!Array.isArray(group.items)||!group.items.length)continue;
  const key=group.groupName.trim().toLowerCase();
  const items=new Map((groups.get(key)?.items??[]).map(x=>[x.name.trim().toLowerCase(),x]));
  for(const item of group.items)if(item?.name)items.set(item.name.trim().toLowerCase(),item);
  groups.set(key,{groupName:group.groupName,items:[...items.values()]});
 }
 return [...groups.values()];
}
/** A complete provider snapshot can remove corrected events; a delta cannot. */
export function mergeArchivedIncidents(previous:LiveIncident[]=[],incoming:LiveIncident[]=[],completeSnapshot=false):LiveIncident[]{
 if(!incoming.length)return completeSnapshot?[]:previous;
 const events=new Map((completeSnapshot?[]:previous).map(x=>[x.id,x]));
 for(const event of incoming)if(event?.id)events.set(event.id,event);
 return [...events.values()].sort((a,b)=>a.time-b.time||(a.addedTime??0)-(b.addedTime??0));
}
export function missingArchiveChannels(details:any, expectedScore?:{home?:number|null;away?:number|null}):Array<"lineups"|"stats"|"incidents">{
 const missing:Array<"lineups"|"stats"|"incidents">=[];
 if((details?.lineups?.home?.players?.length??0)<11||(details?.lineups?.away?.players?.length??0)<11)missing.push("lineups");
 if(!details?.stats?.some((g:any)=>g.items?.length))missing.push("stats");
 // A finished match with no incident archive is usually a dropped rich
 // channel, not an incident-free match. Replay it once so late goals,
 // substitutions and cards are not lost after a socket interruption.
 const incidents=Array.isArray(details?.incidents)?details.incidents:[];
 const goals=incidents.filter((event:any)=>String(event?.type??event?.incidentType??"").toLowerCase().includes("goal")).length;
 const expectedGoals=(Number(expectedScore?.home)||0)+(Number(expectedScore?.away)||0);
 if(!Array.isArray(details?.incidents) || goals<expectedGoals)missing.push("incidents");
 return missing;
}
