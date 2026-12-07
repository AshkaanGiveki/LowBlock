import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
const config=vi.hoisted(()=>({SPORTSAPI_WS_ENABLED:true,SPORTSAPI_API_KEY:"wire-test",SPORTSAPI_WS_URL:"",SPORTSAPI_RECONNECT_INITIAL_DELAY_MS:20,SPORTSAPI_RECONNECT_MAX_DELAY_MS:50}));
vi.mock("@/lib/env",()=>({env:config}));
import { SportsApiWebSocketManager } from "@/lib/football/sportsapi/ws";
const until=async(check:()=>boolean)=>{const end=Date.now()+4000;while(!check()&&Date.now()<end)await new Promise(r=>setTimeout(r,10));expect(check()).toBe(true)};
describe("Node WebSocket transport on a real socket",()=>{
  let server:WebSocketServer,manager:SportsApiWebSocketManager;
  beforeEach(async()=>{
    server=new WebSocketServer({host:"127.0.0.1",port:0});await new Promise<void>(r=>server.once("listening",r));
    config.SPORTSAPI_WS_URL=`ws://127.0.0.1:${(server.address() as any).port}`;manager=new SportsApiWebSocketManager();
  });
  afterEach(async()=>{manager.disconnect();for(const client of server.clients)client.terminate();await new Promise<void>(r=>server.close(()=>r()));});
  it("continues subscribing and sending pings after a fragmented large snapshot, then restores every channel on reconnect",async()=>{
    const received:string[]=[],commands:string[]=[];
    let connections=0,peakConnections=0;
    const large=JSON.stringify({type:"snapshot",data:{incidents:Array.from({length:500},(_,id)=>({id,incidentType:"goal",time:20,player:{name:"Long provider player record".repeat(8)}}))}});
    server.on("connection",socket=>{
      connections++; peakConnections=Math.max(peakConnections,server.clients.size);
      let richSubscribed=false;
      socket.on("message",message=>{
      // Reproduce the provider: commands after a rich subscribe are ignored.
      if(richSubscribed)return;
      const command=JSON.parse(String(message));commands.push(command.action);
      if(command.action==="subscribe"){
        if(command.channel==="live-scores"){socket.send(JSON.stringify({type:"subscribed",channel:"live-scores"}));return;}
        richSubscribed=command.channel.includes(":incidents");
        const frame=JSON.stringify({...JSON.parse(large),channel:command.channel,timestamp:Date.now()});
        // Exercise the extended-length and continuation frame paths.
        socket.send(frame.slice(0,65000),{fin:false});socket.send(frame.slice(65000),{fin:true});
        socket.send(JSON.stringify({type:"subscribed",channel:command.channel}));
      }else if(command.action==="ping")socket.send(JSON.stringify({type:"pong",channel:"live-scores"}));
    });});
    manager.addListener(channel=>received.push(channel));
    for(let i=0;i<6;i++)manager.subscribeToChannel(`match:${i+1}:incidents`);
    manager.connect();await until(()=>received.length===6);
    manager.sendRequest({action:"ping",channel:"live-scores"});await until(()=>commands.includes("ping"));
    for(const socket of server.clients)socket.terminate();await until(()=>received.length>=12);
    expect(connections).toBeGreaterThanOrEqual(13);expect(peakConnections).toBeLessThanOrEqual(6);
    expect(new Set(received).size).toBe(6);expect(manager.getStatus().connected).toBe(true);
    expect(manager.getStatus().channels.filter(c=>c.channel!=="live-scores").every(c=>c.lastDataAt!=null)).toBe(true);
  });
  it("rotates a score stream without waiting for a stalled command loop", async () => {
    manager.disconnect();manager=new SportsApiWebSocketManager(150);
    let opened=0,peak=0;const received:number[]=[];
    server.on("connection",socket=>{const n=++opened;peak=Math.max(peak,server.clients.size);let subscribed=false;
      socket.on("message",message=>{if(subscribed)return;const p=JSON.parse(String(message));if(p.action!=="subscribe")return;subscribed=true;
        setTimeout(()=>{if(socket.readyState!==1)return;socket.send(JSON.stringify({type:"subscribed",channel:"live-scores"}));socket.send(JSON.stringify({type:"update",channel:"live-scores",data:{eventId:1,homeScore:n}}));},25);
      });
    });
    manager.addListener((_channel,p)=>{if(p.type==="update")received.push(p.data.homeScore)});manager.connect();
    await until(()=>manager.getStatus().scoreRotations>=3);
    expect(received.length).toBeGreaterThanOrEqual(3);expect(peak).toBeGreaterThanOrEqual(2);expect(manager.getStatus().connected).toBe(true);
  });

});
