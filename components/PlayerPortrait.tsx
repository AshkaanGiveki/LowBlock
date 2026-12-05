"use client";
import {useState} from "react";
import clsx from "clsx";
import styles from "./PitchLineup.module.css";

type PortraitProps = {id:unknown;name?:string;number?:string|number;className?:string;variant?:"avatar"|"pitch"};

export function PlayerPortrait({id,name,number,className="",variant="avatar"}:PortraitProps){
 const valid=/^[1-9]\d{0,12}$/.test(String(id??""));
 return <Portrait key={String(id)} id={valid?String(id):null} name={name} number={number} className={className} variant={variant}/>;
}
function Portrait({id,name,number,className,variant}:Omit<PortraitProps,"id"> & {id:string|null}){
 const [failed,setFailed]=useState(false);
 const pitch=variant==="pitch";
 const initial=Array.from(name?.trim()||"?")[0];
 const imageSrc=id&&!failed?`/api/player-image/${id}`:"/images/player-placeholder.svg";
 return <span className={clsx("relative isolate inline-grid shrink-0 place-items-center overflow-hidden text-white",pitch?styles.portrait:"rounded-full bg-[#163c2b]",className)}>
  <span aria-hidden="true" className={pitch?styles.initial:"text-xs font-black"}>{pitch?initial:number??initial}</span>
  <img src={imageSrc} alt={pitch?"":name??""} loading="lazy" decoding="async" className={clsx("absolute inset-0 h-full w-full object-cover object-top",pitch?styles.photo:"rounded-full bg-[#163c2b]")} onError={()=>{if(id&&!failed)setFailed(true)}} />
 </span>;
}
