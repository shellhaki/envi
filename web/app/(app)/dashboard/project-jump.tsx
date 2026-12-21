"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, Layers } from "lucide-react";
import { api } from "@/lib/api";
import { list, Retry, Skeleton, useResource } from "./resource";

type Environment = { ID: string; Name: string; Production: boolean };

export default function ProjectJump({ id, name, count }: { id:string; name:string; count:number }) {
  const [open,setOpen]=useState(false);
  const fetchEnvironments=useCallback(async () =>
    list(await api<Environment[]>("/projects/"+id+"/environments")), [id]);
  const {data,error,retry}=useResource(open ? fetchEnvironments : null);
  return <>
    <button className="jump-toggle" aria-label={"Environments for "+name}
      aria-expanded={open} onClick={()=>setOpen(!open)}>
      <Layers size={15}/>{count} {count===1?"env":"envs"}<ChevronDown size={14}/>
    </button>
    {open && <div className="jump-list">
      {error ? <Retry error={error} retry={retry}/> : !data ? <Skeleton/> :
        data.length ? data.map(env=><Link key={env.ID} href={"/dashboard/secrets?"+new URLSearchParams({project:id,environment:env.ID})}>
          <span>{env.Name}</span>{env.Production && <strong>Production</strong>}<ArrowUpRight size={15}/>
        </Link>) : <p>No environments available</p>}
    </div>}
  </>;
}
