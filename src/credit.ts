// クレジット（前払い）と高精度の解析の、画面側の決まり（2026-11-30、ユーザーの指示）。
// 値段・単位はサーバー（functions/src/credits.ts）と同じにそろえること。

/**
 * 検査1回の値段（円＝クレジット）。2026-11-30、ユーザーの指示で2段に。
 * 検査1回分で、その検査の画像の解析とレポートの文章の下書きまで使える。
 */
export type AiTier = "standard" | "pro";
export const TIER_PRICE_YEN: Record<AiTier, number> = { standard: 30, pro: 150 };
export const TIER_LABEL: Record<AiTier, string> = { standard: "標準", pro: "高精度" };
/** 画面に出すモデルの呼び名。 */
export const TIER_MODEL_LABEL: Record<AiTier, string> = { standard: "gpt-6-luna", pro: "gpt-6.2-sol" };
export const TIER_NOTE: Record<AiTier, string> = {
  standard: "ふだんの判定とレポートの文章",
  pro: "上位のAIで、よりくわしく判定し、レポートの文章もくわしく書きます",
};
/** 高精度の値段（以前の名前。残高の「あと何回」に使う）。 */
export const PRO_PRICE_YEN = TIER_PRICE_YEN.pro;
/** チャージの単位と上限（円）。 */
export const CHARGE_STEP_YEN = 1000;
export const CHARGE_MIN_YEN = 1000;
export const CHARGE_MAX_YEN = 100000;
/** チャージの画面に並べる額。 */
export const CHARGE_PRESETS = [1000, 3000, 5000, 10000];
/** 資金決済法の届出の目安（基準日〔3月31日・9月30日〕の未使用残高）。 */
export const PREPAID_NOTICE_YEN = 10_000_000;

export type ProKind = "capillary" | "skin" | "scalp";
export type CreditEntryType = "charge" | "use" | "refund" | "adjust";

export interface CreditEntry {
  id: string;
  salonId: string;
  type: CreditEntryType;
  /** 増えた分はプラス、使った分はマイナス（円）。 */
  amount: number;
  balanceAfter: number;
  at: string;
  byName: string;
  kind: ProKind | null;
  /** 検査1回の料金の段（旧い明細には無い＝高精度）。 */
  tier: AiTier | null;
  note: string;
}

export const ENTRY_LABEL: Record<CreditEntryType, string> = {
  charge: "チャージ",
  use: "AI解析（検査1回）",
  refund: "戻し（解析できなかった分）",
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

/** 残高で、その段の検査が何回できるか（段を省くと高精度）。 */
export function proExamsLeft(balance: number | null | undefined, tier: AiTier = "pro"): number {
  return balance && balance > 0 ? Math.floor(balance / TIER_PRICE_YEN[tier]) : 0;
}

export function yen(n: number): string {
  return `${n.toLocaleString("ja-JP")}円`;
}
