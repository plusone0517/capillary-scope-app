import type { ObservationRecord as Visit } from "./api";
import { patternNumberByCode } from "./patterns";
import { shapeGuideByCode } from "./reportGuide";
import { COMMON_HEALTHY_SHAPES } from "./capillaryGrades";
import { recordedShapes, shapeNotes } from "./shapeReading";

export type ShapeRecord = ReturnType<typeof recordedShapes>[number];

export function isWatch(code:string){
  return shapeGuideByCode[code]?.level==="watch" &&
    !(COMMON_HEALTHY_SHAPES as readonly string[]).includes(code);
}

function priority(s:ShapeRecord){
  return s.consult ? 3 : isWatch(s.code) ? 2 : s.code==="normal" ? 0 : 1;
}

// 同じ区分では recordedShapes の確認割合・確認枚数・信頼度・型番号の順を維持。
// 表示だけを最大3種に絞る。判定と相談の判断には全件を残す。
export function orderedShapes(obs:Visit){
  return recordedShapes(obs).sort((a,b)=>priority(b)-priority(a));
}

export function percentText({hitFrames:h,totalFrames:n}:NonNullable<ShapeRecord["match"]>){
  return "（"+(100*h%n?"約":"")+Math.round(100*h/n)+"％）";
}

export function shareText(match:ShapeRecord["match"]){
  return match ? match.totalFrames+"枚中"+match.hitFrames+"枚で確認"+percentText(match) : "形の記録のみ";
}

// 図と写真の読み方を短く併記。形から生活習慣や病名を推定しない。
// 詳しい背景と出典は shapeReading, ReportGuidePages, literature と共通。
// 軽い曲がり・交差 PMID 22247056、血糖との集団内の関連 PMID 37424059。
type Note = readonly [why:string,body:string,comment:string];
export const shapeComments:Record<string,Note>={
  normal:["行きと戻りの血管が先端でつながり、Ｕ字に見えます。","皮膚の表面近くまで酸素を届ける形です。","甘皮を切らずに残すと爪の根元を守れます。"],
  vessel_hardening:["曲がった部分で線が重なり、太く見えることがあります。","２型糖尿病の方のうち、血糖が高めの方に太い傾向があります。","血糖の状態は健診の血液検査が参考になります。"],
  microcirculation_onset:["先端が奥に傾くと、赤い線が細く写ることがあります。","冷えると指先の血管が縮み、白くなることがあります。","指の変色やしびれを繰り返すときは医師に相談を。"],
  allergy_prone:["根元が皮膚の奥に隠れ、先端の弧だけが見えます。","痛みや腫れのない指にも見られます。","隣の血管でも先端だけが写るかが見どころです。"],
  liver_decline:["皮膚の奥に向かう血管は、上から見ると短く写ります。","低い弧は、症状のない方にも見られます。","冷えが気になるときは左右の指の色も手がかりです。"],
  sugar_excess:["行きと戻りの線が離れると、折り返しが広がります。","血液の通りやすさには管の内側の太さが関わります。","Ｕ字の開きを無理に狭める必要はありません。"],
  lipid_excess:["外向きのカーブで、中央が横に広がって見えます。","血液が通る部分の太さと、線の間隔は別のものです。","次回は同じ場所で、広がり方を見比べられます。"],
  cardiac_decline:["縦の血管の奥にある血管の網が透けて見えます。","皮膚の下で血液を集める静脈も横に走ります。","横の線は、症状がない方にも見られます。"],
  hormone_imbalance:["皮膚の赤みや光の反射で境目がぼやけます。","爪の周りの皮膚が傷つくと赤くなることがあります。","腫れや痛みが強まるときは早めに皮膚科へ。"],
  tissue_proliferation:["細い枝がいくつも伸び、木の枝のように見えます。","指の関節の発疹や腕の上げにくさも手がかりです。","写真を医師に見せ、症状があれば一緒に相談を。"],
  deformity:["途中で向きが変わり、行きと戻りの線が重なります。","軽いねじれは、症状のない方にも見られます。","次回も同じ所で線の重なり方を比べられます。"],
  giant:["行きと戻りの両方が太く、先端も大きく見えます。","指のむくみや皮膚のつっぱりも大切な情報です。","写真を医師に見せ、指の変化も一緒に相談を。"],
  hemorrhage:["少量の血液が血管の外に出ると、点に見えます。","爪の手入れによる小さな傷でも起こります。","最近の爪の手入れや傷も含め、医師に相談を。"],
  capillary_loss:["血液が通う様子が一部写らないと、列が途切れます。","血液が通う血管が減ると、酸素が届きにくくなります。","指の痛みや傷の有無も含めて、医師に相談を。"],
  tortuous:["皮膚に沿って血管が左右に曲がりながら伸びています。","ゆるやかな曲がりは健康な方にもよく見られます。","冷えてしびれるときは、指の色も手がかりです。"],
  congestion:["近くの血管の線が重なると、帯のように濃く見えます。","冷えた指は温まると赤くなることがあります。","色の変化が続く時間は、相談のときに役立ちます。"],
  renal_decline:["同じ範囲に写る本数が少ないと、間が広く見えます。","血圧が高い方では本数が少ない傾向があります。","血圧が高い日が続くときは記録を持って内科へ。"],
  autoimmune_lupus:["血管が途中で左右に何度も曲がり、波を描きます。","指の色の変化や関節の痛みも大切な情報です。","色の変化と関節の痛みが重なるときは医師に相談を。"],
  inflammation:["周囲の皮膚が赤いと線の境目がぼやけて見えます。","爪の周りに傷があると、腫れや痛みが出ることもあります。","熱を持ったり痛みが強くなったりしたら早めに受診を。"],
  anemia:["皮膚と血管の色が近いと、赤い線が薄く見えます。","疲れや息切れが続くときは血液検査が役立ちます。","階段での息切れや疲れが続くときは内科へ。"],
  crossing:["奥と手前の線が重なり、交差して見えます。","健康な方にも見られる血管の通り方です。","流れを確かめるには同じ場所の動画が役立ちます。"],
  dilated_loop:["行きと戻りの両方が広がり、全体が太く見えます。","寒さや緊張で指の血管は縮むこともあります。","指の変色や痛みを繰り返すときは医師に相談を。"],
  corkscrew:["短い区間で何度も曲がり、線が重なります。","皮膚の変化も、医師に相談する際の手がかりです。","ひじや頭皮の赤い発疹が続くときは皮膚科へ。"],
  glomerular:["先端近くの細い血管が重なり、丸く見えます。","爪のくぼみや皮膚の赤みも手がかりになります。","爪の浮きや赤い発疹が続くときは皮膚科へ。"],
  comma:["根元が隠れ、片側のカーブだけが見えます。","痛みやしびれのない指にも見られます。","隣の血管と見比べると、向きの違いが分かります。"],
  branching_neo:["血管が伸びる途中で枝に分かれることがあります。","指のむくみや曲げにくさも大切な情報です。","医師に写真を見せ、手の動かしやすさも相談を。"],
  disarray:["爪の縁が曲がっていると、高さや向きがずれて見えます。","指の変色や傷の治り方も血の巡りの手がかりです。","指に治りにくい傷があるときは早めに医療機関へ。"],
  elongated:["血管の根元まで写ると、縦に長く見えます。","２型糖尿病の方のうち、血糖が高めの方に長い傾向があります。","血糖の状態は健診の血糖値やHbA1cが参考になります。"],
};

export function combinedComment(obs:Visit,shapes:ShapeRecord[]){
  if(shapes.length<2)return "";
  const referrals=shapes.filter(s=>s.consult);
  const watch=shapes.filter(s=>isWatch(s.code));
  const familiar=shapes.length-watch.length-referrals.length;
  const names=(items:ShapeRecord[])=>items.length>2 ? items.length+"種類の形" :
    items.map(s=>"No."+patternNumberByCode[s.code]).join("と");
  if(referrals.length)return names(referrals)+"について、次の観察を待たずに写真を医師に見せて相談しましょう。";
  if(obs.referralGiven || obs.flagHemorrhage || obs.flagGiant || obs.flagLoss || obs.flagRamified)
    return "形の種類にかかわらず、今回の写真を医師に見せて相談しましょう。";
  if(!watch.length)return "今回の"+familiar+"種類は、いずれも健康な方によく見られます。次回は同じ所で形や本数を比べられます。";
  const prefix=familiar ? "今回の"+shapes.length+"種類のうち、"+familiar+"種類はよく見られる形です。" : "";
  const target=watch.length===1 ? "No."+patternNumberByCode[watch[0]!.code]+"の「"+shapeNotes[watch[0]!.code][0]+"」" : names(watch);
  return prefix+"次回は"+target+"が同じ場所に写るかを比べます。";
}
