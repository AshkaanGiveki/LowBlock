import { env } from "@/lib/env";

export type WsMessageCallback = (channel: string, data: any) => void;

export class SportsApiWebSocketManager {
  private ws: WebSocket | null = null;
  private activeSubscriptions = new Set<string>();
  private reconnectAttempts = 0;
  private listeners: WsMessageCallback[] = [];
  private isConnecting = false;
  private pingInterval: NodeJS.Timeout | null = null;
  private manualDisconnect = false;
  private lastFrameAt=0;
  private connectTimer:ReturnType<typeof setTimeout>|null=null;
  private reconnectTimer:ReturnType<typeof setTimeout>|null=null;
  private health=new Map<string,{ackAt:number|null,lastDataAt:number|null,lastRetryAt:number,errors:number}>();
  private subscriptionQueue:string[]=[];
  private queuedSubscriptions=new Set<string>();
  private subscriptionTimer:ReturnType<typeof setTimeout>|null=null;
  private natsConnected:boolean|null=null;

  constructor() {}

  public getStatus() {
    return {
      connected: this.ws !== null && this.ws.readyState === 1,
      activeSubscriptions: Array.from(this.activeSubscriptions),
      reconnectAttempts: this.reconnectAttempts,
      lastFrameAt:this.lastFrameAt?new Date(this.lastFrameAt):undefined,
      natsConnected:this.natsConnected,
      channels:Array.from(this.activeSubscriptions,channel=>({channel,...this.health.get(channel)})),
    };
  }

  public subscribeToChannel(channel: string) {
    if (this.activeSubscriptions.has(channel)) return;
    this.activeSubscriptions.add(channel);
    this.health.set(channel,{ackAt:null,lastDataAt:null,lastRetryAt:Date.now(),errors:0});
    this.enqueueSubscription(channel);
  }

  public unsubscribeFromChannel(channel: string) {
    if (!this.activeSubscriptions.has(channel)) return;
    this.activeSubscriptions.delete(channel);
    this.health.delete(channel);
    this.queuedSubscriptions.delete(channel);
    this.subscriptionQueue=this.subscriptionQueue.filter(item=>item!==channel);
    if (this.ws !== null && this.ws.readyState === 1) this.ws.send(JSON.stringify({ action: "unsubscribe", channel }));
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

  public connect() {
    if (!isSportsApiRealtimeEnabled()) return;
    const apiKey = env.SPORTSAPI_API_KEY || process.env.SPORTSAPI_API_KEY;
    if (!apiKey) return;
    if ((this.ws !== null && this.ws.readyState === 1) || this.isConnecting) return;

    this.manualDisconnect = false;
    this.isConnecting = true;

    const endpoint=new URL(env.SPORTSAPI_WS_URL); endpoint.searchParams.set("x-api-key",apiKey);
    const url=endpoint.toString();

    try {
      this.ws = new WebSocket(url);
      const socket=this.ws;
      this.connectTimer=setTimeout(()=>{if(this.ws===socket&&socket.readyState===0){this.cleanup();this.scheduleReconnect()}},15000);
      this.connectTimer.unref?.();

      this.ws.onopen = () => {
        if (!isSportsApiRealtimeEnabled()) { this.disconnect(); return; }
        this.isConnecting = false;
        if(this.connectTimer)clearTimeout(this.connectTimer);this.connectTimer=null;
        this.lastFrameAt=Date.now();
        this.reconnectAttempts = 0;

        // Restore subscriptions
        for (const channel of this.activeSubscriptions) {
          if (this.ws !== null && this.ws.readyState === 1) {
            this.health.set(channel,{ackAt:null,lastDataAt:null,lastRetryAt:Date.now(),errors:0});
            this.enqueueSubscription(channel);
          }
        }
        this.flushSubscriptionQueue();

        // Setup ping every 30s to keep connection alive
        if (this.pingInterval) clearInterval(this.pingInterval);
        this.pingInterval = setInterval(() => {
          if (this.ws !== null && this.ws.readyState === 1) {
            if(Date.now()-this.lastFrameAt>90000){this.cleanup();this.scheduleReconnect();return}
            this.ws.send(JSON.stringify({ action: "ping", channel:"live-scores" }));
            // Retry unacknowledged subscriptions forever. A transient provider
            // rejection must never become a permanent dead channel after three
            // attempts (the old cap left live matches frozen indefinitely).
            const now = Date.now();
            for(const [channel,h] of this.health){
              const retryAfter = Math.min(60_000, 10_000 * Math.pow(2, Math.min(h.errors, 2)));
              if(!h.ackAt && now-h.lastRetryAt>retryAfter){
                h.lastRetryAt=now;
                h.errors++;
                this.enqueueSubscription(channel);
              }
            }
          }
        }, 30000);
        this.pingInterval.unref?.();
      };

      this.ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(typeof event.data==="string"?event.data:String(event.data));
          if(!payload||typeof payload!=="object")return;
          this.lastFrameAt=Date.now();
          const rawKind=payload.type??payload.action??payload.event;
          const kind=typeof rawKind === "string" ? rawKind.toLowerCase() : rawKind;
          // The provider has used both top-level and nested channel fields
          // across websocket deployments. Always associate acknowledgements
          // and data with the actual channel instead of defaulting them to
          // live-scores (which made rich channels look permanently unacked).
          const channel=typeof payload.channel==="string"
            ? payload.channel
            : typeof payload.data?.channel === "string"
              ? payload.data.channel
              : typeof payload.subscription?.channel === "string"
                ? payload.subscription.channel
                : "live-scores";
          if(kind==="welcome"){this.natsConnected=typeof payload.natsConnected==="boolean"?payload.natsConnected:null;return}
          const h=this.health.get(channel)??(channel==="live-scores:football"?this.health.get("live-scores"):undefined);
          if(["subscribed","subscription_succeeded","subscribe_success","subscribed_to_channel","subscription.succeeded"].includes(String(kind))){if(h){h.ackAt=Date.now();h.errors=0}return}
          if(kind==="error"||payload.error||payload.data?.error||payload.data?.data?.error){
            if(h){h.errors++;h.lastRetryAt=Date.now();this.enqueueSubscription(channel)}
            return;
          }
          if(["pong","unsubscribed","unsubscribe_success","subscription_unsubscribed"].includes(String(kind)))return;
          if(h)h.lastDataAt=Date.now();
          for (const listener of this.listeners) {
            listener(channel, payload);
          }
        } catch (err) {
          console.error("[SportsAPI WS] Parse Error:", err);
        }
      };

      this.ws.onclose = () => {
        this.cleanup();
        if (!this.manualDisconnect) {
          this.scheduleReconnect();
        }
      };

      this.ws.onerror = (err) => {
        console.warn("[SportsAPI WS] Transport error");
        this.ws?.close();
      };
    } catch (err) {
      console.warn("[SportsAPI WS] Connection initialization failed");
      this.isConnecting = false;
      this.scheduleReconnect();
    }
  }

  public disconnect() {
    this.manualDisconnect = true;
    this.cleanup();
  }

  private cleanup() {
    this.isConnecting = false;
    if(this.connectTimer)clearTimeout(this.connectTimer);this.connectTimer=null;
    if(this.reconnectTimer)clearTimeout(this.reconnectTimer);this.reconnectTimer=null;
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if(this.subscriptionTimer){clearTimeout(this.subscriptionTimer);this.subscriptionTimer=null}
    // A disconnect can happen while a paced subscribe is waiting in the
    // queue. Those entries belong to the dead socket; retaining them would
    // prevent the onopen handler from re-enqueueing the same channels and
    // leave lineups/incident streams silently unsubscribed forever.
    this.subscriptionQueue = [];
    this.queuedSubscriptions.clear();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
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
    // Score streams are the safety net for lifecycle recovery. Rich archives
    // follow them, so a busy connection still gets the canonical match stream
    // and can eventually drain incidents/stats/lineups.
    const rank = (value:string) => value === "live-scores" || value === "live-scores:football" ? 0 :
      /^match:\d+$/.test(value) ? 1 : value.endsWith(":incidents") ? 2 : value.endsWith(":lineups") ? 3 : 4;
    this.subscriptionQueue.sort((a,b)=>rank(a)-rank(b));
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
