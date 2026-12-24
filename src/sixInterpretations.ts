import type { ObservationRecord as Visit } from "./api";
import { hasMeasuredSpeed, loopMm, type Item, type ItemId } from "./observationSix";
import { countOutlook, countFunction } from "./densityReading";
import { readCheck } from "./flowSegments";
import { ELONGATED_CHECK, ELONGATED_STUDY, shapeGuideByCode } from "./reportGuide";
import { recordedShapes, shapeNotes } from "./shapeReading";
import { patternNumberByCode } from "./patterns";
import { COMMON_HEALTHY_SHAPES } from "./capillaryGrades";

type Value=NonNullable<Item["result"]>;
type Reading={meaning:string; why:string; impact:string; next:string};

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
  if(b>a && b>c)return "中盤が一番速く、後半に遅くなりました。";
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
      why:code ? shapeNotes[code]![1].split("。")[0]+"。" : "指の症状と写真を合わせて確認します。",
      impact:code==="hemorrhage"?"爪の周りの小さな傷でも出血することがあります。":
        code==="capillary_loss"?"血液の通う血管が減ると、酸素が届きにくくなることがあります。":
        "指の色の変化や痛みも、血の巡りを知る手がかりです。",
      next:short?"早めに医師へ写真を見せましょう。":"次回を待たず、写真を医師に見せて相談しましょう。"};
  }
  // 爪の保護は外傷を避けるため。Ｕ字を変えるための処置ではない（AAD, How to trim your nails）。
  if(grade==="A")return {meaning:result.note,
    why:short?"血管が皮膚の表面近くで折り返します。":"皮膚の表面近くで血管が折り返すので、Ｕ字に見えます。",
    impact:short?"皮膚に酸素を届ける基本の形です。":"皮膚の細胞の近くまで血液を運び、酸素を届ける形です。",
    next:short?"甘皮は爪の根元を守ります。":"甘皮を切らずに残すと、爪の根元を保護できます。"};
  if(grade==="B")return {meaning:result.note,
    why:obs.patterns.includes("crossing")?"奥と手前を走る血管が重なると、交差して見えます。":
      "皮膚に沿って伸びた血管が、左右に少し曲がって見えます。",
    impact:"軽い曲がりや交差は、健康な方にもよく見られます。",
    next:short?"しびれたときの指の色も手がかりです。":"しびれたときに指が白や紫に変わるかも、相談の際の手がかりです。"};
  const watch=shapes.filter(s=>shapeGuideByCode[s.code]?.level==="watch" &&
    !(COMMON_HEALTHY_SHAPES as readonly string[]).includes(s.code));
  const first=watch[0]?.code;
  const names=watch.slice(0,2).map(s=>"No."+patternNumberByCode[s.code]+(short?"":" "+shapeNotes[s.code][0]));
  const meaning=watch.length ? "次も比べる形が"+watch.length+"種類（"+names.join("、")+
    (watch.length>2?"ほか":"")+"）で"+grade+"です。" : result.note;
  // PMID 37424059 は2型糖尿病患者内の比較。写真から血糖値を推定しない。
  if(first==="elongated")return {meaning,
    why:"根元まで写ると、同じ血管でも長く見えます。",
    impact:short?"２型糖尿病の方で血糖値が高いと長い傾向があります。":ELONGATED_STUDY,
    next:short?"健診の血糖値も参考になります。":ELONGATED_CHECK+"次回は長い形の数も比べられます。"};
  const why=first && shapeNotes[first] ? shapeNotes[first][1].split("。")[0]+"。" :
    "血管の向きや重なり方で形が変わって見えます。";
  if(first==="inflammation" || first==="hormone_imbalance")return {meaning,why,
    impact:"爪の周りの皮膚が傷つくと、赤みや痛みが出ることがあります。",
    next:"爪の根元を保護し、腫れや痛みが続くときは皮膚科に相談しましょう。"};
  if(first==="disarray" || first==="branching_neo")return {meaning,why:first==="disarray"?"爪の縁のカーブで向きがずれて見えることがあります。":why,
    impact:"指の動かしづらさやむくみも、体の変化の手がかりです。",
    next:"指のむくみが続くときは内科に相談しましょう。"};
  return {meaning,why,
    impact:short?"血流が減ると指が冷えることがあります。":"指先に届く血液が減ると、指が冷えたり白くなったりします。",
    next:"指の色が変わったときは、元に戻るまでの時間も手がかりです。"};
}

// 見えるのは赤血球の列（PMC2015012）。本数と血圧は集団での関連（PMID 1312555）。
function countText(d:NonNullable<ReturnType<typeof countOutlook>>,short:boolean):Reading{
  const {value:n,direction,reason,change,neighbor,consult}=d;
  const less=d.letter!=="A" && d.letter!=="B";
  const meaning=reason+"本数が多いほど高評価です。"+(short?"":neighbor+change);
  const why="血液が流れている部分が、赤い線として写ります。";
  if(consult || n===0)return {meaning,why,
    impact:"指先の血の巡りは、皮膚の色や温かさにも表れます。",
    next:consult?(short?"写真を医師に見せましょう。":d.outlook):"別の指でも血液の流れを確認できます。"};
  if(less)return {meaning,
    why:short?"血流が減ると写りにくくなります。":"指先の血流が減ると、一部の血管が写りにくくなります。",
    impact:short?"血液の通う血管が細胞に酸素を届けます。":countFunction.reduced,
    next:short?"ご家庭で測った血圧も参考になります。":
      (direction==="single"?"同じ場所で"+n+"本前後が続けば安定です。":"")+
      "ご家庭で測った血圧も参考になります。本数が減り続けるときは記録を持って相談しましょう。"};
  return {meaning,why:short?"血液の通う部分が写ります。":why,
    impact:short?"血管が多いと細胞の近くまで酸素を運べます。":countFunction.maintained,
    next:short?"寒い日は手袋が役立ちます。":
      d.outlook.split("。")[0]+"。寒い日は手袋が冷え対策になります。"};
}

// １本のＵ字の幅と、隣のＵ字までの距離を区別する。幅に良否の閾値は設けない。
// １か所だけの観察では均一さを評価しない。倍率は同じ記録の表示値どうしで比べる。
export function rangeFinding(id:"width"|"spacing",result:Value){
  const r=result.range;
  if(!r || r.n<2)return result.note;
  const min=Math.round(r.min),max=Math.round(r.max),mean=Math.round(result.value);
  if(loopMm(r.min)===loopMm(r.max) || min<1 || !mean)return result.note;
  if(id==="width"){
    return Math.round(r.min/10)===Math.round(r.max/10) && Math.round(r.min/10)>0 ?
      r.n+"本とも約"+loopMm(Math.round(result.value/10)*10)+"です。" : result.note;
  }
  const ratio=Number((max/mean).toFixed(1));
  return ratio>1 ? "最も広い間隔は、今回の平均の約"+ratio+"倍です。" : result.note;
}

// 写真の測定値は形の記録。症状や酸素量の判定には使わない。
export function interpretItem(id:ItemId,result:Value,obs:Visit,density:ReturnType<typeof countOutlook>,
  before:Value|null|undefined,short:boolean):Reading{
  const change=!before || before.text.includes("未満") || result.text.includes("未満") ? null :
    before.text===result.text ? 0 : Math.sign(result.value-before.value);
  switch(id){
    case "count":{
      if(!density)return {meaning:result.note,why:"血液の通う血管が赤い線に写ります。",impact:countFunction.maintained,next:"同じ場所なら本数の変化を比べられます。"};
      return countText(density,short);
    }
    case "shape":return shapeText(result,obs,short);
    case "width":return {
      meaning:short?rangeFinding(id,result):result.note,
      why:short?"Ｕ字の行きと戻りが離れると広がります。":"太さが同じでもＵ字の行きと戻りが離れると広がります。",
      impact:short?"血液の通りやすさには内側の太さが関わります。":"血液の通りやすさには、血管の内側の太さが関わります。",
      next:obs.flagGiant || obs.patterns.includes("giant")?"特に太い部分の写真を医師に見せましょう。":
        short?"幅を狭めるケアは不要です。":
        hasMeasuredSpeed(obs)?
          "幅を狭める必要はありません。血流の速さも参考になります。":"幅を狭める必要はありません。次回も同じ所で比べられます。"};
    case "spacing":{
      const r=result.range;
      const varied=r && r.n>1 && loopMm(r.min)!==loopMm(r.max);
      const follow=obs.flagLoss || obs.patterns.includes("capillary_loss");
      return {
        meaning:short?rangeFinding(id,result):result.note,
        why:varied?"冷えで隣の血管が写りにくいと、間が広く見えます。":
          "血管が一部に集まると、隣の血管までの距離が変わります。",
        impact:varied?"血管がまばらな所では、酸素が届きにくいことがあります。":
          "毛細血管は近くの細胞に酸素を届けます。",
        next:follow?"本数とすき間の写真を医師に見せましょう。":
          short || !varied?"すき間と本数を一緒に見ると、偏りを比べやすくなります。":
          "水仕事の冷え対策にはゴム手袋が便利です。次回は本数も比べられます。"};
    }
    // PMID 1950141、888975。NHS Raynaud’s の防寒・緊張時の対処を参照。
    case "speed":{
      const trend=change==null?"":change===0?"前回と同じ速さです。":change>0?"前回より速く流れました。":"前回よりゆっくり流れました。";
      return {meaning:trend || (result.text.includes("未満")?"血液が1秒間に進む距離です。":"1秒間に血液が"+result.text.replace(" mm/秒"," mm")+"進みました。"),
        why:short?"指先が冷えると血管が縮みます。":"指先が冷えると血管が縮み、流れが遅くなることがあります。",
        impact:short?"血流が減ると、指先に届く熱も減ります。":"皮膚の血流が減ると、体の熱を外に逃しにくくなります。",
        next:change!=null && change<0?"手を温めても指先の色が戻りにくいときは相談しましょう。":
          "寒い日は、外出前に手袋を着けると指先が冷えにくくなります。"};
    }
    case "stability":{
      const trend=change==null?"":change===0?"前回と同じばらつきです。":change>0?"前回より速さの波が大きくなりました。":"前回より一定の速さで流れました。";
      const steady=result.value===0;
      return {meaning:(short?"":trend)+withinVideo(obs,result.value),
        why:short?"脈や緊張でも速さは変わります。":"安静時も、心臓の拍動に合わせて速さは変わります。",
        impact:short?"緊張で手が冷たくなることがあります。":"緊張で指先の血管が縮み、手が冷えることがあります。",
        next:steady?"手が冷える日は、体全体を温めるのも一つの方法です。":
          short?"緊張したときは、ゆっくり深呼吸するのも一案です。":"緊張を感じたときは、肩の力を抜いて深呼吸するのも一つの方法です。"};
    }
  }
}
