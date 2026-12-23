// レポートの書き方（お客様に渡す文）。
//
// 28種の形そのもの（名称・番号）は data/capillary-patterns.ts が正本で、ここでは変えない。
// ここにあるのは「その形が見られたとき、レポートに何と書くか」：
//   - 対応の目安（今の状態を保つ／継続して観察／医療機関へ相談）
//   - 見え方（画像で何が見えているか）
//   - この一覧での見方（view）：形の名前どおりの読み方。「〜の傾向として見る形です」と書く。
//     研究の裏づけがあるとは書かない（「報告」「統計」「研究」の語を使わない）。
//   - 研究で分かっていること（known）：文献で確かめた範囲だけ。無い形には書かない。
//   - 生活のヒント（tip）と、その短い言い方（action。先頭の「今回の目安」に出す）。
//
// 2026-11-29、ユーザー決定：「傾向がある・統計的に言われている、で具体的に評価したい。
// 例えばお水を、糖質を控える、とか」→ 統計のある形は known に書き、統計の無い形は
// 名前どおりの見方と具体的な生活のヒントを書く（「この一覧での見方」と分かる書き方で）。
// 文献の確認: Claude のドキュメント「毛細血管の形と関連報告の一覧(文献確認済み)」と、
// 生活習慣の調査（健康な224人、PLoS ONE 2022）。水分・糖分・脂質・塩分と形の関係を
// 調べた研究は見つかっていない（Nutrients 2024 の総説でも扱われていない）ので、
// それらは known に書かない。
//
// 書かないこと：病気だと言い切る文、「原因は〜」と言い切る文、ヒントを守れば形が変わる・
// 良くなるという文（効能の断定）。臓器の名前がつく形のヒントには、健診の数値で確かめる
// ことか、症状が続くときの相談を入れる。
// 文面は医師の確認がまだ済んでいない。変えたら REPORT_GUIDE_VERSION を上げる。

import { capillaryPatternByCode } from "./patterns";

export const REPORT_GUIDE_VERSION = "guide-2026-12-23c";

// PMID 37424059（横断研究）。比較対象は2型糖尿病の方のHbA1c別の平均長。
// アプリの分類番号そのものや、個人の血糖値・原因の推定には使わない。
export const ELONGATED_STUDY = "2型糖尿病の方を対象にした研究があります。血糖値が高めのグループで、爪の根元の毛細血管が平均して長めでした。";
export const ELONGATED_CHECK = "血糖の状態は、健診の血糖値やHbA1cで確かめましょう。";

/** 対応の目安。keep＝今の状態を保つ、watch＝継続して観察、consult＝医療機関へ相談。 */
export type FollowLevel = "keep" | "watch" | "consult";

export const FOLLOW_LEVEL_LABELS: Record<FollowLevel, string> = {
  keep: "今の状態を保つ",
  watch: "継続して観察",
  consult: "医療機関へ相談",
};

const FOLLOW_HEADLINES: Record<FollowLevel, string> = {
  keep: "今の状態を保ちましょう",
  watch: "継続して観察しましょう",
  consult: "医療機関への受診をおすすめします",
};

const LEVEL_RANK: Record<FollowLevel, number> = { keep: 0, watch: 1, consult: 2 };

export type ShapeGuide = {
  level: FollowLevel;
  /** 見え方。 */
  seen: string;
  /** この一覧での見方（名前どおりの読み方）。 */
  view: string;
  /** 研究で分かっていること（文献で確かめた範囲。無い形には書かない）。 */
  known?: string;
  /** 生活のヒント（具体的に。流れる文で）。 */
  tip: string;
  /** ヒントの短い言い方（「今回の目安」に出す）。医療機関へ相談の形には付けない。 */
  action?: string;
};

const LENGTH_VARIES = "ループの長さは、人によって幅があります。";
const DILATED_HEALTHY = "健康な方でも3割ほどに見られます。";
const LIFESTYLE_KNOWN =
  "健康な方の調査では、睡眠・たばこ・お酒の習慣と毛細血管の形に関わりがあると報告されています。";
const CONSULT_VIEW = "医療機関で確かめておきたい形です。";
const CONSULT_TIP = "このレポートを持って、一度医療機関に相談しましょう。";

export const shapeGuideByCode: Record<string, ShapeGuide> = {
  normal: {
    level: "keep",
    seen: "まっすぐなヘアピン型のループが、そろって並んでいます。",
    view: "血のめぐりが整っている状態として見る形です。",
    known: "標準とされる形です。",
    tip: "今の食事・睡眠・運動のリズムを、そのまま続けましょう。",
    action: "今の生活リズムを続ける",
  },
  vessel_hardening: {
    level: "watch",
    seen: "太めで、くねりのあるループが見られます。",
    view: "血管の壁が硬くなり始めた傾向として見る形です。",
    known:
      "太めのループは、糖尿病のある方や、心臓・血管の病気の危険因子を持つ方に多いと報告されています。うねりは健康な方にもよく見られ、年齢とともに増えます。",
    tip: "塩分と脂っこい食事を控えめにし、歩く時間を増やしましょう。健診の血圧とコレステロールの数値も、あわせて確かめておきましょう。",
    action: "塩分と脂っこい食事を控えめに",
  },
  microcirculation_onset: {
    level: "watch",
    seen: "先のほうが細くなったループが見られます。",
    view: "指先まで血がめぐりにくくなり始めた傾向として見る形です。",
    tip: "湯船につかって体を温め、手足を動かす時間を増やしましょう。水分は、のどが渇く前にこまめにとりましょう。",
    action: "体を温めて、水分をこまめに",
  },
  allergy_prone: {
    level: "watch",
    seen: "ループの先端だけが写り、根もとのほうは写っていません。",
    view: "アレルギーが出やすい体質の傾向として見る形です。",
    known: "皮膚の状態や撮り方によっても、このように写ることがあります。",
    tip: "睡眠を十分にとり、花粉やほこりなど反応が出やすいものを避ける工夫をしましょう。手指の保湿も続けましょう。",
    action: "睡眠を十分に",
  },
  liver_decline: {
    level: "watch",
    seen: "短く、低い弧を描くループが見られます。",
    view: "肝臓に負担がかかっている傾向として見る形です。",
    known: LENGTH_VARIES,
    tip: "お酒の量を減らして休肝日をつくり、夜遅い食事を控えましょう。健診の肝機能の数値も、あわせて確かめておきましょう。",
    action: "お酒を減らして休肝日を",
  },
  sugar_excess: {
    level: "watch",
    seen: "広がったループが多く見られます。",
    view: "糖分をとり過ぎている傾向として見る形です。",
    known: `太めのループは、糖尿病のある方に多いと報告されています。${DILATED_HEALTHY}`,
    tip: "甘い飲み物と間食を減らし、食事は野菜から食べ始めてみましょう。健診の血糖の数値も、あわせて確かめておきましょう。",
    action: "甘い飲み物と間食を減らす",
  },
  lipid_excess: {
    level: "watch",
    seen: "横に広がったループが見られます。",
    view: "脂質をとり過ぎている傾向として見る形です。",
    known: `太めのループは、心臓・血管の病気の危険因子を持つ方に多いと報告されています。${DILATED_HEALTHY}`,
    tip: "揚げ物や脂身の多い肉を減らし、魚と野菜を増やしましょう。健診の中性脂肪とコレステロールの数値も、あわせて確かめておきましょう。",
    action: "揚げ物と脂身を減らす",
  },
  cardiac_decline: {
    level: "watch",
    seen: "ループの奥に、横向きに走る血管が見えます。",
    view: "心臓が血を送り戻す力が弱っている傾向として見る形です。",
    known: "横向きの血管は、健康な方でも3割ほどで見えます。",
    tip: "塩分を控えめにし、無理のない範囲で歩く時間をつくりましょう。動悸や息切れが続くときは、医療機関に相談しましょう。",
    action: "塩分を控えめに",
  },
  hormone_imbalance: {
    level: "watch",
    seen: "ループのまわりに、にじんだような色が見られます。",
    view: "ホルモンのバランスが乱れている傾向として見る形です。",
    known: "にじんだような色は、指先をぶつけたときや、爪まわりのお手入れのあとにも見られます。",
    tip: "寝る時間と起きる時間をそろえ、睡眠をしっかりとりましょう。体を冷やさない服装も心がけましょう。",
    action: "寝る時間と起きる時間をそろえる",
  },
  tissue_proliferation: {
    level: "consult",
    seen: "枝分かれして、木の枝のように見えるループがあります。",
    view: CONSULT_VIEW,
    tip: CONSULT_TIP,
  },
  deformity: {
    level: "watch",
    seen: "一部に、ねじれた形のループが見られます。",
    view: "血管の弾力が弱ってきた傾向として見る形です。",
    known: `軽いねじれは、健康な方にもよく見られます。${LIFESTYLE_KNOWN}`,
    tip: "睡眠不足を続けないようにし、たばこを吸う方は本数を減らしましょう。",
    action: "睡眠不足を続けない",
  },
  giant: {
    level: "consult",
    seen: "ほかよりもとくに太いループが見られます。",
    view: CONSULT_VIEW,
    known: "健康な方では、ほとんど見られない形です。",
    tip: CONSULT_TIP,
  },
  hemorrhage: {
    level: "consult",
    seen: "ループのそばに、小さな点のような色が見られます。",
    view: CONSULT_VIEW,
    known: "指先をぶつけたときや、爪まわりのお手入れのあとにも見られます。",
    tip: CONSULT_TIP,
  },
  capillary_loss: {
    level: "consult",
    seen: "ループの並びに、空いたところが見られます。",
    view: CONSULT_VIEW,
    known: "はっきりした空白は、健康な方ではほとんど見られません。",
    tip: CONSULT_TIP,
  },
  tortuous: {
    level: "watch",
    seen: "ゆるやかにうねるループが見られます。",
    view: "血圧の負担が血管にかかっている傾向として見る形です。",
    known:
      "うねる形は、糖尿病のある方に多いと報告されています。健康な方でも4割ほどに見られ、年齢とともに増えます。",
    tip: "塩分を控えめにし、甘い飲み物と間食を減らしましょう。歩く時間を増やし、健診の血圧と血糖の数値も、あわせて確かめておきましょう。",
    action: "塩分を控えめに",
  },
  congestion: {
    level: "watch",
    seen: "太く、色の濃いループが、つまって並んでいます。",
    view: "血の戻りが悪く、めぐりが滞っている傾向として見る形です。",
    tip: "長く座り続けず、1時間に一度は立って、足首やふくらはぎを動かしましょう。湯船につかって体を温め、水分もこまめにとりましょう。",
    action: "こまめに立って体を動かす",
  },
  renal_decline: {
    level: "watch",
    seen: "細めのループが、間をあけて並んでいます。",
    view: "腎臓の働きが弱っている傾向として見る形です。",
    known:
      "本数の少なさは、高血圧・慢性腎臓病・糖尿病のある方で報告されています。本数は、測る場所や機器によっても変わります。",
    tip: "塩分を控えめにしましょう。健診の腎機能（クレアチニン・尿たんぱく）と血圧の数値も、あわせて確かめておきましょう。",
    action: "塩分を控えめに",
  },
  autoimmune_lupus: {
    level: "watch",
    seen: "長く伸びて、大きくうねるループが見られます。",
    view: "免疫のバランスが乱れている傾向として見る形です。",
    known: "うねる形は、健康な方にもよく見られます。",
    tip: "睡眠と休養を十分にとり、疲れをためないようにしましょう。関節のこわばりや発疹が続くときは、医療機関に相談しましょう。",
    action: "睡眠と休養を十分に",
  },
  inflammation: {
    level: "watch",
    seen: "広がったループと、そのまわりににじんだような色が見られます。",
    view: "体のどこかで炎症が起きている傾向として見る形です。",
    tip: "無理をせず体を休め、睡眠を十分にとりましょう。熱や痛み、腫れが続くときは、医療機関に相談しましょう。",
    action: "無理をせず体を休める",
  },
  anemia: {
    level: "watch",
    seen: "色がうすく、細いループが見られます。",
    view: "血が薄くなっている傾向として見る形です。",
    tip: "赤身の肉や魚、小松菜など、鉄分を含む食品を食事に加えましょう。めまいや息切れが続くときは、医療機関に相談しましょう。",
    action: "鉄分を含む食品を加える",
  },
  crossing: {
    level: "watch",
    seen: "ループどうしが交差して見えるところがあります。",
    view: "血管が長く伸びてきた変化として見る形です。",
    known: "健康な方にもよく見られる形です。",
    tip: "今の生活を続けながら、次回も同じ条件で形を比べましょう。",
    action: "今の生活を続ける",
  },
  dilated_loop: {
    level: "watch",
    seen: "全体にやや太めのループが見られます。",
    view: "血管の緊張がゆるんでいる傾向として見る形です。",
    known: `太めのループは、糖尿病のある方や、心臓・血管の病気の危険因子を持つ方に多いと報告されています。${DILATED_HEALTHY}`,
    tip: "甘い飲み物と間食を減らし、歩く時間を増やしましょう。健診の血糖と血圧の数値も、あわせて確かめておきましょう。",
    action: "甘い飲み物と間食を減らす",
  },
  corkscrew: {
    level: "watch",
    seen: "細かく、らせんのようにねじれたループが見られます。",
    view: "血管が伸びてねじれてきた傾向として見る形で、血圧が高めの時期と重なりやすいと見ます。",
    tip: "塩分を控えめにし、健診や家庭で測る血圧の数値を確かめましょう。",
    action: "塩分を控えめに",
  },
  glomerular: {
    level: "watch",
    seen: "先が丸く巻いた、糸玉のようなループが見られます。",
    view: "先端の血管が、巻くように伸びてきた変化として見る形です。",
    known: LIFESTYLE_KNOWN,
    tip: "睡眠を十分にとり、たばことお酒を控えめにしましょう。次回は、範囲が広がっていないかを比べます。",
    action: "睡眠を十分に",
  },
  comma: {
    level: "watch",
    seen: "短く、軽く曲がったループが並んでいます。",
    view: "指先まで血がめぐりにくい傾向として見る形です。",
    known: LENGTH_VARIES,
    tip: "湯船につかって体を温め、手足を動かす時間を増やしましょう。水分もこまめにとりましょう。",
    action: "体を温めて、手足を動かす",
  },
  branching_neo: {
    level: "consult",
    seen: "途中から枝が出て、分かれているループがあります。",
    view: CONSULT_VIEW,
    tip: CONSULT_TIP,
  },
  disarray: {
    level: "watch",
    seen: "ループの向きや間隔に、ばらつきが見られます。",
    view: "場所によって血管の育ち方に差が出ている変化として見る形です。",
    known: LIFESTYLE_KNOWN,
    tip: "睡眠を十分にとり、たばことお酒を控えめにしましょう。次回は、並びの整い具合を比べます。",
    action: "たばことお酒を控えめに",
  },
  elongated: {
    level: "watch",
    seen: "縦に長く見える毛細血管がありました。",
    view: "爪の根元で血管の折り返しが縦に長く見えるかを見ます。",
    known: ELONGATED_STUDY,
    tip: ELONGATED_CHECK,
    action: "健診の血糖値を確認",
  },
};

/**
 * レポートの最初に出す、毛細血管についての短い説明（指先だけの話に見えないようにするため。
 * 2026-11-29、ユーザーの希望）。数字は、元の論文で確かめられたことだけを書く。
 * - 長さ：よく言われる「10万km・地球2周半」は、クローグ（1922年）の試算。見直しをした論文
 *   （Poole ほか 2021、Comp Biochem Physiol A 253:110852。本文を確認）によると、クローグは
 *   毛細血管の密度を 2,000本/mm²（人の筋肉の実測は約300本/mm²）、筋肉の量を 50kg
 *   （ふつうは約23kg）として計算していた。この論文は、計算し直した長さそのものは書いていない。
 *   クローグと同じ式（密度×筋肉の体積）に新しい値を入れると、筋肉の毛細血管だけで約7,000km
 *   （こちらで計算した値）。
 * - 解説記事や動画に出てくる「約9,000〜19,000km」は、上の論文が出典とされているが、
 *   論文の本文にはこの数字が無かった（2026-11-29 に確認）。確かめられないので書かない。
 * - 「血管全体の何%が毛細血管」も書かない（ユーザーの案）。80%・95%・9割以上・99% と資料ごとに
 *   数字が違い、どれも「10万km」の話と一緒に出てきて、元の出典が示されていない。
 * - 代わりに、生理学の標準の教科書（Guyton and Hall『Textbook of Medical Physiology』）にある
 *   数字を書く：全身の毛細血管は約100億本、ほとんどの細胞は毛細血管から20〜30マイクロメートル
 *   （0.02〜0.03mm）以内にある。長さは、確定した数字が無いので書かない。
 * - 指先と全身：糖尿病のある方の研究で、指先の毛細血管の変化が、目（網膜）や腎臓の細い血管の
 *   変化と関わっていたという報告がある（網膜症は12研究・1,349人をまとめた分析）。
 *   「指先と体の中が同じ状態」とは言い切らず、「手がかりになる」と書く。
 */
export const CAPILLARY_INTRO =
  "毛細血管は、体じゅうの細胞に酸素と栄養を届けている、いちばん細い血管です。全身に約100億本あり、ほとんどの細胞は毛細血管から0.03mm以内にあります。爪の生えぎわは、その毛細血管を皮膚の上からそのまま見られる数少ない場所です。指先の毛細血管の変化が、目や腎臓の細い血管の変化と関わっていたという研究報告もあり、指先は全身の毛細血管の様子を知る手がかりになります。";

export type ReportGuideInput = {
  /** 選ばれた形（28種のコード）。 */
  patterns: string[];
  /** 立っている臨床フラグの呼び名（「巨大毛細血管あり」など）。 */
  flagLabels: string[];
  /** 今回の本数（1mmあたり）。 */
  density: number | null;
  /** 自動検出だけで、計測を確定していない画像。評価には使わない。 */
  pendingTips?: boolean;
  /** 前回の本数。前回の観察が無い・本数の記録が無いときは null。 */
  prevDensity: number | null;
  /** 撮影の条件が前回とそろっているか（そろっていないときは、差を書かない）。 */
  comparable: boolean;
  comparisonUnverified?: boolean;
};

export type ReportGuide = {
  level: FollowLevel;
  /** いちばん大きく出す一言。 */
  headline: string;
  /** 目安の説明（流れる文章）。 */
  text: string;
};

const num = (v: number) => String(Math.round(v * 10) / 10);

function densitySentence(input: ReportGuideInput): string {
  const { density, prevDensity, comparable } = input;
  if (density == null && input.pendingTips)
    return "画像から血管の先端候補を検出しました。数える範囲や位置が未確認のため、1mmあたりの本数は未確定です。";
  if (density == null)
    return "本数は今回数えていません。次回は本数も数えて、比べる基準にします。";
  if (prevDensity == null)
    return `本数は1mmあたり${num(density)}本でした。次回から、この数字と比べます。`;
  if (input.comparisonUnverified)
    return "今回確認した本数は1mmあたり" + num(density) + "本です。次回は同じ位置と撮影条件で確認しましょう。";
  if (!comparable)
    return `本数は1mmあたり${num(density)}本でした（前回は${num(prevDensity)}本。撮影の条件が前回と異なります）。`;
  const diff = Math.round((density - prevDensity) * 10) / 10;
  if (diff === 0) return `本数は1mmあたり${num(density)}本で、前回と同じでした。`;
  return `本数は1mmあたり${num(density)}本で、前回の${num(prevDensity)}本から${num(Math.abs(diff))}本${diff > 0 ? "増えました" : "減りました"}。`;
}

/**
 * レポートの先頭に出す「今回の目安」を組み立てる。
 * 目安は、選ばれた形と臨床フラグのうち、いちばん重いものに合わせる。
 * 本数の変化は事実だけを書き、良し悪しの言葉は足さない。
 */
export function buildReportGuide(input: ReportGuideInput): ReportGuide {
  const known = input.patterns.filter((code) => shapeGuideByCode[code] && capillaryPatternByCode[code]);
  const nameOf = (code: string) => `「${capillaryPatternByCode[code]!.name}」`;
  const consultCodes = known.filter((code) => shapeGuideByCode[code]!.level === "consult");

  let level: FollowLevel = known.length > 0 ? "keep" : "watch";
  for (const code of known) {
    const l = shapeGuideByCode[code]!.level;
    if (LEVEL_RANK[l] > LEVEL_RANK[level]) level = l;
  }
  if (input.flagLabels.length > 0) level = "consult";
  // 本数が3本/mm以下（評価F）のときは、形が正常でも「今の状態を保ちましょう」にしない（2026-12-12）。
  if (level === "keep" && input.density != null && Math.round(input.density * 10) / 10 <= 3) level = "watch";

  const parts: string[] = [];
  if (level === "consult") {
    if (known.length > 0) parts.push(`今回は${known.map(nameOf).join("")}に近い形が見られました。`);
    parts.push(
      consultCodes.length > 0
        ? `このうち${consultCodes.map(nameOf).join("")}は、医療機関で確かめておきたい形です。このレポートをお持ちのうえ、一度ご相談ください。`
        : `医療機関で確かめておきたい所見（${input.flagLabels.join("、")}）が記録されました。このレポートをお持ちのうえ、一度ご相談ください。`,
    );
    parts.push(densitySentence(input));
    parts.push("あわせて、観察を続けて変化を記録していきます。");
  } else if (level === "keep") {
    parts.push("今回は、まっすぐなヘアピン型がそろって並ぶ、標準とされる形でした。");
    parts.push(densitySentence(input));
    parts.push("今の生活のリズムを続けながら、記録を重ねていきます。");
  } else {
    // 受診をすすめる形が無いことは、下の「臨床フラグ：なし」で分かるので、ここには書かない。
    if (known.length > 0) parts.push(`今回は${known.map(nameOf).join("")}に近い形が見られました。`);
    // 続けて見ていく理由は、すぐ下に出す次回の文（同じ条件で観察し、変化を比べる）に任せる。
    parts.push(densitySentence(input));
    // 生活のヒントは、形ごとの短い言い方を3つまで（同じものは1回だけ。正常の分は入れない）。
    const actions = [
      ...new Set(
        known
          .filter((code) => shapeGuideByCode[code]!.level === "watch")
          .map((code) => shapeGuideByCode[code]!.action)
          .filter((a): a is string => Boolean(a)),
      ),
    ].slice(0, 3);
    if (actions.length > 0)
      parts.push(`生活では、まず${actions.map((a) => `「${a}」`).join("")}から始めてみましょう。`);
  }
  return { level, headline: FOLLOW_HEADLINES[level], text: parts.join("") };
}
