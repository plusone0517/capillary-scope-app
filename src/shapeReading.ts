import type { ObservationRecord as Visit } from "./api";
import { capillaryPatterns, patternNumberByCode } from "./patterns";
import { ELONGATED_CHECK, ELONGATED_STUDY, shapeGuideByCode } from "./reportGuide";
import { COMMON_HEALTHY_SHAPES, DENSITY_BANDS, densityGrade, shapeGrade } from "./capillaryGrades";
import { scoreLetter } from "./examItems";
import { measurements } from "./fieldReview";

// 28型はアプリ内の図の番号。名称・形の背景・関連して尋ねる症状または関連の限界。
// 疾患や生活習慣の推定には使わない。形の個人差・分枝等は doi:10.1186/s42358-018-0046-4、
// 圧迫や外傷は Best Pract Res Clin Rheumatol. 2023;37:101849 参照。
export const shapeNotes: Record<string, [string,string,string]> = {
  normal: ["まっすぐな折り返し","爪の根元では、血液が入る側と戻る側の血管が先端でつながり、逆さのＵ字になります。","多くの人に見られる形です。寒い日に指が白くなってしびれる場合は、色が戻るまでの時間も伝えましょう。"],
  vessel_hardening: ["太さと曲がり","曲がり角で行きと戻りの線が重なると、一部が太く見えます。血管の硬さは分かりません。","２型糖尿病の人の研究では、血糖が高めの人で太い傾向がありました。のどの渇きや尿の回数が増えたら内科で確認を。"],
  microcirculation_onset: ["先端が細い形","血管の先が奥へ傾くと、見える赤い線が先端だけ細くなることがあります。","レイノー現象では冷たい物に触れると指が白や紫になり、しびれや痛みが出ます。繰り返すときは受診を。"],
  allergy_prone: ["先端だけ見える形","血管の根元が皮膚の奥に隠れると、表面に近い先端だけが小さな弧に見えます。","指に痛みや腫れがなくても見られます。先端しか写らないときは、隣の血管も同じ向きかを見比べます。"],
  liver_decline: ["低い弧","皮膚の奥へ向かって伸びる血管は、上から見ると短く低い弧に見えます。","弧が低くても症状がない人はいます。指の冷えが気になるときは、左右で色や痛みに違いがあるかも確認します。"],
  sugar_excess: ["幅広い折り返し","血液が入る側と戻る側の間隔が広いと、先端が大きな弧を描きます。","若い男性で寝つきと血管の幅を調べた研究があります。最近、布団に入っても眠れない日が続いていますか。"],
  lipid_excess: ["横に広がる形","左右の血管が外側に向かって曲がると、中央がふくらんで見えます。","幅が広いだけで脂質の異常は判断できません。冷えたときに指先が白くなったり、しびれたりするかを確認します。"],
  cardiac_decline: ["奥に見える横の線","皮膚の下にある血管の網目が透けると、縦の血管の奥に横向きの線が写ります。","横の線は症状がない人にも見えます。朝、指の関節が腫れて握りにくい日が続くなら、内科で相談しましょう。"],
  hormone_imbalance: ["周囲のにじみ","周囲の皮膚の赤みや光の反射で、血管との境目がぼやけることがあります。","爪の周りに赤みや腫れがあり、押すと痛む場合は炎症が考えられます。痛みが強くなるときは早めに受診を。"],
  tissue_proliferation: ["木の枝のような形","細い枝が何本も伸びると、木の枝のように見えます。皮膚筋炎でも見られる変化です。","指の関節に赤い発疹があり、階段を上りにくい、腕を上げづらいなど力の入りにくさもあれば、早めに受診を。"],
  deformity: ["一部がねじれた形","血管が途中で向きを変え、行きと戻りの線が重なると、ねじれて見えます。","軽いねじれは症状のない人にも見られます。ねじれて見えるだけで、血管が詰まっているという意味ではありません。"],
  giant: ["特に太い折り返し","行きと戻りの両側が大きく広がると、折り返し全体が周りより太くなります。","寒さで指が白や紫に変わり、指のむくみや皮膚のつっぱりも続くときは、早めに内科や皮膚科へ相談しましょう。"],
  hemorrhage: ["微小出血のような点","血管から少量の血液が外に出ると点状に写ります。爪の周りの小さな傷でも起こります。","爪の手入れや小さな傷でも出血します。思い当たる傷がなく、黒い点が何度も出たり指が変色したりするときは受診を。"],
  capillary_loss: ["列の途中の空白","血管の数が減った場合や、一時的に血液が通る様子が見えない場合に、列が途切れます。","指先が痛む、傷がなかなか治らない、皮膚がへこんで傷痕が残る場合は、早めに医療機関へ相談しましょう。"],
  tortuous: ["ゆるやかな曲がり","血管の通り道には個人差があり、健康な方でも左右に曲がりながら伸びることがあります。","軽い曲がりは症状がない人にも見られます。寒さで指がしびれるときは、白や紫に変わるかも確認しましょう。"],
  congestion: ["太く濃く見える列","隣り合う血管の間隔が狭く、赤い線が重なると帯のように濃く見えます。","寒さで白くなった指が、温まると赤くなり痛むことがあります。いつ、何分ほど続くかを記録すると役立ちます。"],
  renal_decline: ["細く間隔の広い列","見える血管の本数が少ないと間隔が広く見えます。高血圧の方で本数が少ないとの報告もあります。","高血圧は自覚症状が乏しいため、家庭で血圧を測りましょう。高い日が続くときは記録を持って内科へ。"],
  autoimmune_lupus: ["長く大きなうねり","血管の通り道が長く、途中で左右に何度も曲がると、大きな波のように見えます。","指の色の変化に関節の痛みや発疹が重なる場合は、いつから続いているかを医師に伝えましょう。"],
  inflammation: ["広がりと周囲の赤み","血管の周囲まで皮膚が赤くなると、境目が不鮮明になり線が太く見えることがあります。","爪の周りが赤く腫れ、熱を持つ、ズキズキ痛む、膿がたまるといった症状があれば、早めに受診しましょう。"],
  anemia: ["細く淡い線","血管と皮膚の色の差が小さいと、線の一部が背景に紛れて薄く見えます。","写真の色だけでは貧血は分かりません。顔色の悪さ、疲れやすさ、階段での息切れが続く場合は内科で血液検査を。"],
  crossing: ["交差する形","奥と手前を通る血管が重なると、平面の画像では交差したように見えます。","痛みやしびれがなくても見られます。交差して写る場所で血液が止まっている、という意味ではありません。"],
  dilated_loop: ["全体に太い形","血液が入る側も戻る側も広がっていると、先端から根元まで太く見えます。","冷たい物に触れたときや緊張したとき、指が白くなり、痛みやしびれを繰り返す場合は医師に相談しましょう。"],
  corkscrew: ["らせん状の形","短い区間で血管が何度も曲がって重なると、らせん状に巻いて見えます。","ひじや膝、頭皮に赤い発疹が続き、表面の白い皮がぽろぽろと落ちるときは、皮膚科で相談しましょう。"],
  glomerular: ["先端が丸く巻く形","折り返しの付近にある細い血管が何度も重なると、先端が糸玉のように見えます。","爪の表面に小さなくぼみがいくつもあり、爪が浮く、皮膚に赤い発疹が続くなどの変化があれば皮膚科へ。"],
  comma: ["短く曲がる形","根元が皮膚に隠れ、片側へ曲がった部分だけが写ると、読点のように見えます。","痛みやしびれがない人にも見られます。血管が途中で切れているという意味ではありません。"],
  branching_neo: ["途中から分かれる形","血管が新たに伸びる過程などで、１本の途中から複数の細い枝が伸びることがあります。","指の皮膚がつっぱる、指がむくんで曲げにくい、物を握りづらいといった変化が続くときは医師に相談しましょう。"],
  disarray: ["向きや間隔のばらつき","湾曲した爪の縁に沿う列は、高さや向きが不ぞろいに見えることがあります。","指の色が繰り返し変わる、指先に治りにくい傷がある、皮膚が硬くなってきた場合は、早めに医療機関へ。"],
  elongated: ["長く伸びた形","毛細血管が縦に長く見える形です。根元まで写ると、長く見えることがあります。",ELONGATED_STUDY + ELONGATED_CHECK],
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
