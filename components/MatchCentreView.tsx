"use client";
import { PitchLineup } from "./PitchLineup";

import Image from "next/image";
import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Activity, ArrowDownUp, BarChart3, Bell, ChevronLeft, CircleDot, Clock3, Ellipsis, Flag, Info, Radio, Shield, Shirt, Swords, Trophy, type LucideIcon } from "lucide-react";
import { TeamCrest } from "@/components/TeamCrest";
import { formatNumber } from "@/lib/text";
import { teamName } from "@/lib/football/team-names";
import { getLeague } from "@/lib/football/leagues";
import { comparisonShares, eventMinute, matchPhase } from "@/lib/football/intelligence/presentation";
import type { MatchIntel, Section } from "@/components/MatchIntelligence";

type Lang = "fa" | "en";
type T = (fa: string, en: string) => string;
type Team = { id?: number; name?: string; faName?: string; logo?: string | null; logoUrl?: string | null };
type Context = { language: Lang; t: T; home: Team; away: Team };
const tabs: { id: Section; fa: string; en: string }[] = [
  {id:"overview",fa:"خلاصه",en:"Overview"},
  {id:"stats",fa:"آمار",en:"Stats"},
  {id:"lineups",fa:"ترکیب",en:"Lineups"},
  {id:"timeline",fa:"رویدادها",en:"Events"},
  {id:"h2h",fa:"تقابل‌ها",en:"H2H"},
];
const moreTabs = [
  {id:"form",fa:"فرم تیم‌ها",en:"Form",icon:Activity},
  {id:"standings",fa:"جدول لیگ",en:"Standings",icon:Trophy},
] as const;
const surface = "min-w-0 rounded-[1.35rem] border border-white/[.09] bg-[#101d17] shadow-[inset_0_1px_0_rgba(255,255,255,.025)]";
const homeColor = "#63e6a5", awayColor = "#91bbf8";
const num = (v: any, language: Lang) => v === null || v === undefined || v === "" ? "–" : typeof v === "number" && Number.isFinite(v) ? formatNumber(v,language,{maximumFractionDigits:2}) : typeof v === "string" ? v : "–";
function name(team: Team, language: Lang) { return teamName(language,team?.id??0,team?.name||"","sportsapi",team?.faName) || "–"; }
function date(v: any, language: Lang, time = false) {
  if (!v || !Number.isFinite(new Date(v).getTime())) return "–";
  return new Intl.DateTimeFormat(language === "fa" ? "fa-IR" : "en-GB", {day:"numeric",month:"short",...(time ? {hour:"2-digit",minute:"2-digit"} as const : {})}).format(new Date(v));
}
function Crest({team,language,small=false}:{team:Team;language:Lang;small?:boolean}) {
  return <TeamCrest name={name(team,language)} logo={team.logoUrl || team.logo} className={small ? "!h-7 !w-7 shrink-0 object-contain" : "!h-12 !w-12 sm:!h-16 sm:!w-16 shrink-0 object-contain"}/>;
}
function Heading({icon:Icon,title,detail,children}:{icon:LucideIcon;title:string;detail?:string;children?:ReactNode}) {
  return <div className="mb-4 flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-emerald-300/15 bg-emerald-300/[.07] text-emerald-300"><Icon size={19}/></span><div className="min-w-0 flex-1"><h3 className="text-base font-black leading-snug text-white sm:text-lg">{title}</h3>{detail && <p className="mt-1 text-xs leading-5 text-white/55">{detail}</p>}</div>{children}</div>;
}
function Source({children}:{children:ReactNode}) {return <p className="flex items-start gap-2 text-[11px] leading-5 text-white/55"><Info size={13} className="mt-0.5 shrink-0 text-emerald-300/65"/><span>{children}</span></p>;}
function Empty({icon:Icon,title,description}:{icon:LucideIcon;title:string;description:string}) {
  return <div className={surface+" relative isolate overflow-hidden px-6 py-12 text-center sm:py-16"}><div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_18%,rgba(99,230,165,.13),transparent_57%)]"/><div className="relative mx-auto grid h-24 w-24 place-items-center"><div aria-hidden className="absolute inset-0 rounded-full border border-emerald-300/10"/><div aria-hidden className="absolute inset-2 rounded-full border border-dashed border-emerald-300/20"/><div className="grid h-16 w-16 place-items-center rounded-[1.4rem] border border-emerald-200/20 bg-[#172e22] text-emerald-200 shadow-[0_8px_35px_rgba(34,197,94,.13)]"><Icon size={29} strokeWidth={1.5}/></div></div><h4 className="mt-5 text-lg font-black text-white">{title}</h4><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-white/60">{description}</p></div>;
}
function Legend({ctx}:{ctx:Context}) {return <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-bold text-white/70"><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-[#63e6a5]"/>{name(ctx.home,ctx.language)}</span><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-[#91bbf8]"/>{name(ctx.away,ctx.language)}</span></div>;}
function StatRow({item,ctx}:{item:any;ctx:Context}) {
  const shares=comparisonShares(item.homeValue ?? item.home,item.awayValue ?? item.away);
  return <div className="border-b border-white/[.06] pb-4 last:border-0 last:pb-0"><div className="grid grid-cols-[minmax(2.8rem,1fr)_minmax(0,2.6fr)_minmax(2.8rem,1fr)] items-center gap-2 text-center" dir="ltr"><b className="text-sm tabular-nums text-[#8aefb8]">{num(item.home,ctx.language)}</b><span className="text-xs leading-5 text-white/75" dir={ctx.language==="fa"?"rtl":"ltr"}>{item.name || ctx.t("آمار","Statistic")}</span><b className="text-sm tabular-nums text-[#b4d1ff]">{num(item.away,ctx.language)}</b></div>{shares && <div aria-hidden dir="ltr" className="mt-2.5 flex h-1.5 gap-1 overflow-hidden rounded-full bg-white/[.06]"><span className="rounded-full bg-[#63e6a5] transition-[width] duration-500 motion-reduce:transition-none" style={{width:shares[0]+"%"}}/><span className="rounded-full bg-[#91bbf8] transition-[width] duration-500 motion-reduce:transition-none" style={{width:shares[1]+"%"}}/></div>}</div>;
}
function Stats({groups,ctx}:{groups:any[];ctx:Context}) {
  const valid=groups.filter(g=>g?.items?.length);
  if(!valid.length)return <Empty icon={BarChart3} title={ctx.t("آمار مسابقه در دسترس نیست","Statistics not available yet")} description={ctx.t("هنگام دریافت آمار واقعی بازی، مقایسه تیم‌ها اینجا نمایش داده می‌شود.","Team comparisons appear when match statistics are received. No values are estimated.")}/>;
  return <div className="space-y-4"><Heading icon={BarChart3} title={ctx.t("بازی در اعداد","The match in numbers")} detail={ctx.t("مقایسه مستقیم عملکرد تیم‌ها","Side-by-side team performance")}/><Legend ctx={ctx}/><div className="grid gap-3 xl:grid-cols-2">{valid.map((group,i)=><section key={i} className={surface+" p-4 sm:p-5"}><h4 className="mb-5 flex items-center gap-2 text-sm font-black"><span className="h-3 w-1 rounded-full bg-emerald-300"/>{group.groupName || ctx.t("آمار کلی","General")}</h4><div className="space-y-4">{group.items.map((item:any,j:number)=><StatRow key={j} item={item} ctx={ctx}/>)}</div></section>)}</div><Source>{ctx.t("آمار دریافت‌شده از ارائه‌دهنده؛ مقادیر ناموجود با خط تیره مشخص می‌شوند.","Provider-received statistics. A dash means a value is unavailable.")}</Source></div>;
}
function eventLabel(e:any,t:T) {
  if(e.type==="goal")return t("گل","Goal");
  if(e.type==="card")return e.cardType==="red"?t("کارت قرمز","Red card"):e.cardType==="yellow_red"?t("کارت زرد دوم","Second yellow"):e.cardType==="yellow"?t("کارت زرد","Yellow card"):t("کارت","Card");
  if(e.type==="substitution")return t("تعویض","Substitution");
  if(e.type==="period")return t("دوره مسابقه","Match period");
  if(e.type==="var")return "VAR";
  if(e.type==="injury_time")return t("وقت اضافه","Added time");
  return t("رویداد","Match event");
}
function EventGlyph({event:e}:{event:any}) {
  if(e.type==="card")return <span className={"h-5 w-3.5 rounded-[3px] shadow-sm "+(e.cardType==="red"||e.cardType==="yellow_red"?"bg-rose-400":e.cardType==="yellow"?"bg-amber-300":"border border-white/50")}/>;
  if(e.type==="goal")return <CircleDot size={20} className="text-emerald-200"/>;
  if(e.type==="substitution")return <ArrowDownUp size={19} className="text-sky-200"/>;
  if(e.type==="var")return <Shield size={19} className="text-blue-200"/>;
  return <Flag size={18} className="text-white/65"/>;
}
function Timeline({events,ctx,compact=false}:{events:any[];ctx:Context;compact?:boolean}) {
  const [filter,setFilter]=useState<"all"|"goals"|"cards"|"subs">("all");
  if(!events.length)return <Empty icon={Clock3} title={ctx.t("خط زمانی هنوز خالی است","No match events recorded")} description={ctx.t("گل‌ها، کارت‌ها و تعویض‌ها پس از دریافت نمایش داده می‌شوند.","Goals, cards and substitutions appear here once received.")}/>;
  const sorted=[...events].sort((a,b)=>(b.time??-1)-(a.time??-1)||(b.addedTime??0)-(a.addedTime??0));
  const shown=compact?sorted.slice(0,3):sorted.filter(e=>filter==="all"||e.type===(filter==="goals"?"goal":filter==="cards"?"card":"substitution"));
  return <div className="space-y-3">{!compact&&<><Heading icon={Clock3} title={ctx.t("داستان مسابقه","The match story")} detail={ctx.t("جدیدترین رویدادها در ابتدا","Latest events first")}/><div className="flex flex-wrap gap-2">{([{id:"all",label:ctx.t("همه","All")},{id:"goals",label:ctx.t("گل‌ها","Goals")},{id:"cards",label:ctx.t("کارت‌ها","Cards")},{id:"subs",label:ctx.t("تعویض‌ها","Subs")}] as const).map(f=><button type="button" key={f.id} aria-pressed={filter===f.id} onClick={()=>setFilter(f.id)} className={"rounded-full border px-3 py-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200 "+(filter===f.id?"border-emerald-300/30 bg-emerald-300/10 text-emerald-200":"border-white/10 bg-white/[.03] text-white/65 hover:text-white")}>{f.label}</button>)}</div></>}{shown.length===0?<Empty icon={Flag} title={ctx.t("رویدادی در این دسته نیست","No events in this category")} description={ctx.t("دسته دیگری را انتخاب کنید.","Choose a different event filter.")}/>:<ol className={surface+" divide-y divide-white/[.06] overflow-hidden"}>{shown.map((e,i)=>{const team=e.isHome===true?ctx.home:e.isHome===false?ctx.away:null;return <li key={e.id||i} className="grid grid-cols-[3rem_2.5rem_minmax(0,1fr)] items-start gap-2 px-3 py-4 sm:gap-3 sm:px-5"><div dir="ltr" className="pt-3 text-center text-sm font-black tabular-nums text-white/70">{eventMinute(e)??"–"}</div><span className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[.045]"><EventGlyph event={e}/></span><div className="min-w-0"><div className="flex flex-wrap items-center justify-between gap-1"><p className="text-xs font-black text-emerald-200">{eventLabel(e,ctx.t)}</p>{team&&<span className="max-w-full truncate text-[11px] text-white/55">{name(team,ctx.language)}</span>}</div><p className="mt-1 break-words text-sm font-bold text-white">{e.type==="substitution"?(e.playerInName||e.playerName||"–"):e.playerName||e.detail||eventLabel(e,ctx.t)}</p>{e.type==="substitution"&&e.playerOutName&&<p className="mt-1 text-xs text-white/55">{ctx.t("خروج","Off")}: {e.playerOutName}</p>}{e.assistName&&<p className="mt-1 text-xs text-white/55">{ctx.t("پاس گل","Assist")}: {e.assistName}</p>}{e.score?.home!=null&&e.score?.away!=null&&<span dir="ltr" className="mt-2 inline-block rounded-lg bg-white/[.07] px-2 py-1 text-xs font-black tabular-nums">{num(e.score.home,ctx.language)} : {num(e.score.away,ctx.language)}</span>}</div></li>})}</ol>}</div>;
}
function ResultMark({result,t}:{result:string;t:T}) {
  const label=result==="W"?t("برد","Win"):result==="D"?t("مساوی","Draw"):t("باخت","Loss");
  return <span title={label} aria-label={label} className={"grid h-9 w-9 shrink-0 place-items-center rounded-xl border text-xs font-black "+(result==="W"?"border-emerald-300/25 bg-emerald-300/10 text-emerald-200":result==="D"?"border-white/15 bg-white/[.07] text-white/75":"border-rose-300/25 bg-rose-300/10 text-rose-200")}>{t(result==="W"?"ب":result==="D"?"م":"خ",result)}</span>;
}
function Form({provider,ctx}:{provider:any;ctx:Context}) {
  const available=["home","away"].some(s=>provider?.form?.[s]?.fixtures?.length||provider?.form?.[s]?.results?.length);
  if(!available)return <Empty icon={Activity} title={ctx.t("فرم معتبر تیم‌ها در دسترس نیست","Verified team form unavailable")} description={ctx.t("آرشیو ناقص LowBlock جایگزین سابقه واقعی تیم‌ها نمی‌شود.","LowBlock's partial archive is not used as a substitute for verified team history.")}/>;
  return <div className="space-y-4"><Heading icon={Activity} title={ctx.t("مسیر اخیر تیم‌ها","Recent team form")} detail={ctx.t("نتایج دریافت‌شده از ارائه‌دهنده","Provider-received results")}/><div className="grid gap-3 lg:grid-cols-2">{(["home","away"] as const).map(side=>{const form=provider?.form?.[side],fixtures:any[]=form?.fixtures??[],results:string[]=fixtures.length?fixtures.map(f=>f.result):form?.results??[];return <section key={side} className={surface+" p-4 sm:p-5"}><div className="flex items-center gap-3"><Crest team={ctx[side]} language={ctx.language} small/><h4 className="min-w-0 flex-1 truncate text-sm font-black">{name(ctx[side],ctx.language)}</h4></div>{results.length?<><div className="mt-5 flex flex-wrap gap-2">{results.map((result,i)=><ResultMark key={i} result={result} t={ctx.t}/>)}</div>{fixtures.length>0&&<div className="mt-4 divide-y divide-white/[.06]">{fixtures.map((f,i)=><div key={f.fixtureId??i} className="flex items-center gap-2 py-3"><div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{f.opponent}</p><p className="mt-1 text-[11px] text-white/55">{date(f.date,ctx.language)} · {f.venue==="home"?ctx.t("میزبان","Home"):ctx.t("مهمان","Away")}</p></div><b dir="ltr" className="text-sm tabular-nums">{num(f.goalsFor,ctx.language)} : {num(f.goalsAgainst,ctx.language)}</b><ResultMark result={f.result} t={ctx.t}/></div>)}</div>}</>:<p className="py-7 text-sm text-white/55">{ctx.t("اطلاعات این تیم موجود نیست","No provider form for this team")}</p>}</section>})}</div><Source>{ctx.t("منبع: SportsAPI Pro. تعداد نتایج ممکن است متفاوت باشد.","Source: SportsAPI Pro. The number of available results may vary.")}</Source></div>;
}
function H2H({provider,meetings,ctx}:{provider:any;meetings:any[];ctx:Context}) {
  const duel=provider?.duel;
  if(!duel&&!meetings.length)return <Empty icon={Swords} title={ctx.t("سابقه تقابل در دسترس نیست","Head-to-head unavailable")} description={ctx.t("بدون داده معتبر، بردها و نتایج تاریخی تخمین زده نمی‌شوند.","Historical wins and meetings are not estimated when verified data is missing.")}/>;
  const total=duel?duel.homeWins+duel.draws+duel.awayWins:0;
  return <div className="space-y-4"><Heading icon={Swords} title={ctx.t("تاریخچه تقابل","Rivalry record")} detail={ctx.t("رکورد ارائه‌دهنده و آرشیو محلی جداگانه نمایش داده می‌شوند.","Provider totals and local archive are shown separately.")}/>{duel&&<section className={surface+" p-5 sm:p-7"}><div className="grid grid-cols-3 items-center gap-2 text-center" dir="ltr">{[{value:duel.homeWins,label:name(ctx.home,ctx.language),color:homeColor},{value:duel.draws,label:ctx.t("مساوی","Draws"),color:"#b5c4bc"},{value:duel.awayWins,label:name(ctx.away,ctx.language),color:awayColor}].map((x,i)=><div key={i} className="min-w-0"><strong className="text-3xl font-black tabular-nums sm:text-4xl" style={{color:x.color}}>{num(x.value,ctx.language)}</strong><p className="mt-2 break-words text-xs font-bold text-white/70">{x.label}</p></div>)}</div>{total>0&&<div dir="ltr" className="mt-5 flex h-3 gap-1 overflow-hidden rounded-full bg-white/5" aria-hidden>{[duel.homeWins,duel.draws,duel.awayWins].map((v,i)=><span key={i} className="rounded-full" style={{width:v/total*100+"%",backgroundColor:[homeColor,"#71847a",awayColor][i]}}/>)}</div>}<div className="mt-4"><Source>{ctx.t("رکورد کلی SportsAPI Pro","Aggregate record from SportsAPI Pro")}</Source></div></section>}{meetings.length>0&&<section className={surface+" p-4 sm:p-5"}><h4 className="text-sm font-black">{ctx.t("دیدارهای آرشیو LowBlock","LowBlock archive meetings")}</h4><p className="mb-4 mt-1 text-xs text-amber-200/85">{ctx.t("آرشیو ناقص است و لزوماً با رکورد کلی هم‌خوان نیست.","Partial archive; not necessarily the same dataset as provider totals.")}</p><div className="divide-y divide-white/[.07]">{meetings.slice(0,10).map((m,i)=><div key={m.fixtureId??i} className="py-3"><p className="mb-2 text-center text-[11px] text-white/55">{date(m.date,ctx.language)}</p><div dir="ltr" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center text-xs font-bold"><span className="flex min-w-0 flex-col items-center gap-1"><Crest team={m.homeTeam??{}} language={ctx.language} small/><span className="break-words">{name(m.homeTeam??{},ctx.language)}</span></span><b className="rounded-xl bg-white/[.07] px-3 py-2 text-base tabular-nums">{num(m.homeGoals,ctx.language)} : {num(m.awayGoals,ctx.language)}</b><span className="flex min-w-0 flex-col items-center gap-1"><Crest team={m.awayTeam??{}} language={ctx.language} small/><span className="break-words">{name(m.awayTeam??{},ctx.language)}</span></span></div></div>)}</div></section>}{duel&&!meetings.length&&<Source>{ctx.t("فهرست تک‌تک دیدارها هنوز در دسترس نیست.","Individual historical meetings are not available.")}</Source>}</div>;
}
function Standings({rows,updatedAt,ctx}:{rows:any[];updatedAt?:string;ctx:Context}) {
  if(!rows.length)return <Empty icon={Trophy} title={ctx.t("جدول رسمی در دسترس نیست","Official standings unavailable")} description={ctx.t("جدول تنها پس از دریافت داده رسمی مسابقات نمایش داده می‌شود.","A league table appears only when verified provider standings are available.")}/>;
  const sorted=[...rows].sort((a,b)=>a.rank-b.rank);
  const cols=[["played","P",ctx.t("بازی","Played")],["wins","W",ctx.t("برد","Wins")],["draws","D",ctx.t("مساوی","Draws")],["losses","L",ctx.t("باخت","Losses")],["goalDifference","GD",ctx.t("تفاضل","Goal difference")],["points","PTS",ctx.t("امتیاز","Points")]];
  return <div className="space-y-4"><Heading icon={Trophy} title={ctx.t("جدول مسابقات","League table")} detail={updatedAt?ctx.t("به‌روزرسانی: ","Updated: ")+date(updatedAt,ctx.language,true):ctx.t("جدول رسمی ذخیره‌شده","Cached official standings")}/><div className={surface+" overflow-hidden"}><div className="overflow-x-auto" tabIndex={0} role="region" aria-label={ctx.t("جدول قابل پیمایش","Scrollable league table")}><table className="w-full min-w-[560px] border-collapse text-start text-xs"><thead className="bg-white/[.05] text-white/60"><tr><th scope="col" className="px-3 py-3 text-center">#</th><th scope="col" className="px-2 py-3 text-start">{ctx.t("تیم","Club")}</th>{cols.map(([key,label,full])=><th key={key} scope="col" title={full} aria-label={full} className={"px-2 py-3 text-center "+(key==="points"?"text-emerald-200":"")}>{label}</th>)}</tr></thead><tbody>{sorted.map((row,i)=>{const active=[ctx.home.id,ctx.away.id].some(id=>id!=null&&String(id)===String(row.team?.id));return <tr key={row.team?.id??i} className={"border-t border-white/[.06] "+(active?"bg-emerald-300/[.09]":"hover:bg-white/[.035]")}><td className="px-3 py-3 text-center tabular-nums text-white/65">{num(row.rank,ctx.language)}</td><th scope="row" className="px-2 py-3 text-start"><span className="flex items-center gap-2"><Crest team={row.team??{}} language={ctx.language} small/><span className={"font-bold "+(active?"text-emerald-200":"text-white")}>{name(row.team??{},ctx.language)}</span>{active&&<span className="h-1.5 w-1.5 rounded-full bg-emerald-300" aria-label={ctx.t("تیم مسابقه","Match team")}/>}</span></th>{cols.map(([key])=><td key={key} className={"px-2 py-3 text-center tabular-nums "+(key==="points"?"font-black text-emerald-200":"text-white/75")}>{num(row[key],ctx.language)}</td>)}</tr>})}</tbody></table></div></div><Source>{ctx.t("منبع: جدول رسمی ارائه‌دهنده. تیم‌های مسابقه برجسته شده‌اند.","Official provider standings. Teams in this match are highlighted.")}</Source></div>;
}
function Overview({info,ctx,onSelect}:{info:MatchIntel|null;ctx:Context;onSelect:(s:Section)=>void}) {
  const groups=info?.live?.stats??[],events=info?.live?.incidents??[];
  const highlights=groups.flatMap(g=>g.items??[]).slice(0,3);
  const links=[{id:"timeline" as const,icon:Clock3,title:ctx.t("رویدادها","Timeline"),available:events.length>0},{id:"stats" as const,icon:BarChart3,title:ctx.t("آمار مسابقه","Statistics"),available:highlights.length>0},{id:"lineups" as const,icon:Shirt,title:ctx.t("ترکیب تیم‌ها","Lineups"),available:Boolean(info?.live?.lineups?.home?.players?.length||info?.live?.lineups?.away?.players?.length)}];
  return <div className="space-y-4"><Heading icon={Activity} title={ctx.t("نمای کلی مسابقه","Match at a glance")} detail={ctx.t("هر آنچه از مسابقه دریافت شده است","Your match information, in one place")}/><div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{links.map(({id,icon:Icon,title,available})=><button type="button" key={id} onClick={()=>onSelect(id)} className={surface+" group flex items-center gap-3 p-4 text-start transition hover:border-emerald-200/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200"}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-300/[.08] text-emerald-200"><Icon size={19}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-black">{title}</span><span className={"mt-1 block text-[11px] "+(available?"text-emerald-200":"text-white/50")}>{available?ctx.t("داده موجود است","Data available"):ctx.t("در انتظار داده","Awaiting data")}</span></span><span className="h-2 w-2 shrink-0 rounded-full" style={{backgroundColor:available?homeColor:"#57655e"}}/></button>)}</div><div className="grid gap-4 lg:grid-cols-2"><section className={surface+" p-4 sm:p-5"}><h4 className="mb-4 text-sm font-black">{ctx.t("آمار کلیدی","Key statistics")}</h4>{highlights.length?<><Legend ctx={ctx}/><div className="mt-4 space-y-4">{highlights.map((item,i)=><StatRow key={i} item={item} ctx={ctx}/>)}</div></>:<p className="py-6 text-sm leading-6 text-white/55">{ctx.t("هنوز آمار معتبری دریافت نشده است.","No verified match statistics have arrived yet.")}</p>}</section><section className="min-w-0"><h4 className="mb-3 text-sm font-black">{ctx.t("آخرین رویدادها","Latest events")}</h4><Timeline events={events} ctx={ctx} compact/></section></div></div>;
}
export function MatchCentreView({match,info,selected,onSelect,loading,error,lastChecked,language,t}:{match:any;info:MatchIntel|null;selected:Section;onSelect:(s:Section)=>void;loading:boolean;error:boolean;lastChecked:number|null;language:Lang;t:T}) {
  const reduced=useReducedMotion(), id=useId();
  const ctx:Context={language,t,home:match?.homeTeam??{},away:match?.awayTeam??{}};
  const live=info?.live, provider=info?.historical?.providerHistory;
  const status=String(live?.score?.status||match?.status||"SCHEDULED").toUpperCase(), phase=matchPhase(status);
  const age=live?.updatedAt?Date.now()-new Date(live.updatedAt).getTime():null;
  const stale=phase==="live"&&(age===null||!Number.isFinite(age)||age>120000);
  const scoreHome=live?.score?.home??match?.homeGoals,scoreAway=live?.score?.away??match?.awayGoals;
  const penHome=live?.score?.penalties?.home??match?.homePenaltyGoals,penAway=live?.score?.penalties?.away??match?.awayPenaltyGoals;
  const elapsed=live?.score?.elapsed??match?.elapsed;
  const statusLabel=phase==="finished"?t("پایان مسابقه","Full time"):phase==="other"?status==="POSTPONED"?t("به تعویق افتاده","Postponed"):t("مسابقه متوقف شده","Match unavailable"):phase==="live"?status==="PAUSED"||status==="HT"?t("وقفه","Break"):status==="SUSPENDED"?t("متوقف","Suspended"):t("در جریان","In play"):t("پیش از بازی","Pre-match");
  const meetings=info?.historical?.local?.h2h??info?.historical?.h2h??[];
  const standings=info?.historical?.standingsVerified===true?info.historical.standings??[]:[];
  const competition = getLeague(match?.leagueCode);
  const competitionName = language === "fa" ? competition?.faName : competition?.enName;
  const liveClock = phase === "live" && elapsed != null && !["PAUSED", "HT", "SUSPENDED"].includes(status);
  const sourceNotice = error ? t("ارتباط موقتاً قطع است؛ آخرین اطلاعات نمایش داده می‌شود.", "Connection interrupted. Showing last known information.")
    : stale ? t("داده زنده موجود نیست یا قدیمی است.", "Live snapshot is missing or stale.")
    : loading ? t("در حال دریافت اطلاعات مسابقه", "Loading match information")
    : null;
  const control = "grid size-9 shrink-0 place-items-center rounded-full bg-white/[.075] text-white transition-colors hover:bg-white/[.14] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300 sm:size-10";
  const menu = useRef<HTMLDetailsElement>(null);
  const closeMenu = () => {
    if (!menu.current) return;
    menu.current.open = false;
    menu.current.querySelector("summary")?.focus({preventScroll:true});
  };

  return <section dir={language === "fa" ? "rtl" : "ltr"} lang={language} aria-label="Match Intelligence" data-testid="match-centre" className="min-w-0 overflow-hidden rounded-[1.4rem] border border-white/[.12] bg-[#0b1115] text-white shadow-[0_20px_70px_rgba(0,0,0,.28)]">
    <header data-testid="match-score-header" className="bg-[radial-gradient(ellipse_at_50%_0%,#19252c_0%,#0d1419_62%)] px-3 pt-3 sm:px-5 sm:pt-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1">
        <Link href="/matches" prefetch={false} aria-label={t("بازگشت به مسابقه‌ها","Back to matches")} className={control}>
          <ChevronLeft size={21} className="rtl:rotate-180" />
        </Link>
        <div dir="ltr" className="flex items-center justify-center gap-1.5 text-xl font-black tracking-tight sm:text-2xl">
          <Image src="/lowblock.png" alt="" width={32} height={32} className="size-7 object-contain sm:size-8" />
          <span>LowBlock</span>
        </div>
        <div className="flex items-center justify-end gap-1.5 sm:gap-2">
          <Link href="/profile" prefetch={false} aria-label={t("حساب کاربری و یادآوری‌ها","Profile and reminders")} className={control}>
            <Bell size={17} />
          </Link>
          <details ref={menu} className="relative z-10"
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
            onKeyDown={event => {
              if (event.key === "Escape" && menu.current?.open) {
                event.preventDefault();
                closeMenu();
              }
            }}>
            <summary aria-label={t("بخش‌های بیشتر","More match sections")} aria-controls={id+"-more"}
              className={control + " cursor-pointer list-none scroll-mt-24 [&::-webkit-details-marker]:hidden " + (moreTabs.some(tab => tab.id === selected) ? "ring-1 ring-emerald-300/70" : "")}>
              <Ellipsis size={19} />
            </summary>
            <div id={id+"-more"} className="absolute end-0 top-full mt-2 grid min-w-40 gap-1 rounded-xl border border-white/15 bg-[#172126] p-1.5 shadow-xl">
              {moreTabs.map(({id: tab, fa, en, icon: Icon}) => (
                <button key={tab} type="button" data-section={tab} aria-pressed={selected === tab} aria-controls={id+"-panel"}
                  onClick={() => { onSelect(tab); closeMenu(); }}
                  className={"flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-start text-xs font-semibold hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300 " + (selected === tab ? "text-emerald-200" : "text-white/85")}>
                  <Icon size={16} aria-hidden="true" />{t(fa,en)}
                </button>
              ))}
            </div>
          </details>
        </div>
      </div>
      <span className="sr-only">MATCH INTELLIGENCE</span>

      {match && <div dir="ltr" className="mx-auto mt-3 grid w-full max-w-[38rem] grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)_minmax(0,1fr)] items-end gap-1 text-center sm:mt-4 sm:gap-3">
        {(["home","score","away"] as const).map(slot => slot === "score" ? (
          <div key={slot} className="min-w-0 self-center">
            {competitionName && <bdi className="block text-xs leading-tight text-[#b8c2ca] sm:text-sm">{competitionName}</bdi>}
            <div className="mt-1 flex min-h-9 items-center justify-center gap-1.5 border-x border-white/20 text-[clamp(1.5rem,6.6vw,2.7rem)] font-black leading-none tabular-nums sm:gap-2.5">
              {phase === "scheduled" && scoreHome == null && scoreAway == null
                ? <span className="text-lg text-white/65 sm:text-2xl">VS</span>
                : <><span>{num(scoreHome,language)}</span><span className="text-white/70">–</span><span>{num(scoreAway,language)}</span></>}
            </div>
            <bdi className={"mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-tight sm:gap-1.5 sm:px-2 sm:text-xs " +
              (phase === "live" && !stale && !error ? "border-[#52ef84]/35 bg-[#176138]/35 text-[#74f29a]" : "border-white/10 bg-white/5 text-white/70")}>
              {phase === "live" && <span aria-hidden="true" className={"size-1.5 shrink-0 rounded-full " + (!stale && !error ? "bg-[#65f498] motion-safe:animate-pulse" : "bg-white/35")} />}
              <span>{liveClock ? t("زنده","Live") : phase === "scheduled" ? date(match.kickoffAt,language,true) || statusLabel : statusLabel}</span>
              {liveClock && <span dir="ltr">{num(elapsed,language)}′</span>}
            </bdi>
            {penHome != null && penAway != null && <p className="mt-1 text-[10px] text-white/70">{t("پنالتی","Pens")} <bdi dir="ltr">{num(penHome,language)} – {num(penAway,language)}</bdi></p>}
          </div>
        ) : (
          <div key={slot} className="flex min-w-0 flex-col items-center gap-1.5 sm:gap-2">
            <TeamCrest name={name(ctx[slot],language)} logo={ctx[slot].logoUrl || ctx[slot].logo}
              className="!size-11 !rounded-full border border-white/40 bg-[#19252e] p-0.5 shadow-[0_3px_10px_#0008] sm:!size-16" />
            <bdi className="min-w-0 max-w-full break-words text-xs font-bold leading-tight sm:text-base">{name(ctx[slot],language)}</bdi>
          </div>
        ))}
      </div>}

      <div role="status" className={sourceNotice ? "mt-2 flex items-center justify-center gap-1.5 text-center text-[10px] leading-4 text-white/65" : "sr-only"}>
        {sourceNotice && <Radio size={12} aria-hidden="true" className="shrink-0" />}
        {sourceNotice ?? (lastChecked ? t("داده ذخیره‌شده LowBlock","LowBlock cached match data") : t("اطلاعات مسابقه","Match information"))}
      </div>
    </header>
    <nav aria-label={t("بخش‌های مسابقه","Match sections")} className="border-b border-white/[.16] bg-[#0d1419] px-1 pt-2 sm:px-4">
      <div className="mx-auto grid max-w-[42rem] grid-cols-5">
        {tabs.map(({id: tab, fa, en}) => (
          <button key={tab} type="button" data-section={tab} aria-pressed={selected === tab} aria-controls={id+"-panel"} onClick={() => onSelect(tab)}
            className={"relative min-h-10 min-w-0 scroll-mt-24 break-words px-0.5 py-2 text-[clamp(.65rem,2.8vw,.94rem)] leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-300 " +
              (selected === tab ? "font-bold text-white" : "font-medium text-[#b2bbc6] hover:text-white")}>
            {t(fa,en)}
            {selected === tab && <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0 h-[3px] rounded-t-full bg-[#63f58a] sm:inset-x-2.5" />}
          </button>
        ))}
      </div>
    </nav>
    <div id={id+"-panel"} data-testid="match-centre-panel" className={"min-h-[18rem] "+(selected==="lineups"?"px-0 py-2 sm:p-4 lg:p-5":"p-3 sm:p-5 lg:p-6")} aria-busy={loading&&!info}>
      {loading&&!info?<div role="status" className="space-y-4 motion-safe:animate-pulse"><span className="sr-only">{t("در حال بارگذاری","Loading match information")}</span><div className="h-9 w-40 rounded-xl bg-white/[.07]"/><div className="grid grid-cols-3 gap-2">{[0,1,2].map(i=><div key={i} className="h-20 rounded-xl bg-white/[.05]"/>)}</div><div className="h-36 rounded-2xl bg-white/[.04]"/></div>:!match?<Empty icon={Shield} title={t("مسابقه در دسترس نیست","Match unavailable")} description={t("اطلاعات مسابقه دریافت نشد.","This match could not be loaded.")}/>:<motion.div key={selected} initial={reduced?false:{opacity:0,y:5}} animate={{opacity:1,y:0}} transition={{duration:reduced?0:.2}}>{selected==="overview"?<Overview info={info} ctx={ctx} onSelect={onSelect}/>:selected==="timeline"?<Timeline events={live?.incidents??[]} ctx={ctx}/>:selected==="stats"?<Stats groups={live?.stats??[]} ctx={ctx}/>:selected==="lineups"?<PitchLineup lineups={live?.lineups} match={match} language={language} t={t} incidents={live?.incidents??[]} showSquad/>:selected==="form"?<Form provider={provider} ctx={ctx}/>:selected==="h2h"?<H2H provider={provider} meetings={meetings} ctx={ctx}/>:<Standings rows={standings} updatedAt={info?.historical?.standingsUpdatedAt} ctx={ctx}/>}</motion.div>}
    </div>
  </section>;
}
