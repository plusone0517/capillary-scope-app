import papers from "./data/literature.json";
import atlas from "./data/appearanceGuide.json";
import type {ItemId} from "./observationSix";

// IDs are stable across editions. Only the editorial material is local to this
// catalog. No patient information is used in a URL or sent to a publisher.
export {papers,atlas};
export const edition="2026.12.24";
const sources:Record<ItemId,number[]>={
  speed:[25,22,23,21,35,47,50], stability:[9,49,50],
  count:[1,37,39,13], shape:[3,30,36], width:[2,30,6,38], spacing:[2,30,37,39],
};
const guides:Partial<Record<string,number[]>>={
  normal:[1],tortuous:[2,3],crossing:[5],corkscrew:[6],sugar_excess:[7],
  giant:[9],dilated_loop:[9],elongated:[10],branching_neo:[12],tissue_proliferation:[12],
  capillary_loss:[14],cardiac_decline:[15],
};
export function readingList(ids:ItemId[],codes:string[]) {
  const matches=new Set(ids.includes("shape")?codes.flatMap(k=>Object.hasOwn(guides,k)?guides[k]??[]:[]):[]);
  const extra=ids.includes("shape") && codes.includes("elongated")?[43]:[];
  return {photos:atlas.filter(p=>matches.has(p.number)),
    studies:byId([...new Set([...ids.flatMap(i=>sources[i]),...extra])])};
}
export function byId(ids:number[]){
  return ids.flatMap(id=>papers.filter(p=>p.id===id));
}
export function searchPapers(query:string,tag:string){
  const words=query.normalize("NFKC").toLowerCase().trim().split(/\s+/);
  return papers.filter(p=>(!tag || tag===p.tag || (tag==="ストレス・自律神経" &&
    (p.tag==="ストレス"||p.tag==="自律神経"))) &&
    words.every(word=>[p.title,p.summary,p.year,p.tag,p.kind,p.url].join(" ").normalize("NFKC").toLowerCase().includes(word)));
}
