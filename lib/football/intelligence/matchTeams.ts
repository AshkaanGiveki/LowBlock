import type { Db } from "mongodb";
import { centralTeamLogo } from "@/lib/football/centralTeams";
import { teamLogoUrl, footballApiTeamLogoUrl } from "@/lib/football/teamLogos";
import { teamName } from "@/lib/football/team-names";
import { reviewedPersianTeamName } from "@/lib/football/persian-team-names";
import { persianU17NationalTeamName } from "@/lib/football/persian-u17-national-team-names";

export async function hydrateMatchTeams(db:Db,match:any){
 const ids=[match.homeTeam?.centralTeamId,match.awayTeam?.centralTeamId].filter(Boolean);
 const rows=ids.length?await db.collection<any>("centralTeams").find({centralTeamId:{$in:ids}},{projection:{centralTeamId:1,names:1,logoUrl:1,providerIds:1,isNational:1}}).toArray():[];
 const map=new Map(rows.map(row=>[String(row.centralTeamId),row]));
 for(const side of ["homeTeam","awayTeam"] as const){
  const team=match[side];if(!team)continue;
  const row=map.get(String(team.centralTeamId)),source=team.name||row?.names?.en||"";
  const provider=match.provider==="sportsapi"?"sportsapi":match.provider==="football-api"?"football-api":undefined;
  const translated=[row?.names?.fa,team.faName,persianU17NationalTeamName(source),reviewedPersianTeamName(source),teamName("fa",team.id,source,provider)].find(x=>typeof x==="string"&&/[\u0600-\u06ff]/.test(x));
  const fallback=provider==="sportsapi"?teamLogoUrl(team.id):provider==="football-api"?footballApiTeamLogoUrl(team.id):null;
  const existing=[team.logoUrl,team.logo].find(x=>typeof x==="string"&&x.startsWith("/api/team-logo/"));
  const logo=centralTeamLogo(row)||existing||fallback||team.logoUrl||team.logo||null;
  match[side]={...team,name:source,faName:translated||team.faName||source,logo,logoUrl:logo};
 }
 return match;
}
