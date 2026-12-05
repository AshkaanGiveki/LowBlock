import { describe,it,expect } from "vitest";
import { appMatchesPageBounds,appDayBounds,providerDateKeys } from "@/lib/football/scheduleWindow";
import { env } from "@/lib/env";
import { matchTabFor } from "@/lib/football/matchState";

describe("public match history window",()=>{
 it("includes yesterday midnight, today and tomorrow before noon, in configured app timezone",()=>{
  const now=new Date("2026-12-05T04:36:00.000Z");
  const b=appMatchesPageBounds(now);
  const local=(d:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:env.APP_TIMEZONE||"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d);
  expect(local(b.start)).toMatch(/2026-12-04.*00:00/);
  expect(local(b.end)).toMatch(/2026-12-06.*12:00/);
  expect(b.end.getTime()-b.start.getTime()).toBe(60*3600000);
  expect(matchTabFor({status:"FINISHED",kickoffAt:b.start},now.getTime())).toBe("started");
  expect(matchTabFor({status:"SCHEDULED",kickoffAt:b.start},now.getTime())).toBe("live");
  expect(providerDateKeys(now)).toEqual(["2026-12-04","2026-12-05","2026-12-06"]);
  expect(appDayBounds(now).end.getTime()-appDayBounds(now).start.getTime()).toBe(24*3600000);
 });
});
