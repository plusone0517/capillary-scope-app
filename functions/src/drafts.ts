/**
 * レポートの文章の下書き（血管・肌・頭皮）の指示と、書き直しの手順。
 * index.ts（Functions）と、本物のAIで試す台本（scripts/aiTest.mjs）の両方から使う。
 * firebase-admin を初期化しないこと（台本から読み込むため）。
 */
import { callAi } from "./aiProviders";
import { DRAFT_RULES_VERSION, findBannedPhrases, rewriteInstruction } from "./draftRules";
import { siteCareRules } from "./siteCare";

/** 下書き文の最大文字数（応答が長くなりすぎた場合の切り捨て）。 */
export const MAX_DRAFT_LENGTH = 1200;
/** 高精度（くわしい指示）の下書きの最大文字数。 */
export const MAX_SUPER_DRAFT_LENGTH = 2000;

export const cleanList = (raw: unknown, max: number, len: number): string[] =>
  Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, max).map((x) => x.slice(0, len))
    : [];

export interface DraftReportPatternInput {
  code: string;
  name: string;
  /** 形の特徴。 */
  feature: string;
  /** 原因。 */
  why: string;
  /** 重なりやすい症状。 */
  symptoms: string;
  /** 未病の見方。 */
  mibyo: string;
  /** レポートの説明（src/reportGuide.ts）：目安・見え方・この一覧での見方・研究で分かっていること・生活のヒント。 */
  level?: string;
  seen?: string;
  view?: string;
  known?: string;
  tip?: string;
}

/**
 * 標準（推奨）のレポート文の指示の版。変えたら上げる（2026-12-12a：28種の旧い説明（原因・症状・未病）を渡すのをやめ、
 * レポートと同じ説明（目安・見え方・この一覧での見方・研究で分かっていること・生活のヒント）を渡す。結論から書く順を決めた。12-12b：見られた形は、どれも正式名称で1回は書く。本物のAIの試験で、推奨が1つの名前を落としたため。12-12c：今回の評価（A〜F）と区切りを渡し、評価の文字とその理由を書かせる。ユーザーの指示「評価の根拠をコメントにいれて」）。
 */
export const DRAFT_PROMPT_VERSION = "draft-2026-12-12c";

export function buildDraftPrompt(input: {
  fingerLabel: string;
  densityPerMm: number | null;
  flowLabel: string | null;
  colorLabel: string | null;
  patterns: DraftReportPatternInput[];
  clinicalFlags: string[];
  changeVsPrevLabel: string | null;
  compareNotes?: string[];
  /** 今回の評価（A〜F）と区切り。src/capillaryGrades.ts の capillaryGradeLines。 */
  grades?: string[];
}): string {
  const lines: string[] = [];
  const grades = input.grades ?? [];
  const compare = input.compareNotes ?? [];
  lines.push("次は、爪の生え際（爪郭）の毛細血管の観察で記録された結果です。");
  if (input.fingerLabel) lines.push(`観察した指：${input.fingerLabel}`);
  if (input.densityPerMm != null) lines.push(`本数：1mmあたり${input.densityPerMm}本`);
  if (input.flowLabel) lines.push(`流れの印象：${input.flowLabel}`);
  if (input.colorLabel) lines.push(`色の印象：${input.colorLabel}`);
  lines.push(
    input.changeVsPrevLabel
      ? `前回との変化：${input.changeVsPrevLabel}`
      : "前回との変化：初回です（前回のこと・比べられないことには、ふれないでください）。",
  );
  if (compare.length > 0) {
    lines.push("前回の画像と今回の画像を見比べて分かった違い：");
    for (const c of compare) lines.push(`  ・${c}`);
  }
  lines.push(
    input.clinicalFlags.length > 0
      ? `医療機関で確かめたい所見：${input.clinicalFlags.join("、")}`
      : "医療機関で確かめたい所見：なし",
  );
  if (grades.length > 0) {
    lines.push("今回の評価（A〜F の6段階。A がいちばん上。かっこの中は、今回の中身と、その評価の区切り）：");
    for (const g of grades) lines.push(`  ・${g}`);
  }
  if (input.patterns.length > 0) {
    lines.push("見られた形と、それぞれの手がかり：");
    input.patterns.forEach((p, i) => {
      lines.push(`${i + 1}. ${p.name}（目安：${p.level || "継続して観察"}）`);
      lines.push(`   見え方：${p.seen || p.feature || "記録なし"}`);
      if (p.view) lines.push(`   この一覧での見方：${p.view}`);
      if (p.known) lines.push(`   研究で分かっていること：${p.known}`);
      if (p.tip) lines.push(`   生活のヒント：${p.tip}`);
    });
  } else {
    lines.push("見られた形：記録なし");
  }
  lines.push("");
  lines.push("この結果をもとに、レポートに載せる「所見のまとめ」と「アドバイス」の下書きを作ってください。");
  lines.push(
    "summary（所見のまとめ）：4〜6文の流れる文章。はじめの1文で結論（医療機関で確かめたい所見があれば受診をおすすめする、継続して観察の形があれば継続して観察しましょう、どちらも無ければ今の状態を保ちましょう）。次に本数と前回との変化を事実として。次に見られた形を、目安の重いものから、見え方 → この一覧での見方の順に。この一覧での見方は「〜の傾向として見る形です」と言い切らずに書きます。研究で分かっていることは、手がかりに書いてあるものだけを「研究では〜と報告されています」の形で書きます。",
  );
  lines.push(
    "advice（アドバイス）：3〜4文の流れる文章。見られた形の生活のヒントを土台に、この方の結果とのつながりが強いものから、生活の工夫を具体的に書きます。開始を急がせたり期限を決めたりせず、ご本人が選べる言葉で伝えます。受診が必要な場合の案内は明確に書きます。手がかりに無い食品・栄養素・健康法は持ち込みません。臓器の名前がつく形があるときは、健康診断の数値で確かめておくことを1文入れます。",
  );
  if (grades.length > 0) {
    lines.push(
      "summary の中で、本数と形を書くところに、今回の評価の文字（A〜F）と、その文字になった理由を1文ずつ入れます（例：「本数は1mmあたり6.4本で、評価はCです。7本以上が目安とされる中で、6本台にあたります。」「形の整いはCです。継続して見たい形が1種類見られたためです。」）。理由は、今回の中身と区切りに書いてあることだけで書きます。",
    );
  }
  if (input.clinicalFlags.length > 0) {
    lines.push("医療機関で確かめたい所見があるので、advice のはじめに、このレポートを持って医療機関に相談することを穏やかにすすめてください。");
  }
  lines.push("必ず守ること：「原因は〜」と言い切らない。「治る」「改善」「良くなる」「効果」「予防」のような結果を約束する言い方をしない。見られた形は、どれも正式名称で1回は名前を書く（見え方だけで済ませない）。入力に無い数値・研究を作らない。撮り方（ピント・明るさ・反射）のことは書かない。");
  lines.push('出力は次の形式の JSON のみとしてください: {"summary": "所見のまとめ", "advice": "アドバイス"}');
  return lines.join("\n");
}

/** 標準（推奨）の血管のレポート文の system。 */
export const CAPILLARY_DRAFT_SYSTEM = [
  "あなたは自由診療クリニックの毛細血管観察レポートの下書きを作るアシスタントです。",
  "文体は、一般の人に向けた平易な日本語で、クリニックの案内のような信頼感のある落ち着いた言い回しにしてください。",
  "summary も advice も、箇条書きではなく、流れる文章で書いてください。見出しや記号での区切りは入れないでください。",
  "独自の比喩や凝った言い回しは使わないでください。",
  "否定的な言い方や、注意書き・免責のような注記は書かないでください。",
  "これは観察の記録と生活アドバイスです。診断や病名の断定、治療や製品の効能の断定はしないでください。入力にない数値や事実を作らないでください。",
  "「血行を促す」「血流が良くなる」「巡りが良くなる」「改善する」のような、行動で体の働きが変わると約束する言い方はしないでください。行動は、行動そのものだけを書きます。",
].join("\n");

/** 標準（推奨）の肌・頭皮のコメントの system。 */
export const SITE_DRAFT_SYSTEM =
  "あなたは、肌と頭皮の観察結果を、お客様に分かりやすく伝える担当者です。結果にもとづいて具体的に書き、診断や効能の断定はしません。";

export interface SiteDraftSite {
  name: string;
  grades: string[];
  findings: string[];
  tendency: string;
}

/** 場所ごとの結果を、指示に渡す行にする。 */
export function siteDraftLines(sites: SiteDraftSite[]): string[] {
  return sites.map(
    (site) =>
      `■${site.name}\n  評価：${site.grades.join("、") || "なし"}\n  見えたこと：${site.findings.join(" ") || "なし"}\n  傾向：${site.tendency || "なし"}`,
  );
}

/** 標準（推奨）の肌・頭皮のコメントの指示。 */
export function buildSiteDraftPrompt(input: {
  target: "skin" | "scalp";
  lines: string[];
  changes: string[];
  hasPrevious: boolean;
  /** 評価した項目の、A〜F の見方（src/gradeBasis.ts）。 */
  basis?: string[];
}): string {
  const { target, lines, changes, hasPrevious } = input;
  const basis = input.basis ?? [];
  const what = target === "skin" ? "肌" : "頭皮";
  return [
    `マイクロスコープで${what}を観察した結果です。お客様にお渡しするレポートのコメントを書いてください。`,
    ...lines,
    "評価は A〜F の6段階です（A がいちばん上、F がいちばん下。かっこの中は、その段階の見え方）。D・E・F と、頭皮の黄み・赤みを「目立つ点」とします。",
    ...(basis.length > 0 ? ["項目ごとの評価の見方：", ...basis.map((b) => `  ・${b}`)] : []),
    changes.length > 0
      ? `前回から変わった項目：${changes.join(" / ")}`
      : hasPrevious
        ? "前回と比べて、段階が変わった項目はありませんでした。"
        : "（初回のため前回との比較はありません。コメントの中で、前回のこと・比較できないことには一切ふれないでください。）",
    "",
    "summary（今回の所見）: 4〜6文の流れる文章。次の順に書きます。",
    "  1. はじめの1文で結論を伝えます。目立つ点が無ければ「今の状態を保ちましょう」、あれば「続けて見ていきましょう」の趣旨。",
    "  2. 目立つ点のある場所ごとに、評価の文字（A〜F）と見えたことを使って、どこに何がどう見えたかを書きます。評価の文字を書くときは、その文字にした理由（何がどのくらい見えたか、評価の見方のどこに当たるか）を同じ文か次の文で書きます。",
    "  3. 場所どうしの違いがあれば1文で（例：Tゾーンは毛穴が目立ち、Uゾーンは乾燥のサインが見られました）。目立たなかった項目は、評価の文字だけを添えて、まとめて1文で軽くふれる程度にします（例：キメと赤みはBでした）。",
    "  4. 前回から変わった項目があれば、その事実だけを書きます（良し悪しの評価はしません）。",
    "advice（お手入れの提案）: 2〜3件。それぞれ1〜2文で、「〜しましょう」「〜がおすすめです」の提案の言い方にします。",
    ...siteCareRules(target),
    "",
    "書き方の決まり：",
    "- 「画像から判断できない」「読み取れない」「記録がない」のような、できなかったことの説明は書かないでください。撮り方（ピント・明るさ・反射）のことも書きません。",
    "- 病名や、病気がある・ないの判断、原因の言い切りは書かないでください。",
    "- 「治る」「改善」「良くなる」「効果」「予防」「老化」「炎症」「アレルギー」「敏感肌」という言葉は使わないでください。結果を約束しない。",
    "- 商品名・成分名・サプリメント・薬はすすめないでください。入力に無い数値や事実を作らないでください。",
    "- 不安をあおる言い方、見出し、箇条書きの記号、注意書きや免責のような文は書かないでください。落ち着いた、やさしい日本語（です・ます調）で、1文は60字くらいまで。",
    '出力は次の形式の JSON のみとしてください: {"summary": "今回の所見", "advice": ["提案1", "提案2"]}',
  ].join("\n");
}

function cut(raw: unknown, max: number): string {
  return typeof raw === "string" ? raw.slice(0, max) : "";
}

/** 血管の下書きの応答を読む。読めないときは null。 */
export function parseCapDraft(content: string, max: number): { summary: string; advice: string } | null {
  try {
    const obj = JSON.parse(content) as { summary?: unknown; advice?: unknown };
    const summary = cut(obj.summary, max).trim();
    const advice = cut(obj.advice, max).trim();
    return summary || advice ? { summary, advice } : null;
  } catch {
    return null;
  }
}

/** 肌・頭皮の下書きの応答を読む。読めないときは null。 */
export function parseSiteDraft(content: string, high: boolean): { summary: string; advice: string[] } | null {
  try {
    const parsed = JSON.parse(content) as { summary?: unknown; advice?: unknown };
    return {
      summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, high ? MAX_SUPER_DRAFT_LENGTH : MAX_DRAFT_LENGTH) : "",
      advice: cleanList(parsed.advice, high ? 5 : 3, high ? 400 : 300),
    };
  } catch {
    return null;
  }
}

/**
 * 下書きを書かせて、使わない言い方（draftRules.ts）が入っていたら、その文だけ1回書き直させる。
 * 書き直しが失敗・読めないときは、最初の下書きを使う。残った言い方は flagged で画面に返す（スタッフが直す）。
 */
export async function draftWithRules<T>(
  route: Parameters<typeof callAi>[0],
  call: { system: string; text: string; maxTokens: number },
  first: T,
  parse: (content: string) => T | null,
  texts: (value: T) => string[],
  kind: "capillary" | "site",
): Promise<{ value: T; flagged: string[] }> {
  const hits = findBannedPhrases(texts(first), kind);
  if (hits.length === 0) return { value: first, flagged: [] };
  const again = await callAi(route, { ...call, text: call.text + rewriteInstruction(JSON.stringify(first), hits) });
  const fixed = again.ok ? parse(again.content) : null;
  if (!fixed) {
    console.warn("draft rewrite failed", route.provider, route.model);
    return { value: first, flagged: hits };
  }
  const left = findBannedPhrases(texts(fixed), kind);
  console.info("draft rewritten", { hits, left, rules: DRAFT_RULES_VERSION });
  return { value: fixed, flagged: left };
}
