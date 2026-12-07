import NodeWebSocket from "ws";
import { env } from "@/lib/env";

export type WsMessageCallback = (channel: string, data: any) => void;

export class SportsApiWebSocketManager {
  private ws: WebSocket | null = null;
  private activeSubscriptions = new Set<string>();
  private regularSubscriptions = new Set<string>();
  private reconnectAttempts = 0;
  private listeners: WsMessageCallback[] = [];
  private isConnecting = false;
  private pingInterval: NodeJS.Timeout | null = null;
  private manualDisconnect = false;
  private lastFrameAt=0;
  private connectedSince: Date | null = null;
  private pendingScoreSocket: WebSocket | null = null;
  private scoreRotationTimer: ReturnType<typeof setTimeout> | null = null;
  private scoreRotations = 0;
  private connectTimer:ReturnType<typeof setTimeout>|null=null;
  private reconnectTimer:ReturnType<typeof setTimeout>|null=null;
  private health=new Map<string,{ackAt:number|null,lastDataAt:number|null,lastRetryAt:number,errors:number,live?:boolean}>();
  private subscriptionQueue:string[]=[];
  private queuedSubscriptions=new Set<string>();
  private subscriptionTimer:ReturnType<typeof setTimeout>|null=null;
  private natsConnected:boolean|null=null;
  private snapshotRequests = new Map<string, Promise<any | null>>();

  // Upstream stops processing later commands after a rich subscription.
  // Never put rich channels on the score socket. Fetch their complete WS
  // snapshots through a bounded pool, closing each session after delivery.
  private richSessions = new Map<string, { socket: WebSocket; timer: ReturnType<typeof setTimeout> }>();
  private richNextAt = new Map<string, number>();
  private richPump: ReturnType<typeof setInterval> | null = null;
  private isRich(channel: string) { return /^match:\d+:(incidents|stats|lineups)$/.test(channel); }
  private richCadence(channel: string) { return channel.endsWith(":incidents") ? 15_000 : channel.endsWith(":stats") ? 30_000 : 60_000; }
  constructor(private readonly scoreSessionMs = 20_000) {}

  public getStatus() {
    return {
      connected: this.ws !== null && this.ws.readyState === 1,
      transport: "isolated-rich-snapshots",
      connectedSince: this.connectedSince,
      scoreRotations: this.scoreRotations,
      scoreHandoffPending: this.pendingScoreSocket !== null,
      scoreSubscriptions: [...this.activeSubscriptions].filter(channel => !this.isRich(channel)),
      richConnections: this.richSessions.size,
      activeSubscriptions: Array.from(this.activeSubscriptions),
      reconnectAttempts: this.reconnectAttempts,
      lastFrameAt:this.lastFrameAt?new Date(this.lastFrameAt):undefined,
      natsConnected:this.natsConnected,
      channels:Array.from(this.activeSubscriptions,channel=>({channel,...this.health.get(channel)})),
    };
  }

  public subscribeToChannel(channel: string, temporary = false) {
    // Individual match-score subscriptions can also stall the upstream
    // command loop. Football scores share one global NATS subscription.
    if (/^match:\d+$/.test(channel) || channel === "live-scores:football") channel = "live-scores";
    if (!temporary) this.regularSubscriptions.add(channel);
    if (this.activeSubscriptions.has(channel)) return;
    this.activeSubscriptions.add(channel);
    this.health.set(channel,{ackAt:null,lastDataAt:null,lastRetryAt:Date.now(),errors:0});
    if (this.isRich(channel)) { this.richNextAt.set(channel, 0); if (this.richPump) this.pumpRichChannels(); }
    else this.enqueueSubscription(channel);
  }

  public unsubscribeFromChannel(channel: string, temporary = false) {
    if (!temporary) { this.regularSubscriptions.delete(channel); if (this.snapshotRequests.has(channel)) return; }
    if (!this.activeSubscriptions.has(channel)) return;
    this.activeSubscriptions.delete(channel);
    this.health.delete(channel);
    if (this.isRich(channel)) { this.closeRichSession(channel); this.richNextAt.delete(channel); return; }
    this.queuedSubscriptions.delete(channel);
    this.subscriptionQueue=this.subscriptionQueue.filter(item=>item!==channel);
    if (this.ws !== null && this.ws.readyState === 1) this.ws.send(JSON.stringify({ action: "unsubscribe", channel }));
  }

  public setChannelLive(channel: string, live: boolean) {
    const health = this.health.get(channel); if (health) health.live = live;
  }

  public replayChannel(channel: string) {
    if (!this.activeSubscriptions.has(channel)) return;
    if (this.isRich(channel)) { this.richNextAt.set(channel, 0); this.pumpRichChannels(); return; }
    const health = this.health.get(channel);
    if (health) { health.ackAt = null; health.lastRetryAt = Date.now(); }
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ action: "unsubscribe", channel }));
    this.enqueueSubscription(channel);
  }

  /** A connected socket is not proof each of its channels still delivers. */
  public checkChannelHealth(now = Date.now()) {
    let replayed = 0;
    for (const [channel, health] of this.health) {
      if (!channel.startsWith("match:") || replayed >= 12) continue;
      const quietLimit = channel.endsWith(":lineups") ? 10 * 60_000 : 90_000;
      const retryDelay = Math.min(300_000, 30_000 * 2 ** Math.min(health.errors, 3));
      const missingSnapshot = health.lastDataAt === null && now - health.lastRetryAt >= retryDelay;
      const stalled = health.live && now - Math.max(health.lastDataAt ?? 0, health.lastRetryAt) >= quietLimit;
      if (missingSnapshot || stalled) { health.errors++; this.replayChannel(channel); replayed++; }
    }
    return replayed;
  }

  /** Re-subscription asks for a current full list; missing deltas cannot be replayed. */
  public requestSnapshot(channel: string, timeoutMs = 45_000): Promise<any | null> {
    const existing = this.snapshotRequests.get(channel); if (existing) return existing;
    const alreadySubscribed = this.activeSubscriptions.has(channel);
    const request = new Promise<any | null>(resolve => {
      const startedAt = Date.now();
      let finished = false;
      const finish = (value: any | null) => {
        if (finished) return; finished = true;
        clearTimeout(timer); this.removeListener(listener);
        if (!this.regularSubscriptions.has(channel)) this.unsubscribeFromChannel(channel, true);
        resolve(value);
      };
      const listener: WsMessageCallback = (name, frame) => {
        if (name !== channel || !["snapshot", "update"].includes(frame.type)) return;
        if (Number.isFinite(Number(frame.timestamp)) && Number(frame.timestamp) < startedAt - 5000) return;
        finish(frame);
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      this.addListener(listener);
      if (alreadySubscribed) this.replayChannel(channel); else this.subscribeToChannel(channel, true);
      this.connect();
    }).finally(() => this.snapshotRequests.delete(channel));
    this.snapshotRequests.set(channel, request);
    return request;
  }

  public addListener(cb: WsMessageCallback) {
    this.listeners.push(cb);
  }

  public removeListener(cb: WsMessageCallback) {
    this.listeners = this.listeners.filter((l) => l !== cb);
  }

  public sendRequest(payload: any) {
    if (this.ws !== null && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public connect() { this.openScoreSocket(false); }

  private retireSocket(socket: WebSocket) {
    socket.onopen = null; socket.onmessage = null; socket.onclose = null; socket.onerror = () => {};
    try { socket.close(); } catch { /* already closed */ }
  }

  private scheduleScoreRotation(delay = this.scoreSessionMs) {
    if (this.scoreRotationTimer) clearTimeout(this.scoreRotationTimer);
    this.scoreRotationTimer = setTimeout(() => { this.scoreRotationTimer = null; this.openScoreSocket(true); }, delay);
    this.scoreRotationTimer.unref?.();
  }

  private activateScoreSocket(socket: WebSocket, replacing: boolean) {
    const previous = this.ws;
    this.ws = socket; this.pendingScoreSocket = null; this.isConnecting = false;
    if (this.connectTimer) clearTimeout(this.connectTimer); this.connectTimer = null;
    if (this.pingInterval) clearInterval(this.pingInterval);
    if (this.subscriptionTimer) clearTimeout(this.subscriptionTimer); this.subscriptionTimer = null;
    this.subscriptionQueue = []; this.queuedSubscriptions.clear();
    this.connectedSince = new Date(); this.lastFrameAt = Date.now(); this.reconnectAttempts = 0;
    this.health.set("live-scores", { ackAt: replacing ? Date.now() : null, lastDataAt: null, lastRetryAt: Date.now(), errors: 0 });
    if (replacing) this.scoreRotations++;
    else {
      for (const channel of this.activeSubscriptions) if (this.isRich(channel)) this.richNextAt.set(channel, 0);
      this.enqueueSubscription("live-scores");
    }
    // Switch only after the replacement acknowledges. Old buffered packets
    // cannot race with the new stream after this point.
    if (previous && previous !== socket) this.retireSocket(previous);
    this.pingInterval = setInterval(() => {
      if (this.ws !== socket || socket.readyState !== 1) return;
      if (Date.now() - this.lastFrameAt > 90_000) { this.cleanup(); this.scheduleReconnect(); return; }
      socket.send(JSON.stringify({ action: "ping", channel: "live-scores" }));
      this.checkChannelHealth();
    }, 10_000); this.pingInterval.unref?.();
    this.scheduleScoreRotation();
  }

  /** Upstream score sessions stop processing input after roughly 30s.
   * Acknowledge a replacement before retiring the existing stream. */
  private openScoreSocket(replacing: boolean) {
    if (!isSportsApiRealtimeEnabled()) return;
    const apiKey = env.SPORTSAPI_API_KEY || process.env.SPORTSAPI_API_KEY; if (!apiKey) return;
    this.startRichPump();
    if (this.isConnecting || (!replacing && this.ws?.readyState === 1)) return;
    this.manualDisconnect = false; this.isConnecting = true;
    this.activeSubscriptions.add("live-scores"); this.regularSubscriptions.add("live-scores");
    const endpoint = new URL(env.SPORTSAPI_WS_URL); endpoint.searchParams.set("x-api-key", apiKey);
    try {
      const socket = new NodeWebSocket(endpoint.toString()) as unknown as WebSocket;
      const hasPrevious = replacing && this.ws?.readyState === 1;
      if (hasPrevious) this.pendingScoreSocket = socket; else this.ws = socket;
      const failPending = () => {
        if (this.pendingScoreSocket !== socket) return;
        this.pendingScoreSocket = null; this.isConnecting = false;
        if (this.connectTimer) clearTimeout(this.connectTimer); this.connectTimer = null;
        this.retireSocket(socket); if (!this.manualDisconnect) this.scheduleScoreRotation(1000);
      };
      this.connectTimer = setTimeout(() => {
        if (this.pendingScoreSocket === socket) failPending();
        else if (this.ws === socket && socket.readyState === 0) { this.cleanup(); this.scheduleReconnect(); }
      }, 15_000); this.connectTimer.unref?.();
      socket.onopen = () => {
        if (!isSportsApiRealtimeEnabled()) { this.disconnect(); return; }
        if (this.pendingScoreSocket === socket) socket.send(JSON.stringify({ action: "subscribe", channel: "live-scores" }));
        else if (this.ws === socket) this.activateScoreSocket(socket, false);
      };
      socket.onmessage = event => {
        if (this.pendingScoreSocket === socket) {
          try {
            const payload = JSON.parse(String(event.data));
            const channel = payload.channel ?? payload.data?.channel;
            if (["subscribed", "snapshot", "update"].includes(payload.type) && ["live-scores", "live-scores:football"].includes(channel)) {
              this.activateScoreSocket(socket, true);
            } else if (payload.type === "error" || payload.error) { failPending(); return; }
            else return;
          } catch { return; }
        }
        if (this.ws === socket) this.acceptFrame(event.data);
      };
      socket.onclose = () => {
        if (this.pendingScoreSocket === socket) { failPending(); return; }
        if (this.ws !== socket) return;
        if (this.pendingScoreSocket) { this.ws = null; return; }
        this.cleanup(); if (!this.manualDisconnect) this.scheduleReconnect();
      };
      socket.onerror = () => {
        if (this.pendingScoreSocket === socket) failPending();
        else if (this.ws === socket) socket.close();
      };
    } catch {
      this.isConnecting = false;
      if (replacing) this.scheduleScoreRotation(1000); else this.scheduleReconnect();
    }
  }

  public disconnect() {
    this.manualDisconnect = true;
    if (this.richPump) clearInterval(this.richPump); this.richPump = null;
    for (const channel of this.richSessions.keys()) this.closeRichSession(channel);
    this.cleanup();
  }

  private acceptFrame(raw: unknown, expectedChannel?: string): boolean {
    try {
      const payload = JSON.parse(typeof raw === "string" ? raw : String(raw));
      if (!payload || typeof payload !== "object") return false;
      const rawKind = payload.type ?? payload.action ?? payload.event;
      const kind = typeof rawKind === "string" ? rawKind.toLowerCase() : rawKind;
      const channel = typeof payload.channel === "string" ? payload.channel
        : typeof payload.data?.channel === "string" ? payload.data.channel
        : typeof payload.subscription?.channel === "string" ? payload.subscription.channel : expectedChannel ?? "live-scores";
      if (expectedChannel && channel !== expectedChannel && kind !== "welcome") return false;
      if (!expectedChannel && this.isRich(channel)) return false;
      payload.channel = channel; if (typeof kind === "string") payload.type = kind;
      if (!expectedChannel) this.lastFrameAt = Date.now();
      if (kind === "welcome") {
        if (!expectedChannel) this.natsConnected = typeof payload.natsConnected === "boolean" ? payload.natsConnected : null;
        return false;
      }
      const health = this.health.get(channel) ?? (channel === "live-scores:football" ? this.health.get("live-scores") : undefined);
      if (["subscribed","subscription_succeeded","subscribe_success","subscribed_to_channel","subscription.succeeded"].includes(String(kind))) {
        if (health) { health.ackAt = Date.now(); health.errors = 0; } return false;
      }
      if (kind === "error" || payload.error || payload.data?.error || payload.data?.data?.error) {
        if (health) { health.errors++; health.ackAt = null; } return false;
      }
      if (["pong","unsubscribed","unsubscribe_success","subscription_unsubscribed"].includes(String(kind))) return false;
      if (health) { health.lastDataAt = Date.now(); health.ackAt ??= Date.now(); health.errors = 0; }
      for (const listener of this.listeners) {
        try { listener(channel, payload); } catch (error) { console.error("[SportsAPI WS] Listener failed", error); }
      }
      return ["snapshot","update"].includes(String(kind));
    } catch { console.error("[SportsAPI WS] Invalid JSON frame"); return false; }
  }

  private startRichPump() {
    if (this.richPump) return;
    this.richPump = setInterval(() => this.pumpRichChannels(), 250); this.richPump.unref?.();
  }

  private closeRichSession(channel: string) {
    const session = this.richSessions.get(channel); if (!session) return;
    this.richSessions.delete(channel); clearTimeout(session.timer);
    session.socket.onopen = null; session.socket.onmessage = null; session.socket.onclose = null; session.socket.onerror = () => {};
    try { session.socket.close(); } catch { /* already closing */ }
  }

  private pumpRichChannels() {
    if (!isSportsApiRealtimeEnabled() || this.manualDisconnect) return;
    const apiKey = env.SPORTSAPI_API_KEY || process.env.SPORTSAPI_API_KEY; if (!apiKey) return;
    const now = Date.now();
    const due = [...this.activeSubscriptions].filter(channel => this.isRich(channel) && !this.richSessions.has(channel) && (this.richNextAt.get(channel) ?? 0) <= now)
      .sort((a,b) => Number(this.snapshotRequests.has(b)) - Number(this.snapshotRequests.has(a)) || Number(this.health.get(b)?.live === true) - Number(this.health.get(a)?.live === true) || (this.richNextAt.get(a) ?? 0) - (this.richNextAt.get(b) ?? 0));
    for (const channel of due) {
      if (this.richSessions.size >= 4) break;
      const endpoint = new URL(env.SPORTSAPI_WS_URL); endpoint.searchParams.set("x-api-key", apiKey);
      const socket = new NodeWebSocket(endpoint.toString()) as unknown as WebSocket;
      const health = this.health.get(channel); if (health) health.lastRetryAt = now;
      const finish = (success: boolean) => {
        if (this.richSessions.get(channel)?.socket !== socket) return;
        if (!success && health) health.errors++;
        this.richNextAt.set(channel, Date.now() + (success ? this.richCadence(channel) : Math.min(60_000, 3000 * 2 ** Math.min(health?.errors ?? 1, 4))));
        this.closeRichSession(channel);
      };
      const timer = setTimeout(() => finish(false), 9000); timer.unref?.();
      this.richSessions.set(channel, { socket, timer });
      socket.onopen = () => { if (isSportsApiRealtimeEnabled()) socket.send(JSON.stringify({ action: "subscribe", channel })); else finish(false); };
      socket.onmessage = event => { if (this.richSessions.get(channel)?.socket === socket && this.acceptFrame(event.data, channel)) finish(true); };
      socket.onerror = () => finish(false); socket.onclose = () => finish(false);
    }
  }

  private cleanup() {
    this.isConnecting = false;
    if (this.scoreRotationTimer) clearTimeout(this.scoreRotationTimer); this.scoreRotationTimer = null;
    if (this.pendingScoreSocket) { const pending = this.pendingScoreSocket; this.pendingScoreSocket = null; this.retireSocket(pending); }
    if(this.connectTimer)clearTimeout(this.connectTimer);this.connectTimer=null;
    if(this.reconnectTimer)clearTimeout(this.reconnectTimer);this.reconnectTimer=null;
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if(this.subscriptionTimer){clearTimeout(this.subscriptionTimer);this.subscriptionTimer=null}
    this.subscriptionQueue=[]; this.queuedSubscriptions.clear();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = () => {};
      if (this.ws.readyState === 0 || this.ws.readyState === 1) {
        try { this.ws.close(); } catch { /* socket already closing */ }
      }
      this.ws = null;
    }
  }

  /**
   * SportsAPI can silently drop a burst of subscribe frames. Keep one small
   * paced queue for initial connection/reconnect and for unacknowledged retry.
   */
  private enqueueSubscription(channel:string){
    if(!this.activeSubscriptions.has(channel)||this.queuedSubscriptions.has(channel))return;
    this.queuedSubscriptions.add(channel);
    this.subscriptionQueue.push(channel);
    this.flushSubscriptionQueue();
  }

  private flushSubscriptionQueue(){
    if(this.subscriptionTimer||!this.ws||this.ws.readyState!==1)return;
    const channel=this.subscriptionQueue.shift();
    if(!channel){this.queuedSubscriptions.clear();return}
    this.queuedSubscriptions.delete(channel);
    if(this.activeSubscriptions.has(channel)){
      const health=this.health.get(channel);
      if(health&&!health.ackAt){health.lastRetryAt=Date.now();this.ws.send(JSON.stringify({action:"subscribe",channel}))}
    }
    this.subscriptionTimer=setTimeout(()=>{this.subscriptionTimer=null;this.flushSubscriptionQueue()},150);
    this.subscriptionTimer.unref?.();
  }

  private scheduleReconnect() {
    if (this.manualDisconnect || this.reconnectTimer) return;

    const delay = Math.min(
      env.SPORTSAPI_RECONNECT_INITIAL_DELAY_MS * Math.pow(2, this.reconnectAttempts),
      env.SPORTSAPI_RECONNECT_MAX_DELAY_MS,
    );

    this.reconnectAttempts++;

    // Jitter prevents multiple reconnecting processes from synchronizing.
    const jitteredDelay = Math.min(env.SPORTSAPI_RECONNECT_MAX_DELAY_MS, delay + Math.floor(Math.random() * delay * 0.2));
    this.reconnectTimer=setTimeout(() => {
      this.reconnectTimer=null;
      // A lease may have been lost after this reconnect was scheduled.
      if (this.manualDisconnect || !isSportsApiRealtimeEnabled()) return;
      this.connect();
    }, jitteredDelay);
    this.reconnectTimer.unref?.();
  }
}

/**
 * Realtime is intentionally disabled on Vercel unless explicitly enabled.
 * Long-lived WebSocket connections are multiplied across serverless
 * instances and can exhaust the MongoDB connection/pool budget.
 */
let ingestionLeaseDeadline = 0;
export function setLiveIngestionLeaseDeadline(deadline: number): void { ingestionLeaseDeadline = deadline; }
export function isSportsApiRealtimeEnabled(): boolean {
  if (env.SPORTSAPI_WS_ENABLED === false) return false;
  // Only the dedicated ingestion worker may own an upstream connection.
  // Application/serverless/browser requests are always cache-only.
  if (process.env.NODE_ENV === "test") return true;
  return process.env.LOWBLOCK_LIVE_INGESTION_WORKER === "true" && Date.now() < ingestionLeaseDeadline && process.env.VERCEL !== "1" && process.env.NEXT_PUBLIC_LOWBLOCK_PREVIEW !== "true";
}

// Global singleton for server/client contexts
const globalForWs = globalThis as unknown as {
  sportsApiWsManager?: SportsApiWebSocketManager;
};

export const getSportsApiWsManager = () => {
  if (!globalForWs.sportsApiWsManager) {
    globalForWs.sportsApiWsManager = new SportsApiWebSocketManager();
  }
  return globalForWs.sportsApiWsManager;
};

export const resetSportsApiWsManager = () => {
  if (globalForWs.sportsApiWsManager) {
    globalForWs.sportsApiWsManager.disconnect();
    globalForWs.sportsApiWsManager = undefined;
  }
};
