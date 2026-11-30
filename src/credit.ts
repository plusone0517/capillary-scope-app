// クレジット（前払い）と高精度の解析の、画面側の決まり（2026-11-30、ユーザーの指示）。
// 値段・単位はサーバー（functions/src/credits.ts）と同じにそろえること。

/** 高精度の解析1回（検査1回）の値段（円＝クレジット）。 */
export const PRO_PRICE_YEN = 200;
/** 高精度で使うモデルの呼び名（画面の表示用）。 */
export const PRO_MODEL_LABEL = "gpt-6.2-sol";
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
  note: string;
}

export const ENTRY_LABEL: Record<CreditEntryType, string> = {
  charge: "チャージ",
  use: "高精度の解析",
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

/** 残高で、高精度の解析が何回できるか。 */
export function proExamsLeft(balance: number | null | undefined): number {
  return balance && balance > 0 ? Math.floor(balance / PRO_PRICE_YEN) : 0;
}

export function yen(n: number): string {
  return `${n.toLocaleString("ja-JP")}円`;
}
