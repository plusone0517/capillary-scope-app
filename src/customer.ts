import type { ConsentState } from "./consent";
// 顧客（対象者）の識別と表示のルール。
//
// 方針（2026-11-28 ユーザー決定）:
// - ルーツマイルと紐づける。会員番号で顧客のデータを引けるようにする。
// - 氏名だけでは同姓同名を区別できないため、会員番号または生年月日を合わせて持つ。
// - 会員番号はルーツマイル側で変更されうる（管理画面に「会員番号の変更」がある）。
//   そのため会員番号は「引くための鍵」として扱い、このアプリ内の顧客の同一性は
//   顧客ID（patients のドキュメントID）で保つ。ルーツマイルの内部ID（UID）は
//   rootsMemberId に入れる（受け渡しの連携ができた段階で使う）。

export type CustomerSex = "female" | "male" | "other";

export const customerSexLabels: Record<CustomerSex, string> = {
  female: "女性",
  male: "男性",
  other: "その他・無回答",
};

/** 画面で扱う顧客1件。 */
export type CustomerRecord = {
  id: string;
  displayName: string;
  nameKana: string | null;
  /** YYYY-MM-DD。未登録は null。 */
  birthDate: string | null;
  sex: CustomerSex | null;
  /** ルーツマイルの会員番号（例：RM-12345678）。未登録は null。 */
  memberNumber: string | null;
  /** 施設内の番号（カルテ番号など）。従来の「対象者ID」。未登録は null。 */
  localCode: string | null;
  note: string | null;
  /** 連絡先・住所（2026-11-29 追加。ユーザー決定「電話とメールを持つ」「顧客個人情報を入れられる」）。未登録は null。 */
  phone: string | null;
  email: string | null;
  postalCode: string | null;
  address: string | null;
  /** 顧客ごとのメモ（新しい順）。サロンのスタッフには、自分のサロンで書いたメモだけを渡す。 */
  memos: CustomerMemo[];
  /** レポートをお渡しした記録（新しい順）。サロンのスタッフには、自分のサロンの記録だけを渡す。 */
  deliveries: ReportDelivery[];
  /** この方からいただいた同意（いちばん新しいもの）。2回目からは、これを使って同意の画面を出さない。 */
  consent?: CustomerConsent | null;
};

/** 顧客に残す同意（いつ・どの文面に・誰が記録したか）。 */
export type CustomerConsent = {
  office?:import("./consentText").ConsentOffice;
  state: ConsentState;
  /** 記録した日時（ISO）。 */
  at: string | null;
  version: string | null;
  byName: string | null;
};

/** お渡しの方法（記録に残すID → 画面の言葉）。IDは記録に残る値なので変えない。 */
export const DELIVERY_METHODS = {
  paper: "紙で手渡し",
  email: "メールで送付",
  line: "LINEで送った", // 旧履歴の表示専用。新規の選択肢には含めない。
  qr: "QRコードで受け取り",
  screen: "画面で一緒に見た",
  other: "その他",
} as const;
export type DeliveryMethod = keyof typeof DELIVERY_METHODS;
export type ReportKind = "capillary" | "skin" | "scalp";
export const REPORT_KIND_LABEL: Record<ReportKind, string> = { capillary: "血管", skin: "肌", scalp: "頭皮" };

/** レポートをお渡しした記録1件（2026-11-30、ユーザーの指示「顧客へのレポート記録も顧客管理に残したい」）。 */
export type ReportDelivery = {
  id: string;
  /** お渡しした日時（ISO）。 */
  at: string;
  reportKind: ReportKind;
  /** 血管は観察のID、肌・頭皮は記録（reports）のID。 */
  reportId: string;
  /** そのレポートの観察日（ISO）。一覧でどの回か分かるように。 */
  observedAt: string;
  method: DeliveryMethod;
  note: string;
  byUid: string;
  byName: string;
  salonId: string | null;
};

/** 顧客ごとのメモ1件（施術の内容・会話など）。 */
export type CustomerMemo = {
  id: string;
  /** 書いた日時（ISO）。 */
  at: string;
  text: string;
  byUid: string;
  byName: string;
  /** 書いたスタッフのサロン（管理者が書いたときは null）。 */
  salonId: string | null;
};

export type CustomerInput = {
  displayName: string;
  nameKana?: string;
  birthDate?: string;
  sex?: CustomerSex;
  memberNumber?: string;
  localCode?: string;
  note?: string;
  phone?: string;
  email?: string;
  postalCode?: string;
  address?: string;
};

/** 電話番号を、数字だけにそろえる（全角→半角、ハイフン・空白・かっこを除く）。空なら null。 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.normalize("NFKC").replace(/[\s\-‐‑‒–—―ー－()（）+]/g, "");
  return s ? s : null;
}

/** 電話番号の見せ方（090-1234-5678、03-1234-5678 などに区切る。区切れないものはそのまま）。 */
export function formatPhone(digits: string | null): string {
  if (!digits) return "";
  if (/^0[789]0\d{8}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (/^0[36]\d{8}$/.test(digits)) return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
  if (/^0\d{9}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return digits;
}

/** 郵便番号を7けたの数字にそろえる。空なら null。 */
export function normalizePostalCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.normalize("NFKC").replace(/[\s\-‐‑‒–—―ー－〒]/g, "");
  return s ? s : null;
}

/**
 * 会員番号を照合用の形にそろえる（全角→半角、小文字→大文字、空白除去、
 * 長音・全角ハイフン類→半角ハイフン）。空なら null。
 */
export function normalizeMemberNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw
    .normalize("NFKC")
    .replace(/[‐‑‒–—―ー－]/g, "-")
    .replace(/\s+/g, "")
    .toUpperCase();
  return s ? s : null;
}

/** ルーツマイルの会員番号の形式（半角大文字・数字・ハイフンの3〜32文字）。 */
export function isValidMemberNumber(normalized: string): boolean {
  return /^[A-Z0-9-]{3,32}$/.test(normalized);
}

/** 入力中は元の文字を保ち、表示確認・登録にだけ変換する。日付の繰り上げや切り捨てはしない。 */
export function birthDateFromText(text: string): string {
  const raw = text.normalize("NFKC").trim();
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(raw)
    ?? /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw)
    ?? /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(raw);
  return m ? m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0") : raw;
}

export function hiraganaReading(text: string): string {
  return text.normalize("NFKC").trim().replace(/[ァ-ヶ]/g, ch=>String.fromCharCode(ch.charCodeAt(0)-96));
}

/** 生年月日（YYYY-MM-DD）として正しく、未来でなく、古すぎないか。 */
export function isValidBirthDate(value: string, today: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return false;
  if (date.getTime() > today.getTime()) return false;
  return y >= 1900;
}

/** 指定日時点の満年齢。生年月日が無い・不正なら null。 */
export function ageOn(birthDate: string | null, on: Date = new Date()): number | null {
  if (!birthDate || !isValidBirthDate(birthDate, on)) return null;
  const [y, mo, d] = birthDate.split("-").map(Number);
  let age = on.getFullYear() - y;
  if (on.getMonth() + 1 < mo || (on.getMonth() + 1 === mo && on.getDate() < d)) age -= 1;
  return age;
}

/** 検索用に、ひらがな・カタカナ・全半角・空白の違いを吸収する。 */
export function searchKey(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s　]+/g, "")
    .toLowerCase();
}

/** 氏名・ふりがな・会員番号・施設内番号のいずれかに一致するか。空の検索語は全件一致。 */
export function matchesCustomer(c: CustomerRecord, query: string): boolean {
  const q = searchKey(query);
  if (!q) return true;
  const member = normalizeMemberNumber(query);
  if (member && c.memberNumber && c.memberNumber.includes(member)) return true;
  // 電話番号は、ハイフンの有無にかかわらず数字の並びで探せる（4けた以上のとき）。
  const digits = normalizePhone(query);
  if (digits && /^\d{4,}$/.test(digits) && c.phone?.includes(digits)) return true;
  return [c.displayName, c.nameKana ?? "", c.localCode ?? "", c.memberNumber ?? "", c.email ?? ""].some((v) =>
    searchKey(v).includes(q),
  );
}

/** 入力の検査。問題があれば日本語のメッセージ、なければ null。 */
export function validateCustomerInput(input: CustomerInput, today: Date = new Date()): string | null {
  if (!input.displayName.trim()) return "お名前を入力してください。";
  const member = normalizeMemberNumber(input.memberNumber);
  if (member && !isValidMemberNumber(member))
    return "会員番号は半角の英大文字・数字・ハイフンで、3〜32文字で入力してください。";
  if (input.birthDate && !isValidBirthDate(input.birthDate, today))
    return "生年月日を正しく入力してください。";
  const phone = normalizePhone(input.phone);
  if (phone && !/^0\d{9,10}$/.test(phone))
    return "電話番号は、0から始まる10けたか11けたの数字で入力してください（ハイフンはあってもなくてもかまいません）。";
  const email = input.email?.normalize("NFKC").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "メールアドレスを確かめてください。";
  const postal = normalizePostalCode(input.postalCode);
  if (postal && !/^\d{7}$/.test(postal)) return "郵便番号は7けたの数字で入力してください。";
  if (!member && !input.birthDate)
    return "同じお名前の方と区別するため、会員番号か生年月日のどちらかを入力してください。";
  return null;
}

/**
 * 同一人物の可能性がある既存の顧客を探す（登録前の確認用）。
 * - 会員番号が同じ → 同一（重複登録を止める）。
 * - 氏名と生年月日が同じ → 同一の可能性が高い（確認を促す）。
 */
export function findDuplicate(
  input: CustomerInput,
  existing: CustomerRecord[],
  ignoreId?: string,
): { kind: "memberNumber" | "nameAndBirth"; customer: CustomerRecord } | null {
  const member = normalizeMemberNumber(input.memberNumber);
  const name = searchKey(input.displayName);
  for (const c of existing) {
    if (c.id === ignoreId) continue;
    if (member && c.memberNumber === member) return { kind: "memberNumber", customer: c };
  }
  for (const c of existing) {
    if (c.id === ignoreId) continue;
    if (input.birthDate && c.birthDate === input.birthDate && searchKey(c.displayName) === name)
      return { kind: "nameAndBirth", customer: c };
  }
  return null;
}

/** 一覧やピッカーで使う補足の1行（会員番号・年齢・性別）。 */
export function customerSubLabel(c: CustomerRecord, on: Date = new Date()): string {
  const parts: string[] = [];
  if (c.memberNumber) parts.push(`会員番号 ${c.memberNumber}`);
  if (c.localCode) parts.push(`施設内番号 ${c.localCode}`);
  const age = ageOn(c.birthDate, on);
  if (age != null) parts.push(`${age}歳`);
  if (c.sex) parts.push(customerSexLabels[c.sex]);
  return parts.join("／");
}
