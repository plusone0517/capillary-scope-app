// 毛細血管分析アプリ Cloud Functions
//
// 役割は「受け取りトークン（クレーム）」の発行と検証だけに絞る。
// 観察データの読み書きはクライアント SDK + セキュリティルールで行う。
//
// ────────────────────────────────────────────────────────────────
// ルーツマイル側とのプロジェクト間連携について
//
// このアプリは独立した Firebase プロジェクト（medipro-capillary-scope）で動く。
// ルーツマイルは別プロジェクトのため、取り込み時の検証は次の方式で連携する:
//
// 1. ルーツマイル側の Cloud Functions が、会員本人の操作をトリガーに、
// このプロジェクトの verifyAndConsumeClaim をサーバー間（server-to-server）で呼ぶ。
// 呼び出し元の認証は、ルーツ側 Functions のサービスアカウントに
// このプロジェクト側で Cloud Run Invoker 権限を付与して行う
// （エンドユーザー向けの公開 API にはしない）。
// 2. 検証が成功したら、この関数はクレームを使用済みにし（1回限り）、
// レポートの観察データを「取り込み用ペイロード」として返す。
// ルーツ側は受け取ったデータを会員本人の healthRecords へ
// capillary 記録としてコピー保存し、画像も会員本人の Storage 領域へ
// コピーする（コピー方式。院内側の原本を後で整理しても会員の記録は壊れない）。
// 3. 二重取り込み防止は、このプロジェクト側の claims.usedAt を正とする。
// 検証と使用済み化は同一トランザクションで行い、同時リクエストでも
// 2回成功しないようにする。ルーツ側にも reportId の取り込み済み記録を
// 残し、二重の防御とする。
// 4. QR の中身は reportId とトークンだけ。健康データそのものは QR に入れない。
// トークンはこのプロジェクトにもハッシュ（SHA-256）しか保存しない。
//
// ※ 将来、同一プロジェクト内へ統合する判断があった場合は、
// verifyAndConsumeClaim の内部処理（トランザクション部分）を
// そのままルーツ側 Functions へ移せるよう、検証ロジックは
// プロジェクト固有の前提に依存させていない。
// ────────────────────────────────────────────────────────────────

import { initializeApp} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue, Timestamp} from "firebase-admin/firestore";
import { onCall, HttpsError} from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { createHash, randomBytes} from "node:crypto";
import { PATTERN_SUMMARIES, PATTERN_CODE_SET } from "./patterns";
import { markProSuccess, proModel, stripeSecretKey, takeProCall } from "./credits";
import { buildSuperCapillaryPrompt, buildSuperSitePrompt, SUPER_CAPILLARY_SYSTEM, SUPER_SITE_SYSTEM } from "./superPrompts";
export { createCreditCheckout, getCreditConfig, refundProExam, setSalonCreditTrial, startProExam, stripeWebhook } from "./credits";

initializeApp();

const REGION = "asia-northeast1";
/** 受け取りトークンの有効期限（日）。設計書の目安は90日。最終決定は未決事項。 */
const CLAIM_TTL_DAYS = 90;

function hashToken(token: string): string {
return createHash("sha256").update(token, "utf8").digest("hex");
}

async function requireActiveStaff(uid: string | undefined): Promise<void> {
if (!uid) {
throw new HttpsError("unauthenticated", "ログインが必要です。");
}
const snap = await getFirestore().doc(`staff/${uid}`).get();
if (!snap.exists || snap.data()?.active!== true) {
throw new HttpsError("permission-denied", "スタッフ登録がありません。");
}
}

interface IssueClaimRequest {
reportId: string;
}

/**
* 受け取りトークンの発行（スタッフのみ）。
* - レポートに未使用のクレームが既にある場合は失効させてから再発行する。
* - 戻り値の token はこの1回だけ平文で返る。QR はこの値で生成し、
* サーバー側にはハッシュしか残らない。
*/
export const issueClaimToken = onCall<IssueClaimRequest>(
{ region: REGION},
async (request) => {
await requireActiveStaff(request.auth?.uid);

const reportId = request.data?.reportId;
if (typeof reportId!== "string" || reportId.length === 0) {
throw new HttpsError("invalid-argument", "reportId が必要です。");
}

const db = getFirestore();
const reportRef = db.doc(`reports/${reportId}`);
const reportSnap = await reportRef.get();
if (!reportSnap.exists) {
throw new HttpsError("not-found", "レポートが見つかりません。");
}

// 自分のサロンのレポートだけ（管理者は全部）。
const caller = await loadStaff(request.auth?.uid);
if (!canSeeRecord(caller, reportSnap.data())) {
throw new HttpsError("permission-denied", "このレポートを扱う権限がありません。");
}

const token = randomBytes(32).toString("base64url");
const now = Timestamp.now();
const expiresAt = Timestamp.fromMillis(
now.toMillis() + CLAIM_TTL_DAYS * 24 * 60 * 60 * 1000,
);

const claimRef = await db.runTransaction(async (tx) => {
// 既存の未使用クレームは失効させる（1レポートにつき有効なQRは1つだけ）。
const existing = await tx.get(
db.collection("claims").where("reportId", "==", reportId),
);
for (const doc of existing.docs) {
const data = doc.data();
if (!data.usedAt &&!data.revoked) {
tx.update(doc.ref, { revoked: true});
}
}
const newClaimRef = db.collection("claims").doc();
tx.set(newClaimRef, {
reportId,
tokenHash: hashToken(token),
expiresAt,
usedAt: null,
usedByMemberId: null,
revoked: false,
issuedBy: request.auth!.uid,
createdAt: FieldValue.serverTimestamp(),
});
tx.update(reportRef, {
claimId: newClaimRef.id,
updatedAt: FieldValue.serverTimestamp(),
});
return newClaimRef;
});

await db.collection("auditLogs").add({
...auditBase(caller, [caller.salonId, ...((reportSnap.data()?.salonIds as string[] | undefined) ?? [])]),
action: "claim.issue",
targetType: "claim",
targetId: claimRef.id,
patientId: reportSnap.data()?.patientId ?? null,
detail: `reportId=${reportId}`,
});

return {
claimId: claimRef.id,
token,
expiresAt: expiresAt.toDate().toISOString(),
};
},
);

interface VerifyClaimRequest {
reportId: string;
token: string;
/** 取り込むルーツマイル会員ID（ルーツ側 Functions が会員認証を済ませた上で渡す）。 */
memberId: string;
}

/**
* 受け取りトークンの検証と消費（取り込み）。
* - ルーツマイル側 Functions からサーバー間で呼ばれる想定（設計メモ参照）。
* そのため callable の認証チェックは「呼び出し元がスタッフ」ではなく、
* デプロイ側の IAM（Cloud Run Invoker）で制限する前提とし、
* ここでは memberId の提示を必須にしている。
* - 検証（ハッシュ一致・期限内・未使用・未失効）と使用済み化を
* 同一トランザクションで行い、二重取り込みを防ぐ。
* - 成功時は、ルーツ側が会員の記録へコピーするための観察データを返す。
*/
export const verifyAndConsumeClaim = onCall<VerifyClaimRequest>(
{ region: REGION},
async (request) => {
const { reportId, token, memberId} = request.data?? {};
if (
typeof reportId!== "string" ||
typeof token!== "string" ||
typeof memberId!== "string" ||
memberId.length === 0
) {
throw new HttpsError(
"invalid-argument",
"reportId / token / memberId が必要です。",
);
}

const db = getFirestore();
const tokenHash = hashToken(token);

const payload = await db.runTransaction(async (tx) => {
const claimsSnap = await tx.get(
db
.collection("claims")
.where("reportId", "==", reportId)
.where("tokenHash", "==", tokenHash)
.limit(1),
);
if (claimsSnap.empty) {
throw new HttpsError("not-found", "受け取り情報が見つかりません。");
}
const claimDoc = claimsSnap.docs[0];
const claim = claimDoc.data();

if (claim.revoked) {
throw new HttpsError("failed-precondition", "このQRは無効化されています。");
}
if (claim.usedAt) {
throw new HttpsError("already-exists", "取り込み済みです。");
}
if ((claim.expiresAt as Timestamp).toMillis() < Date.now()) {
throw new HttpsError("deadline-exceeded", "有効期限が切れています。");
}

const reportRef = db.doc(`reports/${reportId}`);
const reportSnap = await tx.get(reportRef);
if (!reportSnap.exists) {
throw new HttpsError("not-found", "レポートが見つかりません。");
}
const report = reportSnap.data()!;

const observationSnap = await tx.get(
db.doc(`observations/${report.observationId}`),
);
if (!observationSnap.exists) {
throw new HttpsError("not-found", "観察データが見つかりません。");
}

// 使用済み化（1回限り）。この更新が二重取り込み防止の正になる。
tx.update(claimDoc.ref, {
usedAt: FieldValue.serverTimestamp(),
usedByMemberId: memberId,
});

return {
claimId: claimDoc.id,
report: { id: reportSnap.id,...report},
observation: { id: observationSnap.id,...observationSnap.data()},
};
});

await db.collection("auditLogs").add({
actorUid: "roots-mile-functions",
action: "claim.consume",
targetType: "claim",
targetId: payload.claimId,
at: FieldValue.serverTimestamp(),
detail: `memberId=${memberId} reportId=${reportId}`,
});

// 画像・動画は Storage パス（observations の images/videos）だけを返す。
// 実ファイルのコピーは、ルーツ側 Functions がこのプロジェクトの
// バケットから読み取り、会員本人の領域へ書き込む（バケット間コピー）。
return payload;
},
);

/* ================= AIによるパターン候補の提示（試作） ================= */

/**
 * OpenAI API キー（Secret Manager）。デプロイ時に
 * `firebase functions:secrets:set OPENAI_API_KEY` で設定する。
 * 未設定のときは analyzeImagePatterns が { configured: false } を返す
 * （呼び出し自体は失敗させない）。
 */
const openAiApiKey = defineSecret("OPENAI_API_KEY");

/** 画像 base64 の上限（文字数）。約6MBの画像に相当する。 */
const MAX_IMAGE_BASE64_LENGTH = 8 * 1024 * 1024;
/** 候補の最大件数。 */
const MAX_CANDIDATES = 4;
/** 理由文の最大文字数（応答が長くなりすぎた場合の切り捨て）。 */
const MAX_REASON_LENGTH = 300;

type AiConfidence = "high" | "medium" | "low";

interface AnalyzeImageRequest {
  /** 画像の base64（data URL の接頭辞なし）。 */
  imageBase64: string;
  /** 省略時は image/jpeg として扱う。 */
  mimeType?: string;
  /** 高精度の解析の引換券（startProExam で受け取る）。あるときだけ上位のモデルで解析する。 */
  proExamId?: string;
}

interface AiPatternCandidate {
  code: string;
  confidence: AiConfidence;
  reason: string;
  /**
   * その特徴が最もよく見える画像内の代表点。画像の左上を原点とする
   * パーセント座標（x: 左端0〜右端100、y: 上端0〜下端100）。
   * AIが位置を特定できない候補では null。
   */
  location: { x: number; y: number } | null;
}

interface AnalyzeImageResult {
  /** APIキーが設定済みかどうか。false のとき candidates は空。 */
  configured: boolean;
  candidates: AiPatternCandidate[];
  /** 解析に使ったモデル（研究用の表示・記録用）。 */
  model?: string;
}

function buildAnalysisPrompt(): string {
  const list = PATTERN_SUMMARIES.map(
    (p) => `- ${p.code}（${p.name}）: ${p.feature}`,
  ).join("\n");
  return [
    "次は爪郭毛細血管の観察パターンの一覧です（コード（名前）: 形の特徴）。",
    list,
    "",
    "添付した爪郭毛細血管の撮影画像を見て、この一覧の中で画像に最も近い形の候補を最大4件まで挙げてください。",
    "候補がない場合は、無理に選ばず空にしてください。",
    "各候補には、確からしさ（high / medium / low のいずれか）と、そう見える理由（画像のどこがどう見えるか）を付けてください。",
    "各候補には、その特徴が最もよく見える画像内の代表点の位置を location として付けてください。location は {\"x\": 数値, \"y\": 数値} の形で、x は画像の左端を0・右端を100、y は上端を0・下端を100とするパーセントです。位置を特定できない候補では location を null にしてください。",
    "これは診断ではありません。病名の断定や、疾患がある・ないの判断はしないでください。「最も近い形」の候補提示だけを行ってください。",
    '出力は次の形式の JSON のみとしてください: {"candidates": [{"code": "コード", "confidence": "high", "reason": "理由", "location": {"x": 50, "y": 30}}]}',
  ].join("\n");
}

/**
 * AI応答の location を検証する。{x, y} ともに有限の数値のときだけ採用し、
 * 0〜100 の範囲に収める（クランプ）。数値でない・欠けている場合は null。
 */
function parseLocation(raw: unknown): { x: number; y: number } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { x, y } = raw as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const clampPct = (v: number): number => Math.max(0, Math.min(100, v));
  return { x: clampPct(x), y: clampPct(y) };
}

/**
 * AIによるパターン候補の提示（試作）。
 * - スタッフ認証が必須（requireActiveStaff。未ログインは拒否）。
 * - 送信するのは画像だけ。氏名・ID 等の情報は入力に含めない。
 * - AI は候補を提示するだけで、選択の確定はスタッフがクライアント側で行う。
 * - APIキー未設定のときはエラーを投げず { configured: false } を返す。
 */
export const analyzeImagePatterns = onCall<
  AnalyzeImageRequest,
  Promise<AnalyzeImageResult>
>(
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey], timeoutSeconds: 120 },
  async (request) => {
    await requireActiveStaff(request.auth?.uid);

    const imageBase64 = request.data?.imageBase64;
    if (typeof imageBase64 !== "string" || imageBase64.length === 0) {
      throw new HttpsError("invalid-argument", "画像が必要です。");
    }
    if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
      throw new HttpsError("invalid-argument", "画像が大きすぎます。");
    }
    const mimeType = request.data?.mimeType ?? "image/jpeg";
    if (mimeType !== "image/jpeg" && mimeType !== "image/png") {
      throw new HttpsError(
        "invalid-argument",
        "画像の形式は JPEG か PNG にしてください。",
      );
    }

    let apiKey = "";
    try {
      apiKey = openAiApiKey.value();
    } catch {
      apiKey = "";
    }
    if (!apiKey) {
      return { configured: false, candidates: [] };
    }

    // 高精度の引換券があるときは上位のモデル（クレジットを使う）。無いときはふつうのモデル。
    const pro = await takeProCall(request.auth?.uid, request.data?.proExamId, "capillary", "analysis");
    const high = pro?.tier === "pro";
    const model = high ? proModel().model : process.env.OPENAI_VISION_MODEL || "gpt-6-luna";
    // 推論系モデル（gpt-5 / gpt-6 系）は Chat Completions で temperature を
    // 受け付けないため、reasoning_effort に置き換える（深さは visionSampling を参照）。
    const sampling = high ? { reasoning_effort: proModel().effort } : visionSampling(model);

    let response: Response;
    try {
      response = await postVision(sampling, (samplingNow) => fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          // 再現性のため揺らぎを抑える（同じ画像には同じ応答が返りやすくし、
          // 誰が検査しても同じ回答に近づける）。
          ...samplingNow,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "あなたは爪郭毛細血管の観察を補助するアシスタントです。診断や病名の断定は行わず、決められたパターン一覧の中から「最も近い形」の候補を提示するだけです。",
            },
            {
              role: "user",
              content: [
                { type: "text", text: buildAnalysisPrompt() },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${mimeType};base64,${imageBase64}`,
                  },
                },
              ],
            },
          ],
        }),
      }));
    } catch {
      throw new HttpsError(
        "internal",
        "AI解析に失敗しました。時間をおいてもう一度お試しください。",
      );
    }
    if (!response.ok) {
      throw new HttpsError(
        "internal",
        "AI解析に失敗しました。時間をおいてもう一度お試しください。",
      );
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    const rawCandidates = (parsed as { candidates?: unknown }).candidates;
    if (!Array.isArray(rawCandidates)) {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }

    // 28種の正規コードと照合し、不正なコード・重複は捨てる。
    const candidates: AiPatternCandidate[] = [];
    for (const raw of rawCandidates) {
      if (candidates.length >= MAX_CANDIDATES) break;
      if (typeof raw !== "object" || raw === null) continue;
      const { code, confidence, reason, location } = raw as Record<
        string,
        unknown
      >;
      if (typeof code !== "string" || !PATTERN_CODE_SET.has(code)) continue;
      if (candidates.some((c) => c.code === code)) continue;
      candidates.push({
        code,
        confidence:
          confidence === "high" ||
          confidence === "medium" ||
          confidence === "low"
            ? confidence
            : "low",
        reason:
          typeof reason === "string"
            ? reason.slice(0, MAX_REASON_LENGTH)
            : "",
        location: parseLocation(location),
      });
    }

    await markProSuccess(pro);
    return { configured: true, candidates, model };
  },
);

/* ================= 肌・頭皮の画像のAI解析（試作） ================= */

/**
 * 肌・頭皮の項目と段階（画面側の src/examItems.ts と同じIDにそろえること）。
 * AI には、この中から段階を1つずつ選ばせる。
 */
// 評価は A〜F の6段階（a がいちばん上）。IDと言葉は、画面側（src/examItems.ts）と同じにそろえること。
const six = (...labels: string[]) =>
  ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, label: `${id.toUpperCase()}:${labels[i]}` }));

const SITE_ITEMS: Record<
  "skin" | "scalp",
  { id: string; label: string; grades: { id: string; label: string }[] }[]
> = {
  skin: [
    { id: "texture", label: "キメ", grades: six("とても細かい", "細かい", "ふつう", "やや粗い", "粗い", "とても粗い") },
    { id: "pores", label: "毛穴の目立ち", grades: six("ほとんど見えない", "目立たない", "少し見える", "やや目立つ", "目立つ", "全体に開いている") },
    { id: "redness", label: "赤み", grades: six("ない", "ほとんどない", "ごくわずか", "少しある", "ある", "広くある") },
    { id: "dryness", label: "乾燥のサイン（細かい皮むけ・白い粉のような浮き）", grades: six("ない", "ほとんどない", "ごくわずか", "少しある", "ある", "広くある") },
  ],
  scalp: [
    { id: "hair_count", label: "毛の本数（1つの毛穴から出ている本数と、毛穴の間のすき間）", grades: six("とても多い", "多い", "ふつう", "やや少ない", "少ない", "とても少ない") },
    { id: "hair_width", label: "毛の太さ", grades: six("とても太い", "太い", "ふつう", "やや細い", "細い", "とても細い") },
    { id: "hair_variation", label: "太さのばらつき（太い毛と細い毛が混ざっているか）", grades: six("そろっている", "ほぼそろっている", "わずかにある", "ややある", "ある", "大きい") },
    { id: "scalp_color", label: "頭皮の色", grades: [{ id: "pale", label: "白っぽい" }, { id: "yellow", label: "黄みがある" }, { id: "red", label: "赤みがある" }] },
  ],
};

interface AnalyzeSiteImageRequest {
  imageBase64: string;
  mimeType?: string;
  target: "skin" | "scalp";
  /** 撮った場所の名前（Tゾーン・頭頂部 など）。 */
  siteName?: string;
  /** 高精度の解析の引換券（startProExam で受け取る）。 */
  proExamId?: string;
}

interface AiSiteItem {
  item: string;
  /** 段階のID。画像から判断できないときは "na"。 */
  grade: string;
  reason: string;
}

/** 画像の中で具体的に見えたこと（場所つき）。 */
interface AiSiteFinding {
  text: string;
  location: { x: number; y: number } | null;
}

interface AnalyzeSiteImageResult {
  configured: boolean;
  items: AiSiteItem[];
  /** 具体的に見えたこと（最大4件）。 */
  findings: AiSiteFinding[];
  /** その場所の傾向（1〜2文）。 */
  tendency: string;
  /** 解析に使ったモデル。 */
  model?: string;
}

function buildSitePrompt(target: "skin" | "scalp", siteName: string): string {
  const what = target === "skin" ? "顔の肌" : "頭皮";
  const list = SITE_ITEMS[target]
    .map((i) => `- ${i.id}（${i.label}）: ${i.grades.map((g) => `${g.id}=${g.label}`).join(" / ")}`)
    .join("\n");
  const look =
    target === "skin"
      ? "キメ（溝の細かさ・そろい方・流れている向き）、毛穴（数・大きさ・集まっている場所・黒ずみやつまり）、赤み（場所と広がり）、細かい皮むけ、てかり、うぶ毛、色のむら"
      : "毛穴1つあたりの毛の本数、毛の太さと、太い毛・細い毛の混ざり方、毛の無い毛穴、毛穴のまわりの色やつまり、頭皮の色、皮むけ（フケのようなもの）、てかり";
  return [
    `添付の画像は、マイクロスコープで${what}（${siteName || "場所は不明"}）を拡大して撮ったものです。経験のある観察者として、この画像を具体的に読み取ってください。`,
    "",
    "1) items: 次の項目それぞれについて、画像の見え方にいちばん近い段階を1つ選び、そう判断した理由を書いてください（項目のID（説明）: 段階のID=段階の言い方）。",
    list,
    "a〜f は6段階の評価です（a がいちばん上、f がいちばん下）。となりの段階と迷うときは、画像に見えている量や広さで決めてください。同じ画像なら、いつも同じ段階になるように選んでください。",
    "理由は、画像のどこに何がどう見えるかを具体的に書いてください（例：「右上に、黒っぽい毛穴が5〜6個かたまっています」）。「〜が見られます」だけの、どの画像にも当てはまる文は書かないでください。",
    "画像がぼけている・反射が強い・その項目が写っていないときは、段階を na にして、理由にそのことを書いてください。無理に選ばないでください。",
    "",
    `2) findings: この画像で目についたことを、大事な順に最大4件。見るところの例：${look}。`,
    "それぞれ、何がどう見えるかを1文で書き、その場所を location で示してください。location は {\"x\": 数値, \"y\": 数値}（x は左端0・右端100、y は上端0・下端100）。画像全体のことなら null。",
    "",
    "3) tendency: この場所の傾向を1〜2文でまとめてください（例：「乾燥に傾いていて、キメが浅くなっています」「皮脂が多めで、毛穴が開きぎみです」）。",
    "",
    "書き方の決まり：",
    "- 色は、照明で画像全体の色みが変わることがあります。全体の色みではなく、まわりと比べた違いで判断してください。",
    "- 病名や、病気がある・ないの判断は書かないでください。「〜の傾向」「〜ぎみ」という言い方にしてください。",
    "- お手入れの助言は、ここでは書かないでください。",
    "- やさしい日本語で、です・ます調で書いてください。",
    '出力は次の形式の JSON のみとしてください: {"items": [{"item": "項目のID", "grade": "段階のID", "reason": "理由"}], "findings": [{"text": "見えたこと", "location": {"x": 50, "y": 30}}], "tendency": "傾向"}',
  ].join("\n");
}

/**
 * 肌・頭皮の画像のAI解析（試作）。項目ごとに、いちばん近い段階の候補と理由を返す。
 * 候補を返すだけで、記録はしない（選ぶのは画面のスタッフ）。氏名・ID は受け取らない。
 */
export const analyzeSiteImage = onCall<
  AnalyzeSiteImageRequest,
  Promise<AnalyzeSiteImageResult>
>(
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey], timeoutSeconds: 120 },
  async (request) => {
    await requireActiveStaff(request.auth?.uid);

    const imageBase64 = request.data?.imageBase64;
    if (typeof imageBase64 !== "string" || imageBase64.length === 0) {
      throw new HttpsError("invalid-argument", "画像が必要です。");
    }
    if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
      throw new HttpsError("invalid-argument", "画像が大きすぎます。");
    }
    const mimeType = request.data?.mimeType ?? "image/jpeg";
    if (mimeType !== "image/jpeg" && mimeType !== "image/png") {
      throw new HttpsError("invalid-argument", "画像の形式は JPEG か PNG にしてください。");
    }
    const target = request.data?.target;
    if (target !== "skin" && target !== "scalp") {
      throw new HttpsError("invalid-argument", "対象（肌・頭皮）の指定が必要です。");
    }
    const siteName =
      typeof request.data?.siteName === "string" ? request.data.siteName.slice(0, MAX_LABEL_LENGTH) : "";

    let apiKey = "";
    try {
      apiKey = openAiApiKey.value();
    } catch {
      apiKey = "";
    }
    if (!apiKey) return { configured: false, items: [], findings: [], tendency: "" };

    const pro = await takeProCall(request.auth?.uid, request.data?.proExamId, target, "analysis");
    const high = pro?.tier === "pro";
    const model = high ? proModel().model : process.env.OPENAI_VISION_MODEL || "gpt-6-luna";
    const sampling = high ? { reasoning_effort: proModel().effort } : visionSampling(model);

    let response: Response;
    try {
      response = await postVision(sampling, (samplingNow) => fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          ...samplingNow,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "あなたは、マイクロスコープで肌と頭皮を数多く見てきた観察者です。画像を具体的に読み取り、見えたことを場所とともに伝えます。診断や病名の断定は行いません。",
            },
            {
              role: "user",
              content: [
                { type: "text", text: buildSitePrompt(target, siteName) },
                { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
              ],
            },
          ],
        }),
      }));
    } catch {
      throw new HttpsError("internal", "AI解析に失敗しました。時間をおいてもう一度お試しください。");
    }
    if (!response.ok) {
      throw new HttpsError("internal", "AI解析に失敗しました。時間をおいてもう一度お試しください。");
    }
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof content === "string" ? content : "");
    } catch {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    const rawItems = (parsed as { items?: unknown }).items;
    if (!Array.isArray(rawItems)) {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }

    // 決めてある項目・段階のIDと照合し、知らないID・重複は捨てる。
    const items: AiSiteItem[] = [];
    for (const raw of rawItems) {
      if (typeof raw !== "object" || raw === null) continue;
      const { item, grade, reason } = raw as Record<string, unknown>;
      const def = SITE_ITEMS[target].find((i) => i.id === item);
      if (!def || items.some((x) => x.item === def.id)) continue;
      if (typeof grade !== "string") continue;
      if (grade !== "na" && !def.grades.some((g) => g.id === grade)) continue;
      items.push({
        item: def.id,
        grade,
        reason: typeof reason === "string" ? reason.slice(0, MAX_REASON_LENGTH) : "",
      });
    }
    const findings: AiSiteFinding[] = [];
    const rawFindings = (parsed as { findings?: unknown }).findings;
    if (Array.isArray(rawFindings)) {
      for (const raw of rawFindings) {
        if (findings.length >= MAX_CANDIDATES) break;
        if (typeof raw !== "object" || raw === null) continue;
        const { text, location } = raw as Record<string, unknown>;
        if (typeof text !== "string" || text.trim() === "") continue;
        findings.push({ text: text.slice(0, MAX_REASON_LENGTH), location: parseLocation(location) });
      }
    }
    const rawTendency = (parsed as { tendency?: unknown }).tendency;
    const tendency = typeof rawTendency === "string" ? rawTendency.slice(0, MAX_REASON_LENGTH) : "";
    await markProSuccess(pro);
    return { configured: true, items, findings, tendency, model };
  },
);

/* ---------- 肌・頭皮のレポートのコメントの下書き ---------- */

interface DraftSiteReportRequest {
  target: "skin" | "scalp";
  /** 場所ごとの結果（スタッフが選んだ段階と、AIが見たこと）。氏名・ID は受け取らない。 */
  sites: { name: string; grades: string[]; findings: string[]; tendency: string }[];
  /** 前回から変わった項目（あれば）。「Tゾーン 毛穴の目立ち：目立つ → やや目立つ」の形。 */
  changes?: string[];
  /** この検査の引換券（標準／高精度）。高精度なら上位のAIとくわしい指示で書く。 */
  proExamId?: string;
}

interface DraftSiteReportResult {
  configured: boolean;
  /** 総合のコメント。 */
  summary: string;
  /** お手入れの提案（2〜3件）。 */
  advice: string[];
}

const cleanList = (raw: unknown, max: number, len: number): string[] =>
  Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, max).map((x) => x.slice(0, len))
    : [];

/**
 * 肌・頭皮のレポートに載せるコメントの下書き。下書きを返すだけで、保存はしない
 * （画面の編集できる欄に入り、スタッフが確かめてからレポートに載る）。
 */
export const draftSiteReport = onCall<DraftSiteReportRequest, Promise<DraftSiteReportResult>>(
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey], timeoutSeconds: 120 },
  async (request) => {
    await requireActiveStaff(request.auth?.uid);
    const target = request.data?.target;
    if (target !== "skin" && target !== "scalp") {
      throw new HttpsError("invalid-argument", "対象（肌・頭皮）の指定が必要です。");
    }
    const rawSites = request.data?.sites;
    if (!Array.isArray(rawSites) || rawSites.length === 0 || rawSites.length > 6) {
      throw new HttpsError("invalid-argument", "場所ごとの結果が必要です。");
    }
    const sites = rawSites.map((site) => ({
      name: typeof site?.name === "string" ? site.name.slice(0, MAX_LABEL_LENGTH) : "",
      grades: cleanList(site?.grades, 8, MAX_LABEL_LENGTH),
      findings: cleanList(site?.findings, 4, MAX_REASON_LENGTH),
      tendency: typeof site?.tendency === "string" ? site.tendency.slice(0, MAX_REASON_LENGTH) : "",
    }));
    const changes = cleanList(request.data?.changes, 12, 100);
    const pro = await takeProCall(request.auth?.uid, request.data?.proExamId, target, "report");
    const high = pro?.tier === "pro";

    let apiKey = "";
    try {
      apiKey = openAiApiKey.value();
    } catch {
      apiKey = "";
    }
    if (!apiKey) return { configured: false, summary: "", advice: [] };

    const what = target === "skin" ? "肌" : "頭皮";
    const lines = sites.map(
      (site) =>
        `■${site.name}\n  評価：${site.grades.join("、") || "なし"}\n  見えたこと：${site.findings.join(" ") || "なし"}\n  傾向：${site.tendency || "なし"}`,
    );
    const prompt = [
      `マイクロスコープで${what}を観察した結果です。お客様にお渡しするレポートのコメントを書いてください。`,
      ...lines,
      "評価は A〜F の6段階です（A がいちばん上、F がいちばん下。かっこの中は、その段階の見え方）。コメントの中で評価の文字にふれてかまいません。",
      changes.length > 0
        ? `前回から変わった項目：${changes.join(" / ")}`
        : "（前回との比較はありません。コメントの中で、前回のこと・比較できないことには一切ふれないでください。）",
      "",
      "summary（総合のコメント）: 4〜6文。この方の今回の結果だけに当てはまる内容にしてください。どの場所で何が目立ったか、場所どうしの違い（例：額と鼻は皮脂が多め、ほおは乾燥ぎみ）、全体としてどんな傾向か、前回から変わった項目があればその事実、を流れる文章で書きます。箇条書きにしないでください。",
      `advice（お手入れの提案）: 2〜3件。今回の結果に合わせた、今日からできる具体的な内容にしてください（${
        target === "skin"
          ? "洗い方、保湿のしかた、紫外線対策、場所によるお手入れの使い分けなど"
          : "洗い方、すすぎ、乾かし方、頭皮への触れ方など"
      }）。「〜してみましょう」「〜がおすすめです」という提案の言い方で、それぞれ1〜2文。`,
      "",
      "書き方の決まり：",
      "- 「画像から判断できない」「読み取れない」「記録がない」のような、できなかったことの説明は書かないでください。評価と見えたことだけを書きます。",
      "- 病名や、病気がある・ないの判断は書かないでください。",
      "- 「治る」「改善する」「効果がある」「予防できる」のような、結果を約束する言い方はしないでください。",
      "- 商品名・成分名・サプリメント・薬はすすめないでください。",
      "- 赤みが強い・毛の変化が大きいなど、気になる点があるときは、「続くときは皮膚科で相談できます」と1文添えてください。",
      "- 不安をあおる言い方、注意書きや免責のような文は書かないでください。落ち着いた、やさしい日本語（です・ます調）で。",
      '出力は次の形式の JSON のみとしてください: {"summary": "総合のコメント", "advice": ["提案1", "提案2"]}',
    ].join("\n");

    const model = high ? proModel().model : process.env.OPENAI_TEXT_MODEL || "gpt-6-luna";
    const sampling: Record<string, unknown> = high
      ? { reasoning_effort: proModel().textEffort }
      : /^gpt-[56]/.test(model) || /^o[0-9]/.test(model)
        ? { reasoning_effort: "low" }
        : { temperature: 0.3 };
    const siteMessages = high
      ? [
          { role: "system", content: SUPER_SITE_SYSTEM },
          { role: "user", content: buildSuperSitePrompt({ what, target, lines, changes }) },
        ]
      : [
          {
            role: "system",
            content:
              "あなたは、肌と頭皮の観察結果を、お客様に分かりやすく伝える担当者です。結果にもとづいて具体的に書き、診断や効能の断定はしません。",
          },
          { role: "user", content: prompt },
        ];
    let response: Response;
    try {
      response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          ...sampling,
          response_format: { type: "json_object" },
          messages: siteMessages,
        }),
      });
    } catch {
      throw new HttpsError("internal", "コメントの下書きに失敗しました。時間をおいてもう一度お試しください。");
    }
    if (!response.ok) {
      throw new HttpsError("internal", "コメントの下書きに失敗しました。時間をおいてもう一度お試しください。");
    }
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    let parsed: { summary?: unknown; advice?: unknown };
    try {
      parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "");
    } catch {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    await markProSuccess(pro);
    return {
      configured: true,
      summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, high ? MAX_SUPER_DRAFT_LENGTH : MAX_DRAFT_LENGTH) : "",
      advice: cleanList(parsed.advice, high ? 5 : 3, high ? 400 : 300),
    };
  },
);

/* ================= AIによるレポート文の下書き（試作） ================= */

/** 下書き文の最大文字数（応答が長くなりすぎた場合の切り捨て）。 */
const MAX_DRAFT_LENGTH = 1200;
/** 高精度（くわしい指示）の下書きの最大文字数。 */
const MAX_SUPER_DRAFT_LENGTH = 2000;
/** パターンの説明文1項目あたりの最大文字数（入力検証用）。 */
const MAX_PATTERN_TEXT_LENGTH = 500;
/** 短いラベル類（指・印象・フラグ名）の最大文字数（入力検証用）。 */
const MAX_LABEL_LENGTH = 50;

interface DraftReportPatternInput {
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

interface DraftReportRequest {
  /** 観察した指の表示名（例：「左手・薬指」）。 */
  fingerLabel?: string;
  /** 密度（本/mm）。測っていない場合は null。 */
  densityPerMm?: number | null;
  /** 流れの印象の表示名。未選択は null。 */
  flowLabel?: string | null;
  /** 色の印象の表示名。未選択は null。 */
  colorLabel?: string | null;
  /** 選択されたパターン（コード＋名前＋4部構成の説明）。 */
  patterns?: DraftReportPatternInput[];
  /** 臨床フラグの表示名の一覧。 */
  clinicalFlags?: string[];
  /** 前回との変化の表示名。初回などは null。 */
  changeVsPrevLabel?: string | null;
  /** この検査の引換券（標準／高精度）。高精度なら上位のAIとくわしい指示で書く。 */
  proExamId?: string;
}

interface DraftReportResult {
  /** APIキーが設定済みかどうか。false のとき summary / advice は空。 */
  configured: boolean;
  /** 所見のまとめの下書き。 */
  summary: string;
  /** アドバイスの下書き。 */
  advice: string;
}

/** 文字列入力を検証して切り詰める。文字列でなければ空文字。 */
function shortText(raw: unknown, max: number): string {
  return typeof raw === "string" ? raw.slice(0, max) : "";
}

/** null 許容のラベル入力。空文字は null にそろえる。 */
function labelOrNull(raw: unknown): string | null {
  const t = shortText(raw, MAX_LABEL_LENGTH).trim();
  return t ? t : null;
}

function buildDraftPrompt(input: {
  fingerLabel: string;
  densityPerMm: number | null;
  flowLabel: string | null;
  colorLabel: string | null;
  patterns: DraftReportPatternInput[];
  clinicalFlags: string[];
  changeVsPrevLabel: string | null;
}): string {
  const lines: string[] = [];
  lines.push("次は、爪郭毛細血管の観察で記録された所見です。");
  lines.push(`観察した指：${input.fingerLabel || "記録なし"}`);
  lines.push(
    input.densityPerMm != null
      ? `密度：1mmあたり${input.densityPerMm}本`
      : "密度：記録なし",
  );
  lines.push(`流れの印象：${input.flowLabel ?? "記録なし"}`);
  lines.push(`色の印象：${input.colorLabel ?? "記録なし"}`);
  if (input.patterns.length > 0) {
    lines.push("選択された形（パターン）とその説明：");
    for (const p of input.patterns) {
      lines.push(`- ${p.name}`);
      lines.push(`  特徴：${p.feature}`);
      lines.push(`  原因：${p.why}`);
      lines.push(`  重なりやすい症状：${p.symptoms}`);
      lines.push(`  未病の見方：${p.mibyo}`);
    }
  } else {
    lines.push("選択された形（パターン）：なし");
  }
  lines.push(
    input.clinicalFlags.length > 0
      ? `臨床フラグ：${input.clinicalFlags.join("、")}`
      : "臨床フラグ：なし",
  );
  lines.push(`前回との変化：${input.changeVsPrevLabel ?? "記録なし"}`);
  lines.push("");
  lines.push(
    "この所見をもとに、レポートに載せる「所見のまとめ」と「アドバイス」の下書きを作ってください。",
  );
  lines.push(
    "summary には、今回の観察で確認した内容（指、密度、流れと色の印象、見られた形とその読み方、前回との変化）を書いてください。",
  );
  lines.push(
    "advice には、この所見をふまえて日常生活で取り組める具体的な内容（食事、運動、睡眠、冷えへの備えなど、所見と結びつくもの）を書いてください。",
  );
  if (input.clinicalFlags.length > 0) {
    lines.push(
      "臨床フラグがあるため、summary か advice の中に、医療機関への受診を促す一文を必ず入れてください。",
    );
  }
  lines.push(
    '出力は次の形式の JSON のみとしてください: {"summary": "所見のまとめ", "advice": "アドバイス"}',
  );
  return lines.join("\n");
}

/**
 * AIによるレポート文の下書き（試作）。
 * - スタッフ認証が必須（requireActiveStaff）。
 * - 入力は所見の内容だけ。氏名・ID 等の情報は含めない。
 * - AI は下書きを作るだけ。スタッフが画面で確認・手直しして保存する
 *   前提で、ここでは何も保存しない。
 * - APIキー未設定のときはエラーを投げず { configured: false } を返す。
 */
export const draftReportText = onCall<
  DraftReportRequest,
  Promise<DraftReportResult>
>(
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey], timeoutSeconds: 120 },
  async (request) => {
    await requireActiveStaff(request.auth?.uid);

    const data = request.data ?? {};
    const fingerLabel = shortText(data.fingerLabel, MAX_LABEL_LENGTH);
    const densityPerMm =
      typeof data.densityPerMm === "number" &&
      Number.isFinite(data.densityPerMm) &&
      data.densityPerMm >= 0 &&
      data.densityPerMm <= 100
        ? data.densityPerMm
        : null;
    const flowLabel = labelOrNull(data.flowLabel);
    const colorLabel = labelOrNull(data.colorLabel);
    const changeVsPrevLabel = labelOrNull(data.changeVsPrevLabel);

    // パターンは28種の正規コードと照合し、不正なものは捨てる。
    const patterns: DraftReportPatternInput[] = [];
    if (Array.isArray(data.patterns)) {
      for (const raw of data.patterns) {
        if (patterns.length >= PATTERN_SUMMARIES.length) break;
        if (typeof raw !== "object" || raw === null) continue;
        const p = raw as unknown as Record<string, unknown>;
        if (typeof p.code !== "string" || !PATTERN_CODE_SET.has(p.code)) {
          continue;
        }
        if (patterns.some((x) => x.code === p.code)) continue;
        patterns.push({
          code: p.code,
          name: shortText(p.name, MAX_LABEL_LENGTH),
          feature: shortText(p.feature, MAX_PATTERN_TEXT_LENGTH),
          why: shortText(p.why, MAX_PATTERN_TEXT_LENGTH),
          symptoms: shortText(p.symptoms, MAX_PATTERN_TEXT_LENGTH),
          mibyo: shortText(p.mibyo, MAX_PATTERN_TEXT_LENGTH),
          level: shortText(p.level, MAX_LABEL_LENGTH),
          seen: shortText(p.seen, MAX_PATTERN_TEXT_LENGTH),
          view: shortText(p.view, MAX_PATTERN_TEXT_LENGTH),
          known: shortText(p.known, MAX_PATTERN_TEXT_LENGTH),
          tip: shortText(p.tip, MAX_PATTERN_TEXT_LENGTH),
        });
      }
    }
    const clinicalFlags: string[] = [];
    if (Array.isArray(data.clinicalFlags)) {
      for (const raw of data.clinicalFlags) {
        if (clinicalFlags.length >= 8) break;
        const t = labelOrNull(raw);
        if (t) clinicalFlags.push(t);
      }
    }

    const pro = await takeProCall(request.auth?.uid, data.proExamId, "capillary", "report");
    const high = pro?.tier === "pro";

    let apiKey = "";
    try {
      apiKey = openAiApiKey.value();
    } catch {
      apiKey = "";
    }
    if (!apiKey) {
      return { configured: false, summary: "", advice: "" };
    }

    const model = high ? proModel().model : process.env.OPENAI_TEXT_MODEL || "gpt-6-luna";
    // 推論系モデルは temperature を受け付けないため reasoning_effort に置き換える。
    const sampling: Record<string, unknown> = high
      ? { reasoning_effort: proModel().textEffort }
      : /^gpt-[56]/.test(model) || /^o[0-9]/.test(model)
        ? { reasoning_effort: "low" }
        : { temperature: 0.4 };
    const draftInput = {
      fingerLabel,
      densityPerMm,
      flowLabel,
      colorLabel,
      patterns,
      clinicalFlags,
      changeVsPrevLabel,
    };

    let response: Response;
    try {
      response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          ...sampling,
          response_format: { type: "json_object" },
          messages: high
            ? [
                { role: "system", content: SUPER_CAPILLARY_SYSTEM },
                { role: "user", content: buildSuperCapillaryPrompt(draftInput) },
              ]
            : [
            {
              role: "system",
              content: [
                "あなたは自由診療クリニックの毛細血管観察レポートの下書きを作るアシスタントです。",
                "文体は、一般の人に向けた平易な日本語で、クリニックの案内のような信頼感のある落ち着いた言い回しにしてください。",
                "summary も advice も、箇条書きではなく、流れる文章で書いてください。見出しや記号での区切りは入れないでください。",
                "独自の比喩や凝った言い回しは使わないでください。",
                "否定的な言い方や、注意書き・免責のような注記は書かないでください。",
                "これは観察の記録と生活アドバイスです。診断や病名の断定、治療や製品の効能の断定はしないでください。入力にない数値や事実を作らないでください。",
              ].join("\n"),
            },
            {
              role: "user",
              content: buildDraftPrompt(draftInput),
            },
          ],
        }),
      });
    } catch {
      throw new HttpsError(
        "internal",
        "下書きの作成に失敗しました。時間をおいてもう一度お試しください。",
      );
    }
    if (!response.ok) {
      throw new HttpsError(
        "internal",
        "下書きの作成に失敗しました。時間をおいてもう一度お試しください。",
      );
    }

    const resData = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = resData.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    const obj = parsed as { summary?: unknown; advice?: unknown };
    const max = high ? MAX_SUPER_DRAFT_LENGTH : MAX_DRAFT_LENGTH;
    const summary = shortText(obj.summary, max).trim();
    const advice = shortText(obj.advice, max).trim();
    if (!summary && !advice) {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }

    await markProSuccess(pro);
    return { configured: true, summary, advice };
  },
);


/* ---------- サロンごとの分け方（スタッフの登録・サロン間の共有・移行） ---------- */
//
// 役割: admin＝メディプロ（全サロン）、manager＝サロンの責任者、staff＝サロンのスタッフ。
// 記録（patients / observations / reports）は、見てよいサロンの一覧 salonIds を持つ。
// salonIds を書き換えるのは、ここ（Functions）と管理者だけ（ルールで止めてある）。

type StaffRole = "admin" | "manager" | "staff";

/**
 * 画像の判定で、AIにどれだけ考えさせるか（2026-11-30、ユーザーの指示で none → medium）。
 * 環境変数 OPENAI_VISION_EFFORT で変えられる（none / low / medium / high）。
 */
function visionSampling(model: string): Record<string, unknown> {
  if (!(/^gpt-[56]/.test(model) || /^o[0-9]/.test(model))) return { temperature: 0 };
  return { reasoning_effort: process.env.OPENAI_VISION_EFFORT || "medium" };
}

/**
 * 判定を送る。モデルがその深さを受け付けない（400）ときは、以前の設定（none）で1回だけ送り直す。
 */
async function postVision(
  sampling: Record<string, unknown>,
  send: (samplingNow: Record<string, unknown>) => Promise<Response>,
): Promise<Response> {
  const rejected = async (res: Response): Promise<boolean> =>
    res.status === 400 && /reasoning/i.test(await res.clone().text().catch(() => ""));
  const first = await send(sampling);
  if (!("reasoning_effort" in sampling) || !(await rejected(first))) return first;
  // その深さを受け付けないモデル：none で送り直す。none も受け付けない（sol・astra など）ときは、深さを指定せずに送る。
  if (sampling.reasoning_effort !== "none") {
    console.warn("reasoning_effort was rejected; retrying with none");
    const second = await send({ reasoning_effort: "none" });
    if (!(await rejected(second))) return second;
  }
  console.warn("reasoning_effort none was rejected; retrying without it");
  return send({});
}

interface StaffInfo {
  uid: string;
  role: StaffRole;
  salonId: string | null;
  name: string;
}

/**
 * 操作ログの共通の項目。salonIds は、このログを見られるサロン（責任者は自分のサロンのログだけ見る）。
 */
function auditBase(caller: StaffInfo, salonIds: (string | null | undefined)[]) {
  return {
    actorUid: caller.uid,
    actorName: caller.name,
    salonIds: [...new Set(salonIds.filter((x): x is string => typeof x === "string" && x !== ""))],
    at: FieldValue.serverTimestamp(),
  };
}

async function loadStaff(uid: string | undefined): Promise<StaffInfo> {
  if (!uid) throw new HttpsError("unauthenticated", "ログインが必要です。");
  const snap = await getFirestore().doc(`staff/${uid}`).get();
  const data = snap.data();
  if (!snap.exists || data?.active !== true) {
    throw new HttpsError("permission-denied", "スタッフ登録がありません。");
  }
  const role: StaffRole = data.role === "admin" || data.role === "manager" ? data.role : "staff";
  return {
    uid,
    role,
    salonId: typeof data.salonId === "string" && data.salonId ? data.salonId : null,
    name: typeof data.displayName === "string" ? data.displayName : typeof data.email === "string" ? data.email : "",
  };
}

function canSeeRecord(staff: StaffInfo, data: FirebaseFirestore.DocumentData | undefined): boolean {
  if (staff.role === "admin") return true;
  const salonIds: unknown = data?.salonIds;
  return Boolean(staff.salonId) && Array.isArray(salonIds) && salonIds.includes(staff.salonId);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SaveStaffRequest {
  /** 変更のときだけ。無ければ新しく登録する。 */
  uid?: string;
  email?: string;
  displayName?: string;
  role?: string;
  salonId?: string | null;
  active?: boolean;
}

/**
 * スタッフの登録・変更。
 * - 管理者: どのサロンのスタッフでも、どの役割でも登録・変更できる。
 * - 責任者: 自分のサロンの「スタッフ」だけ登録・変更できる（責任者・管理者は作れない）。
 * - 新しく登録するとき、ログイン用のアカウントが無ければ作る（パスワードは決めない。
 *   画面側で、本人あてに「パスワードを決めるメール」を送る）。
 * - 自分自身の役割・有効／無効は変えられない（自分を締め出さないため）。
 */
export const saveStaff = onCall<SaveStaffRequest, Promise<{ uid: string; created: boolean }>>(
  { region: REGION },
  async (request) => {
    const caller = await loadStaff(request.auth?.uid);
    if (caller.role !== "admin" && caller.role !== "manager") {
      throw new HttpsError("permission-denied", "スタッフを登録する権限がありません。");
    }
    if (caller.role === "manager" && !caller.salonId) {
      throw new HttpsError("failed-precondition", "サロンに入っていないため、スタッフを登録できません。");
    }
    const db = getFirestore();
    const data = request.data ?? {};
    const role: StaffRole = data.role === "admin" || data.role === "manager" ? data.role : "staff";
    const displayName = typeof data.displayName === "string" ? data.displayName.trim().slice(0, 60) : "";
    const active = data.active !== false;
    let salonId = typeof data.salonId === "string" && data.salonId ? data.salonId : null;

    if (caller.role === "manager") {
      if (role !== "staff") throw new HttpsError("permission-denied", "責任者が登録できるのは「スタッフ」だけです。");
      salonId = caller.salonId;
    }
    if (role !== "admin" && !salonId) {
      throw new HttpsError("invalid-argument", "サロンを選んでください。");
    }
    if (salonId) {
      const salon = await db.doc(`salons/${salonId}`).get();
      if (!salon.exists) throw new HttpsError("not-found", "サロンが見つかりません。");
    }
    if (!displayName) throw new HttpsError("invalid-argument", "お名前を入力してください。");

    // 変更
    if (typeof data.uid === "string" && data.uid) {
      const ref = db.doc(`staff/${data.uid}`);
      const snap = await ref.get();
      if (!snap.exists) throw new HttpsError("not-found", "スタッフが見つかりません。");
      const before = snap.data()!;
      if (caller.role === "manager" && (before.salonId !== caller.salonId || before.role !== "staff")) {
        throw new HttpsError("permission-denied", "このスタッフを変更する権限がありません。");
      }
      if (data.uid === caller.uid && (role !== caller.role || !active)) {
        throw new HttpsError("failed-precondition", "自分自身の役割と、有効・無効は変えられません。");
      }
      await ref.update({ displayName, role, salonId, active, updatedAt: FieldValue.serverTimestamp() });
      await db.collection("auditLogs").add({
        ...auditBase(caller, [salonId, before.salonId]),
        action: "staff.update",
        targetType: "staff",
        targetId: data.uid,
      });
      return { uid: data.uid, created: false };
    }

    // 新しい登録
    const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > 200) {
      throw new HttpsError("invalid-argument", "メールアドレスを確かめてください。");
    }
    let uid: string;
    try {
      uid = (await getAuth().getUserByEmail(email)).uid;
    } catch {
      uid = (await getAuth().createUser({ email, displayName })).uid;
    }
    const ref = db.doc(`staff/${uid}`);
    if ((await ref.get()).exists) {
      throw new HttpsError("already-exists", "このメールアドレスは、すでにスタッフとして登録されています。");
    }
    await ref.set({
      email,
      displayName,
      role,
      salonId,
      active,
      createdBy: caller.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await db.collection("auditLogs").add({
      ...auditBase(caller, [salonId]),
      action: "staff.create",
      targetType: "staff",
      targetId: uid,
    });
    return { uid, created: true };
  },
);

/** その顧客と、その顧客の観察・レポートすべてに、サロンを足す。 */
async function addSalonToCustomer(patientId: string, salonId: string): Promise<number> {
  const db = getFirestore();
  const refs: FirebaseFirestore.DocumentReference[] = [db.doc(`patients/${patientId}`)];
  for (const name of ["observations", "reports"]) {
    const snap = await db.collection(name).where("patientId", "==", patientId).get();
    for (const d of snap.docs) refs.push(d.ref);
  }
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 400)) {
      batch.update(ref, { salonIds: FieldValue.arrayUnion(salonId), updatedAt: FieldValue.serverTimestamp() });
    }
    await batch.commit();
  }
  return refs.length - 1;
}

interface ShareCustomerRequest {
  memberNumber?: string;
  /** YYYY-MM-DD。共有するときは、登録してある生年月日と合うことを確かめる。 */
  birthDate?: string;
  /** true のとき、お客様の同意を得たものとして共有する。false のときは、有無を確かめるだけ。 */
  consent?: boolean;
}

type ShareCustomerResult =
  /** その会員番号の顧客は、どこにも登録されていない。 */
  | { status: "none" }
  /** すでに自分のサロンで見られる。 */
  | { status: "mine"; customerId: string }
  /** ほかのサロンに登録がある（中身は返さない）。 */
  | { status: "elsewhere" }
  /** 生年月日が合わない・登録されていないので、共有できない。 */
  | { status: "mismatch" }
  /** 共有した。 */
  | { status: "shared"; customerId: string; records: number };

/**
 * 同じお客様が、ほかのサロンにも登録されているときの共有（2026-11-29、ユーザー決定「サロン間で共有する」）。
 * - 会員番号だけでは共有しない。会員番号と生年月日の両方が合い、スタッフが「お客様の同意を得た」と
 *   答えたときだけ、自分のサロンを salonIds に足す（会員番号は人に伝える番号なので、それだけを鍵にしない）。
 * - 誰が・いつ・どのサロンに共有したかを、顧客の記録と監査ログに残す。
 * - 確かめるだけのとき（consent が false）は、有る・無いだけを返し、名前も記録も返さない。
 */
export const shareCustomer = onCall<ShareCustomerRequest, Promise<ShareCustomerResult>>(
  { region: REGION },
  async (request) => {
    const caller = await loadStaff(request.auth?.uid);
    const memberNumber = typeof request.data?.memberNumber === "string" ? request.data.memberNumber.trim() : "";
    if (!/^[A-Z0-9-]{3,32}$/.test(memberNumber)) {
      throw new HttpsError("invalid-argument", "会員番号を確かめてください。");
    }
    const db = getFirestore();
    const snap = await db.collection("patients").where("memberNumber", "==", memberNumber).limit(5).get();
    if (snap.empty) return { status: "none" };
    const mine = snap.docs.find((d) => canSeeRecord(caller, d.data()));
    if (mine) return { status: "mine", customerId: mine.id };
    if (!caller.salonId) return { status: "elsewhere" };
    if (request.data?.consent !== true) return { status: "elsewhere" };

    const birthDate = typeof request.data?.birthDate === "string" ? request.data.birthDate : "";
    const target = snap.docs.find((d) => {
      const stored = d.data().birthDate;
      return typeof stored === "string" && stored !== "" && stored === birthDate;
    });
    if (!target) return { status: "mismatch" };

    const records = await addSalonToCustomer(target.id, caller.salonId);
    await target.ref.update({
      shares: FieldValue.arrayUnion({
        salonId: caller.salonId,
        sharedBy: caller.uid,
        sharedAt: Timestamp.now(),
        basis: "customer_consent",
      }),
    });
    await db.collection("auditLogs").add({
      ...auditBase(caller, [caller.salonId]),
      action: "customer.share",
      targetType: "patient",
      targetId: target.id,
      patientId: target.id,
      detail: { salonId: caller.salonId, records },
    });
    return { status: "shared", customerId: target.id, records };
  },
);

interface AssignUnassignedRequest {
  salonId?: string;
  /** true のときは数えるだけ（書き込まない）。 */
  dryRun?: boolean;
}

/**
 * サロンに入っていない記録（サロン分けの前に作った記録）を、1つのサロンに入れる。管理者だけ。
 * salonIds が無い・空の顧客と、その観察・レポートが対象。すでにサロンに入っている記録は変えない。
 */
export const assignUnassignedToSalon = onCall<
  AssignUnassignedRequest,
  Promise<{ customers: number; records: number }>
>({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  const caller = await loadStaff(request.auth?.uid);
  if (caller.role !== "admin") throw new HttpsError("permission-denied", "管理者だけが行えます。");
  const db = getFirestore();
  const dryRun = request.data?.dryRun === true;
  const salonId = typeof request.data?.salonId === "string" ? request.data.salonId : "";
  if (!dryRun) {
    if (!salonId) throw new HttpsError("invalid-argument", "サロンを選んでください。");
    if (!(await db.doc(`salons/${salonId}`).get()).exists) {
      throw new HttpsError("not-found", "サロンが見つかりません。");
    }
  }
  const empty = (data: FirebaseFirestore.DocumentData) => !Array.isArray(data.salonIds) || data.salonIds.length === 0;
  let customers = 0;
  const refs: FirebaseFirestore.DocumentReference[] = [];
  for (const name of ["patients", "observations", "reports"]) {
    const snap = await db.collection(name).get();
    for (const d of snap.docs) {
      if (!empty(d.data())) continue;
      refs.push(d.ref);
      if (name === "patients") customers++;
    }
  }
  if (!dryRun) {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = db.batch();
      for (const ref of refs.slice(i, i + 400)) batch.update(ref, { salonIds: [salonId] });
      await batch.commit();
    }
    await db.collection("auditLogs").add({
      ...auditBase(caller, [salonId]),
      action: "salon.assignUnassigned",
      targetType: "salon",
      targetId: salonId,
      detail: { customers, records: refs.length - customers },
    });
  }
  return { customers, records: refs.length - customers };
});
