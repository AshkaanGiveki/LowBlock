import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
vi.mock("ws", () => ({ default: class { constructor(url: string) { return new globalThis.WebSocket(url); } } }));
import {
  getSportsApiWsManager,
  resetSportsApiWsManager,
} from "@/lib/football/sportsapi/ws";

describe("sportsapi websocket manager", () => {
  let originalWebSocket: any;
  let mockSocketInstances: any[] = [];
  let acknowledgementDelay = 0;
  const originalKey = process.env.SPORTSAPI_API_KEY;

  beforeEach(() => {
    mockSocketInstances = []; acknowledgementDelay = 0;
    originalWebSocket = globalThis.WebSocket;
    process.env.SPORTSAPI_API_KEY = "test_sportsapi_key";
    resetSportsApiWsManager();

    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      public url: string;
      public readyState: number = 0; // CONNECTING
      public onopen: any = null;
      public onmessage: any = null;
      public onclose: any = null;
      public onerror: any = null;
      public sent: string[] = [];

      constructor(url: string) {
        this.url = url;
        mockSocketInstances.push(this);
        setTimeout(() => {
          this.readyState = 1; // OPEN
          if (this.onopen) this.onopen();
        }, 10);
      }

      send(data: string) {
        this.sent.push(data);
        const frame=JSON.parse(data);if(frame.action==="subscribe")setTimeout(()=>this.onmessage?.({data:JSON.stringify({type:"subscribed",channel:frame.channel})}),acknowledgementDelay);
      }

      close() {
        this.readyState = 3; // CLOSED
        if (this.onclose) this.onclose();
      }
    }

    (globalThis as any).WebSocket = MockWebSocket;
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    process.env.SPORTSAPI_API_KEY = originalKey;
    resetSportsApiWsManager();
    vi.useRealTimers();
  });

  it("manages subscriptions and sends subscribe messages on open", async () => {
    const ws = getSportsApiWsManager();
    ws.subscribeToChannel("live-scores");
    ws.subscribeToChannel("match:12345");

    ws.connect();

    // Wait for mock connection to open
    // Subscriptions are deliberately paced to avoid the provider dropping a
    // burst during reconnect; allow the small queue to flush both channels.
    await new Promise((r) => setTimeout(r, 220));

    const status = ws.getStatus();
    expect(status.connected).toBe(true);
    expect(status.activeSubscriptions).toContain("live-scores");
    expect(status.activeSubscriptions).toEqual(["live-scores"]);

    const instance = mockSocketInstances[0];
    expect(instance.sent).toContain(
      JSON.stringify({ action: "subscribe", channel: "live-scores" }),
    );
    expect(instance.sent.filter((s:string)=>JSON.parse(s).action==="subscribe")).toHaveLength(1);
  });

  it("dispatches messages to registered listeners", async () => {
    const ws = getSportsApiWsManager();
    const received: any[] = [];
    const callback = (channel: string, data: any) => {
      received.push({ channel, data });
    };

    ws.addListener(callback);
    ws.connect();
    await new Promise((r) => setTimeout(r, 25));

    const instance = mockSocketInstances[0];
    instance.onmessage({
      data: JSON.stringify({
        channel: "live-scores",
        eventId: 17166285,
        homeScore: { current: 3 },
      }),
    });

    expect(received.length).toBe(1);
    expect(received[0].channel).toBe("live-scores");
    expect(received[0].data.eventId).toBe(17166285);

    ws.removeListener(callback);
  });

  it("handles unsubscribe requests", async () => {
    const ws = getSportsApiWsManager();
    ws.subscribeToChannel("live-scores");
    ws.connect();
    await new Promise((r) => setTimeout(r, 25));

    ws.unsubscribeFromChannel("live-scores");
    const instance = mockSocketInstances[0];
    expect(instance.sent).toContain(
      JSON.stringify({ action: "unsubscribe", channel: "live-scores" }),
    );
    expect(ws.getStatus().activeSubscriptions).not.toContain("live-scores");
  });
  const richSocket=(channel:string)=>mockSocketInstances.findLast(socket=>socket.onmessage&&socket.sent.some((s:string)=>JSON.parse(s).channel===channel));
  const subscribedCount=(channel:string)=>mockSocketInstances.flatMap(socket=>socket.sent).map((s:string)=>JSON.parse(s)).filter((s:any)=>s.action==="subscribe"&&s.channel===channel).length;
  it("retries failed rich sessions beyond three attempts without freezing the score socket", async () => {
    vi.useFakeTimers();const ws=getSportsApiWsManager();ws.subscribeToChannel("match:123:incidents");ws.connect();
    for(let i=0;i<14;i++){
      await vi.advanceTimersByTimeAsync(10000);
      mockSocketInstances[0].onmessage?.({data:JSON.stringify({type:"pong"})});
      richSocket("match:123:incidents")?.onmessage?.({data:JSON.stringify({type:"subscribed",channel:"match:123:incidents"})});
    }
    expect(subscribedCount("match:123:incidents")).toBeGreaterThan(4);
    expect(ws.getStatus().activeSubscriptions).toContain("match:123:incidents");
    expect(ws.getStatus().richConnections).toBeLessThanOrEqual(4);
  });
  it("refreshes rich data independently of healthy global traffic", async () => {
    vi.useFakeTimers();const ws=getSportsApiWsManager();ws.subscribeToChannel("match:45:stats");ws.connect();await vi.advanceTimersByTimeAsync(300);
    richSocket("match:45:stats").onmessage({data:JSON.stringify({type:"snapshot",channel:"match:45:stats",data:{statistics:[]}})});
    for(let i=0;i<4;i++){mockSocketInstances[0].onmessage?.({data:JSON.stringify({type:"pong"})});await vi.advanceTimersByTimeAsync(30000);}
    expect(subscribedCount("match:45:stats")).toBeGreaterThan(1);
    expect(mockSocketInstances[0].sent.map((s:string)=>JSON.parse(s)).some((s:any)=>s.channel==="match:45:stats")).toBe(false);
  });
  it("deduplicates recovery requests and preserves a subscription adopted by the worker", async () => {
    vi.useFakeTimers();const ws=getSportsApiWsManager();
    const first=ws.requestSnapshot("match:77:incidents");expect(ws.requestSnapshot("match:77:incidents")).toBe(first);
    await vi.advanceTimersByTimeAsync(300);ws.subscribeToChannel("match:77:incidents");
    richSocket("match:77:incidents").onmessage({data:JSON.stringify({type:"snapshot",channel:"match:77:incidents",data:{incidents:[]},timestamp:Date.now()})});
    expect(await first).toMatchObject({data:{incidents:[]}});expect(ws.getStatus().activeSubscriptions).toContain("match:77:incidents");
    const temporary=ws.requestSnapshot("match:88:stats",100);await vi.advanceTimersByTimeAsync(101);
    expect(await temporary).toBeNull();expect(ws.getStatus().activeSubscriptions).not.toContain("match:88:stats");
  });
  it("restores the global score stream after reconnect", async () => {
    vi.useFakeTimers();const ws=getSportsApiWsManager();
    for(let i=0;i<100;i++)ws.subscribeToChannel(`match:${i}`);
    ws.connect();await vi.advanceTimersByTimeAsync(16000);expect(mockSocketInstances[0].sent.filter((s:string)=>JSON.parse(s).action==="subscribe")).toHaveLength(1);
    mockSocketInstances[0].close();await vi.advanceTimersByTimeAsync(60000);
    expect(mockSocketInstances.length).toBeGreaterThan(1);
    expect(new Set(mockSocketInstances.at(-1).sent.map((s:string)=>JSON.parse(s)).filter((s:any)=>s.action==="subscribe").map((s:any)=>s.channel)).size).toBe(1);
  });

  it("gives live incidents priority over unavailable future lineup previews", async () => {
    vi.useFakeTimers(); const ws=getSportsApiWsManager();
    for(let i=0;i<160;i++)ws.subscribeToChannel(`match:${1000+i}:lineups`);
    ws.subscribeToChannel("match:999:incidents");ws.setChannelLive("match:999:incidents",true);ws.connect();
    await vi.advanceTimersByTimeAsync(300);
    expect(subscribedCount("match:999:incidents")).toBe(1);
    richSocket("match:999:incidents").onmessage({data:JSON.stringify({type:"snapshot",channel:"match:999:incidents",data:{incidents:[]}})});
    await vi.advanceTimersByTimeAsync(19000);
    expect(subscribedCount("match:999:incidents")).toBeGreaterThan(1);
    expect(ws.getStatus().richConnections).toBeLessThanOrEqual(4);
  });

  it("keeps the previous score stream open until its replacement acknowledges", async () => {
    vi.useFakeTimers();const ws=getSportsApiWsManager();ws.connect();await vi.advanceTimersByTimeAsync(20);
    const previous=mockSocketInstances[0],first=ws.getStatus().connectedSince;
    acknowledgementDelay=1000;await vi.advanceTimersByTimeAsync(20020);
    expect(previous.readyState).toBe(1);expect(ws.getStatus().connectedSince).toEqual(first);expect(ws.getStatus().scoreHandoffPending).toBe(true);
    await vi.advanceTimersByTimeAsync(1100);
    expect(previous.readyState).toBe(3);expect(ws.getStatus().scoreRotations).toBe(1);expect(ws.getStatus().connected).toBe(true);
  });

  it("retains the old score stream if a replacement never acknowledges", async () => {
    vi.useFakeTimers();const ws=getSportsApiWsManager();ws.connect();await vi.advanceTimersByTimeAsync(20);
    const previous=mockSocketInstances[0];acknowledgementDelay=20_000;
    await vi.advanceTimersByTimeAsync(36_000);
    expect(previous.readyState).toBe(1);expect(ws.getStatus().scoreRotations).toBe(0);expect(ws.getStatus().connected).toBe(true);
  });

});
