import { hasMeasuredSpeed } from "./observationSix";
import type { ObservationRecord as Visit } from "./api";
import { capillaryClinicalFlagLabels, capillaryPatternByCode } from "./patterns";
import { measurements } from "./fieldReview";
import { ELONGATED_CHECK, ELONGATED_STUDY, shapeGuideByCode, type ReportGuide } from "./reportGuide";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { countOutlook } from "./densityReading";

// 写真に写った特徴を先に述べる。形の分類名から生活習慣や臓器の状態を推測しない。
function appearance(code:string) {
  switch(code) {
    case "tortuous": return "ゆるやかに曲がっている血管が見えます。";
    case "crossing": return "血管が交差して見える部分があります。";
    case "elongated": return "長く見える血管がありました。";
    case "normal": return "まっすぐ伸びて折り返す血管がそろっています。";
    default: return shapeGuideByCode[code].seen.replace(/ループ/g,"血管");
  }
}
export function patientSummary(obs:Visit,prev:Visit|null,guide:ReportGuide) {
  const consult=guide.level==="consult" || !!obs.referralGiven;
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
  const count=countOutlook(obs,prev);
  const fields=measurements(obs);
  const speed=obs.flowSpeedMmPerSec;
  const flow=speed!=null && hasMeasuredSpeed(obs) ?
    "動画で追った部分の血流速度は、推定で毎秒"+speed.toFixed(2)+"mmです。" : "";
  const numeric=count ? "毛細血管は1mmあたり"+count.value+"本で、アプリの判定は"+count.letter+"です。" : "";
  const pair=focus.length===2 && focus.includes("elongated") && focus.includes("tortuous");
  const limited=!first && !count && !flow;
  const headline=consult ? "医療機関への受診をおすすめします" :
    pair ? "長く見える血管と、ゆるやかに曲がった血管がありました。" :
    first ? appearance(first) : numeric || flow ||
    (obs.images.length ? "今回は指先の写真を記録しました。" : "次回の観察で、血管の形と本数を確認しましょう。");
  const facts:string[]=[];
  const assessment:string[]=[];
  if(consult){
    facts.push((reasons.length ? "今回の記録に「"+reasons.join("」「")+"」があります。" : "")+"このレポートをお持ちのうえ、医療機関でご相談ください。");
    const reason=focus.find(c=>shapeGuideByCode[c].level==="consult");
    if(reason)assessment.push(appearance(reason));
  }else if(pair){
    const [a,b]=focus.map(code=>sorted.find(r=>r.code===code)?.match);
    if(a && b && a.hitFrames===b.hitFrames && a.totalFrames===b.totalFrames && a.totalFrames>1)
      facts.push("どちらの形も、確認した"+a.totalFrames+"枚のうち"+a.hitFrames+"枚に写っていました。");
  }else if(focus.length>1){
    facts.push(appearance(focus.find(c=>c!==first)!));
    if(focus.length>2)facts.push("今回記録した"+codes.length+"種類の形は、下の図と写真で確認できます。");
  }
  if(!consult && !limited){
    if(focus.includes("elongated")) {
      assessment.push("No.28は、毛細血管が縦に長く見える形です。"+ELONGATED_STUDY);
      assessment.push("血糖の状態は血液検査で確かめます。");
    }
    if(focus.includes("tortuous"))assessment.push("ゆるやかな曲がりは健康な人にも見られます。");
    else if(focus.includes("crossing"))assessment.push("血管が交差して見えることは、健康な人にもあります。");
    if(first && !assessment.length)
      assessment.push(first==="normal" ? "爪の根元では、細い血管が折り返して並ぶ様子がよく見られます。" : shapeNotes[first][1]);
  }
  if(numeric && headline!==numeric)facts.push(numeric);
  if(flow && headline!==flow)facts.push(flow);
  if(!consult && limited)assessment.push("爪の根元では、毛細血管が折り返して並ぶ様子を観察します。");
  if(count && fields.size>1) {
    const numbers=Array.from(fields.values(),m=>m.densityPerMm);
    const min=Math.min(...numbers),max=Math.max(...numbers);
    if(min!==max)assessment.push("場所によって、幅1mmあたり"+min+"本から"+max+"本まで差がありました。");
  }
  if(count && !assessment.length && !consult)assessment.push("同じ本数でも、血液の流れや血管の形には違いがあります。");
  if(!assessment.length)assessment.push(consult ? "医師にこの写真を見せて、今後の対応を相談しましょう。" :
    "血流の速さは、血液が1秒間に進む距離で表します。");
  const action=consult ? "指先の色の変化や痛みがあれば、いつから、どんな時に起きるかを医師に伝えてください。" :
    limited ? "次回はスタッフと一緒に、血管の折り返しを確認しましょう。" :
    focus.includes("elongated") ? ELONGATED_CHECK + "次回は同じ指の同じ場所で、血管の形を比べましょう。" :
    !count && first ? "次回は同じ指の同じ場所を撮り、今回と同じ形が写るか見比べましょう。" :
    !first && !count && flow ? "次回は同じ指の同じ場所で、血流の速さを比べましょう。" :
    count && count.direction==="down" ? "指先のしびれを繰り返すときは医師に相談しましょう。" :
    count ? "次回は同じ指の同じ場所で、本数と血流を一緒に見比べましょう。" :
    !first ? "スタッフと写真を見ながら、どんな形の血管が写っているか確認しましょう。" :
    "次回は同じ指の同じ場所を撮り、血管の形や本数を今回の写真と見比べましょう。";
  return {consult,headline,facts,assessment,action,limited,count};
}
