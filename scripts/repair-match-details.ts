import { createHash } from "node:crypto";
import { getDb, closeMongo } from "../lib/db/mongo";
import { appLocalDateTimeToUtc } from "../lib/football/scheduleWindow";
import { WOMENS_FIXTURE_MONGO_EXCLUSIONS } from "../lib/football/fixtureEligibility";
import { enqueueDetailRecovery } from "../lib/football/sportsapi/detailRecovery";
import { detailRecoveryNeeds, incidentIntegrity } from "../lib/football/sportsapi/detailIntegrity";
async function main(){
  const date=process.argv.find(a=>a.startsWith("--date="))?.split("=")[1];
  if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("Pass --date=YYYY-MM-DD (Asia/Tehran)");
  const start=appLocalDateTimeToUtc(date),end=new Date(start.getTime()+86400000),db=await getDb();
  const matches=await db.collection<any>("matches").find({provider:"sportsapi",status:"FINISHED",duplicateOf:{$exists:false},rawApiResponse:{$exists:true},kickoffAt:{$gte:start,$lt:end},$nor:[{leagueCode:"TR_SC","rawApiResponse.league.id":207},...WOMENS_FIXTURE_MONGO_EXCLUSIONS]}).sort({kickoffAt:1}).toArray();
  if(!matches.length)throw new Error("No eligible finished matches for date");
  const ids=matches.map(m=>String(m.providerMatchId));
  const resultHash=async()=>createHash("sha256").update(JSON.stringify(await db.collection("matches").find({_id:{$in:matches.map(m=>m._id)}},{projection:{_id:1,status:1,homeGoals:1,awayGoals:1,resultFingerprint:1,resultSource:1}}).sort({_id:1}).toArray())).digest("hex");
  const initialHash=await resultHash();
  const rows=async()=>{
    const details=await db.collection<any>("matchDetails").find({provider:"sportsapi",matchId:{$in:ids}}).toArray();
    const byId=new Map(details.map(d=>[d.matchId,d]));
    return matches.map(m=>{const d=byId.get(String(m.providerMatchId));return{id:String(m.providerMatchId),score:[m.homeGoals,m.awayGoals],incidents:d?.incidents?.length??0,goals:incidentIntegrity(m,d?.incidents).recordedGoals,needs:detailRecoveryNeeds(m,d),verified:incidentIntegrity(m,d?.incidents,d?.channelArchive?.incidents).state}});
  };
  console.log("DETAIL_BEFORE="+JSON.stringify(await rows()));
  for(const m of matches){const d=await db.collection<any>("matchDetails").findOne({provider:"sportsapi",matchId:String(m.providerMatchId)});if(await enqueueDetailRecovery(db,m,d)||detailRecoveryNeeds(m,d).length)await db.collection<any>("matchDetailRecovery").updateOne({_id:"sportsapi:"+m.providerMatchId},{$set:{priority:-1,nextAttemptAt:new Date()}});}
  if(process.argv.includes("--wait")){
    const deadline=Date.now()+360000;
    while(Date.now()<deadline){const report=await rows();// A provider can lack aggregate statistics for a lower-tier fixture.
      // Keep that recovery job, while requiring every incident and lineup archive.
      if(report.every(r=>r.verified==="verified"&&!r.needs.includes("lineups")))break;await new Promise(r=>setTimeout(r,5000));}
  }
  const after=await rows();console.log("DETAIL_AFTER="+JSON.stringify(after));
  console.log("CANONICAL_RESULTS_UNCHANGED="+(initialHash===await resultHash()));
  if(initialHash!==await resultHash())throw new Error("Canonical result changed during detail-only repair");
  const incomplete=after.filter(r=>r.verified!=="verified");
  console.log("DETAIL_SUMMARY="+JSON.stringify({matches:after.length,verifiedIncidents:after.length-incomplete.length,completeChannels:after.filter(r=>!r.needs.length).length,pending:after.filter(r=>r.needs.length)}));
  if(process.argv.includes("--wait")&&incomplete.length)throw new Error("Incident repair incomplete; persistent recovery jobs retained");
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(closeMongo);
