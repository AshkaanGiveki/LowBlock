import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({getDb:vi.fn(),subscribe:vi.fn(),unsubscribe:vi.fn(),connect:vi.fn(),live:vi.fn(),health:vi.fn()}));
vi.mock("@/lib/db/mongo",()=>({getDb:mocks.getDb}));
vi.mock("@/lib/football/sportsapi/ws",()=>({isSportsApiRealtimeEnabled:()=>true,getSportsApiWsManager:()=>({connect:mocks.connect,subscribeToChannel:mocks.subscribe,unsubscribeFromChannel:mocks.unsubscribe,setChannelLive:mocks.live,checkChannelHealth:mocks.health,disconnect:vi.fn()})}));
import { syncActiveMatchesSubscriptions,stopSportsApiBackgroundService } from "@/lib/football/sportsapi/backgroundService";
describe("fixture channel ownership",()=>{
  let active:any[],finished:any[];
  beforeEach(()=>{vi.clearAllMocks();active=[];finished=[];mocks.getDb.mockResolvedValue({collection:()=>({find:(query:any)=>{const list=query.status==="FINISHED"?finished:active;return{project:()=>({sort:()=>({toArray:async()=>list}),toArray:async()=>list}),toArray:async()=>[]}}})});});
  afterEach(()=>stopSportsApiBackgroundService());
  it("keeps all channels at halftime, including busy days beyond the previous limit",async()=>{
    active=Array.from({length:120},(_,i)=>({providerMatchId:String(i+1),status:i===119?"HALFTIME":"SCHEDULED",kickoffAt:new Date(Date.now()-3600000)}));
    await syncActiveMatchesSubscriptions();
    for(const suffix of [":incidents",":lineups",":stats"])expect(mocks.subscribe).toHaveBeenCalledWith("match:120"+suffix);
    expect(mocks.subscribe.mock.calls.filter(([c])=>c.startsWith("match:")).length).toBe(360);
    expect(mocks.subscribe).not.toHaveBeenCalledWith("match:120");
  });
  it("retains final incident recovery after the REST final transition",async()=>{
    active=[{providerMatchId:"9",status:"HALFTIME",kickoffAt:new Date(Date.now()-3600000)}];await syncActiveMatchesSubscriptions();
    active=[];finished=[{providerMatchId:"9",status:"FINISHED",homeGoals:5,awayGoals:6}];await syncActiveMatchesSubscriptions();
    expect(mocks.unsubscribe).not.toHaveBeenCalledWith("match:9:incidents");expect(mocks.subscribe).toHaveBeenCalledWith("match:9:incidents");
  });
});
