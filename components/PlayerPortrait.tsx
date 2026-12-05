"use client";
import {useEffect,useState} from "react";
const RETRY_DELAYS=[60_000,300_000,900_000];
export function PlayerPortrait({id,name,number,className=""}:{id:unknown;name?:string;number?:string|number;className?:string}){
 const valid=/^[1-9]\d{0,12}$/.test(String(id??""));
 return <Portrait key={String(id)} id={valid?String(id):null} name={name} number={number} className={className}/>;
}
function Portrait({id,name,number,className}:{id:string|null;name?:string;number?:string|number;className:string}){
 const [attempt,setAttempt]=useState(0),[failed,setFailed]=useState(false),[loaded,setLoaded]=useState(false);
 useEffect(()=>{
  if(!failed||!id||attempt>=RETRY_DELAYS.length)return;
  // Retry only our local file-serving endpoint, never an external provider.
  // A scheduled media import may have filled the miss since the first render.
  const timer=setTimeout(()=>{setAttempt(a=>a+1);setFailed(false);setLoaded(false)},RETRY_DELAYS[attempt]);
  return ()=>clearTimeout(timer);
 },[id,failed,attempt]);
 return <span className={"relative isolate inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#163c2b] text-white "+className}>
  <span aria-hidden="true" className="text-xs font-black">{number??name?.trim().slice(0,1)??"?"}</span>
  {id&&!failed&&<img key={attempt} src={"/api/player-image/"+id+(attempt?"?retry="+attempt:"")} alt={name??""} loading="lazy" decoding="async" className={"absolute inset-0 h-full w-full rounded-full object-cover object-top bg-[#163c2b] "+(loaded?"opacity-100":"opacity-0")} onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setFailed(true)}}/>}
 </span>;
}
