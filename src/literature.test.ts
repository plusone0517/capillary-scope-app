import {expect,it} from "vitest";
import {atlas,papers,readingList,searchPapers,byId} from "./literature";
it("参照番号、出典、15の写真と4項目がそろっている",()=>{
  expect(papers).toHaveLength(50);
  expect(new Set(papers.map(p=>p.id)).size).toBe(50);
  expect(new Set(papers.map(p=>p.url)).size).toBe(50);
  expect(atlas).toHaveLength(15);
  for(const p of papers)expect(new URL(p.url).protocol).toBe("https:");
  for(const e of atlas){
    expect([e.name,e.features,e.background,e.trend,e.tip,e.photo.title].every(v=>v.trim())).toBe(true);
    expect(byId(e.refs)).toHaveLength(e.refs.length);
    expect(e.refs.length).toBeGreaterThan(0);
    expect(new URL(e.photo.url).host).toBe("capillaroscopy.com");
    expect(e.photo.file).toMatch(/^[a-z][0-9]{2}\.webp$/);
    for(const link of e.advice)expect(new URL(link.url).protocol).toBe("https:");
  }
});
it("未測定項目は関連付けず、異なる結果の実験を併記する",()=>{
  expect(readingList([],["tortuous"])).toEqual({studies:[],photos:[]});
  expect(readingList(["count"],[]).studies.some(p=>p.tag==="ストレス")).toBe(false);
  const result=readingList(["speed","stability","shape"],["tortuous","normal","__proto__"]);
  expect(result.studies.map(p=>p.id)).toEqual(expect.arrayContaining([21,22,23,25]));
  expect(result.studies.map(p=>p.id)).not.toContain(24);
  expect(result.photos.map(e=>e.number)).toEqual([1,2,3]);
});
it("テーマと文字を組み合わせて検索でき、外部検索は使わない",()=>{
  expect(searchPapers("暗算　２０２３","ストレス・自律神経").map(p=>p.id)).toEqual([23]);
  expect(searchPapers("暗算","形")).toHaveLength(0);
  expect(searchPapers("","")).toHaveLength(papers.length);
});
