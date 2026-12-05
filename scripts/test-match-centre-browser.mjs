// Isolated synthetic preview only. No production or provider traffic.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const origin = process.env.LOWBLOCK_TEST_ORIGIN ?? "http://127.0.0.1:3100";
const url = origin + "/matches/9876543210";
const payload = await fetch(origin + "/api/matches/9876543210/intelligence").then(r => r.json());
if (payload.match?.providerMatchId !== "9876543210") throw new Error("Expected synthetic fixture");
const playerNames = ["K. Wallace", "T. Evans", "J. Mendez", "C. Grant", "N. Okafor", "R. Silva", "A. Reid", "L. Park", "D. Cole", "E. Brooks", "M. Torres"];
const players = playerNames.map((name, i) => ({id:i+1,name,number:i+1}));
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
const browser=await chromium.launch({
  headless:true,
  ...(process.env.LOWBLOCK_TEST_CHROMIUM ? {executablePath:process.env.LOWBLOCK_TEST_CHROMIUM} : {}),
});
await mkdir("match-centre-screenshots",{recursive:true});

async function checkPitch(panel, language, formation, manager) {
  const pitch = panel.getByRole("group", {name:language==="fa"?"چیدمان شماتیک بازیکنان":"Schematic player formation"});
  await pitch.waitFor({state:"visible"});
  const layout = await pitch.evaluate(field => {
    const box = field.getBoundingClientRect();
    const rows = [...field.querySelectorAll("ul")];
    const cards = rows.flatMap(row => [...row.children].map(card => card.getBoundingClientRect()));
    return {
      sizes:rows.map(row => row.children.length),
      inBounds:cards.every(card => card.left>=box.left-1 && card.right<=box.right+1 && card.top>=box.top-1 && card.bottom<=box.bottom+1),
      overlaps:cards.some((a,i) => cards.slice(i+1).some(b =>
        Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)),
      keeperCentered:Math.abs((cards.at(-1).left+cards.at(-1).right)/2-(box.left+box.right)/2)<1,
      background:getComputedStyle(field).backgroundImage,
    };
  });
  const expected = [...formation.split("-").map(Number).reverse(),1];
  if(String(layout.sizes)!==String(expected) || !layout.inBounds || layout.overlaps || !layout.keeperCentered ||
      !layout.background.includes("lineup-stadium.webp")) throw Error("Invalid pitch geometry for "+formation+" "+JSON.stringify(layout));
  if(!await panel.getByText(formation,{exact:true}).isVisible() || !await panel.getByText(manager,{exact:true}).isVisible()){
    throw Error("Missing formation or manager for "+formation);
  }
  const keeper = pitch.getByRole("listitem").last();
  if(!await keeper.getByText(language==="fa"?"۱":"1",{exact:true}).isVisible())throw Error("Jersey number did not render");
  return pitch;
}

function withFormations(home, away, language) {
  const localized = language==="fa" ? players.map((player,i) => i===2
    ? {...player,name:"نام بسیار طولانی برای آزمون نمایش بازیکن در ترکیب"}
    : player) : players;
  return {...populated,live:{...populated.live,lineups:{
    ...populated.live.lineups,
    home:{...populated.live.lineups.home,players:localized,formation:home,managerName:"O. Bennett"},
    away:{...populated.live.lineups.away,players:localized,formation:away,managerName:"A. Hughes"},
  }}};
}

try {
  for(const width of [320,360,390,414,768,1024,1440]) for(const language of ["en","fa"]) {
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
      state=mode==="loaded"?withFormations("4-3-3","4-4-2",language):empty;
      await page.goto(url,{waitUntil:"domcontentloaded"});
      // Next.js streaming can temporarily retain an inert/hidden server-rendered
      // copy. Exercise the accessible region, never that hidden markup.
      const centre=page.getByRole("region",{name:"Match Intelligence",exact:true});
      const panel=centre.getByTestId("match-centre-panel");
      await centre.and(page.locator('[lang="'+language+'"]')).waitFor({state:"visible"});
      await panel.and(page.locator('[aria-busy="false"]')).waitFor({state:"visible"});
      if(await centre.count()!==1 || await panel.count()!==1) throw new Error("Expected exactly one accessible match centre and panel");
      if(await centre.getAttribute("lang")!==language) throw new Error("Unexpected match centre language");
      const scoreHeader=centre.getByTestId("match-score-header");
      const sectionNav=centre.getByRole("navigation",{name:language==="fa"?"بخش‌های مسابقه":"Match sections"});
      if(!await scoreHeader.getByText(language==="fa"?"لیگ برتر انگلیس":"Premier League",{exact:true}).isVisible()) {
        throw Error("Match header competition did not render");
      }
      const primaryTabs=await sectionNav.getByRole("button").evaluateAll(buttons=>buttons.map(button=>({
        section:button.getAttribute("data-section"),top:button.getBoundingClientRect().top,
      })));
      if(primaryTabs.map(tab=>tab.section).join()!=="overview,stats,lineups,timeline,h2h" ||
          primaryTabs.some(tab=>tab.top!==primaryTabs[0].top))throw Error("Primary match tabs should share one row");
      console.log("Checking "+width+"px "+language+" "+mode);
      for(const tab of tabs) {
        const button=centre.locator('[data-section="'+tab+'"]');
        if(tab==="form" || tab==="standings") {
          await scoreHeader.locator("summary").click();
          if(!await button.isVisible())throw Error("Additional match tab did not open: "+tab);
        }
        await button.click();
        if(await button.getAttribute("aria-pressed")!=="true") throw new Error("Tab not selected: "+tab);
        if((tab==="form" || tab==="standings") && await scoreHeader.locator("details").getAttribute("open")!==null) {
          throw Error("Additional match tabs menu did not close");
        }
        await panel.locator(":scope > div").first().waitFor({state:"visible"});
        const bounds=await centre.evaluate(el=>{
          const box=el.getBoundingClientRect();
          return {left:box.left+window.scrollX,right:box.right+window.scrollX};
        });
        if(bounds.left < -1 || bounds.right>width+1) throw new Error("Centre overflow: "+width+" "+language+" "+tab+" "+JSON.stringify(bounds));
        const contentOverflow=await panel.evaluate(el=>el.scrollWidth>el.clientWidth+2);
        if(contentOverflow) throw new Error("Unexpected panel overflow: "+width+" "+language+" "+tab);
        if(mode==="loaded"&&tab==="lineups") {
          const pitch=await checkPitch(panel,language,"4-3-3","O. Bennett");
          const portrait=pitch.locator('img[src="/api/player-image/1"]');
          await portrait.scrollIntoViewIfNeeded();
          await portrait.waitFor({state:"visible"});
          await portrait.evaluate(img=>img.decode());
          if(!(await portrait.evaluate(img=>img.complete&&img.naturalWidth>0)))throw Error("Portrait failed to render");
          const missing=pitch.getByRole("listitem").filter({hasText:language==="fa"?"نام بسیار طولانی":"J. Mendez"});
          await missing.scrollIntoViewIfNeeded();
          await missing.locator("img").waitFor({state:"detached"});
          const label=missing.locator("bdi").last();
          if(!await label.isVisible() || (language==="fa" && !await label.evaluate(el=>el.scrollWidth>el.clientWidth && getComputedStyle(el).textOverflow==="ellipsis"))) {
            throw Error("Missing portrait or long-name fallback is unreadable");
          }
          if(width===390||width===1440) {
            await panel.getByRole("region",{name:language==="fa"?"ترکیب و چیدمان":"Team lineup and formation"})
              .screenshot({path:"match-centre-screenshots/"+width+"-"+language+"-home-pitch.png",animations:"disabled",
                style:"header.fixed, .bottom-nav-dock { opacity: 0 !important }"});
          }
          await panel.getByRole("button").nth(1).click();
          await checkPitch(panel,language,"4-4-2","A. Hughes");
        }
        if((width===390||width===1440)&&mode==="loaded"||width===390&&mode==="empty") {
          await centre.screenshot({path:"match-centre-screenshots/"+width+"-"+language+"-"+mode+"-"+tab+".png",animations:"disabled"});
        }
      }
    }
    for (const [home,away] of [["4-2-3-1","3-5-2"],["5-3-2","3-4-3"],["4-1-4-1","4-1-2-2-1"]]) {
      state=withFormations(home,away,language);
      await page.goto(url,{waitUntil:"domcontentloaded"});
      const centre=page.getByRole("region",{name:"Match Intelligence",exact:true});
      const panel=centre.getByTestId("match-centre-panel");
      await centre.and(page.locator('[lang="'+language+'"]')).waitFor({state:"visible"});
      await panel.and(page.locator('[aria-busy="false"]')).waitFor({state:"visible"});
      await centre.locator('[data-section="lineups"]').click();
      await checkPitch(panel,language,home,"O. Bennett");
      await panel.getByRole("button").nth(1).click();
      await checkPitch(panel,language,away,"A. Hughes");
    }
    if(errors.length) throw new Error(errors.join("\n"));
    await page.close();
    console.log("All tabs verified at "+width+"px "+language+" loaded/empty");
  }
} finally {await browser.close();}
