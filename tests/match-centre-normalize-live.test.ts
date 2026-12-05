import {describe,it,expect} from "vitest";
import {expandLiveDelta,canonicalLiveStatus,scoreNumber,normalizeStats,normalizeLineups,preserveFinalScore} from "@/lib/football/sportsapi/normalizeLive";
describe("provider normalization",()=>{
 it("merges dotted score/status changes and rejects prototype keys",()=>{
  const input=JSON.parse('{"status":{"code":7},"status.type":"inprogress","homeScore.current":0,"__proto__.polluted":true}');
  const v=expandLiveDelta(input);expect(v.status).toEqual({code:7,type:"inprogress"});expect(v.homeScore.current).toBe(0);expect(({} as any).polluted).toBeUndefined();
  expect(canonicalLiveStatus(v)).toBe("LIVE");expect(canonicalLiveStatus({status:{type:"finished",code:120}})).toBe("FINISHED");
  expect(canonicalLiveStatus({status:{description:"unrecognized"}})).toBeNull();expect(scoreNumber({current:7,display:1,penalties:6},null)).toBe(1);expect(scoreNumber({current:0},null)).toBe(0);
 });
 it("keeps only aggregate statistics and accepts direct groups",()=>{
  const group={groupName:"General",statisticsItems:[{name:"Possession",home:"55%",away:"45%"},{name:"Shots",home:0,away:2}]};
  expect(normalizeStats({statistics:[{period:"ALL",groups:[group]},{period:"1ST",groups:[group]}]})).toHaveLength(1);
  expect(normalizeStats({groups:[group]})[0].items[1].home).toBe(0);
  expect(normalizeStats({statistics:[{period:"1ST",groups:[group]}]})).toEqual([]);
 });
 it("preserves one-sided and empty lineup updates without fake player ids",()=>{
  const home={formation:"4-3-3",players:[{player:{id:1,name:"Home"},shirtNumber:9},{player:{id:0,name:"Invalid"}}]};
  const away={players:[{player:{id:2,name:"Away"},jerseyNumber:3}]};
  const a=normalizeLineups({home,away,confirmed:true},null)!;
  expect(a.home.players).toHaveLength(1);expect(a.home.players[0].number).toBe(9);
  expect(normalizeLineups({home:{players:[]}},a)).toEqual(a);
  expect(normalizeLineups({home},a)?.away.players[0].id).toBe(2);
 });
 it("does not reopen terminal score snapshots",()=>{
  expect(preserveFinalScore({status:"FINISHED",home:1,away:0,elapsed:90},"LIVE")).toBe(true);
 });
 it("preserves supplied manager names across squad refreshes",()=>{
  const home={formation:"4-3-3",players:[{id:1,name:"Home"}],manager:{name:" O. Bennett "}};
  const away={players:[{id:2,name:"Away"}],coach:"A. Hughes"};
  const normalized=normalizeLineups({home,away},null);
  expect(normalized?.home.managerName).toBe("O. Bennett");
  expect(normalized?.away.managerName).toBe("A. Hughes");
  expect(normalizeLineups({home:{players:home.players}},normalized)?.home.managerName).toBe("O. Bennett");
 });
});
