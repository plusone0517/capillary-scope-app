import type { ObservationRecord as Visit } from "./api";
import { capillaryPatterns, patternNumberByCode } from "./patterns";
import { shapeGuideByCode } from "./reportGuide";
import { COMMON_HEALTHY_SHAPES, DENSITY_BANDS, densityGrade, shapeGrade } from "./capillaryGrades";
import { scoreLetter } from "./examItems";
import { measurements } from "./fieldReview";

// 28型はアプリ内の図の番号。名称・形の背景・関連して尋ねる症状または関連の限界。
// 疾患や生活習慣の推定には使わない。形の個人差・分枝等は doi:10.1186/s42358-018-0046-4、
// 圧迫や外傷は Best Pract Res Clin Rheumatol. 2023;37:101849 参照。
export const shapeNotes: Record<string, [string,string,string]> = {
  normal: ["まっすぐな折り返し","爪の根元では、血液が入る側と戻る側の血管が先端でつながり、逆さのＵ字になります。","この形に特有の症状はありません。冷えの有無も形だけでは分かりません。"],
  vessel_hardening: ["太さと曲がり","曲がり角で行きと戻りの線が重なると、一部が太く見えます。血管の硬さは分かりません。","頭痛や肩こり、高血圧を示す形とは確認されていません。"],
  microcirculation_onset: ["先端が細い形","血管の先が奥へ傾くと、見える赤い線が先端だけ細くなることがあります。","寒いときに指先が白くなり、しびれや痛みを伴うかが手がかりです。"],
  allergy_prone: ["先端だけ見える形","血管の根元が皮膚の奥に隠れると、表面に近い先端だけが小さな弧に見えます。","この形と、鼻水や皮膚のかゆみとの関連は確立していません。"],
  liver_decline: ["低い弧","皮膚の奥へ向かって伸びる血管は、上から見ると短く低い弧に見えます。","だるさや食欲の低下を、この形だけで説明することはできません。"],
  sugar_excess: ["幅広い折り返し","血液が入る側と戻る側の間隔が広いと、先端が大きな弧を描きます。","食後の眠気やのどの渇きとの関連は、この形だけでは分かりません。"],
  lipid_excess: ["横に広がる形","左右の血管が外側に向かって曲がると、中央がふくらんで見えます。","特有の症状は知られていません。血液中の脂質の量も判断できません。"],
  cardiac_decline: ["奥に見える横の線","皮膚の下にある血管の網目が透けると、縦の血管の奥に横向きの線が写ります。","症状のない方にも見られます。動悸や息切れの原因は分かりません。"],
  hormone_imbalance: ["周囲のにじみ","周囲の皮膚の赤みや光の反射で、血管との境目がぼやけることがあります。","爪の周りに赤み、腫れ、触れたときの痛みがないかが手がかりです。"],
  tissue_proliferation: ["木の枝のような形","細い枝が何本も伸びたり、複数の血管が重なったりすると、木の枝のように見えます。","指のこわばりや皮膚のつっぱりの有無を、医療機関で伝えましょう。"],
  deformity: ["一部がねじれた形","血管が途中で向きを変え、行きと戻りの線が重なると、ねじれて見えます。","自覚症状がない方にも見られ、疲労や睡眠不足に特有の形ではありません。"],
  giant: ["特に太い折り返し","行きと戻りの両側が大きく広がると、折り返し全体が周りより太くなります。","寒さで指が白や紫に変わる、痛むなどの症状があれば医師に伝えましょう。"],
  hemorrhage: ["微小出血のような点","血管から少量の血液が外に出ると点状に写ります。爪の周りの小さな傷でも起こります。","痛みがない場合もあります。爪の周りの傷や出血の繰り返しを医師に伝えます。"],
  capillary_loss: ["列の途中の空白","血管の数が減った場合や、一時的に血液が通る様子が見えない場合に、列が途切れます。","指先の痛みやしびれ、治りにくい傷がある場合は早めに医療機関へ。"],
  tortuous: ["ゆるやかな曲がり","血管の通り道には個人差があり、健康な方でも左右に曲がりながら伸びることがあります。","肩こりや頭の重さの原因は、この曲がりだけでは分かりません。"],
  congestion: ["太く濃く見える列","隣り合う血管の間隔が狭く、赤い線が重なると帯のように濃く見えます。","指の色が白から紫や赤に変わるとき、しびれや痛みも伴うかが手がかりです。"],
  renal_decline: ["細く間隔の広い列","見える血管の本数が少ないと間隔が広く見えます。高血圧の方で本数が少ないとの報告もあります。","高血圧は自覚症状が乏しいことがあります。この形で血圧は分かりません。"],
  autoimmune_lupus: ["長く大きなうねり","血管の通り道が長く、途中で左右に何度も曲がると、大きな波のように見えます。","この形に特有の症状はありません。指の変色に関節痛や発疹が伴う場合は受診を。"],
  inflammation: ["広がりと周囲の赤み","血管の周囲まで皮膚が赤くなると、境目が不鮮明になり線が太く見えることがあります。","爪の周りの赤みとともに、熱っぽさ、腫れ、ズキズキする痛みがないか。"],
  anemia: ["細く淡い線","血管と皮膚の色の差が小さいと、線の一部が背景に紛れて薄く見えます。","指先が冷えて白くなるときのしびれや痛みに注目します。貧血の判定はできません。"],
  crossing: ["交差する形","奥と手前を通る血管が重なると、平面の画像では交差したように見えます。","症状がなくても見られる形です。交差だけで血流の悪さは分かりません。"],
  dilated_loop: ["全体に太い形","血液が入る側も戻る側も広がっていると、先端から根元まで太く見えます。","寒さや緊張で指の色が変わり、冷えや痛みを伴うことがないかが手がかりです。"],
  corkscrew: ["らせん状の形","短い区間で血管が何度も曲がって重なると、らせん状に巻いて見えます。","特有の症状は分かっていません。この形から高血圧の有無は判断できません。"],
  glomerular: ["先端が丸く巻く形","折り返しの付近にある細い血管が何度も重なると、先端が糸玉のように見えます。","特定の自覚症状との対応は確認されていません。無症状の場合もあります。"],
  comma: ["短く曲がる形","根元が皮膚に隠れ、片側へ曲がった部分だけが写ると、読点のように見えます。","足のむくみや疲れやすさがこの形から分かるという根拠は十分ではありません。"],
  branching_neo: ["途中から分かれる形","血管が新たに伸びる過程などで、１本の途中から複数の細い枝が伸びることがあります。","指先の色の変化、皮膚のつっぱり、指の曲げにくさがあれば医師に伝えましょう。"],
  disarray: ["向きや間隔のばらつき","湾曲した爪の縁に沿う列は、高さや向きが不ぞろいに見えることがあります。","特有の症状は分かっていません。指の変色や治りにくい傷が続く場合は受診を。"],
  elongated: ["長く伸びた形","爪の根元では血管が皮膚に沿って走るため、根元まで見えると長く写ります。","長さと寝不足や強いストレスとの関係は確立していません。"],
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
