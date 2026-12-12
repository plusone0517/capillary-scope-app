/**
 * AIが書いたレポートの文章を、出す前に機械で確かめる（2026-12-12）。
 * CLAUDE.md の「医療・表現の線引き」で使わない言い方を見つける。見つかったら、
 * index.ts の下書きの関数が、その言い方だけを言い換えるよう1回だけ書き直させる。
 * それでも残ったものは画面に返して、スタッフが直す（勝手に文を消すと受診の案内などが欠けるため、消さない）。
 *
 * ここに足すときは、正しい文を誤って拾わないか src/draftRules.test.ts で確かめること。
 * 版を上げるときは DRAFT_RULES_VERSION を上げる。
 */
export const DRAFT_RULES_VERSION = "draft-rules-2026-12-12b";

interface Rule {
  /** 画面に出す呼び方。 */
  label: string;
  re: RegExp;
}

/** 血管・肌・頭皮のどれでも使わない言い方。 */
const COMMON: Rule[] = [
  { label: "治る", re: /治(る|り|す|し|せ|っ|ら)/ },
  { label: "改善", re: /改善/ },
  { label: "効果・効き目", re: /効(果|能|き目|きます|く)/ },
  { label: "予防", re: /予防/ },
  { label: "良くなる", re: /(良く|よく)な(る|り|れ|っ)/ },
  { label: "血行・巡りが良くなる", re: /(血行|血流|巡り|めぐり|流れ)(を促|をうなが|を良く|をよく|が良く|がよく|を整)/ },
  { label: "原因の言い切り", re: /原因(は|です|で(す|あ))/ },
  // 「健康診断の数値で確かめる」は、臓器の名前がつく形で書かせている文なので数えない。
  { label: "診断", re: /(?<!健康)診断/ },
  { label: "病気の判断", re: /(病気|疾患)(が(あ|な|疑)|の(疑|可能性|サイン|兆候|前触れ))/ },
];

/** 肌・頭皮のレポートでだけ使わない言葉（src/siteReportGuide.ts のテストと同じ決まり）。 */
const SITE_ONLY: Rule[] = [
  { label: "老化", re: /老化/ },
  { label: "炎症", re: /炎症/ },
  { label: "アレルギー", re: /アレルギー/ },
  { label: "敏感肌", re: /敏感肌/ },
];

/** 文章の中の、使わない言い方の呼び方（重なりなし、見つかった順）。 */
export function findBannedPhrases(texts: string[], kind: "capillary" | "site"): string[] {
  const rules = kind === "site" ? [...COMMON, ...SITE_ONLY] : COMMON;
  const joined = texts.join("\n");
  return rules.filter((r) => r.re.test(joined)).map((r) => r.label);
}

/** 書き直しを頼むときに、もとの指示のあとに足す文。 */
export function rewriteInstruction(previousJson: string, hits: string[]): string {
  return [
    "",
    "【前の下書き】",
    previousJson,
    "",
    `前の下書きに、使ってはいけない言い方がありました：${hits.map((h) => `「${h}」`).join("")}。`,
    "その言い方が入っている文だけを、決まりを守る言い方に書き直してください。ほかの文と内容は変えないでください。受診をすすめる文があれば残してください。",
    "出力は前と同じ形式の JSON だけにしてください。",
  ].join("\n");
}
