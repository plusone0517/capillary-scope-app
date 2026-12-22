// クレジット（前払い）と高精度の解析の、画面側の決まり（2026-11-30、ユーザーの指示）。
// 値段・単位はサーバー（functions/src/credits.ts）と同じにそろえること。

/**
 * 値段（円＝クレジット）。2026-11-30、ユーザーの指示で、2段（標準・高精度）×2つの手順（解析・レポートの文章）に分けた。
 * 解析だけなら解析の分だけ、レポートの文章まで作ればその分も足す。同じ検査・同じ段なら、解析し直し・書き直しに追加は無い。
 */
export type AiTier = "standard" | "pro";
export type AiStep = "analysis" | "report";
export const STEP_PRICE_YEN: Record<AiTier, Record<AiStep, number>> = {
  standard: { analysis: 20, report: 10 },
  pro: { analysis: 100, report: 50 },
};
export const STEP_LABEL: Record<AiStep, string> = { analysis: "解析", report: "レポートの文章" };
export const TIER_LABEL: Record<AiTier, string> = { standard: "標準", pro: "高精度" };
/** 画面に出すモデルの呼び名。 */
export const TIER_MODEL_LABEL: Record<AiTier, string> = { standard: "gpt-6-luna", pro: "gpt-6.2-sol" };
export const TIER_NOTE: Record<AiTier, string> = {
  standard: "ふだんの判定とレポートの文章",
  pro: "上位のAIで、よりくわしく判定し、レポートの文章もくわしく書きます",
};
/** チャージの単位と上限（円）。 */
export const CHARGE_STEP_YEN = 1000;
export const CHARGE_MIN_YEN = 1000;
export const CHARGE_MAX_YEN = 100000;
/** チャージの画面に並べる額。 */
export const CHARGE_PRESETS = [1000, 3000, 5000, 10000];
/** 資金決済法の届出の目安（基準日〔3月31日・9月30日〕の未使用残高）。 */
export const PREPAID_NOTICE_YEN = 10_000_000;

export type ProKind = "capillary" | "skin" | "scalp";
export type CreditEntryType = "charge" | "grant" | "use" | "refund" | "adjust";

export interface CreditEntry {
  id: string;
  salonId: string;
  type: CreditEntryType;
  trial?: boolean;
  /** 増えた分はプラス、使った分はマイナス（円）。 */
  amount: number;
  balanceAfter: number;
  at: string;
  byName: string;
  kind: ProKind | null;
  /** 料金の段（旧い明細には無い＝高精度）。 */
  tier: AiTier | null;
  /** 解析かレポートの文章か（旧い明細には無い＝検査1回分）。 */
  step: AiStep | null;
  note: string;
}

export const ENTRY_LABEL: Record<CreditEntryType, string> = {
  charge: "チャージ",
  grant: "管理者付与",
  use: "AIの利用",
  refund: "戻し（AIが動かなかった分）",
  adjust: "調整",
};

export const KIND_LABEL: Record<ProKind, string> = { capillary: "血管", skin: "肌", scalp: "頭皮" };

/** チャージできる額か（1,000円単位・下限と上限の間）。 */
export function isValidCharge(amount: number): boolean {
  return (
    Number.isInteger(amount) &&
    amount >= CHARGE_MIN_YEN &&
    amount <= CHARGE_MAX_YEN &&
    amount % CHARGE_STEP_YEN === 0
  );
}

/** 残高で、その段・その手順が何回できるか（省くと高精度の解析）。 */
export function proExamsLeft(
  balance: number | null | undefined,
  tier: AiTier = "pro",
  step: AiStep = "analysis",
): number {
  return balance && balance > 0 ? Math.floor(balance / STEP_PRICE_YEN[tier][step]) : 0;
}

/** 明細に出す呼び方（例：「AIの利用（血管・高精度・解析）」）。 */
export function entryDetail(e: Pick<CreditEntry, "kind" | "tier" | "step">): string {
  const parts = [e.kind ? KIND_LABEL[e.kind] : null, e.tier ? TIER_LABEL[e.tier] : null, e.step ? STEP_LABEL[e.step] : null];
  const text = parts.filter(Boolean).join("・");
  return text ? `（${text}）` : "";
}

export function yen(n: number): string {
  return `${n.toLocaleString("ja-JP")}円`;
}
