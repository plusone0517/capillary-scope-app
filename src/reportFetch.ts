// Only bound the wait for a media URL. Never time out a record write or a consent check.
export async function reportUrl(read:()=>Promise<string>,limitMs=8000):Promise<string>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    const deadline=new Promise<string>(resolve=>{timer=setTimeout(()=>resolve(""),limitMs);});
    return await Promise.race([read(),deadline]);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

type VisitDate={id:string;observedAt:string};
// A simultaneous or undated observation cannot establish a before/after relationship.
export function previousVisit<T extends VisitDate>(visits:T[],current:VisitDate):T|null{
  const when=Date.parse(current.observedAt);
  let best:T|null=null;
  for(const item of visits){
    const time=Date.parse(item.observedAt);
    if(item.id===current.id || !(time<when))continue;
    if(!best || time>Date.parse(best.observedAt) ||
      (time===Date.parse(best.observedAt) && item.id>best.id))best=item;
  }
  return best;
}
