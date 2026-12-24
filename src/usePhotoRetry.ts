import {useEffect,useState} from "react";
import {api,type ObservationRecord} from "./api";
import {readImagePixels} from "./scaleDetect";
import {readTips,type TipReading} from "./tipReading";

type Photo=ObservationRecord["images"][number];
type Result={url:string;reading:TipReading};
const messages={
  login:"ログインの有効期限が切れました。ログインし直してください。",
  denied:"閲覧権限がありません。管理者に所属と権限の確認を依頼してください。",
  missing:"保存先に写真が見つかりません。検査履歴から開き直してください。",
  format:"画像の形式やサイズを処理できません。元の写真を確認してください。",
  decode:"画像を開けませんでした。元の写真が表示できるか確認してください。",
  analysis:"写真の計測処理に失敗しました。写真を開いて手動で確認してください。",
  timeout:"読み込みが時間切れになりました。通信が安定した場所で再試行してください。",
  network:"写真を取得できませんでした。通信を確認して再試行してください。"
};
type Reason=keyof typeof messages;
type Batch={key:string;values:Map<string,Result>;errors:Map<string,Reason>;retrying:Set<string>};

function reason(e:unknown):Reason {
  switch((e as {code?:string})?.code){
    case "storage/unauthenticated":case "functions/unauthenticated":return "login";
    case "storage/unauthorized":case "functions/permission-denied":return "denied";
    case "storage/object-not-found":case "functions/not-found":return "missing";
    case "functions/failed-precondition":case "functions/data-loss":return "format";
    case "storage/retry-limit-exceeded":case "functions/deadline-exceeded":return "timeout";
    default:return "network";
  }
}

async function readPhoto(photo:Photo,source:{dataBase64:string;mimeType:string},active:()=>boolean):Promise<Result|Reason>{
  if(!source.dataBase64 || !/^image\/(jpeg|png|webp)$/.test(source.mimeType))return "format";
  const image=new Image();
  const url="data:"+source.mimeType+";base64,"+source.dataBase64;
  image.src=url;
  try {await image.decode();} catch {return "decode";}
  if(!active())return "timeout";
  try {
    const pixels=readImagePixels(image);
    return pixels?{url,reading:readTips(pixels,photo.frame)}:"analysis";
  } catch {return "analysis";}
}

export function usePhotoRetry(obs:ObservationRecord|null,enabled:boolean){
  const [retry,setRetry]=useState<{key:string;values:Map<string,Result>}|null>(null);
  const [batch,setBatch]=useState<Batch|null>(null);
  const photos=enabled && obs ? obs.images : [];
  const key=JSON.stringify([obs?.id,photos.map(p=>[p.id,p.frame])]);
  useEffect(()=>{
    if(!photos.length || !obs){setBatch(null);if(retry)setRetry(null);return;}
    if(retry && retry.key!==key){setRetry(null);return;}
    const values=new Map(retry?.values);
    const errors=new Map<string,Reason>();
    const retrying=new Set<string>();
    const pending=photos.filter(p=>!values.has(p.id));
    let cancelled=false;
    const stops=new Set<()=>void>();
    function publish(){
      if(!cancelled)setBatch({key,values:new Map(values),errors:new Map(errors),retrying:new Set(retrying)});
    }
    async function attempt(photo:Photo,server:boolean):Promise<Result|Reason>{
      let active=true;
      let stop:()=>void;
      const timeout=new Promise<Reason>(resolve=>{
        const timer=window.setTimeout(()=>stop(),server?13000:6000);
        stop=()=>{active=false;window.clearTimeout(timer);resolve("timeout");};
        stops.add(stop);
      });
      const load=async()=>{
        const source=server?await api.readStoredPhoto(obs!.id,photo.id):await api.fetchStoredImageInput(photo.id);
        return active?readPhoto(photo,source,()=>active):"timeout" as const;
      };
      try {return await Promise.race([timeout,load().catch(reason)]);}
      finally {stop!();stops.delete(stop!);}
    }
    async function worker(){
      while(!cancelled && pending.length){
        const photo=pending.shift()!;
        let result=await attempt(photo,false);
        if(cancelled)return;
        if(result==="network" || result==="timeout"){
          retrying.add(photo.id);publish();
          result=await attempt(photo,true);
          retrying.delete(photo.id);
        }
        if(cancelled)return;
        if(typeof result==="string")errors.set(photo.id,result);
        else values.set(photo.id,result);
        publish();
      }
    }
    const start=window.setTimeout(()=>{publish();void worker();void worker();},0);
    return ()=>{cancelled=true;window.clearTimeout(start);stops.forEach(stop=>stop());};
    // Storage URL renewals do not invalidate the same saved photo and frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,retry]);
  const current=batch?.key===key?batch:null;
  const values=current?.values??new Map<string,Result>();
  const failed=photos.flatMap((p,i)=>{
    const error=current?.errors.get(p.id);
    return error?[{number:i+1,message:messages[error]}]:[];
  });
  const retrying=photos.flatMap((p,i)=>current?.retrying.has(p.id)?[i+1]:[]);
  return {values,failed,retrying,busy:values.size+failed.length<photos.length,
    again:()=>setRetry({key,values:new Map(values)})};
}
