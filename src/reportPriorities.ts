import type { ObservationRecord as Visit } from "./api";
import { COMMON_HEALTHY_SHAPES } from "./capillaryGrades";
import { ELONGATED_STUDY, shapeGuideByCode, type ReportGuide } from "./reportGuide";
import { patientSummary } from "./patientSummary";
import { interpretItem } from "./sixInterpretations";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { patternNumberByCode } from "./patterns";
import type { Item } from "./observationSix";

export const shapeName=(code:string)=>"No."+patternNumberByCode[code]+"　"+shapeNotes[code][0];

function watch(code:string){
  return shapeGuideByCode[code]?.level==="watch" && !(COMMON_HEALTHY_SHAPES as readonly string[]).includes(code);
}
function priority(code:string){
  return shapeGuideByCode[code]?.level==="consult"?3:watch(code)?2:code==="normal"?0:1;
}

// 並び替えるのは説明だけ。撮影枚数も、形の多さも点数にはしない。
export function reportPriorities(obs:Visit,prev:Visit|null,guide:ReportGuide,rows:Item[]){
  const summary=patientSummary(obs,prev,guide);
  const count=summary.count;
  const shapes=recordedShapes(obs).sort((a,b)=>priority(b.code)-priority(a.code));
  const code=shapes[0]?.code;
  const tracked=shapes.filter(s=>watch(s.code));
  const shape=rows.find(r=>r.id==="shape")?.result;
  const consult=summary.consult || !!count?.consult || shape?.grade==="F" ||
    !!(obs.flagLoss||obs.flagGiant||obs.flagHemorrhage||obs.flagRamified);
  const hasValue=rows.some(r=>r.result);
  const speed=rows.find(r=>r.id==="speed")?.result;
  const variable=rows.find(r=>r.id==="stability")?.result;
  const trackedNames=tracked.slice(0,2).map(s=>"No."+patternNumberByCode[s.code]).join("と");
  const shapeWhy=!shape?"":shape.grade==="A"?"まっすぐなＵ字が写っています。":
    shape.grade==="B"?"ゆるい曲がりや交差は、健康な方にもよく見られます。":
    shape.grade==="F"?"医師に確認してほしい特徴があります。":
    "次回も比べたい形が"+tracked.length+"種類（"+trackedNames+(tracked.length>2?"ほか":"")+"）あるため、"+shape.grade+"判定です。";
  const shapeNext=shape ? interpretItem("shape",shape,obs,count,null,false).next : "";
  const mainlyCount=count && (!shape || count.direction==="down" || (count.letter>="C" && count.letter>=String(shape.grade)));
  const countLine=count && (count.direction==="up"?"前回より多くの血管が写りました":
    count.direction==="down"?"前回より写った血管が少なくなりました":count.direction==="same"?"前回と同じ本数が写りました":
    count.letter==="A"?"本数は最も高いＡ判定です":"毛細血管は1mmに"+count.value+"本です");
  const shapeLine=code && (code==="elongated"?"長く伸びた血管が写っています":
    code==="tortuous"?"ゆるやかな曲がりが見えます":code==="normal"?"まっすぐなＵ字が見えます":
    "「"+shapeNotes[code][0]+"」が見えます");
  const headline=consult?"医療機関で相談しましょう":!hasValue?obs.images.length?"今回の写真を残しました":obs.video?"今回の動画を記録しました":"観察日の記録です":
    mainlyCount&&countLine?countLine:shapeLine||countLine||(speed?"血液の流れは"+speed.text+"でした":variable?"動画の中の速さの変化を見ました":"血管の並びを見ました");
  const flags=[obs.flagGiant?"giant":"",obs.flagHemorrhage?"hemorrhage":"",obs.flagLoss?"capillary_loss":"",obs.flagRamified?"branching_neo":""];
  const signs=[...new Set([...shapes.filter(s=>s.consult).map(s=>s.code),...flags.filter(Boolean)].map(c=>shapeNotes[c][0]))];
  const reason=consult?(signs.length?"「"+signs.join("」「")+"」について、今回の写真を医師に見せましょう。":"今回の記録を持って、医師に相談しましょう。"):
    !hasValue?"本数や形の判定は含んでいません。":
    mainlyCount && count ? count.direction==="single"?count.reason+count.neighbor:
      count.direction==="same"?"同じ場所で、前回も今回も1mmに"+count.value+"本でした。":
      "同じ場所の1mmあたりの本数が、"+prev?.densityPerMm?.toLocaleString("ja-JP",{maximumFractionDigits:1})+"本から"+count.value+"本に変わりました。":
    code==="elongated"?"根元まで見えると、同じ血管でも長く写ることがあります。":
    code?shapeNotes[code][1].split("。")[0]+"。":speed?"この速さは、血液が１秒間に進む距離です。":"同じ場所での変化を見ていきます。";
  const next=consult?"指の色が変わったり、痛んだりしたら、いつからかを医師に伝えましょう。":
    !hasValue?"今回の記録を見ながら、気になる点をスタッフに相談できます。":
    mainlyCount && count && count.value===0?"別の場所でも血液の流れを確認できます。":
    mainlyCount && count && count.letter>="C"?"ご家庭で血圧を測るときは、日付も残すと変化を振り返りやすくなります。":
    code==="elongated" && !mainlyCount?"お手元の健診の結果では、血糖値やHbA1cが参考になります。":
    mainlyCount && count && count.letter<"C"?"寒い日は、外出前に手袋を着けると指先が冷えにくくなります。":
    shapeNext || (speed||variable?"寒い日は、外出前の手袋が指先の冷え対策になります。":"次回も同じ指で見ると、血管の並びの変化を比べられます。");
  const why=consult||!hasValue?"":mainlyCount && count && count.letter>="C" && count.value>0 ?
    "血圧が高い状態が続く方では、指の毛細血管が少ない傾向があります。":
    !mainlyCount && code==="elongated"?ELONGATED_STUDY+"血糖の状態は血液検査で確かめます。":"";
  const focus=consult?"まず、医師に今回の記録を見せましょう。":count?count.outlook:
    code?"次回は「"+shapeName(code)+"」が同じ場所に写るかを見ます。":
    speed?"次回は手が温かい状態で、今回の"+speed.text+"と比べます。":
    variable?"次回は動画の中で速さがどれくらい変わるかを比べます。":
    "次回は同じ指で、見える本数や形を一緒に確かめます。";
  return {headline,reason,why,next,focus,count,shapes,shapeWhy,consult,hasValue};
}
