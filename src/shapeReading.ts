import type { ObservationRecord as Visit } from "./api";
import { capillaryPatterns, patternNumberByCode } from "./patterns";
import { shapeGuideByCode } from "./reportGuide";
import { COMMON_HEALTHY_SHAPES, DENSITY_BANDS, densityGrade, shapeGrade } from "./capillaryGrades";
import { scoreLetter } from "./examItems";
import { measurements } from "./fieldReview";

// 28型はアプリ内の図の番号。機器で見える特徴と、見え方を確かめる方法を説明する。
// 疾患や生活習慣の推定には使わない。形の個人差・分枝等は doi:10.1186/s42358-018-0046-4、
// 圧迫や外傷は Best Pract Res Clin Rheumatol. 2023;37:101849 参照。
export const shapeNotes: Record<string, [string,string,string]> = {
  normal: ["まっすぐな折り返し","爪の根元では、血液が入る側と戻る側が並び、先でつながるため、逆さのU字に見えます。","両側の太さと隣の血管との間隔を見比べます。"],
  vessel_hardening: ["太さと曲がり","血管の曲がり角で行きと戻りの線が重なると、その部分だけ太く写ることがあります。","血管の硬さや高血圧の有無は、形だけでは分かりません。"],
  microcirculation_onset: ["先端が細い形","血管の先が皮膚の奥に傾くと、ピントが外れて線が細く見えることがあります。","強い緊張で指先の血流が変わることもあり、休んでから見直します。"],
  allergy_prone: ["先端だけ見える形","根元が皮膚の奥に隠れたり、焦点から外れたりすると、先端だけが小さな弧に見えます。","角度を変えて根元まで見えるか確かめます。"],
  liver_decline: ["低い弧","血管が奥に向かって傾くと、写真に写る部分が短く、低い弧に見えることがあります。","隣の血管の高さと、同じ場所の前回の写真を比べます。"],
  sugar_excess: ["幅広い折り返し","血液が入る側と戻る側の間隔が広いと、先端が大きな弧を描きます。","血管自体が太いのか、折り返す幅が広いのかを比べます。"],
  lipid_excess: ["横に広がる形","行きと戻りの血管が外側へ弧を描くため、中央がふくらんで見えます。","同じ倍率で、隣の血管にも同じふくらみがあるかを見ます。"],
  cardiac_decline: ["奥に見える横の線","皮膚を通して奥の血管の網目まで見えると、縦の列の下を横切る線が写ります。","手前の折り返しと奥の網目を区別して数えます。"],
  hormone_imbalance: ["周囲のにじみ","周りの色と血管の境目がぼやけて見えます。反射やピントも輪郭に影響します。","光の向きを変えても、同じ位置に色が残るか見ます。"],
  tissue_proliferation: ["木の枝のような形","血管が枝分かれして細い血管が伸びると、一本の幹から枝が出たように見えます。","重なりとの区別が必要です。画像を持って医療機関に相談しましょう。"],
  deformity: ["一部がねじれた形","途中で向きが急に変わり、行きと戻りの線が重なると、ねじれたように見えます。","曲がった場所が一つか、続けて見えるかを確認します。"],
  giant: ["特に太い折り返し","行きと戻りの両側が大きく広がると、周りよりも折り返し全体が太く写ります。","拡大表示だけで判断せず、幅を測り医療機関に相談しましょう。"],
  hemorrhage: ["微小出血のような点","血管の外に少量の血液が出ると点状に見えます。爪の周りの小さな傷でも起こります。","指をぶつけた時期も伝えて、医療機関に相談しましょう。"],
  capillary_loss: ["列の途中の空白","血管が少ない場合や、撮影時に指を押しすぎた場合に、列の一部が空いて見えます。","押さずに撮り直した画像も持って医療機関に相談しましょう。"],
  tortuous: ["ゆるやかな曲がり","血管の通り道には個人差があり、健康な方でも左右に曲がりながら伸びることがあります。","曲がりだけでは高血圧とは分かりません。血圧は血圧計で確認します。"],
  congestion: ["太く濃く見える列","隣り合う血管の間隔が狭く、赤い線が重なると、帯のように濃く見えます。","色だけで流れの速さは分かりません。動画で動きを確かめます。"],
  renal_decline: ["細く間隔の広い列","写る血管が少ないと間隔が広く見えます。高血圧の方で本数が少ないという研究報告もあります。","ピントや圧迫でも変わります。血圧は別に測って確認しましょう。"],
  autoimmune_lupus: ["長く大きなうねり","血管の通り道が長く、途中で左右に何度も曲がると、大きな波のように見えます。","個人差もあるため、隣の指にも同じ形があるかを見ます。"],
  inflammation: ["広がりと周囲の赤み","血管の周りまで赤く写ると、線の境目が分かりにくくなり、太く見えることがあります。","爪の周りの傷の有無を確認し、同じ照明の写真と比べます。"],
  anemia: ["細く淡い線","皮膚と血管の色の差が小さいと、光が強い場所で線の一部が背景に紛れます。","明るさやピントを調整します。写真の色だけで貧血は判断できません。"],
  crossing: ["交差する形","奥と手前を通る血管が写真の上で重なると、線が交差して見えます。","角度を変え、線が二手に分かれる形と区別します。"],
  dilated_loop: ["全体に太い形","行きと戻りの血管の内側がどちらも広がると、赤い線が全体に太く見えます。","同じ倍率で周囲の血管と比較し、実際の幅を測ります。"],
  corkscrew: ["らせん状の形","短い間隔で血管が何度も曲がったり重なったりすると、巻いたように見えます。","一つの血管を根元からたどり、曲がりが続く範囲を見ます。"],
  glomerular: ["先端が丸く巻く形","折り返し付近の細い線が何度も重なると、先端が丸い糸玉のように見えます。","焦点をずらし、線の重なりと一様な太さの違いを見ます。"],
  comma: ["短く曲がる形","血管の一部だけが短く写り、片側に曲がると、読点のような形に見えます。","根元まで見えるように撮り直し、長さを比べます。"],
  branching_neo: ["途中から分かれる形","血管が新しく伸びる過程などで、途中から細い枝が伸びることがあります。","隣の血管との重なりも含め、医療機関で確認しましょう。"],
  disarray: ["向きや間隔のばらつき","爪の縁は湾曲しているので、撮影の方向によっては同じ列の高さが不ぞろいに写ります。","爪の縁に沿って撮り直し、隣の場所でも並び方を見ます。"],
  elongated: ["長く伸びた形","爪の根元では血管が皮膚に沿って走るため、根元まで写ると長く見えることがあります。","同じ倍率で前回の長さと比べます。長さから睡眠不足は判断できません。"],
};

export function followLabel(code:string) {
  if(shapeGuideByCode[code]?.level==="consult")return "医療機関へ相談";
  if(code==="normal")return "基本の形";
  if((COMMON_HEALTHY_SHAPES as readonly string[]).includes(code))return "個人差もある形";
  return "次回も確認";
}

export function focusExplanation(records:ReturnType<typeof recordedShapes>) {
  if (!records.length) return "形の記録があるときは、ここに最大3種類を表示します。";
  if (!records[0].match) return "画像ごとの確認枚数がないため、記録した形を巻末の番号順に示します。頻度の順位は分かりません。";
  return "画像で確認できた割合が高い順です。枚数には動画の場面を含む場合があります。"+
    (records.slice(0,3).some(r=>!r.match) ? "確認枚数のない形は、その後に番号順で示します。" : "形の番号は巻末の図と対応しています。");
}
export function recordedShapes(obs:Visit) {
  const keys=new Set([...obs.images,...(obs.patternFrames??[])].map(img=>img.id));
  const confidence={high:3,medium:2,low:1};
  return capillaryPatterns.filter(p=>obs.patterns.includes(p.code)).map(({code})=>{
    const match=obs.patternMatches?.find(m=>m.code===code && keys.has(m.imageKey) &&
      Number.isInteger(m.hitFrames) && Number.isInteger(m.totalFrames) &&
      m.hitFrames>=1 && m.hitFrames<=m.totalFrames && m.totalFrames<=5);
    return {code,match,rate:match ? match.hitFrames/match.totalFrames : 0,
      quality:match ? confidence[match.confidence] : 0, consult:shapeGuideByCode[code]?.level==="consult"};
  }).sort((a,b)=>b.rate-a.rate || (b.match?.hitFrames??0)-(a.match?.hitFrames??0) ||
    (a.match && b.match ? Number(b.consult)-Number(a.consult) : 0) || b.quality-a.quality ||
    patternNumberByCode[a.code]-patternNumberByCode[b.code]);
}

// Gorasiya et al., Indian Dermatol Online J. 2022;13:600–605 (PMC9595142).
// 両手の薬指・小指4本の平均。アプリの段階判定や速度の閾値には使わない。
export const studyMean=6.68;
export function referenceText(obs:Visit) {
  const n=obs.densityPerMm;
  if(n==null || !Number.isFinite(n) || n<0 || !measurements(obs).size)
    return "目盛りと数えた位置がそろうと、研究の平均と比べられます。";
  if(!["left_ring","right_ring","left_little","right_little"].includes(obs.finger))
    return "研究で使った薬指・小指と条件が異なるため、今回はご本人の記録を参考にします。";
  const diff=Math.round(n*10)-Math.round(studyMean*10);
  return "今回の"+n.toFixed(1)+"本/mmは、研究の平均と"+(diff===0?"ほぼ同じです。" :
    "比べて約"+(Math.abs(diff)/10).toFixed(1)+"本/mm"+(diff>0?"多い値です。":"少ない値です。"));
}
export function gradeReading(obs:Visit) {
  const flagged=[obs.flagGiant,obs.flagHemorrhage,obs.flagLoss,obs.flagRamified].filter(Boolean).length;
  const shape=shapeGrade([...new Set(obs.patterns)],flagged);
  const count=densityGrade(obs.densityPerMm);
  const band=DENSITY_BANDS.find(b=>b.score===count.score);
  const follow=recordedShapes(obs).filter(({code})=>shapeGuideByCode[code]?.level==="watch" &&
    !(COMMON_HEALTHY_SHAPES as readonly string[]).includes(code));
  const names=follow.slice(0,2).map(({code})=>"No."+patternNumberByCode[code]+" "+shapeNotes[code][0]);
  const reason=shape.score && shape.score>=2 && shape.score<=4 ?
    "次回も確認する形が"+follow.length+"種類（"+names.join("、")+(follow.length>2?" ほか":"")+"）" : shape.detail;
  return [
    {label:"形",grade:shape.score ? scoreLetter(shape.score) : "―",why:reason},
    {label:"本数",grade:count.score ? scoreLetter(count.score) : "―",
      why:band ? count.detail+"（"+band.text+"の区分）" : "本数の確認待ち"}
  ];
}
