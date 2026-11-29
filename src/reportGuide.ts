// レポートの書き方（お客様に渡す文）。
//
// 28種の形そのもの（名称・番号）は data/capillary-patterns.ts が正本で、ここでは変えない。
// ここにあるのは「その形が見られたとき、レポートに何と書くか」だけ：
//   - 対応の目安（今の状態を保つ／継続して観察／医療機関へ相談）
//   - 見え方（画像で何が見えているか）
//   - 分かっていること（文献で確かめられた範囲。確かめられていないことは、そのとおりに書く）
//
// 文面のもとは Claude のドキュメント「毛細血管の形と関連報告の一覧(文献確認済み)」の
// 「レポートに書ける文面案」。臓器や体質と結びつける文、「原因」と言い切る文は書かない
// （名前どおりの裏づけが文献で確認できていないため）。病名も書かない。
// 文面は医師の確認がまだ済んでいない。変えたら REPORT_GUIDE_VERSION を上げる。

import { capillaryPatternByCode } from "./patterns";

export const REPORT_GUIDE_VERSION = "guide-2026-11-29";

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
  /** 分かっていること。 */
  known: string;
};

/** 体の状態との関わりが、文献で確かめられていない形に書く文。 */
const NOT_YET_KNOWN =
  "この形と体の状態との関わりは、研究でまだ確かめられていません。続けて観察して、変化を見ていく形です。";
const LENGTH_VARIES = "ループの長さには個人差があります。";

export const shapeGuideByCode: Record<string, ShapeGuide> = {
  normal: {
    level: "keep",
    seen: "まっすぐなヘアピン型のループが、そろって並んでいます。",
    known: "標準とされる形です。",
  },
  vessel_hardening: {
    level: "watch",
    seen: "太めで、くねりのあるループが見られます。",
    known: "うねる形も、やや太めの形も、健康な方に珍しくない形です。うねる形は年齢とともに増えます。",
  },
  microcirculation_onset: {
    level: "watch",
    seen: "先のほうが細くなったループが見られます。",
    known: NOT_YET_KNOWN,
  },
  allergy_prone: {
    level: "watch",
    seen: "ループの先端だけが写り、根もとのほうは写っていません。",
    known: "皮膚の状態や撮り方によって、このように写ることがあります。次回は撮影の条件を整えて、もう一度観察します。",
  },
  liver_decline: {
    level: "watch",
    seen: "短く、低い弧を描くループが見られます。",
    known: LENGTH_VARIES,
  },
  sugar_excess: {
    level: "watch",
    seen: "広がったループが多く見られます。",
    known: "やや太めのループは、健康な方にも珍しくない形です。",
  },
  lipid_excess: {
    level: "watch",
    seen: "横に広がったループが見られます。",
    known: "やや太めのループは、健康な方にも珍しくない形です。",
  },
  cardiac_decline: {
    level: "watch",
    seen: "ループの奥に、横向きに走る血管が見えます。",
    known: "健康な方の3割ほどで見える血管です。",
  },
  hormone_imbalance: {
    level: "watch",
    seen: "ループのまわりに、にじんだような色が見られます。",
    known: "指先をぶつけたときや、爪まわりのお手入れのあとにも見られます。次回も残っているかを見ます。",
  },
  tissue_proliferation: {
    level: "consult",
    seen: "枝分かれして、木の枝のように見えるループがあります。",
    known: "医療機関で確かめておきたい形です。",
  },
  deformity: {
    level: "watch",
    seen: "一部に、ねじれた形のループが見られます。",
    known: "軽いねじれは、健康な方にもよく見られます。",
  },
  giant: {
    level: "consult",
    seen: "ほかよりもとくに太いループが見られます。",
    known: "健康な方ではほとんど見られないため、医療機関で確かめておきたい形です。",
  },
  hemorrhage: {
    level: "consult",
    seen: "ループのそばに、小さな点のような色が見られます。",
    known: "指先をぶつけたときや、爪まわりのお手入れのあとにも見られますが、医療機関で確かめておくと安心です。",
  },
  capillary_loss: {
    level: "consult",
    seen: "ループの並びに、空いたところが見られます。",
    known: "はっきりした空白は健康な方ではほとんど見られないため、医療機関で確かめておきたい形です。",
  },
  tortuous: {
    level: "watch",
    seen: "ゆるやかにうねるループが見られます。",
    known: "健康な方にもよく見られ、年齢とともに増える形です。",
  },
  congestion: {
    level: "watch",
    seen: "太く、色の濃いループが、つまって並んでいます。",
    known: NOT_YET_KNOWN,
  },
  renal_decline: {
    level: "watch",
    seen: "細めのループが、間をあけて並んでいます。",
    known: "本数は、測る場所や機器によっても変わります。同じ条件で測った前回との比較を目安にします。",
  },
  autoimmune_lupus: {
    level: "watch",
    seen: "長く伸びて、大きくうねるループが見られます。",
    known: `うねる形は、健康な方にもよく見られます。${LENGTH_VARIES}`,
  },
  inflammation: {
    level: "watch",
    seen: "広がったループと、そのまわりににじんだような色が見られます。",
    known: "やや太めのループは、健康な方にも珍しくありません。にじんだような色は、指先をぶつけたあとなどにも見られます。",
  },
  anemia: {
    level: "watch",
    seen: "色がうすく、細いループが見られます。",
    known: NOT_YET_KNOWN,
  },
  crossing: {
    level: "watch",
    seen: "ループどうしが交差して見えるところがあります。",
    known: "健康な方にもよく見られる形です。",
  },
  dilated_loop: {
    level: "watch",
    seen: "全体にやや太めのループが見られます。",
    known: "健康な方にも珍しくない形です。",
  },
  corkscrew: {
    level: "watch",
    seen: "細かく、らせんのようにねじれたループが見られます。",
    known: NOT_YET_KNOWN,
  },
  glomerular: {
    level: "watch",
    seen: "先が丸く巻いた、糸玉のようなループが見られます。",
    known: NOT_YET_KNOWN,
  },
  comma: {
    level: "watch",
    seen: "短く、軽く曲がったループが並んでいます。",
    known: LENGTH_VARIES,
  },
  branching_neo: {
    level: "consult",
    seen: "途中から枝が出て、分かれているループがあります。",
    known: "医療機関で確かめておきたい形です。",
  },
  disarray: {
    level: "watch",
    seen: "ループの向きや間隔に、ばらつきが見られます。",
    known: NOT_YET_KNOWN,
  },
  elongated: {
    level: "watch",
    seen: "長めのループが見られます。",
    known: LENGTH_VARIES,
  },
};

export type ReportGuideInput = {
  /** 選ばれた形（28種のコード）。 */
  patterns: string[];
  /** 立っている臨床フラグの呼び名（「巨大毛細血管あり」など）。 */
  flagLabels: string[];
  /** 今回の本数（1mmあたり）。 */
  density: number | null;
  /** 前回の本数。前回の観察が無い・本数の記録が無いときは null。 */
  prevDensity: number | null;
  /** 撮影の条件が前回とそろっているか（そろっていないときは、差を書かない）。 */
  comparable: boolean;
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
  if (density == null)
    return "本数は今回数えていません。次回は本数も数えて、比べる基準にします。";
  if (prevDensity == null)
    return `本数は1mmあたり${num(density)}本でした。次回から、この数字と比べます。`;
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
    if (known.length > 0) {
      parts.push(`今回は${known.map(nameOf).join("")}に近い形が見られました。`);
      parts.push("受診をおすすめする形は、今回は記録されていません。");
    }
    // 続けて見ていく理由は、すぐ下に出す次回の文（同じ条件で観察し、変化を比べる）に任せる。
    parts.push(densitySentence(input));
  }
  return { level, headline: FOLLOW_HEADLINES[level], text: parts.join("") };
}
