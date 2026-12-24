import {previousVisit,reportUrl} from "./reportFetch";
import {resolveMedia} from "../functions/src/reportMedia";
import {officeFor,type ConsentOffice} from "./consentText";
// データ層（本番）：試用版（Space）の server actions と同じ呼び出し形を、
// Firestore + Storage + Cloud Functions で実装する互換レイヤー。
// 各コンポーネントはこの `api` を import して使う（試用版の api.ts の置き換え）。
//
// データの持ち方（正は src/types/models.ts）:
// - patients/{patientId}      対象者。観察の subjectName / subjectId はここから引く。
// - observations/{id}         観察。画像・動画の実体は Storage、参照は MediaRef。
// - reports/{reportId}        確定レポート。確定時に作成し、受け取りQRは
//                             Functions の issueClaimToken で発行する。
// - Storage パスは storage.rules の定義どおり
//   capillary/{patientId}/{observationId}/images|videos/{fileName}。
//
// 試用版との差分（データモデルの都合で吸収した点）:
// - 室温・安静時間が未入力の回は conditions に null を入れる（未記録を
//   数値で偽らないため。models.ts の型は number だが、実データでは
//   「記録なし」を表す必要があるため、この2項目だけ null を許容する）。
// - 所見のまとめ（summary）は原則として表示時に所見から組み立てる
//   （models.ts の Report の方針「表示内容は観察データから都度組み立てる」）。
//   ただしスタッフが手直しした文（AIの下書きを直した場合を含む）は
//   observations.summaryNote に保存し、表示時はそちらを優先する。
//   次回について（nextNote）は標準文を表示時に組み立てる。
// - 動画の長さ（durationSec）は MediaRef に項目がないため保存しない（null を返す）。
// - 血流速度の校正値と px/秒は FlowVelocity.note に機械可読な形で保持する
//   （note = "pxPerSec=<値>;umPerPx=<値>"）。表示用の値は value/unit が正。
// - 試験の種別・タイミング・群は、画面側コード（試用版 trial.ts）と
//   models.ts のコードの間でこのレイヤーが相互変換する。
// - 受け取りトークンはサーバーにハッシュしか残らないため、発行した
//   その端末の sessionStorage にだけ保持し、QR の再表示に使う。

import { sameStore } from "../functions/src/reportScope";
import { capillaryGradeLines } from "./capillaryGrades";
import type { PatternReview } from "./patternReview";
import { photoFrame } from "./zoomLabel";
import type { FrameInfo } from "./scopeField";
import { cleanTipReading, type TipReading } from "./tipReading";
import { cleanMatches, type PatternMatch } from "./reportMatches";
import type { SiteAgreementInput } from "./aiAgreement";
import { canManageStaff, getAccess, isAdminAccess, newPatientOwner, ownSalonIds } from "./access";
import { summarizeVisits, type CustomerVisitSummary, type VisitEvent } from "./visits";
import { sendPasswordResetEmail } from "firebase/auth";
import { normalizeGrades } from "./examItems";
import {
  addDoc,
  arrayUnion,
  runTransaction,
  collection,
  deleteDoc,
  doc,
  getDocFromServer as getDoc,
  getDocsFromServer as getDocs,
  limit as fsLimit,
  orderBy,
  query,
  type QueryConstraint,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
} from "firebase/firestore";
import {
  deleteObject,
  getBlob,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from "firebase/storage";
import { httpsCallable } from "firebase/functions";
import { auth, db, functions, storage } from "./firebase";
import { normalizeMeasurement, type DensityMeasurement } from "./densityCount";
import {
  countsByKey,
  fieldsOfObservation,
  fromStoredFields,
  loopWidthAcrossFields,
  representativeMeasurement,
  summarizeFields,
  toStoredFields,
  type FieldCount,
  type StoredDensityField,
} from "./densityFields";
import {
  findDuplicate,
  matchesCustomer,
  normalizeMemberNumber,
  normalizePhone,
  normalizePostalCode,
  validateCustomerInput,
  type CustomerInput,
  type CustomerMemo,
  type CustomerConsent,
  type CustomerRecord,
  DELIVERY_METHODS,
  type DeliveryMethod,
  type ReportDelivery,
  type ReportKind,
} from "./customer";
import {
  CONSENT_FORM_VERSION,
  UNCONFIRMED_CONSENT,
  isConsentComplete,
  normalizeConsent,
  sameConsent,
  type ConsentState,
} from "./consent";
import type { AuditLogRecord } from "./auditLog";
import { FOLLOW_LEVEL_LABELS, shapeGuideByCode } from "./reportGuide";
import { isValidCharge, STEP_PRICE_YEN, type AiStep, type AiTier, type CreditEntry, type ProKind } from "./credit";
import type {
  AuditAction,
  AuditLog,
  AuditTargetType,
  GasType,
  Intervention,
  InterventionTiming,
  InterventionType,
  MediaRef,
  Observation,
  Patient,
  Report,
  Salon,
  Staff,
  StaffRole,
  StudyInfo,
} from "./types/models";
import {
  capillaryChangeLabels,
  capillaryClinicalFlagLabels,
  capillaryColorLabels,
  capillaryFingerLabels,
  capillaryFlowLabels,
  capillaryPatternByCode,
  type ClinicalFlagKey,
} from "./patterns";

/* ================= 画面側の型（試用版 observationOut と同じ形） ================= */

export type InterventionRecord = {
  id: number;
  category: string;
  gasType: string | null;
  detail: string;
  timing: string;
};

export type ObservationImageRecord = {
  /** Storage パスをそのまま識別子として使う。 */
  id: string;
  url: string;
  isPrimary: boolean;
  tipReading?: TipReading;
  frame?: FrameInfo;
};

export type ObservationVideoRecord = {
  url: string;
  mimeType: string;
  /** Storage パス（動画から静止画を切り出すときなどに、実体を読み直すために使う）。 */
  storagePath: string;
  /** MediaRef に長さの項目がないため、保存済み動画では常に null。 */
  durationSec: number | null;
};

import { checkedSpeed, readCheck, type FlowCheck } from "./flowSegments";
import { cleanLinks, type FieldLink } from "./fieldReview";

export type IssuerProfile = {name:string; address:string; phone:string; logo:string};
export type Issuer = {name:string; company?:boolean; address?:string; phone?:string; logo?:string};
export type ObservationRecord = {
  issuer?:Issuer|null;
  fieldLinks?: FieldLink[];
  flowCheck?: FlowCheck;
  segmentsPx?: number[];
  id: string;
  patientId: string;
  /** 確定レポートのID（未確定は null）。受け取りQRはこのIDとトークンで作る。 */
  reportId: string | null;
  /** 発行済み受け取りトークン（この端末で発行した場合のみ。再読み込みで消える）。 */
  receiveToken: string | null;
  subjectName: string;
  subjectId: string | null;
  observedAt: string;
  finger: string;
  roomTempC: number | null;
  restMinutes: number | null;
  restrictionsOk: boolean;
  densityPerMm: number | null;
  flow: string | null;
  color: string | null;
  flagGiant: boolean;
  flagHemorrhage: boolean;
  flagLoss: boolean;
  flagRamified: boolean;
  patterns: string[];
  changeVsPrev: string | null;
  adviceMemo: string | null;
  referralGiven: boolean;
  /**
   * レポートに表示する「所見のまとめ」。スタッフが手直しした保存値
   * （summaryNote）があればそれ、なければ表示時に所見から組み立てる。
   */
  summary: string | null;
  /** スタッフが手直しした「所見のまとめ」の保存値。未保存は null。 */
  summaryNote: string | null;
  /** 表示時に組み立てる標準文。 */
  nextNote: string | null;
  status: string;
  finalizedAt: string | null;
  images: ObservationImageRecord[];
  patternFrames?: { id: string; url: string; number: number }[];
  patternMatches?: PatternMatch[];
  video: ObservationVideoRecord | null;
  calibrationUmPerPx: number | null;
  flowSpeedPxPerSec: number | null;
  flowSpeedMmPerSec: number | null;
  flowSpeedMethod: string | null;
  trialName: string | null;
  trialGroup: string | null;
  interventions: InterventionRecord[];
  /** 同意の記録（旧データは未確認）。 */
  consent: ConsentState;
  /** 同意を確かめた日時と文面の版（レポートに記載する）。 */
  consentRecord: ConsentRecordInfo;
  /** 密度を画像の上で数えた記録（無ければ null）。複数の視野で数えたときは、代表の1視野。 */
  densityMeasurement: DensityMeasurement | null;
  /**
   * 視野（画像）ごとの記録。数えた視野と、評価できないとした視野。画像の並び順。
   * 1枚だけ数えていた旧い観察は、その1枚を代表画像の視野として入れてある。
   */
  densityFields: StoredDensityField[];
  /** この観察の顧客（会員番号・生年月日など）。顧客が読めない場合は null。 */
  customer: CustomerRecord | null;
  /** 高機能で、前回の画像と見比べた結果（無ければ null）。 */
  aiCompare: StoredAiCompare | null;
};

export type ObservationListItem = {
  id: string;
  /** 顧客ID（patients のドキュメントID）。 */
  patientId: string;
  /** ルーツマイルの会員番号（未登録は null）。 */
  memberNumber: string | null;
  subjectName: string;
  subjectId: string | null;
  observedAt: string;
  finger: string;
  status: string;
  hasClinicalFlag: boolean;
  patternCount: number;
  /** 一覧カードの要約表示用（保存済みの値をそのまま渡す読み取り専用の射影）。 */
  densityPerMm: number | null;
  /** 一覧カードの要約表示用（パターンコードの配列）。 */
  patternCodes: string[];
  primaryImageUrl: string | null;
  loadPhoto?:()=>Promise<string|null>;
  hasVideo: boolean;
  flowSpeedMmPerSec: number | null;
  trialName: string | null;
};

export type TrialExportRow = {
  id: string;
  observedAt: string;
  subjectName: string;
  subjectId: string | null;
  trialGroup: string | null;
  finger: string;
  densityPerMm: number | null;
  /** ループの幅（µm）。測った記録が無ければ null。 */
  loopWidthMeanUm: number | null;
  loopWidthMaxUm: number | null;
  /** 幅を測れたループの数。測った記録が無ければ null。 */
  loopWidthMeasured: number | null;
  /** 本数を数えた視野（画像）の数。数えた記録が無ければ null。 */
  countedFields: number | null;
  /** 評価できないと記録した視野の数。 */
  notEvaluableFields: number;
  flowSpeedMmPerSec: number | null;
  flow: string | null;
  color: string | null;
  patterns: string[];
  hasClinicalFlag: boolean;
  interventions: {
    category: string;
    gasType: string | null;
    detail: string;
    timing: string;
  }[];
  /** 同意の記録（旧データは未確認）。データを使ってよい範囲の確認用。 */
  consent: ConsentState;
};

/** 同意をいつ・どの版の文面で確かめたか（レポートに記載するため）。記録が無ければ null。 */
export type ConsentRecordInfo = { formVersion: string | null; recordedAt: string | null };

/* ================= 入力の型（試用版 actions の引数と同じ形） ================= */

export type ImageInput = {
  dataBase64: string;
  mimeType: "image/jpeg" | "image/png";
};

/** 肌・頭皮の画像のAI解析（試作）の結果。項目 → 段階の候補と理由。 */
export type SiteAiItem = { item: string; grade: string; reason: string };
export type SiteAiFinding = { text: string; location: { x: number; y: number } | null };

/** 高機能で、AIが前回と今回の画像を見比べた結果（Functions の compareImages）。 */
export type AiCompareResult = {
  /** 見比べられたか（同じ対象が、比べられる質で写っていたか）。 */
  comparable: boolean;
  /** 全体のまとめ。見比べられなかったときは、その理由。 */
  summary: string;
  /** 前回との違い。location は今回の画像の上の位置。 */
  changes: SiteAiFinding[];
  /** 前回と変わらなかったこと。 */
  same: string;
  model?: string;
  promptVersion?: string;
};
/** 記録に残す見比べの結果（どの回と比べたか）。 */
export type StoredAiCompare = AiCompareResult & { previousId: string; previousObservedAt: string };

function cleanCompare(raw: unknown): StoredAiCompare | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Partial<StoredAiCompare>;
  if (typeof c.previousId !== "string" || !Array.isArray(c.changes)) return null;
  return {
    comparable: c.comparable !== false,
    summary: typeof c.summary === "string" ? c.summary : "",
    changes: c.changes.filter((x): x is SiteAiFinding => Boolean(x) && typeof x.text === "string"),
    same: typeof c.same === "string" ? c.same : "",
    previousId: c.previousId,
    previousObservedAt: typeof c.previousObservedAt === "string" ? c.previousObservedAt : "",
    ...(c.model ? { model: c.model } : {}),
    ...(c.promptVersion ? { promptVersion: c.promptVersion } : {}),
  };
}
export type AnalyzeSiteImageResult = {
  configured: boolean;
  items: SiteAiItem[];
  /** 画像の中で具体的に見えたこと（場所つき、最大4件）。 */
  findings: SiteAiFinding[];
  /** その場所の傾向（1〜2文）。 */
  tendency: string;
  /** 解析に使ったモデルと、指示の版（あとで版ごとに当たり具合を比べるため、記録に残す）。 */
  model?: string;
  promptVersion?: string;
};
/** レポートに載せるコメント（AIの下書きを、スタッフが確かめて直したもの）。 */
export type SiteComment = { summary: string; advice: string[] };

/** 文字列の配列だけを取り出す（Functions の戻り値の読み取り用）。 */
const stringList = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);

/** 肌・頭皮の観察（試作）の、保存するときの1か所ぶん。 */
export type SiteExamSiteInput = {
  siteId: string;
  image: ImageInput;
  /** 項目 → 段階。 */
  grades: Record<string, string>;
  /** 自動の読み取りの値（あれば。あとで候補の当たり具合を確かめる材料）。 */
  measures?: Record<string, unknown> | null;
};

export type SiteExamInput = {
  customerId: string;
  target: "skin" | "scalp";
  observedAt: string;
  /** レポートの文面の版。 */
  guideVersion: string;
  sites: SiteExamSiteInput[];
  /** 同意の記録（AIによる解析に画像を送ってよいか、など）。 */
  consent?: ConsentState;
  /** レポートに載せるコメント。 */
  comment?: SiteComment | null;
};

/** 保存してある、肌・頭皮の観察。 */
export type SiteExamRecord = {
  issuer?:Issuer|null;
  id: string;
  customerId: string;
  target: "skin" | "scalp";
  observedAt: string;
  guideVersion: string | null;
  sites: {
    siteId: string;
    imageUrl: string;
    /** 保存先のパス（次の回に、前回の画像として読み直すため）。 */
    storagePath: string;
    grades: Record<string, string>;
    ai: AnalyzeSiteImageResult | null;
    /** 高機能で、前回の画像と見比べた結果。 */
    compare: StoredAiCompare | null;
  }[];
  comment: SiteComment | null;
};

/**
 * 肌・頭皮の観察を入れる場所。
 * いまの Firestore のルールで読み書きできる `reports` に、kind: "siteExam" の文書として入れる
 * （新しいコレクションを作るとルールの変更と手動のデプロイが要るため。2026-11-29）。
 * 血管のレポートは observationId で引くだけなので、この文書と混ざらない。
 * ルールを変える機会があれば、専用のコレクションへ移す。
 */
const SITE_EXAM_KIND = "siteExam";

/** AI候補提示（試作）の候補1件。Functions の analyzeImagePatterns の戻り値。 */
export type AiPatternCandidate = {
  /** 28種の正規コード（サーバー側で照合済み）。 */
  code: string;
  confidence: "high" | "medium" | "low";
  /** そう見える理由（画像のどこがどう見えるか）。 */
  reason: string;
  /**
   * その特徴が見える代表点。画像の左上を原点とするパーセント座標
   * （x: 左端0〜右端100、y: 上端0〜下端100）。AIが位置を特定できない
   * 候補では null。旧い応答では欠ける場合があるため任意項目。
   */
  location?: { x: number; y: number } | null;
};

export type AnalyzeImagePatternsResult = {
  /** APIキーが未設定のときは false（エラーではなく未設定として扱う）。 */
  configured: boolean;
  candidates: AiPatternCandidate[];
  /** 画像の写り（2026-12-12 の版から）。poor のときは candidates が空。 */
  quality?: "good" | "partial" | "poor";
  /** 写りが good でないときの理由。 */
  qualityNote?: string;
  /** 形を選ぶ前に、AIが画像で見えたとしたこと。 */
  observations?: string[];
  model?: string;
  /** 解析の指示の版。 */
  promptVersion?: string;
};

/** AIによるレポート文の下書き（試作）の結果。Functions の draftReportText の戻り値。 */
export type DraftReportTextResult = {
  /** APIキーが未設定のときは false（エラーではなく未設定として扱う）。 */
  configured: boolean;
  /** 所見のまとめの下書き。 */
  summary: string;
  /** アドバイスの下書き。 */
  advice: string;
  /** AIに書き直させても残った、レポートで使わない言い方（スタッフが直す）。 */
  flagged: string[];
};

export type VideoInput = {
  /**
   * 動画の実体。Blob があればそのままアップロードする（base64 化しないため、
   * 大きな動画でもメモリを圧迫しない）。dataBase64 は Blob を持てない
   * 経路のための予備で、どちらか一方を指定する。
   */
  blob?: Blob;
  dataBase64?: string;
  mimeType: "video/webm" | "video/mp4";
  durationSec?: number;
};

export type InterventionInput = {
  category: string;
  gasType?: string;
  detail: string;
  timing: string;
};

export type ObservationInput = {
  patternMatches?: PatternMatch[];
  /** 28種の形を、AIの判定からスタッフがどう直したか（AIを使ったときだけ。patternReview.ts）。 */
  patternReview?: PatternReview | null;
  /** 高機能で、前回の画像と見比べた結果（見比べた回だけ）。 */
  aiCompare?: StoredAiCompare | null;
  /**
   * 顧客ID。指定があれば、この顧客の観察として保存する（氏名での突き合わせはしない）。
   * 同姓同名の別人が1人に混ざらないよう、画面からは必ずこれを渡す。
   */
  customerId?: string;
  subjectName: string;
  subjectId?: string;
  observedAt: string;
  finger: string;
  roomTempC?: number;
  restMinutes?: number;
  restrictionsOk: boolean;
  densityPerMm?: number;
  /**
   * 密度を画像の上で数えた記録。省略した更新では保存済みの記録に触らない。
   * null を渡すと記録を消す（密度を手入力に直したとき）。
   */
  densityMeasurement?: DensityMeasurement | null;
  /**
   * 視野（画像）ごとの記録（保存済みの画像のパスが鍵）。省略した更新では触らない。
   * null または空を渡すと消す。新規作成では imageCounts（画像の並び順）のほうを使う。
   */
  densityFields?: StoredDensityField[] | null;
  flow?: string;
  color?: string;
  flagGiant: boolean;
  flagHemorrhage: boolean;
  flagLoss: boolean;
  flagRamified: boolean;
  patterns: string[];
  changeVsPrev?: string;
  adviceMemo?: string;
  /** 手直しした「所見のまとめ」。空なら表示時に自動組立する。 */
  summaryNote?: string;
  referralGiven: boolean;
  trialName?: string;
  trialGroup?: string;
  interventions?: InterventionInput[];
  /**
   * 同意の記録。省略した更新では、保存済みの同意に触らない
   * （同意の欄を持たない画面からの更新で「未確認」に戻さないため）。
   */
  consent?: ConsentState;
};

export type CreateObservationArgs = ObservationInput & {
  fieldLinks?: FieldLink[];
  images: (ImageInput & { sourceKey?: string; patternFrame?: number; frame?: FrameInfo | null; tipReading?: TipReading })[];
  /** 画像ごとの視野の記録（images と同じ並び。数えていない画像は null）。 */
  imageCounts?: (FieldCount | null)[];
  primaryIndex?: number;
  video?: VideoInput;
  calibrationUmPerPx?: number;
};

export type UpdateObservationArgs = ObservationInput & {
  id: string;
  calibrationUmPerPx?: number;
};

/* ================= 試験コードの相互変換（画面 ⇔ models.ts） ================= */

const CATEGORY_TO_TYPE: Record<string, InterventionType> = {
  gas: "gas_inhalation",
  supplement: "supplement_food",
  exercise: "exercise",
  heat: "thermal",
  other: "other",
};
const TYPE_TO_CATEGORY: Record<string, string> = Object.fromEntries(
  Object.entries(CATEGORY_TO_TYPE).map(([k, v]) => [v, k]),
);
const TIMING_TO_MODEL: Record<string, InterventionTiming> = {
  before_obs: "before",
  after_obs: "after",
  between_visits: "during_period",
};
const TIMING_FROM_MODEL: Record<string, string> = Object.fromEntries(
  Object.entries(TIMING_TO_MODEL).map(([k, v]) => [v, k]),
);

function buildStudy(input: ObservationInput): StudyInfo | null {
  const studyName = input.trialName?.trim() ?? "";
  const interventions = input.interventions ?? [];
  if (!studyName && interventions.length === 0) return null;
  return {
    studyName,
    group: input.trialGroup?.includes("対照") ? "control" : "intervention",
    interventions: interventions.map((iv) => ({
      type: CATEGORY_TO_TYPE[iv.category] ?? "other",
      gasType:
        iv.category === "gas" ? ((iv.gasType ?? null) as GasType | null) : null,
      detail: iv.detail,
      timing: TIMING_TO_MODEL[iv.timing] ?? "during_period",
    })),
  };
}

function studyToCompat(study: StudyInfo | null): {
  trialName: string | null;
  trialGroup: string | null;
  interventions: InterventionRecord[];
} {
  if (!study) return { trialName: null, trialGroup: null, interventions: [] };
  return {
    trialName: study.studyName ? study.studyName : null,
    trialGroup: study.group === "control" ? "対照群" : "実施群",
    interventions: study.interventions.map((iv: Intervention, i) => ({
      id: i,
      category: TYPE_TO_CATEGORY[iv.type] ?? "other",
      gasType: iv.gasType ?? null,
      detail: iv.detail,
      timing: TIMING_FROM_MODEL[iv.timing] ?? "between_visits",
    })),
  };
}

/* ================= 血流速度（FlowVelocity ⇔ 画面の3値） ================= */

function encodeFlowNote(
  calibrationUmPerPx: number | null,
  pxPerSec: number,
): string {
  return `pxPerSec=${pxPerSec};umPerPx=${calibrationUmPerPx ?? ""}`;
}

function parseFlowNote(note: string | undefined): {
  pxPerSec: number | null;
  umPerPx: number | null;
} {
  if (!note) return { pxPerSec: null, umPerPx: null };
  const get = (key: string): number | null => {
    const m = note.match(new RegExp(`${key}=([0-9.]+)`));
    if (!m || !m[1]) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  };
  return { pxPerSec: get("pxPerSec"), umPerPx: get("umPerPx") };
}

function flowToCompat(obs: Observation): {
  calibrationUmPerPx: number | null;
  flowSpeedPxPerSec: number | null;
  flowSpeedMmPerSec: number | null;
  flowSpeedMethod: string | null;
} {
  const fv = obs.flowVelocity;
  if (!fv) {
    return {
      calibrationUmPerPx: null,
      flowSpeedPxPerSec: null,
      flowSpeedMmPerSec: null,
      flowSpeedMethod: null,
    };
  }
  const parsed = parseFlowNote(fv.note);
  let px = parsed.pxPerSec;
  let mm: number | null = null;
  if (fv.unit === "mm_per_sec") {
    mm = fv.value;
    if (px == null && parsed.umPerPx != null && parsed.umPerPx > 0) {
      px = (fv.value * 1000) / parsed.umPerPx;
    }
  } else {
    px = fv.value;
    if (parsed.umPerPx != null) mm = (fv.value * parsed.umPerPx) / 1000;
  }
  return {
    calibrationUmPerPx: parsed.umPerPx,
    flowSpeedPxPerSec: px,
    flowSpeedMmPerSec: mm,
    flowSpeedMethod: fv.method,
  };
}

/* ================= 所見のまとめ・次回文（表示時に組み立てる） ================= */

const STANDARD_NEXT_NOTE =
  "次回は3か月後を目安に、同じ指・同じ条件で観察し、変化を比べます。";

function buildSummaryText(r: {
  finger: string;
  densityPerMm: number | null;
  flow: string | null;
  color: string | null;
  patterns: string[];
  changeVsPrev: string | null;
  flagGiant: boolean;
  flagHemorrhage: boolean;
  flagLoss: boolean;
  flagRamified: boolean;
}): string {
  const parts: string[] = [];
  parts.push(
    `今回の観察では、${capillaryFingerLabels[r.finger] ?? "指"}の毛細血管を確認しました。`,
  );
  if (r.densityPerMm != null)
    parts.push(`密度は1mmあたり${r.densityPerMm}本でした。`);
  if (r.flow) parts.push(`流れの印象は「${capillaryFlowLabels[r.flow] ?? r.flow}」でした。`);
  if (r.color)
    parts.push(`色の印象は「${capillaryColorLabels[r.color] ?? r.color}」でした。`);
  const names = r.patterns
    .map((code) => capillaryPatternByCode[code]?.name)
    .filter((n): n is string => Boolean(n));
  if (names.length > 0)
    parts.push(`形は「${names.join("」「")}」に近いものが見られました。`);
  if (r.changeVsPrev)
    parts.push(
      `前回との比較では「${capillaryChangeLabels[r.changeVsPrev] ?? r.changeVsPrev}」です。`,
    );
  const flagNames = (
    [
      ["giant", r.flagGiant],
      ["hemorrhage", r.flagHemorrhage],
      ["loss", r.flagLoss],
      ["ramified", r.flagRamified],
    ] as [ClinicalFlagKey, boolean][]
  )
    .filter(([, on]) => on)
    .map(([k]) => capillaryClinicalFlagLabels[k]);
  if (flagNames.length > 0)
    parts.push(
      `${flagNames.join("、")}が確認されたため、医療機関への受診をおすすめします。`,
    );
  return parts.join("");
}

/* ================= 共通ヘルパー ================= */

/**
 * Firebase のエラーを、スタッフ向けの平易な日本語に置き換える。
 * SDK の英語メッセージ（例：storage/unauthorized の長い文）をそのまま
 * 画面に出さないために、画面側のエラー表示はこの関数を通す。
 * コードが判定できない場合は、元のメッセージをそのまま返す。
 */
export function describeFirebaseError(e: unknown): string {
  const code =
    typeof e === "object" && e !== null && "code" in e
      ? String((e as { code?: unknown }).code ?? "")
      : "";
  switch (code) {
    case "storage/unauthorized":
      return "保存先へのアクセスが許可されませんでした。管理者に、保存先（Storage）の設定を確認するようお伝えください。";
    case "storage/unauthenticated":
      return "ログインの有効期限が切れている可能性があります。一度ログアウトして、ログインし直してください。";
    case "storage/object-not-found":
      return "保存済みのファイルが見つかりませんでした。データが不完全な可能性があります。管理者にお伝えください。";
    case "storage/quota-exceeded":
      return "保存容量の上限に達しています。管理者にお伝えください。";
    case "storage/retry-limit-exceeded":
      return "通信が不安定で、保存を完了できませんでした。ネットワークを確認して、もう一度お試しください。";
    case "storage/canceled":
      return "保存が中断されました。もう一度お試しください。";
    case "permission-denied":
    case "firestore/permission-denied":
      return "この操作を行う権限がありません。スタッフ登録の状態を管理者に確認してください。";
    case "unauthenticated":
      return "ログインが必要です。ログインし直してください。";
    case "unavailable":
    case "firestore/unavailable":
      return "サーバーに接続できませんでした。ネットワークを確認して、もう一度お試しください。";
    case "deadline-exceeded":
      return "処理に時間がかかりすぎました。もう一度お試しください。";
    default:
      break;
  }
  if (e instanceof Error && e.message) return e.message;
  return "処理に失敗しました。もう一度お試しください。";
}

function currentUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("ログインが必要です");
  return uid;
}

/**
 * 操作ログを残す（だれが・いつ・何をしたか）。ログは追記だけで、書き換え・削除はできない（ルール）。
 * salonIds は、このログを見られるサロン。スタッフ・責任者は自分のサロン（ルールで決まる）。
 * 管理者の操作は、対象のお客様のサロンを入れる（そのサロンの責任者が、メディプロが見たことも分かるように）。
 * 氏名・メモの本文などの中身はログに入れない。
 */
async function writeAudit(
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string,
  opts: { detail?: unknown; patientId?: string | null; salonIds?: string[] } = {},
): Promise<void> {
  try {
    const access = getAccess();
    let salonIds = ownSalonIds(access);
    if (isAdminAccess(access)) {
      if (opts.salonIds) salonIds = opts.salonIds;
      else if (opts.patientId) salonIds = await patientSalonIds(opts.patientId);
    }
    await addDoc(collection(db, "auditLogs"), {
      actorUid: currentUid(),
      actorName: access.name || auth.currentUser?.email || "",
      action,
      targetType,
      targetId,
      salonIds,
      at: serverTimestamp(),
      ...(opts.patientId ? { patientId: opts.patientId } : {}),
      ...(opts.detail !== undefined ? { detail: opts.detail } : {}),
    });
  } catch {
    // 監査ログの失敗で本体の操作を止めない。
  }
}

/** お客様の salonIds（ログ用。読めなければ空）。 */
async function patientSalonIds(patientId: string): Promise<string[]> {
  try {
    const p = ((await getDoc(doc(db, "patients", patientId))).data() as Patient | undefined);
    return Array.isArray(p?.salonIds) ? (p!.salonIds as string[]) : [];
  } catch {
    return [];
  }
}

function base64ToBytes(dataBase64: string): Uint8Array {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("画像の読み込みに失敗しました"));
        return;
      }
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
    reader.readAsDataURL(blob);
  });
}

function newFileToken(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * サロンでの絞り込み。管理者は絞らない。ほかのスタッフは、自店だけの記録に限定。
 * ルールが「絞り込みのある問い合わせ」しか通さないので、一覧を読むところには必ず付ける。
 */
function salonScope(): QueryConstraint[] {
  const access = getAccess();
  if (isAdminAccess(access)) return [];
  // サロンに入っていないスタッフは、何も見られない（ありえないIDで絞る）。
  return [where("salonIds", "==", [access.salonId ?? "__none__"])];
}

/** 旧版の配列検索用の索引しかない環境でも、絞り込みは必ずサーバーで行う。 */
async function recentObservations(limit: number) {
  const base = query(collection(db, "observations"), ...salonScope());
  try {
    return await getDocs(query(base, orderBy("recordedAt", "desc"), fsLimit(limit)));
  } catch (error) {
    if (isAdminAccess() || (error as { code?: string })?.code !== "failed-precondition") throw error;
    const snap = await getDocs(base);
    return { docs: snap.docs.sort((a,b) => (b.data().recordedAt?.toMillis?.() ?? 0) - (a.data().recordedAt?.toMillis?.() ?? 0)).slice(0, limit) };
  }
}

/** その顧客の salonIds（観察・レポートを作るときに、同じ値を持たせる）。 */
async function salonIdsOfPatient(patientId: string): Promise<string[]> {
  const patient = await loadPatient(patientId);
  return Array.isArray(patient?.salonIds) ? patient!.salonIds! : [];
}

async function loadPatient(patientId: string): Promise<Patient | null> {
  const snap = await getDoc(doc(db, "patients", patientId));
  if (!snap.exists()) return null;
  const patient = snap.data() as Patient;
  return patient;
}

async function loadAllPatients(): Promise<Map<string, Patient>> {
  const snap = await getDocs(query(collection(db, "patients"), ...salonScope()));
  const map = new Map<string, Patient>();
  for (const d of snap.docs) {
    const patient = d.data() as Patient;
    map.set(d.id, patient);
  }
  return map;
}

function toCustomer(id: string, p: Patient): CustomerRecord {
  return {
    id,
    displayName: p.displayName ?? "",
    nameKana: p.nameKana ? p.nameKana : null,
    birthDate: p.birthDate ? p.birthDate : null,
    sex: p.sex === "female" || p.sex === "male" || p.sex === "other" ? p.sex : null,
    memberNumber: p.memberNumber ? p.memberNumber : null,
    localCode: p.patientCode ? p.patientCode : null,
    note: p.note ? p.note : null,
    phone: p.phone ? p.phone : null,
    email: p.email ? p.email : null,
    postalCode: p.postalCode ? p.postalCode : null,
    address: p.address ? p.address : null,
    memos: visibleMemos(p.memos),
    deliveries: visibleDeliveries(p.deliveries),
    consent: toCustomerConsent(p.consent),
  };
}

function toCustomerConsent(raw: Patient["consent"]): CustomerConsent | null {
  if (!raw || typeof raw !== "object") return null;
  const state = normalizeConsent(raw.state);
  if (!isConsentComplete(state)) return null;
  const at = raw.at as { toDate?: () => Date } | string | null | undefined;
  const iso = typeof at === "string" ? at : at && typeof at.toDate === "function" ? at.toDate().toISOString() : null;
  return { state, at: iso, version: raw.version ?? null, byName: raw.byName ?? null, office:raw.office };
}

/** 見せてよいお渡しの記録（新しい順）。メモと同じく、管理者は全部、ほかのスタッフは自分のサロンの記録だけ。 */
function visibleDeliveries(list: Patient["deliveries"]): ReportDelivery[] {
  const access = getAccess();
  return (Array.isArray(list) ? list : [])
    .filter((d) => d && typeof d.reportId === "string" && typeof d.at === "string")
    .filter((d) => isAdminAccess(access) || (access.salonId !== null && d.salonId === access.salonId))
    .map((d) => ({ ...d, note: d.note ?? "", salonId: d.salonId ?? null }))
    .sort((x, y) => y.at.localeCompare(x.at));
}

/**
 * 見せてよいメモ（新しい順）。管理者は全部。ほかのスタッフは、自分のサロンで書いたメモだけ。
 * 旧共有分はデータベースで店舗からの取得を拒否する。
 */
function visibleMemos(memos: Patient["memos"]): CustomerMemo[] {
  const access = getAccess();
  return (Array.isArray(memos) ? memos : [])
    .filter((m) => m && typeof m.text === "string")
    .filter((m) => isAdminAccess(access) || (access.salonId !== null && m.salonId === access.salonId))
    .map((m) => ({ id: m.id, at: m.at, text: m.text, byUid: m.byUid, byName: m.byName, salonId: m.salonId ?? null }))
    .sort((x, y) => y.at.localeCompare(x.at));
}

async function loadAllCustomers(): Promise<CustomerRecord[]> {
  const patients = await loadAllPatients();
  return [...patients.entries()].map(([id, p]) => toCustomer(id, p));
}

function customerDocFromInput(input: CustomerInput): DocumentData {
  return {
    displayName: input.displayName.trim(),
    nameKana: input.nameKana?.trim() ? input.nameKana.trim() : null,
    birthDate: input.birthDate ? input.birthDate : null,
    sex: input.sex ?? null,
    memberNumber: normalizeMemberNumber(input.memberNumber),
    patientCode: input.localCode?.trim() ?? "",
    note: input.note?.trim() ?? "",
    phone: normalizePhone(input.phone),
    email: input.email?.normalize("NFKC").trim().toLowerCase() || null,
    postalCode: normalizePostalCode(input.postalCode),
    address: input.address?.trim() || null,
    updatedAt: serverTimestamp(),
  };
}

/** 入力の検査と重複の確認。問題があれば日本語のメッセージで例外にする。 */
async function assertCustomerSavable(input: CustomerInput, ignoreId?: string): Promise<void> {
  const invalid = validateCustomerInput(input);
  if (invalid) throw new Error(invalid);
  const dup = findDuplicate(input, await loadAllCustomers(), ignoreId);
  if (dup?.kind === "memberNumber")
    throw new Error(
      `この会員番号は「${dup.customer.displayName}」さんで登録済みです。一覧から選んでください。`,
    );
  if (dup?.kind === "nameAndBirth")
    throw new Error(
      `同じお名前・生年月日の方（${dup.customer.displayName}さん）が登録済みです。一覧から選んでください。`,
    );
}

async function findOrCreatePatient(
  displayName: string,
  patientCode: string,
): Promise<string> {
  const snap = await getDocs(
    query(collection(db, "patients"), where("displayName", "==", displayName), ...salonScope()),
  );
  for (const d of snap.docs) {
    const p = d.data() as Patient;
    if (Array.isArray(p.salonIds) && sameStore(p.salonIds,ownSalonIds()) && (p.patientCode ?? "") === patientCode) return d.id;
  }
  const ref = await addDoc(collection(db, "patients"), {
    displayName,
    patientCode,
    ...newPatientOwner(),
    rootsMemberId: null,
    createdBy: currentUid(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

async function findReportForObservation(
  observationId: string,
): Promise<{ id: string; report: Report } | null> {
  const snap = await getDocs(
    query(
      collection(db, "reports"),
      where("observationId", "==", observationId),
      ...salonScope(),
      fsLimit(1),
    ),
  );
  const first = snap.docs[0];
  if (!first) return null;
  return { id: first.id, report: first.data() as Report };
}

const CLAIM_TOKEN_KEY = (reportId: string) => `capillary-claim-token-v2:${JSON.stringify([currentUid(), getAccess().role, getAccess().salonId, reportId])}`;

function cachedClaimToken(reportId: string | null): string | null {
  if (!reportId) return null;
  try {
    const key=CLAIM_TOKEN_KEY(reportId);
    const expiresAt=window.sessionStorage.getItem(key+":expires");
    if (expiresAt && !(Date.parse(expiresAt)>Date.now())) return null;
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 画像の所属（removeImage は試用版の形に合わせて画像IDだけで呼ばれる）。 */
const imageOwnerCache = new Map<string, string>();

async function downloadUrl(path: string): Promise<string> {
  return getDownloadURL(storageRef(storage, path));
}

/** Firestore の Observation を画面側の形へ変換する。 */
function publicProfile(raw:unknown):IssuerProfile {
  const p=(raw??{}) as Partial<IssuerProfile>;
  const clean=(v:unknown,max:number)=>typeof v==="string" && v.length<=max ? v.trim() : "";
  const logo=clean(p.logo,55000);
  return {name:clean(p.name,60),address:clean(p.address,90),phone:clean(p.phone,30),
    logo:/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(logo) ? logo : ""};
}

// 所属は閲覧者でなく記録から決める。共有・不明のときは発行元を推測しない。
async function issuerFor(ids:unknown):Promise<Issuer|null>{
  if(ids===undefined || (Array.isArray(ids) && ids.length===0))return {name:"メディプロ医薬",company:true};
  if(!Array.isArray(ids) || ids.length!==1 || typeof ids[0]!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(ids[0]))return null;
  try{
    const shop=(await getDoc(doc(db,"salons",ids[0]))).data();
    if(!shop)return null;
    const profile=publicProfile(shop.reportIssuer);
    const name=profile.name || (typeof shop.name==="string" ? shop.name.trim() : "");
    return name ? {...profile,name} : null;
  }catch{return null;}
}

async function toRecord(
  id: string,
  obs: Observation,
): Promise<ObservationRecord> {
  const [patient,reportInfo,issuer,media]=await Promise.all([
    loadPatient(obs.patientId),findReportForObservation(id),issuerFor(obs.salonIds),
    recordMedia(obs,path=>reportUrl(()=>downloadUrl(path)),true),
  ]);
  const record=await buildRecord(id, obs, {
    patient,
    customer: patient ? toCustomer(obs.patientId, patient) : null,
    reportInfo,
    receiveToken: cachedClaimToken(reportInfo?.id ?? null),
    urlFor: downloadUrl,
    media,
    withVideo: true,
  });
  record.issuer=issuer;
  return record;
}

function recordMedia(obs:Observation,read:(path:string)=>Promise<string>,withVideo:boolean){
  const all=obs.images??[];
  const matches=cleanMatches(obs.patternMatches,obs.patterns??[],all.map(m=>m.storagePath));
  const photos=all.filter(m=>!m.patternFrame||matches.some(hit=>hit.imageKey===m.storagePath));
  const paths=photos.map(m=>m.storagePath);
  if(withVideo&&obs.videos?.[0])paths.push(obs.videos[0].storagePath);
  return resolveMedia(paths,async path=>{try{return await read(path)}catch{return ""}})
    .then(urls=>({photos,matches,urls}));
}

type RecordContext = {
  media?:Awaited<ReturnType<typeof recordMedia>>;
  patient: Patient | null;
  customer: CustomerRecord | null;
  reportInfo: { id: string; report: Report } | null;
  receiveToken: string | null;
  urlFor: (path: string) => Promise<string>;
  withVideo: boolean;
};

/** 観察の文書から画面の形を作る（スタッフの画面と、QRで開くレポートの両方で使う）。 */
async function buildRecord(
  id: string,
  obs: Observation,
  ctx: RecordContext,
): Promise<ObservationRecord> {
  const { patient, reportInfo } = ctx;
  const {photos,urls, matches:patternMatches}=ctx.media??await recordMedia(obs,ctx.urlFor,ctx.withVideo);
  const flow = flowToCompat(obs);
  const study = studyToCompat(obs.study ?? null);

  const images: ObservationImageRecord[] = [];
  const patternFrames: NonNullable<ObservationRecord["patternFrames"]> = [];
  for(const media of photos){
    if(!media.patternFrame)imageOwnerCache.set(media.storagePath,id);
    const url=urls.get(media.storagePath)??"";
    if (media.patternFrame) {
      patternFrames.push({ id: media.storagePath, url, number: media.patternFrame });
      continue;
    }
    images.push({
      id: media.storagePath,
      url,
      isPrimary: media.isPrimary ?? false,
      tipReading: cleanTipReading(media.tipReading),
      frame: photoFrame(media.frame),
    });
  }
  const firstVideo = ctx.withVideo ? (obs.videos ?? [])[0] : undefined;
  let video: ObservationVideoRecord | null = null;
  if (firstVideo) {
    const url=urls.get(firstVideo.storagePath)??"";
    video = {
      url,
      mimeType: firstVideo.contentType,
      storagePath: firstVideo.storagePath,
      durationSec: null,
    };
  }

  const base = {
    finger: obs.finger,
    densityPerMm: obs.densityPerMm ?? null,
    flow: obs.flowImpression ? obs.flowImpression : null,
    color: obs.colorImpression ? obs.colorImpression : null,
    patterns: obs.patterns ?? [],
    changeVsPrev: obs.changeVsPrevious ?? null,
    flagGiant: obs.clinicalFlags?.giant ?? false,
    flagHemorrhage: obs.clinicalFlags?.hemorrhage ?? false,
    flagLoss: obs.clinicalFlags?.loss ?? false,
    flagRamified: obs.clinicalFlags?.ramified ?? false,
  };

  return {
    id,
    patientId: obs.patientId,
    reportId: reportInfo?.id ?? null,
    receiveToken: ctx.receiveToken,
    subjectName: patient?.displayName ?? "",
    subjectId: patient?.patientCode ? patient.patientCode : null,
    observedAt: obs.recordedAt?.toDate
      ? obs.recordedAt.toDate().toISOString()
      : new Date().toISOString(),
    roomTempC: (obs.conditions?.roomTempC as number | null) ?? null,
    restMinutes: (obs.conditions?.restMinutes as number | null) ?? null,
    restrictionsOk: obs.conditions?.restrictionsOk ?? false,
    adviceMemo: obs.adviceNote ? obs.adviceNote : null,
    referralGiven: obs.referralGiven ?? false,
    // 手直ししたまとめが保存されていればそれを優先し、なければ自動組立。
    summary: obs.summaryNote?.trim()
      ? obs.summaryNote
      : buildSummaryText(base),
    summaryNote: obs.summaryNote?.trim() ? obs.summaryNote : null,
    nextNote: STANDARD_NEXT_NOTE,
    status: obs.status,
    finalizedAt: reportInfo?.report.finalizedAt?.toDate
      ? reportInfo.report.finalizedAt.toDate().toISOString()
      : null,
    images,
    patternMatches,
    fieldLinks: cleanLinks(obs.fieldLinks, images.map(img=>img.id)),
    segmentsPx: obs.flowVelocity?.segmentsPx,
    flowCheck: readCheck(obs.flowCheck),
    patternFrames,
    video,
    ...flow,
    ...study,
    ...base,
    consent: normalizeConsent(obs.consent),
    consentRecord: {
      formVersion: typeof obs.consent?.formVersion === "string" ? obs.consent.formVersion : null,
      recordedAt: obs.consent?.recordedAt?.toDate
        ? obs.consent.recordedAt.toDate().toISOString()
        : null,
    },
    densityMeasurement: normalizeMeasurement(obs.densityMeasurement),
    densityFields: storedFieldsOf(obs),
    customer: ctx.customer,
    aiCompare: cleanCompare((obs as { aiCompare?: unknown }).aiCompare),
  };
}

/** 肌・頭皮の記録の文書から画面の形を作る（スタッフの画面と、QRで開くレポートの両方で使う）。 */
async function siteExamFromDoc(
  id: string,
  data: DocumentData,
  customerId: string,
  urlFor: (path: string) => Promise<string>,
): Promise<SiteExamRecord> {
  const sites = [];
  for (const site of (data.sites ?? []) as {
    siteId: string;
    storagePath: string;
    grades?: Record<string, string>;
    measures?: { ai?: AnalyzeSiteImageResult | null; compare?: unknown } | null;
  }[]) {
    const ai = site.measures?.ai;
    let imageUrl = "";
    try {
      imageUrl = await urlFor(site.storagePath);
    } catch {
      imageUrl = "";
    }
    sites.push({
      siteId: site.siteId,
      imageUrl,
      storagePath: site.storagePath,
      compare: cleanCompare(site.measures?.compare),
      grades: normalizeGrades(site.grades),
      // 古い記録は、AIの結果が項目の並びだけだった。その形は使わない。
      ai: ai && !Array.isArray(ai) && Array.isArray(ai.findings) ? ai : null,
    });
  }
  return {
    id,
    customerId,
    target: data.target,
    observedAt: data.observedAt,
    guideVersion: data.guideVersion ?? null,
    sites,
    comment: data.comment && typeof data.comment.summary === "string" ? data.comment : null,
  };
}

/** サーバーから届いた文書の日時（{__ts: ミリ秒}）を Firestore の Timestamp に戻す。 */
function reviveTimestamps(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reviveTimestamps);
  if (value && typeof value === "object") {
    const keys = Object.keys(value as object);
    const ts = (value as { __ts?: unknown }).__ts;
    if (keys.length === 1 && typeof ts === "number") return Timestamp.fromMillis(ts);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = reviveTimestamps(v);
    return out;
  }
  return value;
}

/** QRコードで開いたレポート（お客様のスマホ）。 */
export type SharedReportView =
  | {
      kind: "capillary";
      reportId: string;
      expiresAt: string;
      importedAt: string | null;
      observation: ObservationRecord;
      videoAvailable?: boolean;
      previous: ObservationRecord | null;
      history: { id: string; observedAt: string; value: number | null }[];
    }
  | {
      kind: "siteExam";
      reportId: string;
      expiresAt: string;
      importedAt: string | null;
      subjectName: string;
      exam: SiteExamRecord;
      previous: SiteExamRecord | null;
    };

export type SharedReportWire = {
  issuer?:Issuer|null;
  videoAvailable?: boolean;
  kind: "capillary" | "siteExam";
  reportId: string;
  expiresAt: string;
  importedAt: string | null;
  patient: { displayName: string; memberNumber: string | null };
  finalizedAt?: string | null;
  observation?: { id: string; data: unknown };
  exam?: { id: string; data: unknown };
  previous: { id: string; data: unknown } | null;
  history?: { id: string; observedAt: string; value: number | null }[];
  urls: Record<string, string>;
};

/** サーバーの答えを画面の形へ（テストでも使う）。 */
export async function sharedReportFromWire(w: SharedReportWire): Promise<SharedReportView> {
  const urlFor = async (path: string) => w.urls[path] ?? "";
  const patient = { displayName: w.patient.displayName, memberNumber: w.patient.memberNumber ?? undefined } as unknown as Patient;
  const customer = {
    id: "",
    displayName: w.patient.displayName,
    nameKana: null,
    birthDate: null,
    sex: null,
    memberNumber: w.patient.memberNumber,
    localCode: null,
    note: null,
    phone: null,
    email: null,
    postalCode: null,
    address: null,
    memos: [],
    deliveries: [],
    consent: null,
  } as CustomerRecord;
  if (w.kind === "siteExam" && w.exam) {
    const exam = await siteExamFromDoc(w.exam.id, reviveTimestamps(w.exam.data) as DocumentData, "", urlFor);
    exam.issuer=w.issuer??null;
    const previous = w.previous
      ? await siteExamFromDoc(w.previous.id, reviveTimestamps(w.previous.data) as DocumentData, "", urlFor)
      : null;
    return { kind: "siteExam", reportId: w.reportId, expiresAt: w.expiresAt, importedAt: w.importedAt, subjectName: w.patient.displayName, exam, previous };
  }
  const build = (id: string, data: unknown, finalizedAt: string | null) =>
    buildRecord(id, reviveTimestamps(data) as Observation, {
      patient,
      customer,
      reportInfo: finalizedAt
        ? { id: w.reportId, report: { finalizedAt: Timestamp.fromDate(new Date(finalizedAt)) } as unknown as Report }
        : null,
      receiveToken: null,
      urlFor,
      withVideo: false,
    });
  const observation = await build(w.observation!.id, w.observation!.data, w.finalizedAt ?? null);
  observation.issuer=w.issuer??null;
  const previous = w.previous ? await build(w.previous.id, w.previous.data, null) : null;
  return {
    kind: "capillary",
    reportId: w.reportId,
    expiresAt: w.expiresAt,
    importedAt: w.importedAt,
    observation,
    previous,
    history: w.history ?? [],
    videoAvailable: w.videoAvailable === true,
  };
}

/**
 * 保存用の同意データ。記録日時と記録者は、内容を新しく記録するときだけ付ける。
 */
async function readConsentOffice(customerId:string,tx?:import("firebase/firestore").Transaction){
  const read=async (table:string,id:string)=>{
    const ref=doc(db,table,id);
    return (await (tx?tx.get(ref):getDoc(ref))).data();
  };
  const ids=(await read("patients",customerId))?.salonIds;
  if(!Array.isArray(ids)||ids.length===0)return officeFor(ids);
  if(ids.length!==1||typeof ids[0]!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(ids[0]))return null;
  return officeFor(ids,await read("salons",ids[0]));
}

async function consentDocFromState(state: ConsentState,patientId:string): Promise<DocumentData> {
  const saved=isConsentComplete(state)?(await loadPatient(patientId))?.consent:null;
  const signed=saved&&sameConsent(normalizeConsent(saved.state),state)?saved:null;
  return {
    ...normalizeConsent(state),
    formVersion: signed?.version??"unconfirmed",
    ...(signed?.office?{office:signed.office}:{}),
    recordedAt: signed?.at??serverTimestamp(),
    recordedBy: currentUid(),
  };
}

/** 観察の文書から、視野の記録を取り出す（旧い観察は、数えた1枚を代表画像の視野として扱う）。 */
function storedFieldsOf(obs: Observation): StoredDensityField[] {
  const images = (obs.images ?? []).filter(m => !m.patternFrame);
  const primary = images.find((m) => m.isPrimary) ?? images[0];
  const legacy = normalizeMeasurement(obs.densityMeasurement);
  return fieldsOfObservation({
    storedFields: obs.densityFields,
    // 本数を手で書き換えた回は、数えた記録が今の本数のものではないので使わない。
    legacyMeasurement:
      legacy && legacy.densityPerMm === (obs.densityPerMm ?? null) ? legacy : null,
    primaryImageKey: primary?.storagePath ?? null,
  });
}

// 動画を差し替え・削除したとき、旧動画の照合画像と座標も一緒に外す。
function withoutPatternFrames(data: Observation): DocumentData {
  const images = (data.images ?? []).filter(m => !m.patternFrame);
  if (images.length === (data.images ?? []).length) return {};
  return { images, patternMatches: cleanMatches(data.patternMatches, data.patterns, images.map(m => m.storagePath)) };
}

function observationDataFromInput(
  input: ObservationInput,
  patientId: string,
): DocumentData {
  return {
    patientId,
    recordedAt: Timestamp.fromDate(new Date(input.observedAt)),
    finger: input.finger,
    conditions: {
      // 未入力は null（未記録）。数値で偽らないための意図的な null。
      roomTempC: input.roomTempC ?? null,
      restMinutes: input.restMinutes ?? null,
      restrictionsOk: input.restrictionsOk,
    },
    densityPerMm: input.densityPerMm ?? null,
    ...(input.densityMeasurement !== undefined
      ? { densityMeasurement: input.densityMeasurement }
      : {}),
    ...(input.densityFields !== undefined ? { densityFields: input.densityFields ?? [] } : {}),
    flowImpression: input.flow ?? "",
    colorImpression: input.color ?? "",
    patterns: input.patterns,
    // AIを使った回だけ残す（渡されないときは、保存済みの値を消さない）。
    ...(input.patternReview !== undefined ? { patternReview: input.patternReview } : {}),
    ...(input.aiCompare !== undefined ? { aiCompare: input.aiCompare } : {}),
    clinicalFlags: {
      giant: input.flagGiant,
      hemorrhage: input.flagHemorrhage,
      loss: input.flagLoss,
      ramified: input.flagRamified,
    },
    changeVsPrevious: input.changeVsPrev ?? null,
    adviceNote: input.adviceMemo ?? "",
    summaryNote: input.summaryNote ?? "",
    referralGiven: input.referralGiven,
    study: buildStudy(input),
    updatedAt: serverTimestamp(),
  };
}

async function uploadImage(
  patientId: string,
  observationId: string,
  image: ImageInput,
  index: number,
): Promise<MediaRef> {
  const ext = image.mimeType === "image/png" ? "png" : "jpg";
  const path = `capillary/${patientId}/${observationId}/images/${index}-${newFileToken()}.${ext}`;
  const bytes = base64ToBytes(image.dataBase64);
  await uploadBytes(storageRef(storage, path), bytes, {
    contentType: image.mimeType,
  });
  return { storagePath: path, contentType: image.mimeType, sizeBytes: bytes.length };
}

async function uploadVideo(
  patientId: string,
  observationId: string,
  video: VideoInput,
): Promise<MediaRef> {
  const ext = video.mimeType === "video/mp4" ? "mp4" : "webm";
  const path = `capillary/${patientId}/${observationId}/videos/video-${newFileToken()}.${ext}`;
  // Blob があればそのまま送る（base64 化すると大きな動画でメモリを圧迫する）。
  if (video.blob) {
    await uploadBytes(storageRef(storage, path), video.blob, {
      contentType: video.mimeType,
    });
    return { storagePath: path, contentType: video.mimeType, sizeBytes: video.blob.size };
  }
  if (!video.dataBase64) throw new Error("動画データがありません");
  const bytes = base64ToBytes(video.dataBase64);
  await uploadBytes(storageRef(storage, path), bytes, {
    contentType: video.mimeType,
  });
  return { storagePath: path, contentType: video.mimeType, sizeBytes: bytes.length };
}

async function deleteStorageQuietly(path: string): Promise<void> {
  try {
    await deleteObject(storageRef(storage, path));
  } catch {
    // 既に無い場合などは無視する。
  }
}

// The report and its comparison query start together. Share only concurrent reads.
const pendingVisits=new Map<string,ReturnType<typeof fetchVisit>>();
function fetchVisit(id:string){return getDoc(doc(db,"observations",id))}
function readVisit(id:string){
  const {role,salonId}=getAccess();
  const key=JSON.stringify([currentUid(),role,salonId,id]);
  const active=pendingVisits.get(key);
  if(active)return active;
  const read=fetchVisit(id).finally(()=>pendingVisits.delete(key));
  pendingVisits.set(key,read);
  return read;
}

async function getObservationDoc(
  id: string,
): Promise<{ ref: ReturnType<typeof doc>; data: Observation }> {
  const ref = doc(db, "observations", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("観察が見つかりません");
  return { ref, data: snap.data() as Observation };
}

/* ================= api 本体 ================= */

/** 一覧用の1件を組み立てる（観察一覧と顧客ごとの履歴で共用）。 */
function toListItem(
  id: string,
  obs: Observation,
  patient: Patient | null,
): ObservationListItem {
  const primary =
    (obs.images ?? []).find((m) => m.isPrimary) ?? (obs.images ?? []).find(m => !m.patternFrame);
  // Only share an in-flight read between the timeline and history on this screen.
  const owner=currentUid();
  let pending:Promise<string|null>|undefined;
  const loadPhoto=primary?()=>{
    if(auth.currentUser?.uid!==owner)return Promise.resolve(null);
    return pending??=downloadUrl(primary.storagePath).then(url=>{
      if(auth.currentUser?.uid!==owner)return null;
      imageOwnerCache.set(primary.storagePath,id);
      return url;
    }).catch(()=>null).finally(()=>{pending=undefined});
  }:undefined;
  const flow = flowToCompat(obs);
  return {
    id,
    patientId: obs.patientId,
    memberNumber: patient?.memberNumber ? patient.memberNumber : null,
    subjectName: patient?.displayName ?? "",
    subjectId: patient?.patientCode ? patient.patientCode : null,
    observedAt: obs.recordedAt?.toDate
      ? obs.recordedAt.toDate().toISOString()
      : new Date().toISOString(),
    finger: obs.finger,
    status: obs.status,
    hasClinicalFlag: Boolean(
      obs.clinicalFlags?.giant ||
        obs.clinicalFlags?.hemorrhage ||
        obs.clinicalFlags?.loss ||
        obs.clinicalFlags?.ramified,
    ),
    patternCount: (obs.patterns ?? []).length,
    densityPerMm: obs.densityPerMm ?? null,
    patternCodes: obs.patterns ?? [],
    primaryImageUrl:null,loadPhoto,
    hasVideo: (obs.videos ?? []).length > 0,
    flowSpeedMmPerSec: flow.flowSpeedMmPerSec,
    trialName: obs.study?.studyName ? obs.study.studyName : null,
  };
}

export type SalonRecord = { reportIssuer?:IssuerProfile; id: string; name: string; active: boolean; creditTrial?: boolean };

export type StaffRecord = {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  salonId: string | null;
  active: boolean;
};

export type StaffInput = {
  /** 変更のときだけ。 */
  uid?: string;
  /** 新しく登録するときだけ。 */
  email?: string;
  displayName: string;
  role: StaffRole;
  salonId: string | null;
  active: boolean;
};

/** Functions を呼ぶ。Functions の日本語のメッセージは、そのまま画面に出せる形で投げ直す。 */
async function callFn<Req, Res>(fn: (data: Req) => Promise<{ data: Res }>, data: Req): Promise<Res> {
  try {
    return (await fn(data)).data;
  } catch (e) {
    const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code?: unknown }).code) : "";
    if (code === "functions/not-found" || code === "functions/internal" || code === "functions/unavailable") {
      throw new Error("この機能の準備がまだ済んでいません（サーバー側の更新が必要です）。管理者にお伝えください。");
    }
    const message = e instanceof Error ? e.message : "";
    // HttpsError のメッセージは日本語で書いてある。英語の既定の文は出さない。
    if (message && /[\u3040-\u30ff\u4e00-\u9fff]/.test(message)) throw new Error(message);
    throw e;
  }
}

async function sendSetupMail(email: string): Promise<boolean> {
  try {
    auth.languageCode = "ja";
    await sendPasswordResetEmail(auth, email);
    return true;
  } catch {
    return false;
  }
}

/**
 * AIの呼び出しに付ける「券」。クレジットの引換券のID、またはサロンのキーで使うときの段（"own:standard"／"own:pro"）。
 * サロンのキーのときは、サーバーへ aiTier として送る（2026-12-01、サロンごとのAIのキー）。
 */
export function aiTicketArgs(ticket: string | null | undefined): { proExamId?: string; aiTier?: "standard" | "pro" } {
  if (!ticket) return {};
  if (ticket === "own:pro") return { aiTier: "pro" };
  if (ticket === "own:standard") return { aiTier: "standard" };
  return { proExamId: ticket };
}

export type AiProvider = "openai" | "gemini" | "anthropic";
export type OwnAi = {
  provider: AiProvider;
  standardModel: string;
  proModel: string;
};
export type AiTarget = { scope: "company"; salonId?: never } | { scope: "salon"; salonId: string };
export type SalonAiView = {
  salonId: string | null;
  scope: "company" | "salon";
  systemDefault: boolean;
  provider: AiProvider | null;
  standardModel: string | null;
  proModel: string | null;
  geminiPaid: boolean;
  keys: Partial<Record<AiProvider, { last4: string; at: number; byName: string }>>;
  ready: boolean;
  defaults: Record<AiProvider, { standard: string; pro: string }>;
};

export const api = {
  async listObservations(args: {
    search?: string;
    limit?: number;
  }): Promise<{ observations: ObservationListItem[] }> {
    const [patients,snap]=await Promise.all([loadAllPatients(),recentObservations(200)]);
    const search = args.search?.trim() ?? "";
    const items: ObservationListItem[] = [];
    for (const d of snap.docs) {
      const obs = d.data() as Observation;
      const patient = patients.get(obs.patientId);
      // 氏名・ふりがな・会員番号・施設内番号のいずれでも引けるようにする。
      if (
        search &&
        !(patient && matchesCustomer(toCustomer(obs.patientId, patient), search))
      ) {
        continue;
      }
      items.push(toListItem(d.id, obs, patient ?? null));
      if(items.length>=(args.limit??100))break;
    }
    return { observations: items.slice(0, args.limit ?? 100) };
  },

  /* ---------------- サロンとスタッフ ---------------- */

  /** ログイン中のスタッフの役割と、所属するサロン。 */
  async getMyAccess(): Promise<{ role: StaffRole; salonId: string | null; salonName: string | null }> {
    const access = getAccess();
    let salonName: string | null = null;
    if (access.salonId) {
      try {
        const snap = await getDoc(doc(db, "salons", access.salonId));
        salonName = snap.exists() ? String((snap.data() as Salon).name ?? "") : null;
      } catch {
        salonName = null;
      }
    }
    return { ...access, salonName };
  },

  /** サロンの一覧。管理者は全部、ほかのスタッフは自分のサロンだけ。 */
  async saveReportIssuer(input:IssuerProfile & {salonId:string}) {
    await httpsCallable(functions,"saveReportIssuer")(input);
  },

  async getReportIssuer(customerId?:string):Promise<Issuer|null>{
    if(!customerId)return issuerFor(ownSalonIds());
    const patient=await loadPatient(customerId);
    return patient ? issuerFor(patient.salonIds) : null;
  },

  async listSalons(): Promise<{ salons: SalonRecord[] }> {
    const access = getAccess();
    const salons: SalonRecord[] = [];
    if (isAdminAccess(access)) {
      const snap = await getDocs(collection(db, "salons"));
      for (const d of snap.docs) {
        const data = d.data() as Salon;
        salons.push({ id: d.id, name: data.name ?? "", active: data.active !== false, creditTrial: data.creditTrial === true });
      }
    } else if (access.salonId) {
      const snap = await getDoc(doc(db, "salons", access.salonId));
      if (snap.exists()) {
        const data = snap.data() as Salon;
        salons.push({ reportIssuer:publicProfile(snap.data().reportIssuer), id: snap.id, name: data.name ?? "", active: data.active !== false, creditTrial: data.creditTrial === true });
      }
    }
    salons.sort((x, y) => x.name.localeCompare(y.name, "ja"));
    return { salons };
  },

  /** サロンの登録・変更（管理者だけ）。 */
  async saveSalon(args: { id?: string; name: string; active?: boolean }): Promise<{ id: string }> {
    const name = args.name.trim();
    if (!name) throw new Error("サロンの名前を入力してください。");
    if (args.id) {
      await updateDoc(doc(db, "salons", args.id), {
        name,
        active: args.active !== false,
        updatedAt: serverTimestamp(),
      });
      return { id: args.id };
    }
    const ref = await addDoc(collection(db, "salons"), {
      name,
      active: true,
      createdBy: currentUid(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: ref.id };
  },

  /** スタッフの一覧。管理者は全員、責任者は自分のサロンのスタッフ。 */
  async listStaff(): Promise<{ staff: StaffRecord[] }> {
    const access = getAccess();
    if (!canManageStaff(access)) return { staff: [] };
    const snap = await getDocs(
      isAdminAccess(access)
        ? collection(db, "staff")
        : query(collection(db, "staff"), where("salonId", "==", access.salonId ?? "__none__")),
    );
    const staff: StaffRecord[] = snap.docs.map((d) => {
      const data = d.data() as Staff;
      return {
        uid: d.id,
        email: data.email ?? "",
        displayName: data.displayName ?? "",
        role: data.role === "admin" || data.role === "manager" ? data.role : "staff",
        salonId: data.salonId ?? null,
        active: data.active === true,
      };
    });
    staff.sort((x, y) => x.displayName.localeCompare(y.displayName, "ja"));
    return { staff };
  },

  /**
   * スタッフの登録・変更（Functions の saveStaff）。新しく登録したときは、
   * 本人あてに「パスワードを決めるメール」を送る（パスワードは、こちらでは決めない）。
   */
  async saveStaff(args: StaffInput): Promise<{ uid: string; created: boolean; mailSent: boolean }> {
    const fn = httpsCallable<StaffInput, { uid: string; created: boolean }>(functions, "saveStaff");
    const res = await callFn(fn, args);
    let mailSent = false;
    if (res.created && args.email) mailSent = await sendSetupMail(args.email);
    return { uid: res.uid, created: res.created, mailSent };
  },

  /** 「パスワードを決めるメール」を送り直す。 */
  async sendStaffSetupMail(args: { email: string }): Promise<{ mailSent: boolean }> {
    return { mailSent: await sendSetupMail(args.email) };
  },

  /** サロンに入っていない記録の数（管理者だけ）。 */
  async countUnassigned(): Promise<{ customers: number; records: number }> {
    const fn = httpsCallable<{ dryRun: boolean }, { customers: number; records: number }>(
      functions,
      "assignUnassignedToSalon",
    );
    return callFn(fn, { dryRun: true });
  },

  /** サロンに入っていない記録を、1つのサロンに入れる（管理者だけ）。 */
  async assignUnassigned(args: { salonId: string }): Promise<{ customers: number; records: number }> {
    const fn = httpsCallable<{ salonId: string }, { customers: number; records: number }>(
      functions,
      "assignUnassignedToSalon",
    );
    const res = await callFn(fn, args);
    return res;
  },

  /* ---------------- 顧客 ---------------- */

  /** 顧客の一覧（氏名・ふりがな・会員番号・施設内番号で絞り込み）。 */
  async listCustomers(args: { search?: string }): Promise<{ customers: CustomerRecord[] }> {
    const all = await loadAllCustomers();
    const search = args.search?.trim() ?? "";
    const customers = all
      .filter((c) => matchesCustomer(c, search))
      .sort((x, y) =>
        (x.nameKana ?? x.displayName).localeCompare(y.nameKana ?? y.displayName, "ja"),
      );
    return { customers };
  },

  /** 顧客1件と、その人の観察の一覧（新しい順）。 */
  async getCustomer(args: {
    id: string;
  }): Promise<{ customer: CustomerRecord | null; observations: ObservationListItem[] }> {
    const snap = await getDoc(doc(db, "patients", args.id));
    if (!snap.exists()) return { customer: null, observations: [] };
    const patient = snap.data() as Patient;
    const rows = await getDocs(
      query(collection(db, "observations"), where("patientId", "==", args.id), ...salonScope()),
    );
    const observations: ObservationListItem[] = [];
    for (const d of rows.docs) {
      observations.push(toListItem(d.id, d.data() as Observation, patient));
    }
    observations.sort((x, y) => y.observedAt.localeCompare(x.observedAt));
    return { customer: toCustomer(args.id, patient), observations };
  },

  /* ---------------- クレジット（前払い）と高精度の解析 ---------------- */

  /** 自分のサロンの残高。サロンに入っていない（管理者で未選択など）ときは salonId が null。 */
  async getCredit(): Promise<{ salonId: string | null; balance: number | null }> {
    const access = getAccess();
    if (!access.salonId) return { salonId: null, balance: null };
    const snap = await getDoc(doc(db, "creditAccounts", access.salonId));
    const account = snap.data();
    const b = account?.trialId ? account.trialBalance : account?.balance;
    return { salonId: access.salonId, balance: typeof b === "number" ? b : 0 };
  },

  /** すべてのサロンの残高（管理者だけ）。 */
  async listCreditAccounts(): Promise<{ accounts: { salonId: string; balance: number; trialBalance?: number }[] }> {
    const snap = await getDocs(collection(db, "creditAccounts"));
    return {
      accounts: snap.docs.map((d) => ({
        salonId: d.id,
        trialBalance: d.data().trialId ? Number(d.data().trialBalance ?? 0) : undefined,
        balance: typeof d.data().balance === "number" ? (d.data().balance as number) : 0,
      })),
    };
  },

  /** クレジットの明細（新しい順）。管理者は全サロン、ほかは自分のサロンだけ。 */
  async listCreditLedger(args: { max?: number } = {}): Promise<{ entries: CreditEntry[] }> {
    const access = getAccess();
    const max = args.max ?? 200;
    const scope = isAdminAccess(access)
      ? []
      : access.salonId
        ? [where("salonId", "==", access.salonId)]
        : null;
    if (scope === null) return { entries: [] };
    const snap = await getDocs(query(collection(db, "creditLedger"), ...scope, orderBy("at", "desc"), fsLimit(max)));
    return {
      entries: snap.docs.map((d) => {
        const v = d.data() as Record<string, unknown>;
        const at = v.at as { toDate?: () => Date } | undefined;
        return {
          id: d.id,
          salonId: String(v.salonId ?? ""),
          trial: v.trial === true,
          type: (v.type as CreditEntry["type"]) ?? "adjust",
          amount: typeof v.amount === "number" ? v.amount : 0,
          balanceAfter: typeof v.balanceAfter === "number" ? v.balanceAfter : 0,
          at: at?.toDate ? at.toDate().toISOString() : "",
          byName: typeof v.byName === "string" ? v.byName : "",
          kind: (v.kind as CreditEntry["kind"]) ?? null,
          tier: v.tier === "standard" || v.tier === "pro" ? v.tier : v.type === "use" || v.type === "refund" ? "pro" : null,
          step: v.step === "analysis" || v.step === "report" ? v.step : null,
          note: typeof v.note === "string" ? v.note : "",
        };
      }),
    };
  },

  /** カード決済の画面（Stripe）を開くためのアドレスをもらう。準備前は configured: false。 */
  async startCreditCheckout(args: { amountYen: number }): Promise<{ configured: boolean; url: string | null }> {
    if (!isValidCharge(args.amountYen)) throw new Error("チャージは1,000円単位で、1,000円から100,000円までです。");
    const fn = httpsCallable<{ amountYen: number; returnOrigin: string }, { configured: boolean; url: string | null }>(
      functions,
      "createCreditCheckout",
    );
    const res = await fn({ amountYen: args.amountYen, returnOrigin: window.location.origin });
    return { configured: Boolean(res.data?.configured), url: res.data?.url ?? null };
  },

  /** クレジットの運用が始まっているか（カード決済の準備ができているか）と、料金。準備前は live: false（標準は無料）。 */
  async getCreditConfig(): Promise<{
    live: boolean;
    trial: boolean;
    stepPrices: Record<AiTier, Record<AiStep, number>>;
    ownAi: OwnAi | null;
    separateAiKeys: boolean;
  }> {
    const fn = httpsCallable<
      void,
      { live: boolean; trial?: boolean; stepPrices?: Record<AiTier, Record<AiStep, number>>; ownAi?: OwnAi | null; separateAiKeys?: boolean }
    >(functions, "getCreditConfig");
    const res = await fn();
    return {
      live: Boolean(res.data?.live),
      trial: Boolean(res.data?.trial),
      stepPrices: res.data?.stepPrices ?? STEP_PRICE_YEN,
      ownAi: res.data?.ownAi ?? null,
      separateAiKeys: res.data?.separateAiKeys === true,
    };
  },

  /** サロンのAIの設定（会社・キーの末尾4文字・推奨と高機能のモデル）。キーそのものは返らない。 */
  async getSalonAi(args: AiTarget): Promise<SalonAiView> {
    const fn = httpsCallable<AiTarget, SalonAiView>(functions, "getSalonAi");
    const { data } = await fn(args);
    if (data.scope !== args.scope || data.salonId !== (args.salonId ?? null))
      throw new Error("AIの設定先を確認できません。画面を更新してください。");
    return data;
  },

  /** 会社を選ぶ・キーを登録する・モデルを選ぶ（管理者と、そのサロンの責任者）。キーは会社に確かめてから保存される。 */
  async saveSalonAi(args: AiTarget & {
    provider: AiProvider;
    apiKey?: string;
    standardModel?: string;
    proModel?: string;
    geminiPaid?: boolean;
  }): Promise<{ settings: SalonAiView; models: string[] }> {
    const fn = httpsCallable<typeof args, { settings: SalonAiView; models: string[] }>(functions, "saveSalonAi", {
      timeout: 60_000,
    });
    return (await fn(args)).data;
  },

  async removeSalonAiKey(args: AiTarget & { provider: AiProvider }): Promise<SalonAiView> {
    const fn = httpsCallable<typeof args, SalonAiView>(functions, "removeSalonAiKey");
    return (await fn(args)).data;
  },

  /** 登録したキーで使えるモデルの一覧（会社に問い合わせる）。 */
  async listSalonAiModels(args: AiTarget & { provider: AiProvider }): Promise<{ models: string[] }> {
    const fn = httpsCallable<typeof args, { models: string[] }>(functions, "listSalonAiModels", { timeout: 60_000 });
    return (await fn(args)).data;
  },

  async grantSalonCredit(args: {salonId:string; salonName:string; amountYen:number; expectedBalance:number; requestId:string; note:string}) {
    if (!isAdminAccess()) throw new Error("メディプロ管理者専用です。");
    const fn = httpsCallable<typeof args, {balance:number; duplicate:boolean}>(functions, "grantSalonCredit");
    return callFn(fn, args);
  },

  /** サロンをクレジットの試し（ダミー）にする・やめる（管理者だけ）。始めると1,000円分のダミーが入る。 */
  async setSalonCreditTrial(args: { salonId: string; on: boolean }): Promise<{ trial: boolean; balance: number }> {
    const fn = httpsCallable<{ salonId: string; on: boolean }, { trial: boolean; balance: number }>(
      functions,
      "setSalonCreditTrial",
    );
    const res = await fn(args);
    return { trial: Boolean(res.data?.trial), balance: Number(res.data?.balance ?? 0) };
  },

  /** 解析かレポートの文章の分のクレジットを引いて、引換券をもらう（標準 or 高精度）。 */
  async startProExam(args: { kind: ProKind; tier: AiTier; step: AiStep; trial?:boolean }): Promise<{ proExamId: string; balance: number }> {
    const fn = httpsCallable<
      { kind: ProKind; tier: AiTier; step: AiStep; trial?:boolean },
      { proExamId: string; balance: number; price: number }
    >(functions, "startProExam");
    const res = await fn({ kind: args.kind, tier: args.tier, step: args.step, trial: args.trial === true });
    return { proExamId: res.data.proExamId, balance: res.data.balance };
  },

  /** 1枚も解析できなかった高精度の回を取り消して、クレジットを戻す。 */
  async refundProExam(args: { proExamId: string }): Promise<{ refunded: boolean }> {
    const fn = httpsCallable<{ proExamId: string }, { refunded: boolean; balance: number | null }>(functions, "refundProExam");
    const res = await fn({ proExamId: args.proExamId });
    return { refunded: Boolean(res.data?.refunded) };
  },

  /** 見た・ログインした、などの操作ログを残す（画面から呼ぶ）。 */
  async logAccess(args: {
    action: Extract<AuditAction, "auth.login" | "customer.view" | "report.view" | "siteExam.view" | "export.csv">;
    targetType: AuditTargetType;
    targetId: string;
    patientId?: string | null;
    detail?: unknown;
  }): Promise<void> {
    await writeAudit(args.action, args.targetType, args.targetId, {
      patientId: args.patientId ?? null,
      ...(args.detail !== undefined ? { detail: args.detail } : {}),
    });
  },

  /** 操作ログを新しい順に読む。管理者は全部、責任者は自分のサロンのログだけ。 */
  async listAuditLogs(args: { sinceDays: number; max: number }): Promise<{ logs: AuditLogRecord[] }> {
    const since = Timestamp.fromMillis(Date.now() - args.sinceDays * 24 * 60 * 60 * 1000);
    const access = getAccess();
    const scope = isAdminAccess(access)
      ? []
      : access.salonId
        ? [where("salonIds", "==", [access.salonId])]
        : null;
    if (scope === null) return { logs: [] };
    const records = collection(db, "auditLogs");
    const snap = isAdminAccess(access)
      ? await getDocs(query(records, where("at", ">=", since), orderBy("at", "desc"), fsLimit(args.max)))
      : { docs: (await getDocs(query(records, ...scope))).docs
          .filter(d => d.data().at?.toMillis?.() >= since.toMillis())
          .sort((a, b) => b.data().at.toMillis() - a.data().at.toMillis()).slice(0, args.max) };
    return {
      logs: snap.docs.map((d) => {
        const v = d.data() as AuditLog;
        return {
          id: d.id,
          at: v.at?.toDate ? v.at.toDate().toISOString() : "",
          actorUid: v.actorUid,
          actorName: v.actorName ?? null,
          action: v.action,
          targetType: v.targetType,
          targetId: v.targetId,
          patientId: v.patientId ?? (v.targetType === "patient" ? v.targetId : null),
          detail: v.detail ?? null,
        };
      }),
    };
  },

  async createCustomer(args: CustomerInput): Promise<{ id: string }> {
    const uid=currentUid(), owner=newPatientOwner();
    await assertCustomerSavable(args);
    if(uid!==currentUid()||!sameStore(owner.salonIds,newPatientOwner().salonIds))
      throw new Error("登録先が変わりました。画面を開き直してください。");
    const ref = await addDoc(collection(db, "patients"), {
      ...customerDocFromInput(args),
      ...owner,
      rootsMemberId: null,
      createdBy: currentUid(),
      createdAt: serverTimestamp(),
    });
    await writeAudit("customer.create", "patient", ref.id, { patientId: ref.id, salonIds: owner.salonIds });
    return { id: ref.id };
  },

  /** 顧客のメモを足す（書いたスタッフ・サロン・日時つき）。 */
  async addCustomerMemo(args: { id: string; text: string }): Promise<{ memo: CustomerMemo }> {
    const text = args.text.trim();
    if (!text) throw new Error("メモを入力してください。");
    if (text.length > 2000) throw new Error("メモは2000文字までです。");
    const access = getAccess();
    const memo: CustomerMemo = {
      id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
      text,
      byUid: currentUid(),
      byName: auth.currentUser?.displayName || auth.currentUser?.email || "",
      salonId: ownSalonIds(access)[0]??null,
    };
    await updateDoc(doc(db, "patients", args.id), { memos: arrayUnion(memo), updatedAt: serverTimestamp() });
    await writeAudit("customer.memoAdd", "patient", args.id, { patientId: args.id });
    return { memo };
  },

  /** レポートをお渡しした記録を残す（日時・方法・お渡ししたスタッフ・サロンつき）。 */
  /** お客様の同意を、顧客の記録にも残す（次の観察から同意の画面を出さないため）。 */
  getConsentOffice:readConsentOffice,
  async saveCustomerConsent(args: { customerId: string; consent: ConsentState; office:ConsentOffice }): Promise<{ consent: CustomerConsent }> {
    const access = getAccess();
    const state = normalizeConsent(args.consent);
    const byName = access.name || auth.currentUser?.displayName || auth.currentUser?.email || "";
    await runTransaction(db,async tx=>{
      const office=await readConsentOffice(args.customerId,tx);
      if(!office||!isConsentComplete(state)||office.salonId!==args.office.salonId||
         office.name!==args.office.name||office.contact!==args.office.contact||office.retention!==args.office.retention)
        throw new Error("登録情報が変わりました。同意書を開き直してください。");
      tx.update(doc(db,"patients",args.customerId),{
        consent:{state,at:serverTimestamp(),version:CONSENT_FORM_VERSION,byName,office},
        updatedAt:serverTimestamp(),
      });
    });
    if(state.futureResearch!=="granted"){
      await httpsCallable(functions,"baselineSurvey")({action:"syncConsent",patientId:args.customerId});
    }
    await writeAudit("customer.consent", "patient", args.customerId, {
      patientId: args.customerId,
      detail: `ai=${state.aiAnalysis} case=${state.caseUse} research=${state.futureResearch} version=${CONSENT_FORM_VERSION}`,
    });
    return { consent: { state, at: new Date().toISOString(), version: CONSENT_FORM_VERSION, byName, office:args.office } };
  },

  async addReportDelivery(args: {
    customerId: string;
    reportKind: ReportKind;
    reportId: string;
    observedAt: string;
    method: DeliveryMethod;
    note?: string;
  }): Promise<{ delivery: ReportDelivery }> {
    if (args.method === "line" || !Object.hasOwn(DELIVERY_METHODS, args.method)) throw new Error("お渡しの方法を選んでください。");
    const note = (args.note ?? "").trim();
    if (note.length > 500) throw new Error("メモは500文字までです。");
    const access = getAccess();
    const delivery: ReportDelivery = {
      id: `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
      reportKind: args.reportKind,
      reportId: args.reportId,
      observedAt: args.observedAt,
      method: args.method,
      note,
      byUid: currentUid(),
      byName: access.name || auth.currentUser?.displayName || auth.currentUser?.email || "",
      salonId: ownSalonIds(access)[0]??null,
    };
    await updateDoc(doc(db, "patients", args.customerId), { deliveries: arrayUnion(delivery), updatedAt: serverTimestamp() });
    await writeAudit("report.deliver", args.reportKind === "capillary" ? "observation" : "report", args.reportId, {
      patientId: args.customerId,
      detail: { method: args.method },
    });
    return { delivery };
  },

  /** お渡しの記録を消す（記録した本人か管理者だけ。まちがえて残したとき用）。 */
  async deleteReportDelivery(args: { customerId: string; deliveryId: string }): Promise<{ ok: true }> {
    const snap = await getDoc(doc(db, "patients", args.customerId));
    if (!snap.exists()) throw new Error("このお客様は見つかりませんでした。");
    const list = ((snap.data() as Patient).deliveries ?? []).slice();
    const target = list.find((d) => d.id === args.deliveryId);
    if (!target) return { ok: true };
    if (!isAdminAccess() && target.byUid !== currentUid()) throw new Error("お渡しの記録を消せるのは、記録した本人と管理者だけです。");
    await updateDoc(doc(db, "patients", args.customerId), {
      deliveries: list.filter((d) => d.id !== args.deliveryId),
      updatedAt: serverTimestamp(),
    });
    await writeAudit("report.deliveryDelete", target.reportKind === "capillary" ? "observation" : "report", target.reportId, {
      patientId: args.customerId,
    });
    return { ok: true };
  },

  /** 顧客のメモを消す（書いた本人か管理者だけ）。 */
  async deleteCustomerMemo(args: { id: string; memoId: string }): Promise<{ ok: true }> {
    const snap = await getDoc(doc(db, "patients", args.id));
    if (!snap.exists()) throw new Error("このお客様は見つかりませんでした。");
    const memos = ((snap.data() as Patient).memos ?? []).slice();
    const target = memos.find((m) => m.id === args.memoId);
    if (!target) return { ok: true };
    if (!isAdminAccess() && target.byUid !== currentUid()) throw new Error("メモを消せるのは、書いた本人と管理者だけです。");
    await updateDoc(doc(db, "patients", args.id), {
      memos: memos.filter((m) => m.id !== args.memoId),
      updatedAt: serverTimestamp(),
    });
    await writeAudit("customer.memoDelete", "patient", args.id, { patientId: args.id });
    return { ok: true };
  },

  /**
   * 顧客ごとの来店のまとめ（顧客台帳）。血管の観察と、肌・頭皮の記録を合わせて数える。
   * 同じ日の記録は1回の来店として数える。自分のサロンの記録だけ（管理者は全部）。
   */
  async listCustomerVisits(): Promise<{ visits: Record<string, CustomerVisitSummary> }> {
    const [obs, sites] = await Promise.all([
      getDocs(query(collection(db, "observations"), ...salonScope())),
      getDocs(query(collection(db, "reports"), where("kind", "==", SITE_EXAM_KIND), ...salonScope())),
    ]);
    const events: VisitEvent[] = [];
    for (const d of obs.docs) {
      const o = d.data() as Observation;
      const at = o.recordedAt?.toDate ? o.recordedAt.toDate().toISOString() : null;
      if (o.patientId && at) events.push({ patientId: o.patientId, at, target: "capillary" });
    }
    for (const d of sites.docs) {
      const r = d.data() as { patientId?: string; observedAt?: string; target?: string };
      if (r.patientId && r.observedAt && (r.target === "skin" || r.target === "scalp"))
        events.push({ patientId: r.patientId, at: r.observedAt, target: r.target });
    }
    return { visits: summarizeVisits(events) };
  },

  /**
   * AIの当たり具合を数えるための記録（aiAgreement.ts）。自分のサロンの記録だけ（管理者は全部）。
   * 血管は patternReview、肌・頭皮は場所ごとのAIの答えとスタッフの評価。
   */
  async listAiAgreementData(): Promise<{ reviews: PatternReview[]; sites: SiteAgreementInput[] }> {
    const [obs, sites] = await Promise.all([
      getDocs(query(collection(db, "observations"), ...salonScope())),
      getDocs(query(collection(db, "reports"), where("kind", "==", SITE_EXAM_KIND), ...salonScope())),
    ]);
    const reviews: PatternReview[] = [];
    for (const d of obs.docs) {
      const r = (d.data() as { patternReview?: PatternReview | null }).patternReview;
      if (r && r.aiApplied && Array.isArray(r.aiCodes) && Array.isArray(r.kept) && Array.isArray(r.added) && Array.isArray(r.removed))
        reviews.push(r);
    }
    const out: SiteAgreementInput[] = [];
    for (const d of sites.docs) {
      const r = d.data() as {
        target?: string;
        sites?: { grades?: Record<string, string>; measures?: { ai?: SiteAgreementInput["ai"] | unknown[] } | null }[];
      };
      if (r.target !== "skin" && r.target !== "scalp") continue;
      for (const site of r.sites ?? []) {
        const ai = site.measures?.ai;
        if (!ai || Array.isArray(ai)) continue;
        out.push({ target: r.target, ai, grades: normalizeGrades(site.grades) });
      }
    }
    return { reviews, sites: out };
  },

  async updateCustomer(args: CustomerInput & { id: string }): Promise<{ ok: true }> {
    await assertCustomerSavable(args, args.id);
    await updateDoc(doc(db, "patients", args.id), customerDocFromInput(args));
    await writeAudit("customer.update", "patient", args.id, { patientId: args.id });
    return { ok: true };
  },

  async getObservation(args: {
    id: string;
  }): Promise<{ observation: ObservationRecord | null }> {
    const snap = await readVisit(args.id);
    if (!snap.exists()) return { observation: null };
    return { observation: await toRecord(snap.id, snap.data() as Observation) };
  },

  async getSubjectHistory(args: {
    id: string;
    comparison?: boolean;
  }): Promise<{
    previous?: ObservationRecord | null;
    observations: { id: string; observedAt: string; status: string; densityPerMm: number | null }[];
  }> {
    const snap = await readVisit(args.id);
    if (!snap.exists()) return { observations: [] };
    const me = snap.data() as Observation;
    const rows = await getDocs(
      query(
        collection(db, "observations"),
        where("patientId", "==", me.patientId),
        ...salonScope(),
      ),
    );
    // 管理者で開いた場合も、別の店舗や旧共有分の写真・値を同じ比較表に入れない。
    const records=new Map<string,Observation>();
    const list=[];
    for(const row of rows.docs){
      const data=row.data() as Observation;
      if(data.patientId!==me.patientId || !sameStore(me.salonIds,data.salonIds))continue;
      const date=data.recordedAt?.toDate?.();
      if(!date || !Number.isFinite(date.getTime()))continue;
      records.set(row.id,data);
      list.push({id:row.id,observedAt:date.toISOString(),status:data.status,densityPerMm:data.densityPerMm??null});
    }
    list.sort((a,b)=>a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id));
    const current=list.find(item=>item.id===args.id);
    if(!args.comparison || !current)return {observations:list};
    // History already contains the complete observation. No second customer,
    // report, issuer or video request is needed for the comparison.
    const before=previousVisit(list,current);
    const previous=before ? await buildRecord(before.id,records.get(before.id)!,{
      patient:null,customer:null,reportInfo:null,receiveToken:null,withVideo:false,
      urlFor:path=>reportUrl(()=>downloadUrl(path))
    }) : null;
    return {observations:list,previous};
  },

  async createObservation(
    args: CreateObservationArgs,
  ): Promise<{ id: string }> {
    // 顧客IDがあればその顧客の観察として保存する。氏名での突き合わせは、
    // 顧客IDを渡さない旧経路のためだけに残す。
    const patientId =
      args.customerId ??
      (await findOrCreatePatient(
        args.subjectName.trim(),
        args.subjectId?.trim() ?? "",
      ));
    const obsRef = doc(collection(db, "observations"));
    const primaryIndex = args.primaryIndex ?? 0;
    const images: MediaRef[] = [];
    const videos: MediaRef[] = [];
    try {
      for (const [i, image] of args.images.entries()) {
        const media = await uploadImage(patientId, obsRef.id, image, i);
        const frame = photoFrame(image.frame);
        images.push(image.patternFrame
          ? { ...media, patternFrame: image.patternFrame, isPrimary: false }
          : { ...media, isPrimary: i === primaryIndex, ...(frame ? {frame} : {}),
              ...(image.tipReading ? { tipReading: image.tipReading } : {}) });
      }
      if (args.video) {
        videos.push(await uploadVideo(patientId, obsRef.id, args.video));
      }
      // 画像ごとの視野の記録を、保存先のパスを鍵にして保存する形にする。
      const imageKeys = images.map((m) => m.storagePath);
      const counts = countsByKey(imageKeys, args.imageCounts);
      await setDoc(obsRef, {
        ...observationDataFromInput(args, patientId),
        fieldLinks: cleanLinks(args.fieldLinks, args.images.map(i=>i.sourceKey ?? ""), imageKeys),
        patternMatches: args.consent?.aiAnalysis === "granted"
          ? cleanMatches(args.patternMatches, args.patterns, args.images.map(i => i.sourceKey ?? ""), imageKeys)
          : [],
        salonIds: await salonIdsOfPatient(patientId),
        densityFields: toStoredFields(imageKeys, counts),
        consent: await consentDocFromState(args.consent ?? UNCONFIRMED_CONSENT,patientId),
        images,
        videos,
        flowVelocity: null,
        flowCheck: null,
        status: "draft",
        createdBy: currentUid(),
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      // 途中で失敗したら、アップロード済みのファイルを片付けてから投げ直す
      // （観察ドキュメントから参照されない孤児ファイルを残さない）。
      for (const media of [...images, ...videos]) {
        await deleteStorageQuietly(media.storagePath);
      }
      throw e;
    }
    await writeAudit("observation.create", "observation", obsRef.id, { patientId });
    return { id: obsRef.id };
  },

  async updateObservation(args: UpdateObservationArgs): Promise<{ ok: true }> {
    const { ref, data } = await getObservationDoc(args.id);
    let patientId = args.customerId ?? data.patientId;
    const patient = await loadPatient(patientId);
    if (
      !args.customerId &&
      (!patient ||
      patient.displayName !== args.subjectName.trim() ||
      (patient.patientCode ?? "") !== (args.subjectId?.trim() ?? ""))
    ) {
      patientId = await findOrCreatePatient(
        args.subjectName.trim(),
        args.subjectId?.trim() ?? "",
      );
    }
    // 通常の撮影画像・動画・血流速度・状態は保持する。
    const update = observationDataFromInput(args, patientId);
    // 編集でAIを使わなければ、残した型と現存する画像の組だけを引き継ぐ。
    let unusedFrames: MediaRef[] = [];
    if (data.patternMatches || args.patternMatches !== undefined) {
      const matches = normalizeConsent(args.consent ?? data.consent).aiAnalysis === "granted"
        ? cleanMatches(args.patternMatches ?? data.patternMatches, args.patterns, (data.images ?? []).map(m => m.storagePath))
        : [];
      update.patternMatches = matches;
      // 解除された照合画像がQRの受け渡しに残らないよう、元動画を保持し、専用の切り出しだけ外す。
      unusedFrames = (data.images ?? []).filter(img => img.patternFrame && !matches.some(m => m.imageKey === img.storagePath));
      if (unusedFrames.length) update.images = data.images.filter(img => !unusedFrames.includes(img));
    }
    // 同意は、欄が渡され、かつ内容が変わったときだけ書き換える
    // （記録日時・記録者・同意書の版を、内容が同じ再保存で上書きしない）。
    if (
      args.consent &&
      !sameConsent(normalizeConsent(args.consent), normalizeConsent(data.consent))
    ) {
      update.consent = await consentDocFromState(args.consent,patientId);
    }
    await updateDoc(ref, update);
    if(data.patientId!==patientId||update.consent?.futureResearch==="declined"){
      await httpsCallable(functions,"baselineSurvey")({action:"syncVisit",id:args.id,patientId:data.patientId});
    }
    for (const frame of unusedFrames) {
      if (frame.storagePath.startsWith(`capillary/${data.patientId}/${args.id}/images/`)) {
        await deleteStorageQuietly(frame.storagePath);
      }
    }
    await writeAudit("observation.update", "observation", args.id, { patientId });
    return { ok: true };
  },

  async addImage(args: {
    observationId: string;
    image: ImageInput;
    makePrimary?: boolean;
  }): Promise<{ imageId: string }> {
    const { ref, data } = await getObservationDoc(args.observationId);
    const existing = data.images ?? [];
    const photoCount = existing.filter(m => !m.patternFrame).length;
    if (photoCount >= 5) {
      throw new Error("画像は1回の観察で最大5枚までです");
    }
    const media = await uploadImage(
      data.patientId,
      args.observationId,
      args.image,
      existing.length,
    );
    const makePrimary = args.makePrimary || photoCount === 0;
    let next: MediaRef[] = existing.map((m) => ({
      ...m,
      isPrimary: makePrimary ? false : (m.isPrimary ?? false),
    }));
    next = [...next.filter(m => !m.patternFrame), { ...media, isPrimary: makePrimary }, ...next.filter(m => m.patternFrame)];
    await updateDoc(ref, { images: next, updatedAt: serverTimestamp() });
    imageOwnerCache.set(media.storagePath, args.observationId);
    return { imageId: media.storagePath };
  },

  async removeImage(args: {
    imageId: string;
    /** 分かっている場合は呼び出し側から渡す（キャッシュ依存を避ける）。 */
    observationId?: string;
  }): Promise<{ ok: true }> {
    const observationId = args.observationId ?? imageOwnerCache.get(args.imageId);
    if (!observationId) {
      throw new Error(
        "画像の所属が分かりませんでした。レポートを開き直してからお試しください。",
      );
    }
    const { ref, data } = await getObservationDoc(observationId);
    const target = (data.images ?? []).find(
      (m) => m.storagePath === args.imageId,
    );
    if (!target) return { ok: true };
    let next = (data.images ?? []).filter(
      (m) => m.storagePath !== args.imageId,
    );
    if (target.isPrimary && next.length > 0) {
      const first = next.find(m => !m.patternFrame);
      next = next.map(m => ({ ...m, isPrimary: m === first }));
    }
    // 消す画像で本数を数えていたら、その視野を外して、平均を出し直す。
    const fields = storedFieldsOf(data);
    const countUpdate: DocumentData = {};
    if (fields.some((f) => f.imageKey === args.imageId)) {
      const beforeKeys = (data.images ?? []).map((m) => m.storagePath);
      const before = summarizeFields(beforeKeys, fromStoredFields(fields));
      const nextKeys = next.map((m) => m.storagePath);
      const nextCounts = fromStoredFields(fields.filter((f) => f.imageKey !== args.imageId));
      countUpdate.densityFields = toStoredFields(nextKeys, nextCounts);
      // 保存してある本数が、視野の平均そのものだったときだけ、本数も出し直す
      // （手で書き換えた本数は、そのまま残す）。
      if (before.meanDensity != null && before.meanDensity === (data.densityPerMm ?? null)) {
        const primaryKey = next.find((m) => m.isPrimary)?.storagePath ?? nextKeys[0] ?? null;
        countUpdate.densityPerMm = summarizeFields(nextKeys, nextCounts).meanDensity;
        countUpdate.densityMeasurement = representativeMeasurement(nextKeys, primaryKey, nextCounts);
      }
    }
    // 先にドキュメントを更新してから実体を消す（更新が失敗したときに、
    // ドキュメントが消えたファイルを指したままになるのを避ける）。
    const patternMatches = cleanMatches(data.patternMatches, data.patterns, next.map(m => m.storagePath));
    await updateDoc(ref, { images: next, patternMatches,
      fieldLinks: cleanLinks(data.fieldLinks, next.map(i=>i.storagePath)), ...countUpdate, updatedAt: serverTimestamp() });
    await deleteStorageQuietly(target.storagePath);
    imageOwnerCache.delete(args.imageId);
    return { ok: true };
  },

  async setPrimaryImage(args: {
    observationId: string;
    imageId: string;
  }): Promise<{ ok: true }> {
    const { ref, data } = await getObservationDoc(args.observationId);
    const next = (data.images ?? []).map((m) => ({
      ...m,
      isPrimary: !m.patternFrame && m.storagePath === args.imageId,
    }));
    await updateDoc(ref, { images: next, updatedAt: serverTimestamp() });
    return { ok: true };
  },

  async setVideo(args: {
    observationId: string;
    video: VideoInput;
  }): Promise<{ ok: true }> {
    const { ref, data } = await getObservationDoc(args.observationId);
    const oldVideos = data.videos ?? [];
    const frames = (data.images ?? []).filter(m => m.patternFrame);
    // 新しい動画を先にアップロードし、ドキュメントを差し替えてから
    // 旧動画の実体を消す（途中で失敗しても旧動画が壊れないようにする）。
    const media = await uploadVideo(
      data.patientId,
      args.observationId,
      args.video,
    );
    try {
      // 動画を差し替えたら、旧動画で測った速度は無効になるため消す（試用版と同じ）。
      await updateDoc(ref, {
        videos: [media],
        ...withoutPatternFrames(data),
        flowVelocity: null,
        flowCheck: null,
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      await deleteStorageQuietly(media.storagePath);
      throw e;
    }
    for (const old of [...oldVideos, ...frames]) {
      await deleteStorageQuietly(old.storagePath);
    }
    return { ok: true };
  },

  async removeVideo(args: { observationId: string }): Promise<{ ok: true }> {
    const { ref, data } = await getObservationDoc(args.observationId);
    // removeImage と同じく、先にドキュメントを更新してから実体を消す。
    await updateDoc(ref, {
      videos: [],
      ...withoutPatternFrames(data),
      flowVelocity: null,
      flowCheck: null,
      updatedAt: serverTimestamp(),
    });
    for (const old of [...(data.videos ?? []), ...(data.images ?? []).filter(m => m.patternFrame)]) {
      await deleteStorageQuietly(old.storagePath);
    }
    return { ok: true };
  },

  async saveFlowMeasurement(args: {
    id: string;
    videoPath: string;
    calibrationUmPerPx: number | null;
    speedPxPerSec: number | null;
    method: "auto" | "manual";
    check: FlowCheck;
  }): Promise<{ ok: true }> {
    const check=readCheck(args.check);
    const px=args.speedPxPerSec;
    const um=args.calibrationUmPerPx;
    if(!check || (px!=null && !(Number.isFinite(px)&&px>0)) ||
      (um!=null && !(Number.isFinite(um)&&um>0)) ||
      (args.method==="auto" ? px!==checkedSpeed(check) : !px || checkedSpeed(check)==null))
      throw new Error("計測した線と区間をもう一度確認してください。");
    const ref=doc(db,"observations",args.id);
    await runTransaction(db,async tx=>{
      const data=(await tx.get(ref)).data() as Observation|undefined;
      if(!data || !args.videoPath || data.videos?.[0]?.storagePath!==args.videoPath)
        throw new Error("動画が変更されています。レポートから開き直してください。");
      if(px==null && data.flowVelocity) throw new Error("保存済みの速度を残しました。別の位置でもう一度お試しください。");
      tx.update(ref,{
        flowVelocity: px==null ? null : {
          value: um!=null ? px*um/1000 : px,
          unit: um!=null ? "mm_per_sec" : "px_per_sec",
          method: args.method,
          ...(args.method==="auto" && check.issue==="ok" ? {segmentsPx:check.parts} : {}),
          note: encodeFlowNote(um,px),
        },
        flowCheck:args.method==="auto" ? check : null,
        updatedAt: serverTimestamp(),
      });
    });
    return { ok: true };
  },

  async clearFlowMeasurement(args: { id: string; videoPath: string }): Promise<{ ok: true }> {
    const ref=doc(db,"observations",args.id);
    await runTransaction(db,async tx=>{
      const data=(await tx.get(ref)).data() as Observation|undefined;
      if(!args.videoPath || data?.videos?.[0]?.storagePath!==args.videoPath)
        throw new Error("動画が変更されています。レポートから開き直してください。");
      tx.update(ref, {flowVelocity:null,flowCheck:null,updatedAt:serverTimestamp()});
    });
    return { ok: true };
  },

  async openSharedReport(args: { reportId: string; token: string }): Promise<SharedReportView> {
    const call = httpsCallable<{ reportId: string; token: string }, SharedReportWire>(functions, "openSharedReport");
    const res = await call(args);
    return sharedReportFromWire(res.data);
  },

  /** 肌・頭皮の記録の受け取りQR（トークンはこの1回だけ返る）。 */
  async issueReportQr(args: { reportId: string; includeVideoPath?: string }): Promise<{ token: string; expiresAt: string; includesVideo?:boolean }> {
    const issue = httpsCallable<typeof args, { claimId: string; token: string; expiresAt: string; includesVideo?:boolean }>(functions, "issueClaimToken");
    const res = await issue(args.includeVideoPath ? args : {reportId:args.reportId});
    try {
      const key=CLAIM_TOKEN_KEY(args.reportId);
      window.sessionStorage.removeItem(key);
      window.sessionStorage.setItem(key+":expires",res.data.expiresAt);
      window.sessionStorage.setItem(key+":clip",res.data.includesVideo===true?"1":"0");
      window.sessionStorage.setItem(key,res.data.token);
    } catch {
      // 保存できなくても、この画面の表示には戻り値のトークンを使う。
    }
    return { token: res.data.token, expiresAt: res.data.expiresAt, includesVideo: res.data.includesVideo===true };
  },

  cachedVideoFlag(reportId:string): boolean {
    try {return window.sessionStorage.getItem(CLAIM_TOKEN_KEY(reportId)+":clip")==="1";}
    catch {return false;}
  },

  async loadReportVideo(where:{reportId:string;token:string}, signal:AbortSignal, progress:(n:number)=>void):Promise<Blob> {
    type Part={offset:number;total:number;mime:string;data:string};
    const block = httpsCallable<typeof where & {videoOffset:number},Part>(functions,"openSharedReport");
    const parts:Blob[]=[];
    let videoOffset=0, total=0, mime="";
    do {
      signal.throwIfAborted();
      const {data:p}=await block({...where,videoOffset});
      signal.throwIfAborted();
      if (p.offset!==videoOffset || !Number.isSafeInteger(p.total) || p.total<=videoOffset ||
          !["video/webm","video/mp4"].includes(p.mime) || (total && (total!==p.total || mime!==p.mime))) {
        throw new Error("動画を確認できません。");
      }
      total=p.total;
      mime=p.mime;
      const bytes=base64ToBytes(p.data);
      if (bytes.byteLength!==Math.min(2*1024*1024,total-videoOffset)) throw new Error("動画の読み込みが中断されました。");
      parts.push(new Blob([bytes.buffer as ArrayBuffer]));
      videoOffset+=bytes.byteLength;
      progress(Math.round(videoOffset/total*100));
    } while (videoOffset<total);
    return new Blob(parts,{type:mime});
  },

  /** この端末で発行した受け取りQRのトークン（無ければ null）。 */
  cachedReportQr(reportId: string): string | null {
    return cachedClaimToken(reportId);
  },

  /**
   * 確定：reports ドキュメントを作成し、観察を finalized にして、
   * Functions の issueClaimToken で受け取りトークンを発行する。
   * Functions が未デプロイ等で発行に失敗しても確定自体は成立させ、
   * claimError に理由を入れて返す（レポート画面は開ける）。
   */
  async finalizeObservation(args: { id: string; includeVideoPath?: string }): Promise<{
    includesVideo?:boolean;
    reportId: string;
    receiveToken: string | null;
    claimError: string | null;
  }> {
    const { ref, data } = await getObservationDoc(args.id);
    let reportInfo = await findReportForObservation(args.id);
    if (!reportInfo) {
      const reportRef = await addDoc(collection(db, "reports"), {
        observationId: args.id,
        patientId: data.patientId,
        salonIds: await salonIdsOfPatient(data.patientId),
        finalizedBy: currentUid(),
        finalizedAt: serverTimestamp(),
        claimId: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      reportInfo = { id: reportRef.id, report: {} as Report };
    }
    if (data.status !== "finalized") {
      await updateDoc(ref, {
        status: "finalized",
        updatedAt: serverTimestamp(),
      });
    }
    await writeAudit("report.finalize", "report", reportInfo.id, { patientId: data.patientId ?? null });

    try {
      const { token,includesVideo } = await api.issueReportQr({ reportId: reportInfo.id, includeVideoPath:args.includeVideoPath });
      return { reportId: reportInfo.id, receiveToken: token, includesVideo, claimError: null };
    } catch (e) {
      return { reportId: reportInfo.id, receiveToken: null, claimError: describeFirebaseError(e) };
    }
  },

  async deleteObservation(args: { id: string }): Promise<{ ok: true }> {
    const { ref, data } = await getObservationDoc(args.id);
    const reportInfo = await findReportForObservation(args.id);
    // 本体のドキュメントを先に消す。権限などで失敗した場合は、
    // レポートやファイルにはまだ触れていない状態で止まる。
    await deleteDoc(ref);
    if (reportInfo) {
      await deleteDoc(doc(db, "reports", reportInfo.id));
    }
    for (const media of [
      ...(data.images ?? []),
      ...(data.videos ?? []),
    ]) {
      await deleteStorageQuietly(media.storagePath);
      imageOwnerCache.delete(media.storagePath);
    }
    await writeAudit("observation.delete", "observation", args.id, {
      patientId: data.patientId ?? null,
      salonIds: Array.isArray((data as unknown as { salonIds?: unknown }).salonIds) ? ((data as unknown as { salonIds: string[] }).salonIds) : undefined,
    });
    if(data.patientId)await httpsCallable(functions,"baselineSurvey")({action:"syncVisit",id:args.id,patientId:data.patientId});
    return { ok: true };
  },

  /** 肌・頭皮の観察を、顧客の記録として保存する（画像は Storage、段階は Firestore）。 */
  async createSiteExam(args: SiteExamInput): Promise<{ id: string }> {
    const ref = doc(collection(db, "reports"));
    const uploaded: MediaRef[] = [];
    try {
      const sites = [];
      for (const [i, site] of args.sites.entries()) {
        const media = await uploadImage(args.customerId, ref.id, site.image, i);
        uploaded.push(media);
        sites.push({
          siteId: site.siteId,
          storagePath: media.storagePath,
          grades: site.grades,
          measures: site.measures ?? null,
        });
      }
      await setDoc(ref, {
        kind: SITE_EXAM_KIND,
        target: args.target,
        patientId: args.customerId,
        salonIds: await salonIdsOfPatient(args.customerId),
        observedAt: args.observedAt,
        guideVersion: args.guideVersion,
        sites,
        consent: await consentDocFromState(args.consent ?? UNCONFIRMED_CONSENT,args.customerId),
        comment: args.comment ?? null,
        createdBy: currentUid(),
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      for (const media of uploaded) await deleteStorageQuietly(media.storagePath);
      throw e;
    }
    await writeAudit("siteExam.create", "report", ref.id, { patientId: args.customerId });
    return { id: ref.id };
  },

  /** その顧客の、肌・頭皮の観察（新しい順）。 */
  async listSiteExams(args: {
    customerId: string;
    target?: "skin" | "scalp";
  }): Promise<{ exams: SiteExamRecord[] }> {
    const snap = await getDocs(
      query(
        collection(db, "reports"),
        where("patientId", "==", args.customerId),
        where("kind", "==", SITE_EXAM_KIND),
        ...salonScope(),
      ),
    );
    const exams: SiteExamRecord[] = [];
    const issuers = new Map<string,Promise<Issuer|null>>();
    for (const d of snap.docs) {
      const data = d.data();
      if (args.target && data.target !== args.target) continue;
      const exam=await siteExamFromDoc(d.id, data, args.customerId, downloadUrl);
      const key=JSON.stringify(data.salonIds)??"company";
      if(!issuers.has(key))issuers.set(key,issuerFor(data.salonIds));
      exam.issuer=await issuers.get(key)!;
      exams.push(exam);
    }
    exams.sort((a, b) => b.observedAt.localeCompare(a.observedAt));
    return { exams };
  },

  async listTrialNames(): Promise<{ trialNames: string[] }> {
    const snap = await recentObservations(500);
    const names = new Set<string>();
    for (const d of snap.docs) {
      const obs = d.data() as Observation;
      const name = obs.study?.studyName?.trim();
      if (name) names.add(name);
    }
    return { trialNames: [...names].sort() };
  },

  async exportTrialData(args: {
    trialName: string;
  }): Promise<{ observations: TrialExportRow[] }> {
    const patients = await loadAllPatients();
    const snap = await getDocs(
      query(
        collection(db, "observations"),
        where("study.studyName", "==", args.trialName),
        ...salonScope(),
      ),
    );
    const rows: (TrialExportRow & { time: number })[] = [];
    for (const d of snap.docs) {
      const obs = d.data() as Observation;
      const patient = patients.get(obs.patientId);
      const flow = flowToCompat(obs);
      const study = studyToCompat(obs.study ?? null);
      // 視野の平均が今の本数と合うときだけ、視野の記録を使う
      // （本数を手で書き換えた回は、数えた記録が今の本数のものではない）。
      const fields = storedFieldsOf(obs);
      const imageKeys = (obs.images ?? []).map((m) => m.storagePath);
      const fieldSummary = summarizeFields(imageKeys, fromStoredFields(fields));
      const fieldsValid =
        fieldSummary.meanDensity != null && fieldSummary.meanDensity === (obs.densityPerMm ?? null);
      const loopWidth = fieldsValid
        ? loopWidthAcrossFields(
            fields.flatMap((f) =>
              f.measurement && imageKeys.includes(f.imageKey) ? [f.measurement] : [],
            ),
          )
        : null;
      rows.push({
        id: d.id,
        observedAt: obs.recordedAt?.toDate
          ? obs.recordedAt.toDate().toISOString()
          : new Date().toISOString(),
        subjectName: patient?.displayName ?? "",
        subjectId: patient?.patientCode ? patient.patientCode : null,
        trialGroup: study.trialGroup,
        finger: obs.finger,
        densityPerMm: obs.densityPerMm ?? null,
        loopWidthMeanUm: loopWidth?.meanUm ?? null,
        loopWidthMaxUm: loopWidth?.maxUm ?? null,
        loopWidthMeasured: loopWidth ? loopWidth.measuredCount : null,
        countedFields: fieldsValid ? fieldSummary.countedCount : null,
        notEvaluableFields: fieldSummary.notEvaluableCount,
        flowSpeedMmPerSec: flow.flowSpeedMmPerSec,
        flow: obs.flowImpression ? obs.flowImpression : null,
        color: obs.colorImpression ? obs.colorImpression : null,
        patterns: obs.patterns ?? [],
        hasClinicalFlag: Boolean(
          obs.clinicalFlags?.giant ||
            obs.clinicalFlags?.hemorrhage ||
            obs.clinicalFlags?.loss ||
            obs.clinicalFlags?.ramified,
        ),
        consent: normalizeConsent(obs.consent),
        interventions: study.interventions.map((iv) => ({
          category: iv.category,
          gasType: iv.gasType,
          detail: iv.detail,
          timing: iv.timing,
        })),
        time: obs.recordedAt?.toMillis ? obs.recordedAt.toMillis() : 0,
      });
    }
    rows.sort((a, b) => a.time - b.time);
    return { observations: rows.map(({ time: _time, ...rest }) => rest) };
  },

  /**
   * AIによるパターン候補の提示（試作）。
   * Functions の analyzeImagePatterns に画像だけを送る（氏名・ID 等は送らない）。
   * AI は候補を出すだけで、選択の確定はスタッフが画面で行う。
   * APIキー未設定のときは configured: false が返る（例外にはならない）。
   */
  async analyzeImagePatterns(args: {
    image: ImageInput;
    /** 高精度の解析の引換券（startProExam でもらう）。あるときだけ上位のモデルで解析し、クレジットを使う。 */
    proExamId?: string | null;
  }): Promise<AnalyzeImagePatternsResult> {
    const fn = httpsCallable<
      { imageBase64: string; mimeType: string; proExamId?: string; aiTier?: "standard" | "pro" },
      AnalyzeImagePatternsResult
    >(functions, "analyzeImagePatterns", { timeout: 120_000 }); // 考える深さ medium のため、サーバーと同じ120秒まで待つ
    const res = await fn({
      imageBase64: args.image.dataBase64,
      mimeType: args.image.mimeType,
      ...aiTicketArgs(args.proExamId),
    });
    const d = res.data;
    const quality = d?.quality === "good" || d?.quality === "partial" || d?.quality === "poor" ? d.quality : undefined;
    return {
      configured: Boolean(d?.configured),
      candidates: Array.isArray(d?.candidates) ? d.candidates : [],
      ...(quality ? { quality } : {}),
      ...(typeof d?.qualityNote === "string" && d.qualityNote ? { qualityNote: d.qualityNote } : {}),
      ...(Array.isArray(d?.observations)
        ? { observations: d.observations.filter((o): o is string => typeof o === "string") }
        : {}),
      ...(typeof d?.model === "string" ? { model: d.model } : {}),
      ...(typeof d?.promptVersion === "string" ? { promptVersion: d.promptVersion } : {}),
    };
  },

  /**
   * 肌・頭皮の画像のAI解析（試作）。Functions の analyzeSiteImage に、画像と対象・場所の名前だけを送る
   * （氏名・ID は送らない）。項目ごとの段階の候補と理由が返る。選ぶのは画面のスタッフ。
   * 呼ぶ前に、画面側で同意（AIによる解析）を確かめること。
   */
  async analyzeSiteImage(args: {
    image: ImageInput;
    target: "skin" | "scalp";
    siteName: string;
    /** 高精度の解析の引換券。 */
    proExamId?: string | null;
  }): Promise<AnalyzeSiteImageResult> {
    const fn = httpsCallable<
      { imageBase64: string; mimeType: string; target: string; siteName: string; proExamId?: string; aiTier?: "standard" | "pro" },
      AnalyzeSiteImageResult
    >(functions, "analyzeSiteImage", { timeout: 120_000 }); // 考える深さ medium のため、サーバーと同じ120秒まで待つ
    const res = await fn({
      imageBase64: args.image.dataBase64,
      mimeType: args.image.mimeType,
      target: args.target,
      siteName: args.siteName,
      ...aiTicketArgs(args.proExamId),
    });
    return {
      configured: Boolean(res.data?.configured),
      items: Array.isArray(res.data?.items) ? res.data.items : [],
      findings: Array.isArray(res.data?.findings) ? res.data.findings : [],
      tendency: typeof res.data?.tendency === "string" ? res.data.tendency : "",
      ...(typeof res.data?.model === "string" ? { model: res.data.model } : {}),
      ...(typeof res.data?.promptVersion === "string" ? { promptVersion: res.data.promptVersion } : {}),
    };
  },

  /**
   * 高機能：前回の画像と今回の画像を見比べる（Functions の compareImages）。画像2枚と対象・場所の名前だけを送る
   * （氏名・ID・日付は送らない）。呼ぶ前に、画面側で同意（AIによる解析）を確かめること。
   */
  async compareImages(args: {
    target: "capillary" | "skin" | "scalp";
    siteName?: string;
    previous: ImageInput;
    current: ImageInput;
    proExamId?: string | null;
  }): Promise<{ configured: boolean } & AiCompareResult> {
    const fn = httpsCallable<
      {
        target: string;
        siteName?: string;
        previousBase64: string;
        previousMimeType: string;
        currentBase64: string;
        currentMimeType: string;
        proExamId?: string;
        aiTier?: "standard" | "pro";
      },
      { configured: boolean } & AiCompareResult
    >(functions, "compareImages", { timeout: 180_000 });
    const res = await fn({
      target: args.target,
      ...(args.siteName ? { siteName: args.siteName } : {}),
      previousBase64: args.previous.dataBase64,
      previousMimeType: args.previous.mimeType,
      currentBase64: args.current.dataBase64,
      currentMimeType: args.current.mimeType,
      ...aiTicketArgs(args.proExamId),
    });
    const d = res.data;
    return {
      configured: Boolean(d?.configured),
      comparable: d?.comparable !== false,
      summary: typeof d?.summary === "string" ? d.summary : "",
      changes: Array.isArray(d?.changes) ? d.changes : [],
      same: typeof d?.same === "string" ? d.same : "",
      ...(typeof d?.model === "string" ? { model: d.model } : {}),
      ...(typeof d?.promptVersion === "string" ? { promptVersion: d.promptVersion } : {}),
    };
  },

  /**
   * 肌・頭皮のレポートのコメントの下書き。Functions の draftSiteReport に、場所ごとの結果だけを送る
   * （氏名・ID・画像は送らない）。下書きを返すだけで、保存はしない。
   */
  async draftSiteReport(args: {
    target: "skin" | "scalp";
    sites: { name: string; grades: string[]; findings: string[]; tendency: string }[];
    changes: string[];
    /** 高機能で、前回の画像と見比べて分かった違い（場所の名前つき）。 */
    compareNotes?: string[];
    /** 前回の記録があるか。 */
    hasPrevious?: boolean;
    /** 評価した項目の、A〜F の見方（src/gradeBasis.ts）。「項目：見方」の形。 */
    basis?: string[];
    /** この検査の引換券（標準／高精度）。高精度なら上位のAIとくわしい指示で書く。 */
    proExamId?: string | null;
  }): Promise<{ configured: boolean; flagged: string[] } & SiteComment> {
    const { proExamId, ...rest } = args;
    const fn = httpsCallable<
      typeof rest & { proExamId?: string; aiTier?: "standard" | "pro" },
      { configured: boolean; summary: string; advice: string[]; flagged?: string[] }
    >(functions, "draftSiteReport", { timeout: 240_000 });
    const res = await fn({ ...rest, ...aiTicketArgs(proExamId) });
    return {
      configured: Boolean(res.data?.configured),
      summary: typeof res.data?.summary === "string" ? res.data.summary : "",
      advice: Array.isArray(res.data?.advice) ? res.data.advice : [],
      flagged: stringList(res.data?.flagged),
    };
  },

  /**
   * AIによるレポート文の下書き（試作）。
   * Functions の draftReportText に所見の内容だけを送る（氏名・ID 等は送らない）。
   * 画面側はコードで受け取り、この層で表示名とパターンの説明文に変換する。
   * AI は下書きを作るだけで、保存はしない。スタッフが画面で確認・手直し
   * してから、通常の保存操作で summaryNote / adviceMemo として保存する。
   * APIキー未設定のときは configured: false が返る（例外にはならない）。
   */
  async draftReportText(args: {
    finger: string;
    densityPerMm: number | null;
    flow: string | null;
    color: string | null;
    patterns: string[];
    flagGiant: boolean;
    flagHemorrhage: boolean;
    flagLoss: boolean;
    flagRamified: boolean;
    changeVsPrev: string | null;
    /** 前回との関係を、そのまま言葉で渡すとき（「前回と同じ形」など）。changeVsPrev より優先する。 */
    changeNote?: string | null;
    /** 高機能で、前回の画像と見比べて分かった違い。 */
    compareNotes?: string[];
    /** この検査の引換券（標準／高精度）。 */
    proExamId?: string | null;
  }): Promise<DraftReportTextResult> {
    const flagLabels = (
      [
        ["giant", args.flagGiant],
        ["hemorrhage", args.flagHemorrhage],
        ["loss", args.flagLoss],
        ["ramified", args.flagRamified],
      ] as [ClinicalFlagKey, boolean][]
    )
      .filter(([, on]) => on)
      .map(([k]) => capillaryClinicalFlagLabels[k]);
    const fn = httpsCallable<
      {
        fingerLabel: string;
        densityPerMm: number | null;
        flowLabel: string | null;
        colorLabel: string | null;
        patterns: {
          code: string;
          name: string;
          feature: string;
          why: string;
          symptoms: string;
          mibyo: string;
          level?: string;
          seen?: string;
          view?: string;
          known?: string;
          tip?: string;
        }[];
        clinicalFlags: string[];
        changeVsPrevLabel: string | null;
        compareNotes?: string[];
        grades?: string[];
        proExamId?: string;
        aiTier?: "standard" | "pro";
      },
      DraftReportTextResult
    >(functions, "draftReportText", { timeout: 240_000 });
    const res = await fn({
      fingerLabel: capillaryFingerLabels[args.finger] ?? args.finger,
      densityPerMm: args.densityPerMm,
      flowLabel: args.flow
        ? (capillaryFlowLabels[args.flow] ?? args.flow)
        : null,
      colorLabel: args.color
        ? (capillaryColorLabels[args.color] ?? args.color)
        : null,
      patterns: args.patterns.flatMap((code) => {
        const p = capillaryPatternByCode[code];
        if (!p) return [];
        // レポートと同じ説明（目安・見え方・この一覧での見方・研究で分かっていること・生活のヒント）も渡す。
        const g = shapeGuideByCode[code];
        return [
          {
            code: p.code,
            name: p.name,
            feature: p.feature,
            // 28種の旧い説明（原因・症状・未病）は、レポートの文章の指示には使わない（2026-12-12）。
            why: "",
            symptoms: "",
            mibyo: "",
            ...(g
              ? {
                  level: FOLLOW_LEVEL_LABELS[g.level],
                  seen: g.seen,
                  view: g.view,
                  ...(g.known ? { known: g.known } : {}),
                  tip: g.tip,
                }
              : {}),
          },
        ];
      }),
      clinicalFlags: flagLabels,
      changeVsPrevLabel: args.changeNote
        ? args.changeNote
        : args.changeVsPrev
          ? (capillaryChangeLabels[args.changeVsPrev] ?? args.changeVsPrev)
          : null,
      ...(args.compareNotes && args.compareNotes.length > 0 ? { compareNotes: args.compareNotes } : {}),
      // 今回の評価（A〜F）と区切り。文章の中で、評価の文字とその理由を書かせる。
      grades: capillaryGradeLines(args.patterns, flagLabels.length, args.densityPerMm),
      ...aiTicketArgs(args.proExamId),
    });
    return {
      configured: Boolean(res.data?.configured),
      summary: typeof res.data?.summary === "string" ? res.data.summary : "",
      advice: typeof res.data?.advice === "string" ? res.data.advice : "",
      flagged: stringList(res.data?.flagged),
    };
  },

  async readStoredPhoto(id:string,path:string) {
    const call=httpsCallable<{id:string;path:string},{mimeType:string;dataBase64:string}>(functions,"readStoredPhoto",{timeout:12000});
    return (await call({id,path})).data;
  },

  /**
   * 保存済み画像（Storage）を AI 送信用の base64 に読み出す。
   * 編集画面で「保存済みの主画像」を対象にするために使う。
   */
  async fetchStoredImageInput(storagePath: string): Promise<ImageInput> {
    const blob = await getBlob(storageRef(storage, storagePath));
    const dataBase64 = await blobToBase64(blob);
    return {
      dataBase64,
      mimeType: blob.type === "image/png" ? "image/png" : "image/jpeg",
    };
  },

  /**
   * 保存済みファイル（Storage）の実体を Blob で読み出す。
   * 編集画面で「保存済みの動画から静止画を切り出す」ときに使う
   * （ダウンロードURL経由だと canvas の読み取り制限にかかる場合があるため、
   * 認証つきの SDK 取得で Blob 化してから扱う）。
   */
  async fetchFlowPart(req:import("./flowVideo").FlowRequest):Promise<import("./flowVideo").FlowPart> {
    const call=httpsCallable<typeof req,import("./flowVideo").FlowPart>(functions,"readFlowVideo",{timeout:25000});
    return (await call(req)).data;
  },

  async fetchStoredBlob(storagePath: string): Promise<Blob> {
    return getBlob(storageRef(storage, storagePath));
  },
};
