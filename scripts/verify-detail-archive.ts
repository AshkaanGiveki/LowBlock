import assert from "node:assert/strict";
import { getDb, closeMongo } from "../lib/db/mongo";
import { persistArchivedChannel } from "../lib/football/sportsapi/archiveStore";
import { detailRecoveryNeeds, finalFingerprint } from "../lib/football/sportsapi/detailIntegrity";
import { enqueueDetailRecovery, runDetailRecoveryCycle } from "../lib/football/sportsapi/detailRecovery";
import { getSportsApiWsManager } from "../lib/football/sportsapi/ws";
import { normalizeIncidents } from "../lib/football/sportsapi/incidents";
async function main() {
  const db=await getDb();if(!db.databaseName.endsWith("_ci"))throw new Error("Requires isolated CI database");
  const id="9876543288", identity={provider:"sportsapi",providerMatchId:id};
  const match={...identity,rawApiResponse:{},status:"FINISHED",homeGoals:5,awayGoals:6,kickoffAt:new Date(Date.now()-86400000)};
  await db.collection("matches").insertOne(match);
  const original=JSON.stringify(await db.collection("matches").findOne(identity));
  const base=Date.now()-1000;
  const raw=Array.from({length:11},(_,i)=>({id:i+1,incidentType:"goal",time:10+i*7,isHome:i<5,player:{id:100+i,name:"Player "+i}}));
  const incidents=normalizeIncidents({incidents:raw})!;
  const side=(start:number)=>({players:Array.from({length:11},(_,i)=>({id:start+i,name:"Player "+i})),substitutes:[]});
  const lineups={confirmed:true,home:side(100),away:side(200)};
  const stats=[{groupName:"General",items:[{name:"Shots",home:15,away:20}]}];
  const write=(kind:any,value:any,timestamp:number, fixture=match)=>persistArchivedChannel(db,fixture,{kind,value,raw:{timestamp},fullSnapshot:true,receivedAt:new Date()});
  await Promise.all([write("incidents",incidents,base),write("lineups",lineups,base),write("stats",stats,base)]);
  let saved=await db.collection<any>("matchDetails").findOne({matchId:id});
  assert.equal(saved.incidents.length,11);assert.equal(saved.lineups.home.players.length,11);assert.equal(saved.stats.length,1);
  assert.deepEqual(detailRecoveryNeeds(match,saved),[]);
  await write("incidents",incidents.slice(0,1),base-100);
  await write("incidents",incidents.slice(0,1),base+100);
  saved=await db.collection<any>("matchDetails").findOne({matchId:id});assert.equal(saved.incidents.length,11);
  const card={id:"card-1",type:"card",time:89,isHome:false,cardType:"yellow"};
  await Promise.all([write("incidents",incidents,base+200),write("incidents",[...incidents,card],base+300)]);
  saved=await db.collection<any>("matchDetails").findOne({matchId:id});assert.equal(saved.incidents.length,12);
  // A genuine live VAR correction can remove the last goal completely.
  const live={...match,providerMatchId:id+"1",status:"LIVE",homeGoals:1,awayGoals:0};
  await write("incidents",incidents.slice(0,1),base,live);await write("incidents",[],base+1,live);
  assert.equal((await db.collection<any>("matchDetails").findOne({matchId:live.providerMatchId})).incidents.length,0);
  // Durable job: one channel times out, is retained, then a new attempt repairs it.
  await db.collection("matchDetails").updateOne({matchId:id},{$set:{incidents:incidents.slice(0,1)},$unset:{"channelArchive.incidents":""}});
  await enqueueDetailRecovery(db,match,null);
  const manager=getSportsApiWsManager(), originalRequest=manager.requestSnapshot.bind(manager);
  manager.requestSnapshot=async()=>null;
  await runDetailRecoveryCycle();
  let job=await db.collection<any>("matchDetailRecovery").findOne({_id:"sportsapi:"+id});
  assert.equal(job.attempts,1);assert.ok(job.nextAttemptAt.getTime()>Date.now());assert.equal(job.owner,undefined);
  await db.collection("matchDetailRecovery").updateOne({_id:job._id},{$set:{nextAttemptAt:new Date(0),attempts:0}});
  manager.requestSnapshot=async(channel:string)=>({type:"snapshot",timestamp:Date.now(),data:channel.endsWith(":incidents")?{incidents:raw}:channel.endsWith(":lineups")?lineups:{statistics:[{period:"ALL",groups:stats}]}});
  await runDetailRecoveryCycle();
  saved=await db.collection<any>("matchDetails").findOne({matchId:id});assert.deepEqual(detailRecoveryNeeds(match,saved),[]);
  job=await db.collection<any>("matchDetailRecovery").findOne({_id:"sportsapi:"+id});assert.equal(job.auditPass,1);assert.equal(job.forceRefresh,true);
  assert.equal(job.finalFingerprint,finalFingerprint(match));assert.equal(saved.detailRecovery.state,"verified");
  assert.equal(JSON.stringify(await db.collection("matches").findOne(identity)),original);
  assert.equal(await db.collection("matchDetails").countDocuments({provider:"sportsapi",matchId:id}),1);
  manager.requestSnapshot=originalRequest;
  // The following canary uses the same isolated DB; remove this synthetic
  // fixture, which deliberately lacks normal provider team metadata.
  await db.collection("matches").deleteOne(identity);
  await db.collection("matchDetails").deleteMany({provider:"sportsapi",matchId:{$in:[id,id+"1"]}});
  await db.collection<any>("matchDetailRecovery").deleteOne({_id:"sportsapi:"+id});
  console.log("Real MongoDB archive CAS races, stale snapshots, VAR removal, durable recovery/backoff, follow-up audit and canonical-result isolation passed");
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(closeMongo);
