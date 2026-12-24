// 同意の記録（AIによる解析・事例としての紹介・将来の研究利用の3つ）。
// お客様に見せる説明の文面は consentText.ts にある。
//
// 方針（2026-11-28 ユーザー決定）:
// - 現在は「事例（ケーススタディ）としての紹介」で運用する。
// - 将来、倫理審査を経て研究に使えるデータとして蓄積していくため、
//   「将来の研究利用」への同意も最初から分けて記録しておく。
// - 同意は観察1件ごとに保存する（その回のデータを何に使ってよいかを、
//   あとから1件ずつ確かめられるようにするため）。
// - 記録がない・あいまいな場合は必ず「未確認」に倒す。未確認のデータは
//   事例紹介にも研究候補にも使わない。

/** 同意書の版。文面を変えたら必ず上げる（どの文面への同意かを追えるようにする）。 */
export const CONSENT_FORM_VERSION = "salon-2026-12-24-v1";

export type ConsentAnswer = "granted" | "declined" | "unconfirmed";

/**
 * 事例として紹介してよい範囲。
 * - internal: 院内（施設内）での説明・共有のみ。
 * - anonymous: 氏名などを外したうえで、施設の外でも紹介してよい。
 */
export type CaseScope = "internal" | "anonymous";

/**
 * 同意をどう確かめたか。
 * - screen: 説明を画面に出し、その場で選んでもらった。
 * - staff: スタッフが記録欄に入力した（紙や口頭で確かめた内容の転記など）。
 */
export type ConsentMethod = "screen" | "staff";

export type ConsentState = {
  /**
   * A. AIによる解析のために、画像と所見を外部のAIサービスへ送ることへの同意。
   * 同意あり（granted）のときだけ、AIの機能を使う。旧データ・未確認では使わない。
   */
  aiAnalysis: ConsentAnswer;
  /** 確かめた方法（記録が無い旧データでは null）。 */
  method: ConsentMethod | null;
  /** 1. 事例（ケーススタディ）として紹介することへの同意。 */
  caseUse: ConsentAnswer;
  /** caseUse が granted のときだけ意味を持つ。それ以外は null。 */
  caseScope: CaseScope | null;
  /** 2. 将来、研究に利用することへの同意。 */
  futureResearch: ConsentAnswer;
};

/**
 * 一括の同意（2026-12-01、ユーザーの指示「同意は一括で、同意ボタン1つ」）。3つすべてに同意。
 * 事例の紹介の範囲は、狭い方（施設の中だけ）。説明の文面もそう書いてある（consentText.ts）。
 */
export const ALL_GRANTED_CONSENT: ConsentState = {
  aiAnalysis: "granted",
  method: "screen",
  caseUse: "granted",
  caseScope: "internal",
  futureResearch: "granted",
};

export const UNCONFIRMED_CONSENT: ConsentState = {
  aiAnalysis: "unconfirmed",
  method: null,
  caseUse: "unconfirmed",
  caseScope: null,
  futureResearch: "unconfirmed",
};

export const consentAnswerLabels: Record<ConsentAnswer, string> = {
  granted: "同意あり",
  declined: "同意なし",
  unconfirmed: "未確認",
};

export const caseScopeLabels: Record<CaseScope, string> = {
  internal: "施設内での紹介のみ",
  anonymous: "お名前を外して施設外でも紹介可",
};

function toAnswer(raw: unknown): ConsentAnswer {
  return raw === "granted" || raw === "declined" ? raw : "unconfirmed";
}

/**
 * 保存値・入力値を正規の形にそろえる。
 * - 旧データ（consent なし）や不正な値は「未確認」。
 * - 事例の同意がない場合、範囲は持たない（null）。
 * - 事例の同意があるのに範囲が未指定・不正なら、狭い方（施設内のみ）に倒す。
 */
export function normalizeConsent(raw: unknown): ConsentState {
  if (typeof raw !== "object" || raw === null) return { ...UNCONFIRMED_CONSENT };
  const r = raw as Record<string, unknown>;
  const caseUse = toAnswer(r.caseUse);
  const caseScope: CaseScope | null =
    caseUse !== "granted" ? null : r.caseScope === "anonymous" ? "anonymous" : "internal";
  return {
    aiAnalysis: toAnswer(r.aiAnalysis),
    method: r.method === "screen" || r.method === "staff" ? r.method : null,
    caseUse,
    caseScope,
    futureResearch: toAnswer(r.futureResearch),
  };
}

export function sameConsent(a: ConsentState, b: ConsentState): boolean {
  return (
    a.aiAnalysis === b.aiAnalysis &&
    a.method === b.method &&
    a.caseUse === b.caseUse &&
    a.caseScope === b.caseScope &&
    a.futureResearch === b.futureResearch
  );
}

/**
 * AIの機能（形の候補・レポート文の下書き）を使ってよいか。
 * 画像や所見を海外のAIサービスへ送るので、同意の記録があるときだけ使う。
 */
export function canUseAi(c: ConsentState): boolean {
  return c.aiAnalysis === "granted";
}

/** AIの機能を使えないときに、画面に出す案内。 */
export const AI_CONSENT_NEEDED =
  "AIを使うには、顧客カルテの同意書で「AIによる解析」への同意を確認してください。";

/** 3つの項目すべてに答えがあるか（未確認が残っていないか）。 */
export function isConsentComplete(c: ConsentState): boolean {
  return (
    c.aiAnalysis !== "unconfirmed" &&
    c.caseUse !== "unconfirmed" &&
    c.futureResearch !== "unconfirmed"
  );
}

/** 事例として（少なくとも施設内で）紹介してよいか。 */
export function canUseAsCase(c: ConsentState): boolean {
  return c.caseUse === "granted";
}

/** お名前を外したうえで施設の外に出してよいか。 */
export function canShowOutside(c: ConsentState): boolean {
  return c.caseUse === "granted" && c.caseScope === "anonymous";
}

/**
 * 将来の研究利用の候補にできるか。
 * これは「候補」であり、実際に研究に使うには別途、倫理審査などの手続きが要る。
 */
export function isResearchCandidate(c: ConsentState): boolean {
  return c.futureResearch === "granted";
}

/** スタッフ向けの1行表示。 */
export function consentSummaryLabel(c: ConsentState): string {
  const caseText =
    c.caseUse === "granted" && c.caseScope
      ? `事例紹介：同意あり（${caseScopeLabels[c.caseScope]}）`
      : `事例紹介：${consentAnswerLabels[c.caseUse]}`;
  return `AIによる解析：${consentAnswerLabels[c.aiAnalysis]}／${caseText}／将来の研究利用：${consentAnswerLabels[c.futureResearch]}`;
}
