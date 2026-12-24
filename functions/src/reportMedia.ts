// Only deduplicate inside this request. Never retain a signed URL between viewers.
export async function resolveMedia(paths:string[],read:(key:string)=>Promise<string>,limit=6){
  const keys=[...new Set(paths)];
  const urls=new Map<string,string>();
  let cursor=0;
  async function worker(){
    while(cursor<keys.length){
      const key=keys[cursor++]!;
      urls.set(key,await read(key));
    }
  }
  await Promise.all(Array.from({length:Math.min(keys.length,limit)},worker));
  return urls;
}
