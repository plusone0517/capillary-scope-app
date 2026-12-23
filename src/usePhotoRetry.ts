import { useEffect, useState } from "react";
import { api, type ObservationRecord } from "./api";
import { readImagePixels } from "./scaleDetect";
import { readTips, type TipReading } from "./tipReading";

type Photo = ObservationRecord["images"][number];
type Result = {url:string; reading:TipReading} | null;
type Batch = {key:string; values:Map<string,Result>};

// Retrieve the original with the signed-in user's existing access. No model calls or writes.
async function readPhoto(photo:Photo, active:()=>boolean):Promise<Result>{
  const source=await api.fetchStoredImageInput(photo.id);
  if(!active() || !source.dataBase64 || !/^image\/(jpeg|png|webp)$/.test(source.mimeType))return null;
  const image=new Image();
  const url="data:"+source.mimeType+";base64,"+source.dataBase64;
  image.src=url;
  await image.decode();
  if(!active())return null;
  const pixels=readImagePixels(image);
  if(!pixels)return null;
  return {url,reading:readTips(pixels,photo.frame)};
}

export function usePhotoRetry(obs:ObservationRecord|null, enabled:boolean){
  const [attempt,retry]=useState(0);
  const [batch,setBatch]=useState<Batch|null>(null);
  const photos=enabled && obs?.status==="draft" ? obs.images : [];
  // The saved id is the storage path. Signed URL renewals should not trigger a new read.
  const key=JSON.stringify([obs?.id,attempt,photos.map(p=>[p.id,p.frame])]);
  useEffect(()=>{
    if(!photos.length){setBatch(null);return;}
    let cancelled=false;
    let cancelRead=()=>{};
    const values=new Map<string,Result>();
    const read=async()=>{
      for(const photo of photos){
        if(cancelled)return;
        let expired=false;
        const limit=new Promise<null>(resolve=>{
          const timer=window.setTimeout(()=>{expired=true;resolve(null);},15000);
          cancelRead=()=>{window.clearTimeout(timer);expired=true;resolve(null);};
        });
        const result=await Promise.race([limit,readPhoto(photo,()=>!cancelled&&!expired).catch(()=>null)]);
        cancelRead();
        if(cancelled)return;
        values.set(photo.id,result);
        setBatch({key,values:new Map(values)});
      }
    };
    // Delay until mounted to avoid duplicate reads on a strict-mode remount.
    const start=window.setTimeout(()=>void read(),0);
    return ()=>{cancelled=true;window.clearTimeout(start);cancelRead();};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key]);
  const values=batch?.key===key ? batch.values : new Map<string,Result>();
  return {
    values, busy:values.size<photos.length,
    failed:photos.flatMap((p,i)=>values.get(p.id)===null ? [i+1] : []),
    again:()=>retry(n=>n+1)
  };
}
