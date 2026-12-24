// 毛細血管分析アプリ（院内用）のデータモデル。
//
// Firestore コレクション構成:
//   staff/{uid}              スタッフ（Firebase Auth の uid と一致させる）
//   patients/{patientId}     対象者
//   observations/{id}        観察記録（1回の観察 = 1ドキュメント）
//   reports/{reportId}       確定レポート（観察から生成）
//   claims/{claimId}         受け取りQR用クレーム（トークンのハッシュ・期限・使用済み）
//   auditLogs/{logId}        監査ログ（誰が・いつ・何をしたか）
//
// 医療の線引き: このアプリは「観察の記録」を扱う。病名の断定や予測にあたる
// フィールドは持たない。パターンは「最も近い形」として複数選択で記録する。

import type { Timestamp } from "firebase/firestore";

/** スタッフの役割。admin はスタッフ登録の管理と削除ができる。 */
export type StaffRole = "admin" | "manager" | "staff";

export interface Staff {
  /** Firebase Auth の uid（ドキュメントIDと一致）。 */
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  /** 所属するサロン（salons のドキュメントID）。管理者は無くてもよい（全サロンを見られる）。 */
  salonId?: string | null;
  /** false のスタッフはログインしてもアプリ本体を使えない。 */
  active: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** サロン（店舗）。 */
export interface Salon {
  name: string;
  active: boolean;
  /** クレジットの試し（ダミー）のサロン。書けるのは Functions の setSalonCreditTrial だけ。 */
  creditTrial?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Patient {
  displayName: string;
  /**
   * この方からいただいた同意（いちばん新しいもの）。2026-12-01、ユーザーの指示「同意は2回目以降はその顧客では表示しない」。
   * 次の観察では、これをそのまま使う（観察ごとの記録 observations.consent にも写す）。
   */
  consent?: { state: unknown; at?: unknown; version?: string; byName?: string; office?:import("../consentText").ConsentOffice } | null;
  /** この顧客の記録を見てよいサロン。観察・レポートにも同じ値を持たせる。旧データには無い（管理者だけが見られる）。 */
  salonIds?: string[];
  /** ふりがな（検索用）。旧データには無い。 */
  nameKana?: string | null;
  /** 生年月日（YYYY-MM-DD）。同姓同名の区別と年齢の算出に使う。旧データには無い。 */
  birthDate?: string | null;
  /** 性別（female / male / other）。旧データには無い。 */
  sex?: "female" | "male" | "other" | null;
  /**
   * ルーツマイルの会員番号（例：RM-12345678、正規化済み）。データを引くための鍵。
   * ルーツマイル側で変更されうるため、顧客の同一性はドキュメントIDで保つ。
   */
  memberNumber?: string | null;
  /** 院内の対象者ID（カルテ番号など、このアプリ内での識別子）。 */
  patientCode: string;
  /** ルーツマイル会員ID（任意。段階3の自動ひも付け用に予約）。 */
  rootsMemberId?: string | null;
  note?: string;
  /** 連絡先・住所（2026-11-29 追加）。電話は数字だけ、郵便番号は7けたの数字で持つ。 */
  phone?: string | null;
  email?: string | null;
  postalCode?: string | null;
  address?: string | null;
  /** 顧客ごとのメモ（古い順に足していく）。サロンのスタッフには、自分のサロンのメモだけを見せる。 */
  memos?: { id: string; at: string; text: string; byUid: string; byName: string; salonId: string | null }[];
  /** レポートをお渡しした記録（src/customer.ts の ReportDelivery）。 */
  deliveries?: import("../customer").ReportDelivery[];
  createdBy: string; // staff uid
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** 撮影条件（撮影と記録の型 1節）。標準から外れた回は経時比較の対象から外す。 */
export interface ObservationConditions {
  /** 室温（℃）。標準 20〜25。 */
  roomTempC: number;
  /** 室内での安静（順応）時間（分）。標準 15。 */
  restMinutes: number;
  /** 撮影前の制限（カフェイン・喫煙は2時間前まで、激しい運動は当日回避）を守れたか。 */
  restrictionsOk: boolean;
}

/** 臨床フラグ4項目（撮影と記録の型 3節）。1つでもあれば受診案内を出す。 */
export interface ClinicalFlags {
  giant: boolean; // 巨大毛細血管あり
  hemorrhage: boolean; // 微小出血あり
  loss: boolean; // 脱落・無血管野あり
  ramified: boolean; // 分枝あり
}

/** Storage に保存した画像・動画への参照。公開URLは持たない。 */
export interface MediaRef {
  /** Storage パス（capillary/{patientId}/{observationId}/images|videos/{fileName}）。 */
  storagePath: string;
  contentType: string;
  sizeBytes: number;
  /** 代表画像かどうか（画像のみ）。 */
  isPrimary?: boolean;
  /** 照合に使った動画の静止画。写真の視野とは分ける。 */
  patternFrame?: number;
  tipReading?: import("../tipReading").TipReading;
  frame?: import("../scopeField").FrameInfo;
}

/** 血流速度の参考値（試作計測）。較正がある場合のみ mm/sec を入れる。 */
export interface FlowVelocity {
  segmentsPx?: number[];
  /** 計測値。mm/sec（較正あり）または px/sec（較正なし）。 */
  value: number;
  unit: "mm_per_sec" | "px_per_sec";
  /** 計測方法（例: "spatiotemporal" 時空間画像法 / "manual" 手動2点）。 */
  method: string;
  note?: string;
}

/** 研究用（試験記録）: 実施内容の種別。 */
export type InterventionType =
  | "gas_inhalation" // ガス吸入
  | "supplement_food" // サプリ・食品
  | "exercise" // 運動
  | "thermal" // 温熱
  | "other";

/** 研究用（試験記録）: ガス吸入のガス種。 */
export type GasType = "radon" | "hydrogen" | "hydrogen_oxygen";

/** 研究用（試験記録）: 実施のタイミング（この観察との関係）。 */
export type InterventionTiming = "before" | "after" | "during_period";

export interface Intervention {
  type: InterventionType;
  /** type が gas_inhalation のときのみ。 */
  gasType?: GasType | null;
  /** 濃度・時間・製品名などの自由記述。 */
  detail: string;
  timing: InterventionTiming;
}

/** 研究用（試験記録）の記録。通常の観察では null。 */
export interface StudyInfo {
  /** 試験名（プロトコル名）。 */
  studyName: string;
  /** 群。 */
  group: "intervention" | "control"; // 実施群 / 対照群
  interventions: Intervention[];
}

/**
 * 同意の記録（観察1件ごと）。判定と表示は src/consent.ts を使うこと。
 * 旧データには存在しない。存在しない場合は「未確認」として扱う。
 */
export interface ObservationConsent {
  office?:import("../consentText").ConsentOffice;
  /** AIによる解析のために画像と所見を送ることへの同意（2026-11-29 追加。旧データには無い）。 */
  aiAnalysis?: "granted" | "declined" | "unconfirmed";
  /** 確かめた方法（screen = 画面で選んでもらった、staff = スタッフが入力）。 */
  method?: "screen" | "staff" | null;
  /** 事例（ケーススタディ）として紹介することへの同意。 */
  caseUse: "granted" | "declined" | "unconfirmed";
  /** 紹介してよい範囲。caseUse が granted のときだけ値を持つ。 */
  caseScope: "internal" | "anonymous" | null;
  /** 将来、研究に利用することへの同意。 */
  futureResearch: "granted" | "declined" | "unconfirmed";
  /** 同意書の版（どの文面への同意か）。 */
  formVersion: string;
  /** この同意内容を記録した日時とスタッフ。内容が変わったときだけ更新する。 */
  recordedAt: Timestamp;
  recordedBy: string; // staff uid
}

export type ObservationStatus = "draft" | "finalized";

export interface Observation {
  salonIds?: string[];
  patientId: string;
  /** 観察日時。 */
  recordedAt: Timestamp;
  /** 撮影した指のコード（capillary-patterns.ts の capillaryFingers）。標準は利き手と逆の薬指。 */
  finger: string;
  conditions: ObservationConditions;
  /** 密度（ループ本数/mm）。数えられない場合は null。経時比較の主軸。 */
  densityPerMm: number | null;
  /**
   * 密度を画像の上で数えたときの記録（数えた位置・範囲・目盛り合わせの値）。
   * 形は src/densityCount.ts の DensityMeasurement。手入力の密度や旧データでは無い。
   */
  densityMeasurement?: unknown;
  /**
   * 視野（画像）ごとの、本数を数えた記録・評価できないとした記録。
   * 形は src/densityFields.ts の StoredDensityField[]。旧データには無い。
   */
  densityFields?: unknown;
  patternMatches?: unknown;
  fieldLinks?: unknown;
  /** 流れの印象コード（good / slow / stagnant）。 */
  flowImpression: string;
  /** 色の印象コード（bright_red / dark_red / pale）。 */
  colorImpression: string;
  /** 形のパターンのコード（28種から複数選択、1件以上）。 */
  patterns: string[];
  clinicalFlags: ClinicalFlags;
  /** 前回との比較コード（improved / same / worse）。初回は null。 */
  changeVsPrevious: string | null;
  /** 伝えたアドバイスのメモ。 */
  adviceNote: string;
  /**
   * スタッフが手直しした「所見のまとめ」。AIの下書きを直した場合もここに入る。
   * 未保存・空文字の観察では、レポート表示時に所見から自動で組み立てる。
   * 旧データには存在しないため任意項目。
   */
  summaryNote?: string;
  /** 受診案内を実施したか（臨床フラグがある場合に記録）。 */
  referralGiven: boolean;
  images: MediaRef[];
  videos: MediaRef[];
  /** 血流速度の参考値。未計測は null。 */
  flowVelocity: FlowVelocity | null;
  flowCheck?: import("../flowSegments").FlowCheck | null;
  /** 研究用（試験記録）の情報。通常観察は null。 */
  study: StudyInfo | null;
  /** 同意の記録。旧データには存在しない（未確認として扱う）。 */
  consent?: ObservationConsent | null;
  status: ObservationStatus;
  createdBy: string; // staff uid
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** 確定レポート。表示内容は observation のデータから都度組み立てるため、
 *  ここには確定時点の識別情報と受け取りクレームへの参照だけを持つ。 */
export interface Report {
  observationId: string;
  patientId: string;
  finalizedBy: string; // staff uid
  finalizedAt: Timestamp;
  /** 発行済みクレームのID（未発行は null）。 */
  claimId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/**
 * 受け取りクレーム（ルーツマイルへの受け渡し用）。
 * QR の中身は「reportId + トークン」だけ。トークンそのものは保存せず、
 * SHA-256 ハッシュだけを保存する。書き込みは Cloud Functions のみ。
 */
export interface Claim {
  reportId: string;
  /** 受け取りトークンの SHA-256 ハッシュ（hex）。 */
  tokenHash: string;
  /** 有効期限（発行時）。目安 90 日（最終決定は未決事項）。 */
  expiresAt: Timestamp;
  /** 取り込み済みの日時。未使用は null。取り込みは1回限り。 */
  usedAt: Timestamp | null;
  /** 取り込んだルーツマイル会員ID。未使用は null。 */
  usedByMemberId: string | null;
  /** 失効させたかどうか（再発行時に旧クレームを失効させる）。 */
  revoked: boolean;
  issuedBy: string; // staff uid
  createdAt: Timestamp;
}

export type AuditAction =
  | "auth.login"
  | "customer.view"
  | "customer.create"
  | "customer.update"
  | "customer.consent"
  | "customer.memoAdd"
  | "customer.memoDelete"
  | "report.deliver"
  | "report.deliveryDelete"
  | "report.view"
  | "siteExam.view"
  | "observation.create"
  | "observation.update"
  | "observation.finalize"
  | "observation.delete"
  | "report.finalize"
  | "siteExam.create"
  | "export.csv"
  | "staff.create"
  | "staff.update"
  | "customer.share"
  | "salon.assignUnassigned"
  | "salon.creditGrant"
  | "salon.aiKey"
  | "salon.aiSettings"
  | "salon.aiKeyRemove"
  | "claim.issue"
  | "claim.revoke"
  | "claim.consume";

export type AuditTargetType = "observation" | "report" | "claim" | "patient" | "staff" | "salon" | "session" | "trial";

export interface AuditLog {
  actorUid: string;
  /** 操作したスタッフの名前（2026-11-29 から。旧いログには無い）。 */
  actorName?: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  /** 対象のお客様（顧客・観察・レポートのとき）。 */
  patientId?: string;
  /** このログを見られるサロン（責任者は自分のサロンのログだけ見られる）。旧いログには無い＝管理者だけ。 */
  salonIds?: string[];
  at: Timestamp;
  detail?: unknown;
}
