import type { ObservationRecord as Visit } from "./api";
import { capillaryClinicalFlagLabels, capillaryPatternByCode } from "./patterns";
import { comparison, measurements } from "./fieldReview";
import { ELONGATED_CHECK, ELONGATED_STUDY, shapeGuideByCode, type ReportGuide } from "./reportGuide";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { densityGrade } from "./capillaryGrades";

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
  const n=obs.densityPerMm;
  const count=n!=null && Number.isFinite(n) && n>=0;
  const fields=measurements(obs);
  const pending=obs.images.some(i=>i.tipReading && i.tipReading.kind!=="unclear" && !obs.densityFields?.some(f=>f.imageKey===i.id));
  const speed=obs.flowSpeedMmPerSec;
  const flow=speed!=null && speed>0 && obs.calibrationUmPerPx!=null && obs.calibrationUmPerPx>0 ?
    "動画で追った部分の血流速度は、推定で毎秒"+speed.toFixed(2)+"mmです。" : "";
  const numeric=count ? (fields.size>1?fields.size+"か所の平均で、":"")+"写真で数えた毛細血管は、幅1mmあたり"+n+"本です。" : "";
  const pair=focus.length===2 && focus.includes("elongated") && focus.includes("tortuous");
  const limited=!first && !count && !flow;
  const headline=consult ? "医療機関への受診をおすすめします" :
    pair ? "長く見える血管と、ゆるやかに曲がった血管がありました。" :
    first ? appearance(first) : numeric || flow ||
    (obs.images.length ? "今回は血管の形と本数を確認できませんでした。" : "今回の記録だけでは、血管の状態は分かりません。");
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
      assessment.push("この形だけで血糖値の高低は判断できません。");
    }
    if(focus.includes("tortuous"))assessment.push("ゆるやかな曲がりは健康な人にも見られます。");
    else if(focus.includes("crossing"))assessment.push("血管が交差して見えることは、健康な人にもあります。");
    if(first && !assessment.length)
      assessment.push(first==="normal" ? "爪の根元では、細い血管が折り返して並ぶ様子がよく見られます。" : shapeNotes[first][1]);
  }
  if(numeric && headline!==numeric)facts.push(numeric);
  if(flow && headline!==flow)facts.push(flow);
  if(!consult && limited)facts.push(pending
    ? "写真には血管の先に見える部分があります。どれを1本と数えるかは未確認です。血流の速さも記録されていません。"
    : "血流の速さも記録されていません。");
  if(!consult && !count && !flow){
    if(limited)assessment.push("血管が少ないかどうか、血液の流れが遅いかどうかは、今回の記録からは分かりません。");
    else if(!focus.includes("elongated"))assessment.push("この形だけで血流が悪いとはいえません。今回は本数と血流の速さの記録がありません。");
  }else if(!consult && !count)assessment.push("本数は今回の記録からは分かりません。");
  else if(!consult && !flow)assessment.push("写真で分かるのは写った範囲の本数です。血液の流れる速さは、動画で測ります。");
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
      "このアプリでは本数が少なめの区分です。本数は写った範囲で変わるため、これだけで血流の良し悪しは決まりません。" :
      "今回の本数が、今後の変化を見るための基準になります。");
  }
  if(!assessment.length)assessment.push("写真だけでは原因は分かりません。医師に写真を見せて、今後の対応を相談してください。");
  const action=consult ? "指先の色の変化や痛みがあれば、いつから、どんな時に起きるかを医師に伝えてください。" :
    limited ? "まず、撮影したスタッフと写真を見直してください。形や本数が分かりにくければ、同じ指をもう一度撮影してもらいましょう。" :
    focus.includes("elongated") ? ELONGATED_CHECK + "次回は同じ指の同じ場所で、血管の形を比べましょう。" :
    !count && first ? "次回は同じ指の同じ場所を撮り、今回と同じ形が写るか見比べましょう。"+
      (!flow ? "血流の速さを知りたいときは、スタッフに動画での測定を依頼してください。" : "写真で本数も数えてもらうと、次回から比較できます。") :
    !first ? "スタッフと写真を見ながら、どんな形の血管が写っているか確認しましょう。" :
    "次回は同じ指の同じ場所を撮り、血管の形や本数を今回の写真と見比べましょう。";
  return {consult,headline,facts,assessment,action,limited};
}
