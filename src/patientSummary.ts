import type { ObservationRecord as Visit } from "./api";
import { capillaryClinicalFlagLabels, capillaryPatternByCode } from "./patterns";
import { comparison, measurements } from "./fieldReview";
import { shapeGuideByCode, type ReportGuide } from "./reportGuide";
import { readCheck, variation } from "./flowSegments";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { densityGrade } from "./capillaryGrades";

// 写真に写った特徴を先に述べる。形の分類名から生活習慣や臓器の状態を推測しない。
function appearance(code:string) {
  switch(code) {
    case "tortuous": return "ゆるやかに曲がっている血管が見えます。";
    case "crossing": return "血管が交差して見える部分があります。";
    case "normal": return "まっすぐ伸びて折り返す血管がそろっています。";
    default: return shapeGuideByCode[code].seen.replace(/ループ/g,"血管");
  }
}
const movement = ["座る時間が長い日に","仕事やテレビの合間に立ち上がり、無理のない範囲で部屋を少し歩いてみましょう。"];
const sleep = ["朝の過ごし方","起きる時間を決め、朝はカーテンを開けて光を取り入れましょう。休日も同じ時間を意識してみてください。"];
const plan = ["続ける工夫","まず一つだけ選び、できた日をカレンダーに記録しましょう。次回、続けやすかった工夫を担当者にお伝えください。"];
function everyday(codes:string[],consult:boolean,hasAdvice:boolean) {
  if (consult) return [
    ["相談の準備","今回の写真と、以前の記録があれば一緒にお持ちください。"],
    ["伝えたいこと","気になることがあれば、いつから、どんな時に気づいたかをメモしておくと説明しやすくなります。"],
  ];
  if(hasAdvice)return [plan];
  const ideas:string[][]=[];
  if(codes.includes("sugar_excess"))ideas.push(["飲み物を選ぶとき","甘い飲み物をよく飲む方は、まず1回を水や無糖のお茶に替えてみましょう。"]);
  if(codes.some(c=>["vessel_hardening","lipid_excess","cardiac_decline"].includes(c)))
    ideas.push(["食卓でできること","調味料をかける前に一口味わってみましょう。使うときは小皿に取ると、量を確かめやすくなります。"]);
  if(codes.some(c=>["hormone_imbalance","disarray","elongated"].includes(c)))ideas.push(sleep);
  if(codes.length===1 && codes[0]==="normal")ideas.push(["今の習慣を続ける","食事・睡眠・運動の中から、無理なく続けられていることを一つ選び、来週も同じ時間に続けてみましょう。"]);
  return [...ideas,movement,sleep].slice(0,2);
}

export function patientSummary(obs:Visit,prev:Visit|null,guide:ReportGuide) {
  const consult=guide.level==="consult";
  const codes=[...new Set(obs.patterns.filter(c=>Object.hasOwn(shapeGuideByCode,c)))];
  const focus=codes.filter(c=>c!=="normal").sort((a,b)=>
    Number(shapeGuideByCode[b].level==="consult")-Number(shapeGuideByCode[a].level==="consult"));
  const sorted=recordedShapes(obs);
  const first=sorted.find(x=>x.code!=="normal" && x.match)?.code??focus[0]??codes[0];
  const flags=(["giant","hemorrhage","loss","ramified"] as const)
    .filter((_,i)=>[obs.flagGiant,obs.flagHemorrhage,obs.flagLoss,obs.flagRamified][i])
    .map(key=>capillaryClinicalFlagLabels[key]);
  const reasons=[...new Set([...focus.filter(c=>shapeGuideByCode[c].level==="consult")
    .map(c=>c==="tissue_proliferation" ? shapeNotes[c][0] : capillaryPatternByCode[c].name),...flags.map(f=>f.replace(/あり$/,""))])];
  const n=obs.densityPerMm;
  const count=n!=null && Number.isFinite(n);
  const fields=measurements(obs);
  const pending=obs.images.some(i=>i.tipReading && i.tipReading.kind!=="unclear" && !obs.densityFields?.some(f=>f.imageKey===i.id));
  const speed=obs.flowSpeedMmPerSec;
  const flow=speed!=null && speed>0 && obs.calibrationUmPerPx!=null && obs.calibrationUmPerPx>0 ?
    "動画で追った部分の血流速度は、推定で毎秒"+speed.toFixed(2)+"mmです。" : "";
  const numeric=count ? (fields.size>1?fields.size+"か所の平均で、":"")+"写真で数えた毛細血管は、幅1mmあたり"+n+"本です。" : "";
  const headline=consult ? guide.headline : first ? appearance(first) : numeric || flow ||
    (pending ? "血管の先端が写っています。本数は未確定です。" : "次回の比較に向けた観察記録です。");
  const facts:string[]=[];
  if(consult)facts.push((reasons.length ? "今回の記録に「"+reasons.join("」「")+"」があります。" : "")+"このレポートをお持ちのうえ、医療機関でご相談ください。");
  if(numeric && headline!==numeric)facts.push(numeric);
  if(flow && headline!==flow)facts.push(flow);
  if(!count && pending && !headline.includes("未確定"))facts.push("血管の先端の位置を確認中のため、本数は未確定です。");

  const assessment:string[]=[];
  if(focus.length>1 && !consult)assessment.push(appearance(focus.find(c=>c!==first)!));
  if(focus.length>2 && !consult)assessment.push("今回は計"+codes.length+"種類の形を記録しました。下の「見られた形」で写真と図を比べられます。");
  const previous=prev && prev.patientId===obs.patientId && prev.id!==obs.id ? prev : null;
  const criteria=previous && comparison(previous,obs);
  if(count && previous && previous.densityPerMm!=null && criteria?.densityDelta) {
    const diff=Math.round((n-previous.densityPerMm)*10)/10;
    assessment.push("同じ場所で比べると、1mmあたりの本数は"+(diff===0 ? "前回と同じです。" :
      "前回の"+previous.densityPerMm+"本から"+Math.abs(diff)+"本"+(diff>0?"増えました。":"減りました。")));
  } else if(count) {
    if(fields.size>1){
      const values=Array.from(fields.values(),m=>m.densityPerMm);
      const min=Math.min(...values),max=Math.max(...values);
      assessment.push(min===max ? "今回数えた場所では、幅1mmあたりの本数が同じでした。" :
        "場所によって、幅1mmあたり"+min+"本から"+max+"本まで差がありました。");
    }
    if(previous && previous.densityPerMm!=null)assessment.push("前回と同じ場所・条件で撮影したことを確認できないため、今回は本数の増減を比べていません。");
    else if(!consult)assessment.push((densityGrade(n).score??6)<=2 ?
      "このアプリでは本数が少なめの区分です。写る範囲で数が変わるため、次回は同じ場所とその隣でも確かめましょう。" :
      "次回は同じ指の同じ場所を撮り、見える本数が今回とどう違うかを比べます。");
  } else if(!consult)assessment.push(pending ?
    "写真の目盛りと血管の先端を一つずつ確かめると、幅1mmあたりの本数を記録できます。" :
    first ? "今回は血管の形を記録しました。次回は同じ場所で本数も数えると、変化を追いやすくなります。" :
    "次回は血管が折り返す部分と目盛りを一緒に写して、形と本数を確かめましょう。");
  const check=readCheck(obs.flowCheck);
  const cv=obs.flowSpeedMethod==="auto" && check?.issue==="ok" && (obs.flowSpeedPxPerSec??0)>0 ? variation(check.parts) : null;
  if(cv!=null)assessment.push("動画を前・中・後に分けると、3区間の速度のばらつきは"+cv+"％でした。");
  if(!consult && focus.length && focus.every(c=>c==="tortuous"||c==="crossing"))
    assessment.unshift("曲がりや交差は健康な方にも見られます。流れの速さは動画で確認します。");
  if(!assessment.length)assessment.push("写真の中で気になる部分を、受診時に医師と一緒にご確認ください。");
  return {consult,headline,facts,assessment,hints:everyday(codes,consult,!!obs.adviceMemo?.trim())};
}
