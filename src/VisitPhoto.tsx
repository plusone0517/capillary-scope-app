import {useEffect,useRef,useState} from "react";

export type PhotoSource={primaryImageUrl:string|null; loadPhoto?:()=>Promise<string|null>};

// A history row must stay usable while its thumbnail is off screen or unavailable.
export function VisitPhoto({source,size,alt=""}:{source:PhotoSource;size:string;alt?:string}){
  const {primaryImageUrl:url,loadPhoto}=source;
  const host=useRef<HTMLSpanElement>(null);
  const [result,setResult]=useState<{load:PhotoSource["loadPhoto"];url:string|null}>();
  useEffect(()=>{
    if(url||!loadPhoto||!host.current)return;
    let active=true;
    const start=()=>{if(active)void loadPhoto().then(value=>{
      if(active)setResult({load:loadPhoto,url:value});
    })};
    if(typeof IntersectionObserver==="undefined"){start();return ()=>{active=false}}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();start()}
    },{rootMargin:"120px"});
    observer.observe(host.current);
    return ()=>{active=false;observer.disconnect()};
  },[url,loadPhoto]);
  const src=url||(loadPhoto&&result?.load===loadPhoto?result.url:null);
  return <span ref={host} className={size+" flex shrink-0 items-center justify-center overflow-hidden rounded bg-[var(--paper)] text-sm text-[var(--dim)]"}>
    {src?<img src={src} loading="lazy" decoding="async" alt={alt} className="h-full w-full object-cover"/>:
      loadPhoto&&result?.load!==loadPhoto?"読込中…":"画像なし"}
  </span>;
}
