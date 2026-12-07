import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
vi.mock("ws", () => ({ default: class { constructor(url: string) { return new globalThis.WebSocket(url); } } }));
import {
  getMatchMonitorService,
} from "@/lib/football/sportsapi/matchMonitor";
import {
  getSportsApiWsManager,
  resetSportsApiWsManager,
} from "@/lib/football/sportsapi/ws";

describe("sportsapi match monitor and background handlers", () => {
  let originalWebSocket: any;
  let mockSocketInstances: any[] = [];
  const originalKey = process.env.SPORTSAPI_API_KEY;

  beforeEach(() => {
    mockSocketInstances = [];
    originalWebSocket = globalThis.WebSocket;
    process.env.SPORTSAPI_API_KEY = "test_key";
    resetSportsApiWsManager();

    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      public readyState: number = 0;
      public onopen: any = null;
      public onmessage: any = null;
      public onclose: any = null;
      public onerror: any = null;
      public sent: string[] = [];

      constructor() {
        mockSocketInstances.push(this);
        setTimeout(() => {
          this.readyState = 1;
          if (this.onopen) this.onopen();
        }, 10);
      }

      send(data: string) {
        this.sent.push(data);
      }

      close() {
        this.readyState = 3;
        if (this.onclose) this.onclose();
      }
    }

    (globalThis as any).WebSocket = MockWebSocket;
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    process.env.SPORTSAPI_API_KEY = originalKey;
    resetSportsApiWsManager();
  });

  it("updates lineups snapshot on match:ID:lineups message", async () => {
    const monitor = getMatchMonitorService();
    const matchId = "99001";

    monitor.handleWsMessage(`match:${matchId}:lineups`, {
      data: {
        confirmed: true,
        home: {
          formation: "4-3-3",
          players: [
            { player: { id: 1, name: "Goalkeeper" }, substitute: false, jerseyNumber: "1" },
            { player: { id: 2, name: "Sub Striker" }, substitute: true, jerseyNumber: "19" },
          ],
        },
        away: {
          formation: "4-4-2",
          players: [
            { player: { id: 3, name: "Defender" }, substitute: false, jerseyNumber: "4" },
          ],
        },
      },
    });

    const snap = monitor.getSnapshot(matchId);
    expect(snap.lineups).not.toBeNull();
    expect(snap.lineups?.confirmed).toBe(true);
    expect(snap.lineups?.home.formation).toBe("4-3-3");
    expect(snap.lineups?.home.players.length).toBe(1);
    expect(snap.lineups?.home.substitutes.length).toBe(1);
    expect(snap.lineups?.away.players.length).toBe(1);
  });

  it("updates statistics snapshot on match:ID:stats message", async () => {
    const monitor = getMatchMonitorService();
    const matchId = "99002";

    monitor.handleWsMessage(`match:${matchId}:stats`, {
      data: {
        statistics: [
          {
            groups: [
              {
                groupName: "Possession",
                statisticsItems: [
                  { name: "Ball Possession", home: "60%", away: "40%", homeValue: 60, awayValue: 40 },
                ],
              },
            ],
          },
        ],
      },
    });

    const snap = monitor.getSnapshot(matchId);
    expect(snap.stats.length).toBe(1);
    expect(snap.stats[0].groupName).toBe("Possession");
    expect(snap.stats[0].items[0].homeValue).toBe(60);
  });

  it("updates incidents snapshot on match:ID:incidents message", async () => {
    const monitor = getMatchMonitorService();
    const matchId = "99003";

    monitor.handleWsMessage(`match:${matchId}:incidents`, {
      data: {
        incidents: [
          {
            id: 101,
            incidentType: "goal",
            time: 24,
            isHome: true,
            player: { name: "Lionel Messi" },
            assist1: { name: "Andres Iniesta" },
            homeScore: 1,
            awayScore: 0,
          },
        ],
      },
    });

    const snap = monitor.getSnapshot(matchId);
    expect(snap.incidents.length).toBe(1);
    expect(snap.incidents[0].type).toBe("goal");
    expect(snap.incidents[0].playerName).toBe("Lionel Messi");
    expect(snap.incidents[0].assistName).toBe("Andres Iniesta");
    expect(snap.incidents[0].score).toEqual({ home: 1, away: 0 });
  });

  it("reconciles score and final status from an incidents snapshot", () => {
    const monitor = getMatchMonitorService();
    const matchId = "99007";

    monitor.handleWsMessage(`match:${matchId}:incidents`, {
      data: {
        incidents: [
          { id: 1, incidentType: "goal", time: 62, isHome: true, player: { name: "Scorer" }, homeScore: 1, awayScore: 0 },
          { id: 2, incidentType: "period", time: 90, text: "FT", homeScore: 1, awayScore: 0 },
        ],
      },
    });

    const snap = monitor.getSnapshot(matchId);
    expect(snap.score.home).toBe(1);
    expect(snap.score.away).toBe(0);
    expect(snap.score.status).toBe("FINISHED");
    expect(snap.score.elapsed).toBe(90);
  });

  it("updates score and status from live-scores message", async () => {
    const monitor = getMatchMonitorService();
    const matchId = "99004";
    monitor.subscribeMatchChannels(matchId);

    monitor.handleWsMessage("live-scores", {
      event: {
        id: matchId,
        status: { type: "inprogress", description: "1st half" },
        homeScore: { display: 2, current: 2 },
        awayScore: { display: 1, current: 1 },
      },
    });

    const snap = monitor.getSnapshot(matchId);
    expect(snap.score.status).toBe("LIVE");
    expect(snap.score.home).toBe(2);
    expect(snap.score.away).toBe(1);
    expect(snap.score.statusDescription).toBe("1st half");
  });

  it("keeps regulation score separate from penalty shootout score", () => {
    const monitor = getMatchMonitorService();
    const matchId = "99008";
    monitor.subscribeMatchChannels(matchId);

    monitor.handleWsMessage("live-scores", {
      event: {
        id: matchId,
        status: { code: 120, type: "finished", description: "AP" },
        homeScore: { display: 1, current: 7, normaltime: 1, penalties: 6 },
        awayScore: { display: 1, current: 8, normaltime: 1, penalties: 7 },
      },
    });
    monitor.handleWsMessage(`match:${matchId}:incidents`, {
      data: {
        incidents: [
          { id: 1, incidentType: "goal", time: 0, incidentClass: "penaltyShootout", isHome: true, homeScore: 6, awayScore: 5 },
        ],
      },
    });

    const snap = monitor.getSnapshot(matchId);
    expect(snap.score.home).toBe(1);
    expect(snap.score.away).toBe(1);
    expect(snap.score.penalties).toEqual({ home: 6, away: 7 });
    expect(snap.incidents[0].isPenaltyShootout).toBe(true);
  });

  it("reconciles SportsAPI flattened live-score deltas", () => {
    const monitor = getMatchMonitorService();
    monitor.subscribeMatchChannels("99005");

    monitor.handleWsMessage("live-scores", {
      type: "update",
      data: {
        eventId: "99005",
        id: "99005",
        "status.code": 6,
        "status.description": "2nd half",
        "status.type": "inprogress",
        "homeScore.current": 2,
        "awayScore.current": 1,
        "changes.changeTimestamp": 1234567890,
      },
    });

    const snap = monitor.getSnapshot("99005");
    expect(snap.score.status).toBe("LIVE");
    expect(snap.score.home).toBe(2);
    expect(snap.score.away).toBe(1);
    expect(snap.score.statusDescription).toBe("2nd half");
  });

  it("accepts nested live-score event batches without inventing a missing clock", () => {
    const monitor = getMatchMonitorService();
    monitor.subscribeMatchChannels("99006");

    monitor.handleWsMessage("live-scores:football", {
      data: {
        events: [
          {
            eventId: "99006",
            status: { type: "inprogress", description: "1st half" },
            homeScore: 0,
            awayScore: 0,
          },
        ],
      },
    });

    const snap = monitor.getSnapshot("99006");
    expect(snap.score.status).toBe("LIVE");
    expect(snap.score.home).toBe(0);
    expect(snap.score.away).toBe(0);
    expect(snap.score.elapsed).toBeNull();
  });
  it("ignores global score updates for matches outside bounded subscriptions", () => {
    const monitor = getMatchMonitorService();
    const allowed = "99124";
    const ignored = "99125";
    monitor.subscribeMatchChannels(allowed);
    monitor.handleWsMessage("live-scores", { events: [
      { id: allowed, status: { type: "inprogress" }, homeScore: { current: 1 }, awayScore: { current: 0 } },
      { id: ignored, status: { type: "inprogress" }, homeScore: { current: 9 }, awayScore: { current: 9 } },
    ] });
    expect(monitor.getSnapshot(allowed).score.home).toBe(1);
    expect(monitor.getSnapshot(ignored).score.home).toBeNull();
  });

  it("bounds dormant snapshots on the long-running ingestion worker", () => {
    const monitor = getMatchMonitorService();
    for (let n = 0; n < 400; n++) monitor.getSnapshot(String(800000 + n));
    expect(monitor.getMetrics().trackedSnapshots).toBeLessThanOrEqual(256);
  });

  it("uses explicit provider minutes and clears them for a new period without a minute", () => {
    const monitor = getMatchMonitorService();
    const id = "99009";
    monitor.subscribeMatchChannels(id);
    monitor.handleWsMessage("live-scores", { event: { id, status: { type: "inprogress", code: 6 }, "time.minute": 38 } });
    expect(monitor.getSnapshot(id).score.elapsed).toBe(38);
    monitor.handleWsMessage("live-scores", { event: { id, homeScore: 1 } });
    expect(monitor.getSnapshot(id).score.elapsed).toBe(38);
    monitor.handleWsMessage("live-scores", { event: { id, "status.code": 7, "time.currentPeriodStartTimestamp": 1792515784 } });
    expect(monitor.getSnapshot(id).score.elapsed).toBeNull();
    monitor.handleWsMessage("match:" + id, { event: { id, "time.elapsed": "57" } });
    expect(monitor.getSnapshot(id).score.elapsed).toBe(57);
  });

  it("does not let historical HT markers overwrite a confirmed second half", () => {
    const monitor=getMatchMonitorService(),id="99021";monitor.subscribeMatchChannels(id);
    monitor.handleWsMessage("live-scores",{event:{id,status:{type:"inprogress",code:7,description:"2nd half"},"time.minute":60,homeScore:1,awayScore:0}});
    monitor.handleWsMessage(`match:${id}:incidents`,{type:"snapshot",data:{incidents:[{incidentType:"period",time:45,text:"HT"}]}});
    expect(monitor.getSnapshot(id).score).toMatchObject({status:"LIVE",elapsed:60,clockPeriod:"second-half"});
  });
  it("recovers the second half from an incident if its phase frame was missed", () => {
    const monitor=getMatchMonitorService(),id="99022";monitor.subscribeMatchChannels(id);
    monitor.handleWsMessage(`match:${id}:incidents`,{type:"snapshot",data:{incidents:[{incidentType:"period",time:45,text:"HT"}]}});
    expect(monitor.getSnapshot(id).score.status).toBe("HALFTIME");
    monitor.handleWsMessage(`match:${id}:incidents`,{type:"snapshot",data:{incidents:[{incidentType:"period",time:45,text:"HT"},{id:1,incidentType:"goal",time:61,isHome:true,homeScore:1,awayScore:0}]}});
    expect(monitor.getSnapshot(id).score).toMatchObject({status:"LIVE",elapsed:61,home:1,away:0});
  });
  it("rejects older score changes replayed during a stream handoff", () => {
    const monitor=getMatchMonitorService(),id="99023";monitor.subscribeMatchChannels(id);
    monitor.handleWsMessage("live-scores",{event:{id,status:{type:"inprogress",code:7},"time.minute":65,homeScore:2,awayScore:1,changes:{changeTimestamp:2000}}});
    monitor.handleWsMessage("live-scores",{event:{id,status:{type:"inprogress",code:31},"time.minute":45,homeScore:1,awayScore:1,changes:{changeTimestamp:1000}}});
    expect(monitor.getSnapshot(id).score).toMatchObject({status:"LIVE",elapsed:65,home:2,away:1});
  });
  it("keeps extra time live until the AET marker rather than the normal-time FT marker", () => {
    const monitor=getMatchMonitorService(),id="99024";monitor.subscribeMatchChannels(id);
    monitor.handleWsMessage("live-scores",{event:{id,status:{type:"inprogress",description:"Extra time"},"time.minute":105,homeScore:1,awayScore:1}});
    const events=[{incidentType:"period",time:90,text:"FT"},{id:1,incidentType:"goal",time:105,isHome:true,homeScore:2,awayScore:1}];
    monitor.handleWsMessage(`match:${id}:incidents`,{type:"snapshot",data:{incidents:events}});
    expect(monitor.getSnapshot(id).score).toMatchObject({status:"LIVE",home:2,away:1});
    monitor.handleWsMessage(`match:${id}:incidents`,{type:"snapshot",data:{incidents:[...events,{incidentType:"period",time:120,text:"AET"}]}});
    expect(monitor.getSnapshot(id).score.status).toBe("FINISHED");
  });

});
