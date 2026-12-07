import { describe, expect, it } from "vitest";
import { normalizeIncidents, incidentPlayerRole } from "@/lib/football/sportsapi/incidents";
import { detailRecoveryNeeds, finalFingerprint, incidentIntegrity } from "@/lib/football/sportsapi/detailIntegrity";
const match = { status: "FINISHED", homeGoals: 5, awayGoals: 6 };
const events = normalizeIncidents({ incidents: Array.from({ length: 11 }, (_, i) => ({ id: i, incidentType: "goal", time: i < 10 ? 10+i*7 : 90, addedTime: i===10 ? 9 : undefined, isHome: i<5, player: { id: 123+i, name: "Full name" } })) })!;
describe("archived event integrity", () => {
  it("detects the real 5–6 archive gap and requires provenance beyond goal equality", () => {
    expect(incidentIntegrity(match, events.slice(0,1)).state).toBe("incomplete");
    expect(incidentIntegrity(match, events).state).toBe("unverified");
    expect(incidentIntegrity(match, events, {fullSnapshot:true,verifiedFinal:finalFingerprint(match)}).state).toBe("verified");
    expect(incidentIntegrity({...match, awayGoals:7},events,{fullSnapshot:true,verifiedFinal:finalFingerprint(match)}).state).toBe("incomplete");
  });
  it("requires a fresh final incident snapshot even for a 0–0 and checks lineups/stats separately", () => {
    const zero={status:"FINISHED",homeGoals:0,awayGoals:0};
    expect(detailRecoveryNeeds(zero,{incidents:[]})).toEqual(["incidents","lineups","stats"]);
    expect(detailRecoveryNeeds(zero,{incidents:[],channelArchive:{incidents:{fullSnapshot:true,verifiedFinal:finalFingerprint(zero)}}})).toEqual(["lineups","stats"]);
  });
  it("compares live events with the observed score, without finalizing the fixture", () => {
    expect(detailRecoveryNeeds({status:"SCHEDULED",homeGoals:null,awayGoals:null},{score:{home:5,away:6},incidents:events.slice(0,1),channelArchive:{incidents:{fullSnapshot:true}}})).toContain("incidents");
  });
  it("preserves stoppage time, ignores sentinel minutes, recognizes shootouts and rescinded cards", () => {
    expect(events.at(-1)?.addedTime).toBe(9);
    const parsed=normalizeIncidents({data:{incidents:[
      {id:1,incidentType:"period",time:90,addedTime:999,text:"FT"},
      {id:2,incidentType:"goal",incidentClass:"penaltyShootout",time:0,isHome:true},
      {id:3,incidentType:"card",time:80,rescinded:true},
    ]}})!;
    expect(parsed).toHaveLength(2);expect(parsed.find(e=>e.type==="period")?.addedTime).toBeNull();
    expect(incidentIntegrity({status:"FINISHED",homeGoals:0,awayGoals:0},parsed).consistent).toBe(true);
    expect(normalizeIncidents({data:{}})).toBeNull();expect(normalizeIncidents({incidents:[]})).toEqual([]);
  });
  it("matches abbreviated players and substitution roles by stable IDs", () => {
    const event=normalizeIncidents({incidents:[{id:20,incidentType:"substitution",time:70,isHome:false,playerIn:{id:90,name:"Full incoming"},playerOut:{id:91,name:"Full outgoing"}}]})![0];
    expect(incidentPlayerRole(event,{id:90,name:"F. Incoming"})).toBe("in");
    expect(incidentPlayerRole(event,{id:91,name:"F. Outgoing"})).toBe("out");
    expect(incidentPlayerRole(event,{id:92,name:"Full incoming"})).toBeNull();
  });
  it("retains coach bookings with negative sentinel times instead of rejecting the complete timeline", () => {
    const parsed=normalizeIncidents({incidents:[
      {id:1,incidentType:"goal",time:56,isHome:false},
      {id:2,incidentType:"card",time:-5,benchTime:73,isHome:false,incidentClass:"yellow",playerName:"Coach name",manager:{id:19,name:"Coach name"}},
    ]})!;
    expect(parsed).toHaveLength(2);expect(parsed[1]).toMatchObject({time:73,type:"card",playerName:"Coach name",raw:{time:-5,benchTime:73}});
    expect(normalizeIncidents({incidents:[{id:3,incidentType:"card",time:-5,playerName:"Staff"}]})).toMatchObject([{time:0,playerName:"Staff"}]);
  });

});
