import {describe,it,expect} from "vitest";
import {mergeArchivedLineups,mergeArchivedStats,mergeArchivedIncidents,missingArchiveChannels} from "@/lib/football/sportsapi/archiveMerge";
import type {LiveLineups,LiveIncident} from "@/lib/football/sportsapi/matchMonitor";
const side=(start:number,count:number)=>({formation:"4-3-3",players:Array.from({length:count},(_,i)=>({id:start+i,name:"Player "+(start+i)})),substitutes:[]});
const complete:LiveLineups={confirmed:true,home:side(1,11),away:side(20,11)};
describe("durable match archive",()=>{
 it("never shrinks a complete confirmed lineup when a partial or empty update arrives",()=>{
  expect(mergeArchivedLineups(complete,null)).toEqual(complete);
  expect(mergeArchivedLineups(complete,{confirmed:false,home:side(1,1),away:side(20,0)})).toEqual(complete);
  expect(mergeArchivedLineups(complete,{confirmed:true,home:side(1,3),away:side(40,11)})?.home.players).toHaveLength(11);
 });
 it("fills the missing team independently without losing the existing XI",()=>{
  const result=mergeArchivedLineups({...complete,away:side(20,0)},{confirmed:true,home:side(1,0),away:side(20,11)});
  expect(result).toEqual(complete);
  expect(missingArchiveChannels({lineups:result,stats:[{items:[1]}],incidents:[]})).toEqual([]);
  expect(missingArchiveChannels({lineups:null,stats:[]})).toEqual(["lineups","stats","incidents"]);
 });
 it("retains manager metadata when a later lineup omits it",()=>{
  const previous={...complete,home:{...complete.home,managerName:"O. Bennett"}};
  expect(mergeArchivedLineups(previous,complete)?.home.managerName).toBe("O. Bennett");
 });
 it("retains unrelated statistics groups and updates only matching aggregate items",()=>{
  const old=[{groupName:"General",items:[{name:"Shots",home:1,away:0},{name:"Possession",home:"60%",away:"40%"}]}];
  expect(mergeArchivedStats(old,[{groupName:"General",items:[{name:"Shots",home:3,away:2}]}])[0].items).toEqual([{name:"Shots",home:3,away:2},{name:"Possession",home:"60%",away:"40%"}]);
 });
 it("retains incidents across partial updates but respects an authoritative replacement",()=>{
  const old:LiveIncident[]=[{id:"1",type:"goal",time:20},{id:"2",type:"card",time:25}];
  const next:LiveIncident[]=[{id:"2",type:"card",time:26}];
  expect(mergeArchivedIncidents(old,next)).toEqual([old[0],next[0]]);
  expect(mergeArchivedIncidents(old,next,true)).toEqual(next);
  expect(mergeArchivedIncidents(old,[],true)).toEqual([]);
 });
});
