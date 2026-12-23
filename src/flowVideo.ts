export type FlowRequest = {id:string;path:string;offset:number;generation?:string};
export type FlowPart = {offset:number;total:number;generation:string;mime:string;data:string};
type Reader = {fetchStoredBlob(path:string):Promise<Blob>; fetchFlowPart(req:FlowRequest):Promise<FlowPart>};

export class FlowLoadError extends Error {}
const codeOf=(e:unknown)=>String((e as {code?:string})?.code??"");
const permanent=(e:unknown)=>/\/(unauthenticated|unauthorized|permission-denied|object-not-found|not-found|failed-precondition|quota-exceeded)$/.test(codeOf(e));

export function loadMessage(error:unknown) {
  if (error instanceof FlowLoadError) return error.message;
  const code=codeOf(error);
  if (code.endsWith("/unauthenticated")) return "ログインし直してから、動画を開いてください。";
  if (/\/(unauthorized|permission-denied)$/.test(code)) return "動画を開く権限がありません。ログイン中の店舗と担当者をご確認ください。";
  if (/\/(object-not-found|not-found|failed-precondition)$/.test(code)) return "保存した動画を確認できません。レポートに戻って、最新の動画を開いてください。";
  if (code.endsWith("/quota-exceeded")) return "保存先の利用上限に達しました。管理者にご連絡ください。";
  return "動画の通信が途中で止まりました。接続を確認して、もう一度読み込んでください。";
}

export function bounded<T>(work:Promise<T>, signal:AbortSignal, ms:number, message:string):Promise<T>{
  return new Promise((resolve,reject)=>{
    const done=()=>{clearTimeout(timer); signal.removeEventListener("abort",cancel)};
    const cancel=()=>{done();reject(new DOMException("中止","AbortError"))};
    const timer=setTimeout(()=>{done();reject(new FlowLoadError(message))},ms);
    signal.addEventListener("abort",cancel,{once:true});
    work.then(value=>{done();resolve(value)},e=>{done();reject(e)});
    if(signal.aborted)cancel();
  });
}

const blockSize=2*1024*1024;
const invalid=()=>new FlowLoadError("動画の一部が不足しているか、途中で変更されました。レポートから開き直してください。");
export async function readFlowBlob(reader:Reader,id:string,path:string,signal:AbortSignal,progress:(label:string)=>void){
  signal.throwIfAborted();
  progress("保存した動画を読み込んでいます…");
  try {
    const blob=await bounded(reader.fetchStoredBlob(path),signal,6000,"動画の取得に時間がかかっています。");
    if(blob.size>0)return blob;
  } catch(e) {
    if(signal.aborted || permanent(e))throw e;
  }
  // 権限エラーは再試行しない。通信停止時はログイン中の同じ検査の動画だけを分割取得する。
  signal.throwIfAborted();
  progress("取得方法を切り替えています…");
  const chunks:Blob[]=[];
  let offset=0,total=0,mime="",generation="";
  const until=Date.now()+120000;
  do {
    signal.throwIfAborted();
    const remaining=until-Date.now();
    if(remaining<=0)throw new FlowLoadError("読み込みに時間がかかっています。通信を確認し、再度お試しください。");
    const req={id,path,offset,...(offset?{generation}:{})};
    const part=await bounded(reader.fetchFlowPart(req),signal,Math.min(25000,remaining),
      "動画の受信が止まりました。通信を確認して、もう一度読み込んでください。");
    signal.throwIfAborted();
    if(part.offset!==offset || !Number.isSafeInteger(part.total) || part.total<=offset ||
       !/^\d+$/.test(part.generation) || !["video/webm","video/mp4","video/quicktime"].includes(part.mime) ||
       (offset && (part.total!==total || generation!==part.generation || mime!==part.mime)))throw invalid();
    ({total,generation,mime}=part);
    const raw=atob(part.data);
    if(raw.length!==Math.min(blockSize,total-offset))throw invalid();
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    chunks.push(new Blob([bytes]));
    offset+=bytes.byteLength;
    progress("動画を受信しています… "+Math.floor(offset/total*100)+"％");
  }while(offset<total);
  return new Blob(chunks,{type:mime});
}

const unsupported="この端末で動画を再生できません。別のブラウザで開くか、MP4（H.264）形式の動画でお試しください。";
export function mediaEvent(video:HTMLVideoElement, event:"loadedmetadata"|"seeked",
    start:()=>void, ms:number, signal?:AbortSignal):Promise<void>{
  return new Promise((resolve,reject)=>{
    const clean=()=>{
      clearTimeout(timer);
      video.removeEventListener(event,ready);
      video.removeEventListener("error",fail);
      signal?.removeEventListener("abort",cancel);
    };
    const ready=()=>{clean();resolve()};
    const fail=()=>{clean();reject(new FlowLoadError(unsupported))};
    const cancel=()=>{clean();reject(new DOMException("中止","AbortError"))};
    const timer=setTimeout(()=>{clean();reject(new FlowLoadError(event==="loadedmetadata" ?
      "動画の形式を確認できません。もう一度読み込むか、MP4（H.264）形式の動画でお試しください。" :
      "動画のコマを開けませんでした。もう一度読み込んでください。"))},ms);
    video.addEventListener(event,ready);
    video.addEventListener("error",fail);
    signal?.addEventListener("abort",cancel,{once:true});
    if(signal?.aborted)return cancel();
    try{start()}catch{fail()}
  });
}

export function seekTo(video:HTMLVideoElement,time:number,signal?:AbortSignal) {
  if(!video.seeking && video.readyState>=2 && Math.abs(video.currentTime-time)<1e-6)return Promise.resolve();
  return mediaEvent(video,"seeked",()=>{video.currentTime=time},4000,signal);
}
export async function prepareFrame(video:HTMLVideoElement,url:string,signal:AbortSignal){
  video.muted=true;
  video.playsInline=true;
  video.preload="auto";
  await mediaEvent(video,"loadedmetadata",()=>{video.src=url;video.load()},10000,signal);
  if(video.duration===Infinity)await seekTo(video,1e7,signal);
  if(!Number.isFinite(video.duration)||video.duration<=0||!video.videoWidth||!video.videoHeight)throw new FlowLoadError(unsupported);
  await seekTo(video,Math.min(video.duration*.25, Math.max(0,video.duration-.05)),signal);
}
