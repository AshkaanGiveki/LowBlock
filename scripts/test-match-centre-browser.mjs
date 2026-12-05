// Isolated synthetic preview only. No production or provider traffic.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const origin = "http://127.0.0.1:3100";
const url = origin + "/matches/9876543210";
const payload = await fetch(origin + "/api/matches/9876543210/intelligence").then(r => r.json());
if (payload.match?.providerMatchId !== "9876543210") throw new Error("Expected synthetic fixture");
const players = Array.from({length:11}, (_, i) => ({id:i+1,name:"Player "+(i+1),number:i+1}));
const now = new Date().toISOString();
const populated = {...payload, live:{...payload.live, updatedAt:now,lineups:{confirmed:true,home:{formation:"4-3-3",players,substitutes:[{id:90,name:"Reserve Player",number:19}]},away:{formation:"4-4-2",players,substitutes:[]}}},historical:{...payload.historical,providerHistory:{source:"sportsapi",updatedAt:now,form:{home:{results:["W","D","W","L","W"],fixtures:[]},away:{results:["L","W","D","W","D"],fixtures:[]}},duel:{homeWins:7,draws:3,awayWins:4}},standingsVerified:true,standingsUpdatedAt:now,standings:[{rank:1,team:payload.match.homeTeam,played:12,wins:8,draws:3,losses:1,goalDifference:11,points:27},{rank:2,team:payload.match.awayTeam,played:12,wins:7,draws:3,losses:2,goalDifference:8,points:24}]}};
const empty={...payload,live:null,historical:null,availability:{}};
const tabs=["overview","timeline","stats","lineups","form","h2h","standings"];
const listing=await fetch(origin+"/api/matches?limit=50").then(r=>r.json());
const matchIds=new Set(listing.matches.map(m=>m.providerMatchId));
for(const id of ["9876543211","9876543213","9876543215"])if(!matchIds.has(id))throw Error("Missing date-window fixture: "+id);
for(const id of ["9876543212","9876543214"])if(matchIds.has(id))throw Error("Out-of-window fixture: "+id);
// With provider keys empty, WebSocket disabled, no Redis service and the
// archive timestamp a day old, both routes must still expose all received data.
const archived=await fetch(origin+"/api/matches/9876543211/intelligence").then(r=>r.json());
if(archived.match?.status!=="FINISHED"||!archived.availability?.stats||!archived.availability?.lineups||!archived.availability?.incidents||archived.live?.score?.home!==2)throw Error("Durable yesterday archive unavailable without provider");
const legacy=await fetch(origin+"/api/matches/9876543211/analytics").then(r=>r.json());
if(!legacy.liveDetails?.lineups?.home?.players?.length||!legacy.liveDetails?.stats?.length||!legacy.liveDetails?.incidents?.length)throw Error("Legacy historical drawer lost archived details");
console.log("Yesterday's persistent details verified with upstream and Redis disabled");
const portraitResponse=await fetch(origin+"/api/player-image/1");
if(portraitResponse.status!==200||portraitResponse.headers.get("content-type")!=="image/webp"||(await portraitResponse.arrayBuffer()).byteLength<16)throw Error("Local portrait HTTP check failed");
const browser=await chromium.launch({headless:true});
await mkdir("match-centre-screenshots",{recursive:true});
try {
  for(const width of [320,390,768,1440]) for(const language of ["en","fa"]) {
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.stack || e.message));
    page.on("console",m=>{if(m.type()==="error" && /hydration|validateDOMNesting|cannot be a descendant/i.test(m.text())) errors.push(m.text());});
    await page.addInitScript(lang=>localStorage.setItem("lowblock_language",lang),language);
    // No cross-origin network, and preference lookup must not override the test language.
    await page.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
    await page.route("**/api/notifications/preferences",route=>route.fulfill({json:{language}}));
    let state=populated;
    await page.route("**/api/matches/9876543210/intelligence*",route=>route.fulfill({json:state}));
    for(const mode of ["loaded","empty"]) {
      state=mode==="loaded"?populated:empty;
      await page.goto(url,{waitUntil:"domcontentloaded"});
      // Next.js streaming can temporarily retain an inert/hidden server-rendered
      // copy. Exercise the accessible region, never that hidden markup.
      const centre=page.getByRole("region",{name:"Match Intelligence",exact:true});
      const panel=centre.getByTestId("match-centre-panel");
      await centre.and(page.locator('[lang="'+language+'"]')).waitFor({state:"visible"});
      await panel.and(page.locator('[aria-busy="false"]')).waitFor({state:"visible"});
      if(await centre.count()!==1 || await panel.count()!==1) throw new Error("Expected exactly one accessible match centre and panel");
      if(await centre.getAttribute("lang")!==language) throw new Error("Unexpected match centre language");
      console.log("Checking "+width+"px "+language+" "+mode);
      for(const tab of tabs) {
        const button=centre.locator('[data-section="'+tab+'"]');
        await button.click();
        if(await button.getAttribute("aria-pressed")!=="true") throw new Error("Tab not selected: "+tab);
        await panel.locator(":scope > div").first().waitFor({state:"visible"});
        const bounds=await centre.boundingBox();
        if(!bounds||bounds.x < -1||bounds.x+bounds.width>width+1) throw new Error("Centre overflow: "+width+" "+language+" "+tab);
        const contentOverflow=await panel.evaluate(el=>el.scrollWidth>el.clientWidth+2);
        if(contentOverflow) throw new Error("Unexpected panel overflow: "+width+" "+language+" "+tab);
        if(mode==="loaded"&&tab==="lineups") {
          const portrait=panel.locator('img[src="/api/player-image/1"]').first();
          await portrait.scrollIntoViewIfNeeded();
          await portrait.waitFor({state:"visible"});
          await portrait.evaluate(img=>img.decode());
          if(!(await portrait.evaluate(img=>img.complete&&img.naturalWidth>0)))throw Error("Portrait failed to render");
          await portrait.evaluate(img=>{if(getComputedStyle(img).opacity!=="1")throw Error("Decoded portrait remained hidden")});
          await panel.getByRole("button").nth(1).click();
          if(await panel.getByText("4-4-2",{exact:true}).count()===0) throw new Error("Away formation did not update");
        }
        if((width===390||width===1440)&&mode==="loaded"||width===390&&mode==="empty") {
          await centre.screenshot({path:"match-centre-screenshots/"+width+"-"+language+"-"+mode+"-"+tab+".png",animations:"disabled"});
        }
      }
    }
    if(errors.length) throw new Error(errors.join("\n"));
    await page.close();
    console.log("All tabs verified at "+width+"px "+language+" loaded/empty");
  }
} finally {await browser.close();}
