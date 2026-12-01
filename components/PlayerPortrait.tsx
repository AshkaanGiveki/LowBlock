"use client";
import {useState} from "react";
export function PlayerPortrait({id,name,number,className=""}:{id:unknown;name?:string;number?:string|number;className?:string}){
 const valid=/^[1-9]\d{0,12}$/.test(String(id??""));
 return <Portrait key={String(id)} id={valid?String(id):null} name={name} number={number} className={className}/>;
}
function Portrait({id,name,number,className}:{id:string|null;name?:string;number?:string|number;className:string}){
 const [failed,setFailed]=useState(false);
 return <span className={"relative isolate inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#163c2b] text-white "+className}>
  <span aria-hidden="true" className="text-xs font-black">{number??name?.trim().slice(0,1)??"?"}</span>
  {id&&!failed&&<img src={"/api/player-image/"+id} alt={name??""} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full rounded-full object-cover object-top bg-[#163c2b]" onError={()=>setFailed(true)}/>}
 </span>;
}
