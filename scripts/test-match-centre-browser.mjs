// Isolated synthetic preview only. No production or provider traffic.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const origin = process.env.LOWBLOCK_TEST_ORIGIN ?? "http://127.0.0.1:3100";
let url = origin + (process.env.LOWBLOCK_CI_MATCH_PATH ?? "/matches/9876543210");
const payload = await fetch(origin + "/api/matches/9876543210/intelligence").then(r => r.json());
if (payload.match?.providerMatchId !== "9876543210") throw new Error("Expected synthetic fixture");
const playerNames = ["K. Wallace", "T. Evans", "J. Mendez", "C. Grant", "N. Okafor", "R. Silva", "A. Reid", "L. Park", "D. Cole", "E. Brooks", "M. Torres"];
const players = playerNames.map((name, i) => ({id:i+1,name,number:i+1}));
const now = new Date().toISOString();
const populated = {...payload, live:{...payload.live, updatedAt:now,lineups:{confirmed:true,home:{formation:"4-3-3",players,substitutes:[{id:90,name:"Reserve Player",number:19}]},away:{formation:"4-4-2",players,substitutes:[]}}},historical:{...payload.historical,providerHistory:{source:"sportsapi",updatedAt:now,form:{home:{results:["W","D","W","L","W"],fixtures:[]},away:{results:["L","W","D","W","D"],fixtures:[]}},duel:{homeWins:7,draws:3,awayWins:4}},standingsVerified:true,standingsUpdatedAt:now,standings:[{rank:1,team:payload.match.homeTeam,played:12,wins:8,draws:3,losses:1,goalDifference:11,points:27},{rank:2,team:payload.match.awayTeam,played:12,wins:7,draws:3,losses:2,goalDifference:8,points:24}]}};
const empty={...payload,live:null,historical:null,availability:{}};
const tabs=["predictions","stats","timeline","lineups","replay","h2h","form","standings"];
const listing=await fetch(origin+"/api/matches?limit=50").then(r=>r.json());
const liveFixture=await fetch(origin+"/api/matches/9876543210/live").then(r=>r.json());
// The fixture listing can allocate stable public IDs; follow the canonical redirect.
const matchPage = await fetch(url);
if (!matchPage.ok) throw Error("Match page HTTP " + matchPage.status);
url = matchPage.url;
console.log("Browser QA match page: " + url);
const minuteByEndpoint = { intelligenceMatch: payload.match.elapsed, intelligenceScore: payload.live?.score?.elapsed, live: liveFixture.score?.elapsed, listing: listing.matches.find(m=>m.providerMatchId==="9876543210")?.elapsed };
if (Object.values(minuteByEndpoint).some(minute => minute !== 32)) throw Error("Verified minute missing from a match API: " + JSON.stringify(minuteByEndpoint));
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
  await new Promise(resolve => setTimeout(resolve, 140));
  const layout = await pitch.evaluate(field => {
    const box = field.getBoundingClientRect();
    const rows = [...field.querySelectorAll("ul")];
    const cards = rows.flatMap(row => [...row.children].map(card => card.getBoundingClientRect()));
    const cardDetails = rows.flatMap(row => [...row.children].map(card => {
      const cardBox = card.getBoundingClientRect();
      const portrait = card.querySelector('[class*="_picture"]')?.getBoundingClientRect();
      const name = card.querySelector('[class*="_playerName"]');
      const nameBox = name?.getBoundingClientRect();
      return { cardBox, portrait, nameBox, nameOverflow: name ? name.scrollWidth > name.clientWidth + 1 : true, nameText: name?.textContent, nameWidth: name?.clientWidth, nameScrollWidth: name?.scrollWidth };
    }));
    return {
      width:box.width,
      height:box.height,
      sizes:rows.map(row => row.children.length),
      inBounds:cards.every(card => card.left>=box.left-1 && card.right<=box.right+1 && card.top>=box.top-1 && card.bottom<=box.bottom+1),
      overlaps:cards.some((a,i) => cards.slice(i+1).some(b =>
        Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 &&
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)),
      keeperCentered:Math.abs((cards.at(-1).left+cards.at(-1).right)/2-(box.left+box.right)/2)<1,
      namesSingleLine:cardDetails.every(item => item.nameBox && item.nameBox.height <= 20 && item.nameBox.bottom <= item.cardBox.bottom + 1),
      namesSeparate:cardDetails.every(item => item.portrait && item.nameBox && item.nameBox.top >= item.portrait.bottom - 1),
      namesOverflow:cardDetails.some(item => item.nameOverflow),
      overflowingNames:cardDetails.filter(item => item.nameOverflow).map(item => [item.nameText,item.nameWidth,item.nameScrollWidth]),
      background:getComputedStyle(field).backgroundImage,
    };
  });
  const expected = [...formation.split("-").map(Number).reverse(),1];
  if(String(layout.sizes)!==String(expected) || !layout.inBounds || layout.overlaps || !layout.keeperCentered || !layout.namesSingleLine || !layout.namesSeparate || layout.namesOverflow ||
      !layout.background.includes("lineup-stadium.webp")) throw Error("Invalid pitch geometry for "+formation+" "+JSON.stringify(layout));
  if(Math.abs(layout.height-layout.width*1.35)>1)throw Error("Formation changed the pitch aspect ratio");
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

const widths = process.env.LOWBLOCK_TEST_VIEWPORTS
  ? process.env.LOWBLOCK_TEST_VIEWPORTS.split(",").map(Number)
  : [320,360,390,414,768,1024,1440];
const screenshotStyle = "header.fixed, .bottom-nav-dock, nextjs-portal { opacity:0!important }";

function fixtureWithContent(home, away, language) {
  const fixture = withFormations(home, away, language);
  return {...fixture, match:{...fixture.match,status:"FINISHED",homeGoals:1,awayGoals:0}, live:{...fixture.live,
    score:{...fixture.live.score,status:"FINISHED",home:1,away:0},
    quality:{...fixture.live.quality,incidents:{state:"verified",expectedGoals:{home:1,away:0},recordedGoals:{home:1,away:0}}},
    stats:[{groupName:"Match overview",items:[{name:"Ball possession",home:"55%",away:"45%"},{name:"Shots on target",home:4,away:2}]}],
    incidents:[{id:"goal",type:"goal",time:12,isHome:true,playerName:"Fixture Scorer",score:{home:1,away:0}}],
  }};
}

async function setup(page, language, state) {
  const errors = [];
  page.on("pageerror",error=>errors.push(error.stack || error.message));
  page.on("console",message=>{
    if(message.type()==="error" && /hydration|validateDOMNesting|cannot be a descendant/i.test(message.text())) errors.push(message.text());
  });
  page.on("request", request => {
    const requestUrl = request.url();
    if (/sportsapi|sofascore|api-football/i.test(requestUrl) && /player|image|portrait/i.test(requestUrl)) {
      errors.push("Metered portrait request: " + requestUrl);
    }
  });
  await page.addInitScript(({ language, consent }) => {
    localStorage.setItem("lowblock_language", language);
    localStorage.setItem("lowblock_analytics_consent", consent);
  }, { language, consent: "denied" });
  await page.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
  await page.route("**/api/team-logo/**",route=>route.fulfill({status:404}));
  await page.route("**/api/telemetry",route=>route.fulfill({status:204}));
  await page.route("**/api/notifications/preferences",route=>route.fulfill({json:{language}}));
  await page.route("**/api/matches/9876543210/intelligence*",route=>route.fulfill({json:state()}));
  await page.route("**/api/matches/9876543210/analytics*",route=>{
    const current=state();
    const locked=current.match.status!=="SCHEDULED";
    return route.fulfill({json:{
      match:current.match,locked,liveDetails:current.live,intelligenceEnabled:true,predictionsLoaded:true,total:1,averagePoints:3,
      distribution:locked?[{score:"2-1",count:1}]:[],
      users:[{userId:"synthetic",username:"Fixture Predictor",homeGoals:locked?2:null,awayGoals:locked?1:null,points:locked?3:null}],
    }});
  });
  return errors;
}

async function openCentre(page, language, location=url) {
  await page.goto(location,{waitUntil:"domcontentloaded"});
  const centre=page.getByRole("region",{name:"Match Intelligence",exact:true});
  await centre.and(page.locator('[lang="'+language+'"]')).waitFor({state:"visible"});
  await centre.getByText("Fixture Predictor",{exact:true}).waitFor({state:"visible"});
  return centre;
}

async function checkChrome(centre, language) {
  const header = centre.getByTestId("match-score-header");
  const nav = centre.getByRole("navigation",{name:language==="fa"?"بخش‌های مسابقه":"Match sections"});
  if(await centre.count()!==1 || await header.count()!==1 || await nav.count()!==1)throw Error("Duplicate match header or tab bar");
  if(!await header.getByText(language==="fa"?"لیگ برتر انگلیس":"Premier League",{exact:true}).isVisible())throw Error("Missing match competition");
  const buttons = await nav.getByRole("button").evaluateAll(items=>items.map(button=>({
    section:button.dataset.section,disabled:button.disabled,top:button.getBoundingClientRect().top,
  })));
  if(buttons.map(button=>button.section).join()!==tabs.join() || buttons.some(button=>button.top!==buttons[0].top || button.disabled)) {
    throw Error("Expected one scrollable row of eight enabled tabs");
  }
  if(await nav.locator('[data-section="predictions"]').getAttribute("aria-pressed")!=="true")throw Error("Predictions was not the default");
}

async function selectTab(centre, tab) {
  const button=centre.locator('[data-section="'+tab+'"]');
  await button.click();
  await button.and(centre.locator('[aria-pressed="true"]')).waitFor({state:"visible"});
  const panel=centre.getByTestId("match-centre-panel");
  await panel.and(centre.locator('[aria-busy="false"]')).waitFor({state:"visible"});
  if(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+2))throw Error("Panel overflow in "+tab);
  return panel;
}

async function checkHomeAndAway(panel, language, home, away) {
  const pitch=await checkPitch(panel,language,home,"O. Bennett");
  if(!await panel.getByText("Reserve Player",{exact:true}).isVisible())throw Error("Missing compact substitutes");
  const goalkeeper=pitch.locator('img[src="/api/player-image/1"]');
  if (await goalkeeper.count()) {
    await goalkeeper.scrollIntoViewIfNeeded();
    await goalkeeper.evaluate(img=>img.decode());
    if(!await goalkeeper.evaluate(img=>img.naturalWidth>0))throw Error("Portrait failed to render");
  } else if (await pitch.getByRole("listitem").last().locator('[class*="_initial"]').count() === 0) {
    throw Error("Missing portrait has no deliberate fallback");
  }
  const missing=language==="fa" ? pitch.getByRole("listitem").nth(7) : pitch.locator('li[title="J. Mendez"]');
  await missing.scrollIntoViewIfNeeded();
  // Missing provider images now deliberately render the local placeholder.
  const placeholder = missing.locator('img[src="/images/player-placeholder.svg"]');
  await placeholder.waitFor({state:"visible"});
  await placeholder.evaluate(img => img.decode());
  if (!await placeholder.evaluate(img => img.naturalWidth > 0)) throw Error("Missing portrait fallback failed to render");
  if(await missing.locator("bdi").last().evaluate(el=>getComputedStyle(el).whiteSpace!=="nowrap"))throw Error("Player name is allowed to wrap");
  const faceClear=await pitch.getByRole("listitem").last().evaluate(card=>{
    const portrait=card;
    const name=portrait.querySelector('[class*="_playerName"]');
    const picture=portrait.querySelector('[class*="_picture"]');
    return name.getBoundingClientRect().top >= picture.getBoundingClientRect().bottom - 1;
  });
  if(!faceClear)throw Error("Player name overlaps the portrait");
  const homeDimensions=await pitch.boundingBox();
  await panel.getByRole("button").nth(1).click();
  const awayPitch=await checkPitch(panel,language,away,"A. Hughes");
  const awayDimensions=await awayPitch.boundingBox();
  if(Math.abs(homeDimensions.width-awayDimensions.width)>1 || Math.abs(homeDimensions.height-awayDimensions.height)>1)throw Error("Team selection resized the pitch");
}

const failures = [];
async function recordFailure(page, label, error) {
  failures.push(label + ": " + (error?.stack || String(error)));
  console.error("Browser QA failure: " + failures.at(-1));
  await page.screenshot({path:"match-centre-screenshots/failure-" + label + ".png",fullPage:true}).catch(()=>{});
}
try {
  for(const width of process.env.LOWBLOCK_TEST_MODAL_ONLY ? [] : widths) for(const language of ["en","fa"]) {
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
    try {
    let state=fixtureWithContent("4-3-3","4-4-2",language);
    const errors=await setup(page,language,()=>state);
    const centre=await openCentre(page,language);
    await checkChrome(centre,language);
    for(const tab of tabs) {
      const panel=await selectTab(centre,tab);
      if(tab==="stats") await panel.getByText(language==="fa"?"مالکیت توپ":"Ball possession",{exact:true}).waitFor();
      if(tab==="timeline") await panel.getByText("Fixture Scorer",{exact:true}).waitFor();
      if(tab==="replay") {
        const slider=panel.getByRole("slider");
        await slider.fill("12");
        await panel.getByText("Fixture Scorer",{exact:true}).waitFor();
      }
      if(tab==="lineups") await checkHomeAndAway(panel,language,"4-3-3","4-4-2");
      if(width===390 || width===1440) {
        await centre.screenshot({path:"match-centre-screenshots/"+width+"-"+language+"-"+tab+".png",animations:"disabled",style:screenshotStyle});
      }
    }
    const bounds=await centre.boundingBox();
    if(!bounds || bounds.x < -1 || bounds.x+bounds.width>width+1)throw Error("Match centre escaped the viewport");

    if(width===320 || width===1024) {
      state=empty;
      const noDataCentre=await openCentre(page,language);
      await checkChrome(noDataCentre,language);
      for(const tab of tabs) await selectTab(noDataCentre,tab);
    }

    if(width===320 && language==="en" || width===1440 && language==="fa") {
      for(const [home,away] of [["4-2-3-1","3-5-2"],["5-3-2","3-4-3"],["4-1-4-1","4-1-2-2-1"]]) {
        state=fixtureWithContent(home,away,language);
        const formationCentre=await openCentre(page,language);
        await checkHomeAndAway(await selectTab(formationCentre,"lineups"),language,home,away);
      }
    }
    if(errors.length) throw Error(errors.join("\n"));
    console.log("Verified one match centre and eight tabs at "+width+"px "+language);
    } catch(error) { await recordFailure(page, width + "-" + language, error); } finally { await page.close(); }
  }

  if(widths.includes(390) && !process.env.LOWBLOCK_TEST_MODAL_ONLY) {
    const page=await browser.newPage({viewport:{width:390,height:900},reducedMotion:"reduce"});
    try {
    let state=fixtureWithContent("4-3-3","4-4-2","en");
    const errors=await setup(page,"en",()=>state);
    state={...state,match:{...state.match,status:"SCHEDULED",kickoffAt:new Date(Date.now()+3600_000).toISOString()},live:null};
    const editorCentre=await openCentre(page,"en");
    await editorCentre.getByText("Score picks are revealed at kickoff.",{exact:true}).waitFor();
    const homeScore=editorCentre.getByRole("textbox",{name:"CI Home",exact:true});
    const awayScore=editorCentre.getByRole("textbox",{name:"CI Away",exact:true});
    await homeScore.fill("۲");
    await awayScore.fill("1");
    await selectTab(editorCentre,"stats");
    await selectTab(editorCentre,"predictions");
    if(await homeScore.inputValue()!=="2" || await awayScore.inputValue()!=="1")throw Error("Prediction draft was lost when switching tabs");
    let saved=false;
    await page.route("**/api/predictions",async route=>{
      const pick=route.request().postDataJSON();
      saved=pick.homeGoals===2 && pick.awayGoals===1;
      await route.fulfill({json:{ok:true}});
    });
    await editorCentre.getByRole("button",{name:"Save prediction",exact:true}).click();
    await editorCentre.getByRole("button",{name:"Saved",exact:true}).waitFor();
    if(!saved || page.url()!==url)throw Error("Inline prediction was not saved in place");
    if(errors.length) throw Error(errors.join("\n"));
    } catch(error) { await recordFailure(page, "inline-prediction", error); } finally { await page.close(); }
  }

  for(const [width,language] of [[320,"fa"],[1024,"en"]]) if(widths.includes(width)) {
    const page=await browser.newPage({viewport:{width,height:640},reducedMotion:"reduce"});
    try {
    let score={...payload.live.score,status:"LIVE",elapsed:32};
    const populatedState=withFormations("4-3-3","4-1-2-2-1",language);
    const errors=await setup(page,language,()=>({...populatedState,live:{...populatedState.live,score}}));
    await page.route("**/api/matches/9876543210/live*",route=>route.fulfill({json:{score}}));
    const firstPoll=page.waitForResponse(response=>response.url().includes("/api/matches/9876543210/live"));
    await page.goto(origin+"/matches?tab=live",{waitUntil:"domcontentloaded"});
    await firstPoll;
    const article=page.locator('[data-match-id="9876543210"] article').first();
    const minute=language==="fa"?"۳۲′":"32′";
    await article.getByTestId("match-live-minute").filter({hasText:minute}).click();
    const dialog=page.getByRole("dialog",{name:language==="fa"?"جزئیات مسابقه":"Match details",exact:true});
    const centre=dialog.getByRole("region",{name:"Match Intelligence",exact:true});
    await centre.waitFor();
    await checkChrome(centre,language);
    await centre.getByText("Fixture Predictor",{exact:true}).waitFor();
    await centre.getByTestId("match-live-minute").filter({hasText:minute}).waitFor();
    const original=await dialog.boundingBox();
    for (const tab of tabs) {
      const panel=await selectTab(centre,tab);
      const box=await dialog.boundingBox();
      if(Math.abs(original.height-box.height)>1 || Math.abs(original.y-box.y)>1)throw Error("Modal moved or resized for "+tab);
      if(tab==="lineups") {
        await checkHomeAndAway(panel,language,"4-3-3","4-1-2-2-1");
        const header=centre.getByTestId("match-score-header");
        const before=await header.boundingBox();
        const scrolled=await panel.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop;});
        const after=await header.boundingBox();
        if(scrolled<=0 || Math.abs(before.y-after.y)>1)throw Error("Lineup should scroll inside the modal");
      } else if(await panel.evaluate(el=>el.scrollTop)!==0) throw Error("Tab inherited the previous scroll position");
    }
    score={...score,elapsed:null};
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await centre.getByTestId("match-live-minute").waitFor({state:"detached"});
    await article.getByTestId("match-live-minute").waitFor({state:"detached"});
    await dialog.locator("[data-match-close]").click();
    await dialog.waitFor({state:"detached"});
    if(errors.length) throw Error(errors.join("\n"));
    console.log("Verified fixed modal height, internal scrolling, and optional live minute at "+width+"px "+language);
    } catch(error) { await recordFailure(page, "modal-" + width + "-" + language, error); } finally { await page.close(); }
  }
} finally {await browser.close();}
if (failures.length) throw Error(failures.length + " browser QA failures:\n" + failures.join("\n\n"));
