import type { ObservationRecord as Visit } from "./api";
import { shapeAnswers, shapeReasons, type Item, type ItemId } from "./observationSix";
import { countOutlook, countFunction } from "./densityReading";
import { readCheck } from "./flowSegments";
import { shapeGuideByCode } from "./reportGuide";

type Value=NonNullable<Item["result"]>;
type Reading={answer?:string; meaning:string; next:string};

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

function shapeText(result:Value,obs:Visit,short:boolean):Reading{
  const grade=result.grade;
  if(grade==="F" || obs.referralGiven || obs.patterns.some(c=>shapeGuideByCode[c]?.level==="consult"))
    return {meaning:result.note,next:"次回を待たず、写真を医師に見せて相談しましょう。"};
  if(grade==="A")return {meaning:"まっすぐに伸び、先で折り返す形がそろっています。",
    next:short?"同じ形が続くかを見ます。":"同じ形が続けば、形は安定しています。新たな曲がりや枝分かれに注目します。"};
  if(grade==="B")return {meaning:result.note+(short?"":"軽い曲がりや交差は健康な方にも見られます。"),
    next:short?"曲がりや交差が増えるかを見ます。":"同じ所だけに見えるか、周りの血管にも曲がりや交差が増えるかを見ます。"};
  const long=obs.patterns.includes("elongated");
  // 判定に使うのは観察した全種類のうち、経過を見たい形の種類数。
  const reason=result.note.replace("次回も確認する形が","次回も見たい形は").replace("）。","）です。")+"このため"+grade+"判定です。";
  return {meaning:short?reason:reason+(long?"根元まで写ると、縦に長く見えることがあります。":"次回も確認したい形の種類が増えると、評価が下がります。"),
    next:long ? (short?"長い形が増えるかを見ます。":"長く見えるのは同じ血管だけか、周りにも増えるかを見ます。") :
      (short?"同じ形が増えるかを見ます。":"同じ形が残っているか、周りにも増えているかを見比べます。")};
}

// 測定値の大小から健康状態の良否を作らない。比較の可否は呼び出し側で確認する。
export function interpretItem(id:ItemId,result:Value,obs:Visit,density:ReturnType<typeof countOutlook>,
  before:Value|null|undefined,short:boolean):Reading{
  const change=!before ? null : before.text===result.text ? 0 : Math.sign(result.value-before.value);
  switch(id){
    case "count":{
      if(!density)return {meaning:result.note,next:"同じ場所の本数を比べましょう。"};
      if(short) {
        const next=density.direction==="single" && !density.consult && density.value>0 ?
          "減少が続くときは血流も確認しましょう。" : density.outlook;
        return {meaning:density.reason+"本数が多いほど高評価です。血の通う血管が減ると、酸素が届きにくくなることがあります。",next};
      }
      return {meaning:density.reason+density.neighbor+"本数が多いほど高い評価です。"+
        countFunction.maintained+countFunction.reduced,next:density.change+density.outlook};
    }
    case "shape":return shapeText(result,obs,short);
    case "width":return {
      answer:shapeAnswers.width,
      meaning:short?"血管の太さと、Ｕ字の開きは別です。":shapeReasons.width+result.note,
      next:short?"幅の広い形が増えるかを見ます。":
        "幅の広い形が増えたら、本数や血流の速さも変わったかを見ます。"};
    case "spacing":return {
      answer:shapeAnswers.spacing,
      meaning:short?"全体に狭いと同じ幅に多く並びます。":
        shapeReasons.spacing+"血管の中の狭さを示す値ではありません。"+result.note,
      next:short?"大きなすき間と本数の変化に注目します。":
        "一部だけすき間が広がっていないか、本数が保たれているかを見ます。"};
    case "speed":{
      const trend=change==null?"":change===0?"前回と同じ速さです。":change>0?"前回より速く流れました。":"前回よりゆっくり流れました。";
      return {meaning:trend+(short?"指先の冷えで流れが遅くなることがあります。":
        "同じ太さの血管では、平均の流れが速いほど1秒間に多くの血液が通ります。"+result.note),
        next:change!=null && change<0?"遅い状態が続くときは、指先の冷えや色の変化にも注目しましょう。":
          short?"速さと指先の冷えを一緒に比べましょう。":"流れが遅くなったら、指先が温かいときにも続くかを見ます。"};
    }
    case "stability":{
      const trend=change==null?"":change===0?"前回と同じばらつきです。":change>0?"前回より速さの波が大きくなりました。":"前回より一定の速さで流れました。";
      return {meaning:(short?"":trend)+withinVideo(obs,result.value)+(short?"小さいほど一定です。":
        "平均に対してばらつきが小さいほど、流れは一定です。"),
        next:short?"遅くなる時間が続くかを見ます。":"ばらつきが増えたら、どの場面で速さが変わるかを見ます。"};
    }
  }
}
