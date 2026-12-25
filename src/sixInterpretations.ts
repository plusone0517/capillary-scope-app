import type { ObservationRecord as Visit } from "./api";
import { hasMeasuredSpeed, shapeAnswers, shapeReasons, type Item, type ItemId } from "./observationSix";
import { countOutlook, countFunction } from "./densityReading";
import { readCheck } from "./flowSegments";
import { ELONGATED_CHECK, ELONGATED_STUDY, shapeGuideByCode } from "./reportGuide";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { COMMON_HEALTHY_SHAPES } from "./capillaryGrades";

type Value=NonNullable<Item["result"]>;
type Reading={answer?:string; meaning:string; why:string; next:string};

// 動画内の変化と、来店ごとの変化を区別する。倍率の記録がなくても相対的な変化は読める。
// 丸めた数値が同じ場合、表示精度より小さな変化に方向をつけない。
function withinVideo(obs:Visit,cv:number) {
  const parts=obs.flowCheck==null ? obs.segmentsPx : readCheck(obs.flowCheck)?.parts;
  if(!parts || parts.length!==3 || parts.some(v=>v==null || !Number.isFinite(v) || v<=0))return "";
  const scale=obs.calibrationUmPerPx;
  const [a,b,c]=parts.map(v=>scale && scale>0 && obs.flowSpeedMmPerSec && obs.flowSpeedMmPerSec>0 ?
    (v!*scale/1000<.01?0:Number((v!*scale/1000).toFixed(2))) : v!) as [number,number,number];
  if(cv===0||a===b&&b===c)return "前半から後半までほぼ同じ速さでした。";
  if(a<b && b<c)return "前半、中盤、後半の順に速くなりました。";
  if(a>b && b>c)return "前半、中盤、後半の順に遅くなりました。";
  if(b>a && b>c)return "中盤が一番速く、その後はゆっくりになりました。";
  if(b<a && b<c)return "中盤にいったん遅くなり、後半に速くなりました。";
  return a<c ? "後半は前半より速く流れました。" : "後半は前半よりゆっくり流れました。";
}

// 病名を含む解説や受診の判断を形の名前から作らない。複数なら判定に使った形を優先する。
function shapeText(result:Value,obs:Visit,short:boolean):Reading{
  const grade=result.grade;
  const shapes=recordedShapes(obs);
  const referral=shapes.find(s=>s.consult);
  if(grade==="F" || obs.referralGiven || referral){
    const code=referral?.code ?? (obs.flagHemorrhage?"hemorrhage":obs.flagLoss?"capillary_loss":
      obs.flagGiant?"giant":obs.flagRamified?"branching_neo":null);
    return {meaning:result.note,
      why:code ? shapeNotes[code]![1].split("。")[0]+"。" : "写真と指の症状を合わせて確かめる必要があります。",
      next:short?"早めに医師へ写真を見せましょう。":"次回を待たず、写真を医師に見せて相談しましょう。"};
  }
  if(grade==="A")return {meaning:result.note,
    why:"血液が行きと帰りで同じ道に沿うと、細いＵ字に見えます。",
    next:short?"形を変える対策は不要です。":"この形を変える必要はありません。次回の比較用に今日の写真を残しましょう。"};
  if(grade==="B")return {meaning:result.note,
    why:obs.patterns.includes("crossing")?"奥と手前を走る血管が重なると、交差して見えます。":
      "皮膚の中を曲がって通る血管は、健康な方にも見られます。",
    next:short?"形を直す必要はありません。":"形を直す必要はありません。指がしびれたら、色の変化も記録しましょう。"};
  const watch=shapes.filter(s=>shapeGuideByCode[s.code]?.level==="watch" &&
    !(COMMON_HEALTHY_SHAPES as readonly string[]).includes(s.code));
  const first=watch[0]?.code;
  const meaning=result.note.replace("次回も確認する形が","経過をみる形が").replace("）。","）で"+grade+"です。");
  // PMID 37424059 は2型糖尿病患者内の比較。写真から血糖値を推定しない。
  if(first==="elongated")return {meaning,
    why:"根元まで写ると長く見えます。"+(short?"":ELONGATED_STUDY),
    next:short?"健診の血糖値を確認しましょう。":ELONGATED_CHECK+"次回は長い形が増えたかを比べましょう。"};
  const why=first && shapeNotes[first] ? shapeNotes[first][1].split("。")[0]+"。" :
    "血管の向きや重なり方で形が変わって見えます。";
  const next=first==="anemia"?"疲れや息切れが続くなら、健診の貧血の結果を確認しましょう。":
    first==="inflammation"||first==="hormone_imbalance" ? "爪の周りの腫れや痛みが続くときは皮膚科に相談しましょう。" :
    first==="dilated_loop"||first==="microcirculation_onset"||first==="congestion" ?
    "寒さで指の色が変わったら、色が戻るまでの時間を記録しましょう。" :
    first==="branching_neo"||first==="disarray" ? "指がむくんで曲げにくい日が続くときは内科に相談しましょう。" :
    "この形が増えて痛みもあるときは、写真を持って相談しましょう。";
  return {meaning,why,next};
}

// 見えるのは赤血球の列（PMC2015012）。本数と血圧は集団での関連（PMID 1312555）。
function countText(d:NonNullable<ReturnType<typeof countOutlook>>,short:boolean):Reading{
  const {value:n,direction,reason,change,neighbor,consult}=d;
  // C以下では血圧の実測を案内する。区分を高血圧の判定に使わない。
  const less=d.letter!=="A" && d.letter!=="B";
  const meaning=reason+(short?"":neighbor)+"本数が多いほど評価はAに近づき、8本以上はAです。"+(short?"":change);
  const visibility="血液の流れが途切れると、写る本数が減ります。";
  if(consult || n===0)return {meaning,why:visibility,
    next:consult?(short?"写真を医師に見せましょう。":d.outlook):"別の指でも血液が流れる様子を確認してもらいましょう。"};
  if(less)return {meaning,
    why:short?"血圧が高い方では本数が少ない傾向があります。":
      visibility+countFunction.reduced+"血圧が高い方で本数が少ない傾向もあります。",
    next:short?"家庭で血圧を測り、記録しましょう。":
      (direction==="single"?"同じ場所で"+n+"本前後が続けば安定です。":"")+
      "家庭で血圧を測りましょう。本数が減り続けるときは記録を持って相談しましょう。"};
  return {meaning,
    why:short?"血液が通うと、赤い線が写真に写ります。":
      "血液が通ると赤い線が写ります。"+countFunction.maintained,
    next:short?"指の冷えを防ぐため、寒い日は手を保温しましょう。":
      d.outlook.split("。")[0]+"。寒い日は手を冷やさないようにしましょう。"};
}

// 健康状態の良否や生活習慣は推定しない。比較の可否は呼び出し側で確認する。
export function interpretItem(id:ItemId,result:Value,obs:Visit,density:ReturnType<typeof countOutlook>,
  before:Value|null|undefined,short:boolean):Reading{
  const change=!before ? null : before.text===result.text ? 0 : Math.sign(result.value-before.value);
  switch(id){
    case "count":{
      if(!density)return {meaning:result.note,why:"血液の通う血管が赤い線に写ります。",next:"同じ場所の本数を比べましょう。"};
      return countText(density,short);
    }
    case "shape":return shapeText(result,obs,short);
    case "width":return {
      answer:shapeAnswers.width,meaning:short?"":result.note,
      why:short?"行きと戻りの線が横に並ぶと広く写ります。":
        "太さが同じでも、行きと戻りの線が離れると広く、重なると狭く写ります。",
      next:obs.flagGiant || obs.patterns.includes("giant")?"特に太い部分の写真を医師に見せましょう。":
        short?"幅を狭める必要はありません。":
        "幅を狭くする必要はありません。"+(hasMeasuredSpeed(obs)?
          "広がり続けたら血流の速さも比べましょう。":"広がる場所が増えるかを見ましょう。")};
    case "spacing":return {
      answer:shapeAnswers.spacing,meaning:short?"":result.note+"血管の中の狭さを示す値ではありません。",
      why:(short?"間隔が狭いと同じ幅に多く並びます。":shapeReasons.spacing)+
        (short?"":"血液の流れが途切れると、すき間にも見えます。"),
      next:obs.flagLoss || obs.patterns.includes("capillary_loss")?"本数とすき間の写真を医師に見せましょう。":
        short?"すき間と本数を一緒に比べましょう。":"本数が同じなら、並び方にも注目しましょう。減り続けたら写真を持って相談しましょう。"};
    // 指先の冷却と血流は PMID 1950141、安静時の自然な変動は PMID 888975。
    // 防寒と緊張時の対処は NHS Raynaud’s。症状や病名を測定値から作らない。
    case "speed":{
      const trend=change==null?"":change===0?"前回と同じ速さです。":change>0?"前回より速く流れました。":"前回よりゆっくり流れました。";
      return {meaning:trend+(short?"血液が1秒間に進む距離です。":
        "1秒間に血液が進む距離です。速さだけで良し悪しは決まりません。"),
        why:short?"指先が冷えると血管が縮みます。":"指先が冷えると血管が縮み、流れが一時的に遅くなります。",
        next:change!=null && change<0?"手を温めても指先の色が戻りにくいときは相談しましょう。":
          "寒い日は外出前に手袋を着けましょう。"};
    }
    case "stability":{
      const trend=change==null?"":change===0?"前回と同じばらつきです。":change>0?"前回より速さの波が大きくなりました。":"前回より一定の速さで流れました。";
      const steady=result.value===0;
      return {meaning:(short?"":trend)+withinVideo(obs,result.value)+(short?"小さいほど一定です。":
        "ばらつきが小さいほど、流れは一定です。"),
        why:steady?"動画の前半・中盤・後半で速さの差が小さかったためです。":
          short?"緊張でも血流は変わります。":"安静時も脈に合わせて速さが変わります。緊張や寒さも影響します。",
        next:steady?"速さを一定に保とうとする必要はありません。":
          short?"緊張したら深呼吸しましょう。":"緊張で手が冷たくなったら、ゆっくり深呼吸しましょう。"};
    }
  }
}
