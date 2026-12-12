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
import { markProSuccess, stripeSecretKey } from "./credits";
import { aiFailure, aiKeyEncryptionKey, callAi } from "./aiProviders";
import { resolveAiRoute } from "./salonAi";
import { DRAFT_RULES_VERSION, findBannedPhrases, rewriteInstruction } from "./draftRules";
import { SITE_DRAFT_PROMPT_VERSION, siteCareRules } from "./siteCare";
import { buildSuperCapillaryPrompt, buildSuperSitePrompt, SUPER_CAPILLARY_SYSTEM, SUPER_SITE_SYSTEM } from "./superPrompts";
export { createCreditCheckout, getCreditConfig, refundProExam, setSalonCreditTrial, startProExam, stripeWebhook } from "./credits";
export { getSalonAi, listSalonAiModels, removeSalonAiKey, saveSalonAi } from "./salonAi";
export { consumeClaimForRoots, openSharedReport } from "./sharedReport";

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
async () => {
// 2026-12-12: この口は誰でも呼べる形だったため止めた。ルーツマイルからの取り込みは
// consumeClaimForRoots（Google の ID トークンでルーツマイルの実行アカウントを確かめる）を使う。
throw new HttpsError("permission-denied", "この呼び出し口は使われていません。");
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
  /** サロンのキーで使うときの段（standard＝推奨、pro＝高機能）。 */
  aiTier?: "standard" | "pro";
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

type ImageQuality = "good" | "partial" | "poor";

interface AnalyzeImageResult {
  /** APIキーが設定済みかどうか。false のとき candidates は空。 */
  configured: boolean;
  candidates: AiPatternCandidate[];
  /** 画像の写り。poor のときは形を選ばない（candidates は空）。 */
  quality?: ImageQuality;
  /** 写りが good でないときの、短い理由。 */
  qualityNote?: string;
  /** 形を選ぶ前に、画像で具体的に見えたこと（最大5件）。 */
  observations?: string[];
  /** 解析に使ったモデル（研究用の表示・記録用）。 */
  model?: string;
  /** 解析の指示の版（CAPILLARY_PROMPT_VERSION）。 */
  promptVersion?: string;
}

/**
 * 血管の28種の解析の指示（2026-12-12、ユーザーの指示「プロンプトの見直しと解析精度を改善」）。
 * 版を変えたら CAPILLARY_PROMPT_VERSION を上げる（AIの結果と一緒に patternReview に残り、
 * スタッフがどれだけ直したかを版ごとに比べられる。管理の画面の「AIの当たり具合」）。
 *
 * 前の版（版の記録なし、〜2026-12-12）からの変更と、その理由：
 * 1. 写りの確認を先にする。ぼけ・反射・ループが写っていない画像では形を選ばない。
 *    文献でも「評価できるか」の判断がいちばん割れる（CLAUDE.md「論文にもとづく開発方針」）。
 * 2. 形を選ぶ前に、見えたことを書かせる（並び・形・太さ・出血・空白・色）。
 *    見る順は EULAR の微小循環研究グループの標準（本数・太さ・形・出血）にそろえた。
 *    形の3分類だけでも専門家どうしの一致は κ＝0.47 だが、
 *    「巨大があるか・本数が極端に少ないか」の2つの手順だけで分ける Fast Track では κ＝0.94〜0.96
 *    （Smith ほか 2020、Autoimmun Rev。本文で確かめた）。見る手順を決めると一致が上がる。
 * 3. ヘアピン・蛇行・1〜2回の交差は「通常の形」（EULAR の合意）。数本に出るだけで病名つきの形を選ばない。
 * 4. 太さの数値（20µm・50µm）は使わせない。このスコープでは2本の脚が重なって写り、
 *    外側の幅しか見えないため（CLAUDE.md）。巨大は同じ画像の他のループとの比べで見る。
 * 5. 似た形の見分け方を書いた（同じ「太い」「枝分かれ」「にじみ」の形が複数あるため）。
 * 6. 確からしさの決め方を決めた（何本のループで見えたか）。
 */
const CAPILLARY_PROMPT_VERSION = "capillary-2026-12-12a";

const CAPILLARY_ANALYSIS_SYSTEM = [
  "あなたは爪郭毛細血管（爪の生え際の毛細血管）の拡大画像の観察を補助するアシスタントです。",
  "国際的な観察の標準（EULAR の微小循環研究グループの合意）の見方で、画像に写っている事実を先に確かめ、それから決められたパターン一覧の中で最も近い形を選びます。",
  "診断や病名の断定は行いません。見えないものを推測で補わず、迷うときは選ばないほうを取ります。",
].join("\n");

/** 似た形どうしの見分け方（プロンプト用）。28種の形の特徴（patterns.ts）から書いた。 */
const PATTERN_DISTINCTIONS = [
  "- 太い形：giant（1〜数本だけが、同じ画像のほかのループの数倍に、形を保ったまま均一に太い）／dilated_loop（ループ全体が均一にやや太く、幅がそろっている）／vessel_hardening（太くなり、くねりも出ている）／congestion（太く暗い色で、密集している）／sugar_excess（広がった血管が視野のあちこちに多い）／lipid_excess（横に広がって開いた形）。太さはこの画像のほかのループと比べて判断し、µm の数値は使わない。",
  "- うねる形：tortuous（大きくうねるが、1本のループの形は保っている。健康な人にも出る）／corkscrew（短い間隔で細かくらせん状に巻く）／autoimmune_lupus（縦に長く伸びたうえで強く蛇行）／deformity（ねじれて、ループの形そのものが崩れている）。",
  "- 枝分かれ：branching_neo（1本のループの途中から枝が出る）／tissue_proliferation（枝分かれが重なって木の枝の茂みのようになる）／glomerular（短い茎の先に糸玉のような塊）。",
  "- にじみ・点：hemorrhage（ループの先端付近に、茶色〜黒っぽい点や帽子のような塊）／hormone_imbalance（血管の輪郭から赤い色がにじみ出て見える）／inflammation（ループが広がり、周囲全体がぼんやりにじむ）。",
  "- 少ない・薄い：capillary_loss（並びの途中でループが抜けて空白がある）／renal_decline（細くまばらで色も薄い）／anemia（本数は保たれ、ループが淡く細い）／allergy_prone（先端だけが点のように見え、脚がほとんど見えない）。",
  "- 低い・短い：liver_decline（短く低い弧）／comma（短く「、」のように曲がったフック状が並ぶ）／microcirculation_onset（先端に近い上部だけが細くなる）。",
  "- 並び：disarray（高さ・向き・間隔がばらばら）／cardiac_decline（横向きに走る血管がある）／crossing（隣のループと X 字に交わる。1〜2回の交差は通常の範囲）／elongated（太さは普通で縦に長い）。",
].join("\n");

function buildAnalysisPrompt(): string {
  const list = PATTERN_SUMMARIES.map(
    (p) => `- ${p.code}（${p.name}）: ${p.feature}`,
  ).join("\n");
  return [
    "【パターン一覧】（コード（名前）: 形の特徴）",
    list,
    "",
    "【似た形の見分け方】",
    PATTERN_DISTINCTIONS,
    "",
    "【手順】次の順に、1つずつ確かめてください。",
    "1. 写りを確かめる。quality を次から1つ選びます。",
    "   - good：ピントが合い、爪のきわに並ぶループの先端が3本以上、形が分かるほどはっきり写っている。",
    "   - partial：一部がぼけている・反射や気泡がかかっている・写っているループが少ないが、形が分かるループがある。",
    "   - poor：全体がぼけている、反射で見えない、ループが写っていない、爪郭の画像ではない。poor のときは候補を選ばず candidates を空にします。",
    "   good 以外のときは、qualityNote に理由を短く書きます。",
    "2. 見えたことを書く（observations、最大5件、各1文）。次の順に、画像で実際に見えたことだけを書きます。",
    "   ① 爪のきわの一列目に、形が分かるループがおよそ何本見えるか。並びは整っているか。",
    "   ② ループの形：ヘアピン（逆U字）・蛇行・1〜2回の交差は通常の形です。それ以外の形（枝分かれ、らせん、糸玉、崩れた形）が何本くらいあるか。",
    "   ③ 太さ：ほかのループと比べて目立って太いループがあるか、何本か。",
    "   ④ 出血（先端付近の茶色〜黒っぽい点や塊）、ループが抜けた空白があるか。",
    "   ⑤ 色の濃さ・薄さ、周りのにじみ。",
    "3. 候補を選ぶ（最大4件）。",
    "   - 手順2で書いた見え方に、パターンの特徴がはっきり当てはまるものだけを選びます。似た形が複数あるときは、見分け方に沿って最も当てはまる1つにします。",
    "   - ループの大半がヘアピン・蛇行・1〜2回の交差で、太さ・並びがそろい、出血・空白が無いときは normal を選びます。このとき、数本に出る蛇行や交差だけを理由に、ほかの形を足さないでください。",
    "   - 確からしさ：high＝3本以上のループ、または視野全体ではっきり見える。medium＝1〜2本のループではっきり見える。low＝見えるが、写りや大きさのため確かではない。",
    "   - 当てはまるものが無いときは、無理に選ばず空にしてください。",
    "   - 各候補には、そう見える理由（画像のどこがどう見えるか）と、その特徴が最もよく見える代表点 location を付けます。location は {\"x\": 数値, \"y\": 数値} で、x は画像の左端を0・右端を100、y は上端を0・下端を100とするパーセントです。位置を特定できないときは null にします。",
    "   - 並びは確からしさの高い順にします。",
    "",
    "これは診断ではありません。病名の断定や、疾患がある・ないの判断はしないでください。",
    '出力は次の形式の JSON のみとしてください: {"quality": "good", "qualityNote": "", "observations": ["見えたこと"], "candidates": [{"code": "コード", "confidence": "high", "reason": "理由", "location": {"x": 50, "y": 30}}]}',
  ].join("\n");
}

/** AI応答の quality を読む。読めないときは good として扱う（前の版の応答と同じ扱い）。 */
function parseQuality(raw: unknown): ImageQuality {
  return raw === "partial" || raw === "poor" ? raw : "good";
}

const MAX_OBSERVATIONS = 5;
const MAX_OBSERVATION_LENGTH = 200;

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
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey, aiKeyEncryptionKey], timeoutSeconds: 120 },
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

    // 行き先：サロンのキー（推奨／高機能）か、メディプロのキー＋クレジット（salonAi.ts）。
    const resolved = await resolveAiRoute({
      uid: request.auth?.uid,
      kind: "capillary",
      step: "analysis",
      tier: request.data?.aiTier,
      proExamId: request.data?.proExamId,
    });
    if (!resolved) return { configured: false, candidates: [] };
    const { route, own, pro } = resolved;
    const model = route.model;
    const ai = await callAi(route, {
      system: CAPILLARY_ANALYSIS_SYSTEM,
      text: buildAnalysisPrompt(),
      images: [{ mimeType, base64: imageBase64 }],
    });
    if (!ai.ok) {
      console.warn("analyzeImagePatterns failed", route.provider, route.model, ai.status, ai.detail);
      throw aiFailure(route, ai, own);
    }
    const content = ai.content;
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    const body = parsed as { candidates?: unknown; quality?: unknown; qualityNote?: unknown; observations?: unknown };
    const rawCandidates = body.candidates;
    if (!Array.isArray(rawCandidates)) {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    const quality = parseQuality(body.quality);
    const qualityNote =
      quality !== "good" && typeof body.qualityNote === "string" ? body.qualityNote.slice(0, MAX_REASON_LENGTH) : "";
    const observations = Array.isArray(body.observations)
      ? body.observations
          .filter((o): o is string => typeof o === "string" && o.trim().length > 0)
          .slice(0, MAX_OBSERVATIONS)
          .map((o) => o.slice(0, MAX_OBSERVATION_LENGTH))
      : [];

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
    return {
      configured: true,
      // 写りが悪い画像では、AIが候補を返しても使わない（指示では空にさせている）。
      candidates: quality === "poor" ? [] : candidates,
      quality,
      ...(qualityNote ? { qualityNote } : {}),
      observations,
      model,
      promptVersion: CAPILLARY_PROMPT_VERSION,
    };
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
  /** サロンのキーで使うときの段（standard＝推奨、pro＝高機能）。 */
  aiTier?: "standard" | "pro";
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
  /** 解析の指示の版（SITE_PROMPT_VERSION）。 */
  promptVersion?: string;
}

/**
 * 肌・頭皮の画像の解析の指示（2026-12-01、ユーザーの指示「画像をもとに、もっとプロフェッショナルで、エビデンスも参考に」）。
 * 版を変えたら SITE_PROMPT_VERSION を上げる（AIの結果と一緒に記録に残り、当たり具合を版ごとに比べられる）。
 *
 * 見るところは、研究で使われている観察の基準にそろえた（2026-12-01 に出典を確かめた）。
 * - キメ：拡大すると、皮溝（細い溝）に区切られた三角〜四角の皮丘（小さな台地）が見える（5〜10倍で見える）。
 *   年齢とともに皮溝の密度が下がり、皮丘が大きく一方向に流れる（Corcuff 1983・1987、本間 1994、Skin Res Technol 2023 PMC9838641）。
 * - 毛穴：大きさ・数・形（丸い／縦長・しずく形／となりとつながる）・色（黒っぽい点・つまり）で見る（Chye ほか 2019、
 *   Flament ほか 2015、3D の分類 2021）。鼻と額は、ほおより毛穴が目立ちやすい（434枚の画像の分析、2018）。
 * - 乾燥：EEMCO のガイドライン（Serup 1995）の Overall Dry Skin score（0〜4）と、皮むけ・粗さ・赤み・ひび割れの4つの見方。
 * - 赤み：目で見る赤みの段階（0／わずかでまだら／薄く一様／中くらいで一様／強い）。
 * - 頭皮：トリコスコピー（毛髪の拡大観察）の基準。健康な方は1つの毛穴から2〜3本（Rudnicka ほか 2011）、
 *   細い毛＝0.03mm未満・太い毛＝0.05mm超、細い毛は健康な方でも2割ほどまで（Rakowska ほか 2009、Issa・Tosti 2021）。
 *   黄色い点（毛穴のつまり）・毛穴のまわりの茶色い輪・毛の無い毛穴も見る。研究では前頭部を後頭部と比べる。
 * 6段階の区切り（どこまでを B、どこからを C とするか）は、研究の段階をこのアプリの6段階に割り当てたもので、
 * 区切りそのものを確かめた研究は無い。
 */
const SITE_PROMPT_VERSION = "site-2026-12-01b";

const SITE_GUIDE: Record<"skin" | "scalp", Record<string, { look: string; anchors: string[] }>> = {
  skin: {
    texture: {
      look: "皮溝（細い溝）と皮丘（溝に区切られた小さな台地）。皮溝の細さ・深さ・交わる向きの数、皮丘の形と大きさのそろい方、一方向に流れているか。",
      anchors: [
        "皮溝が細くくっきりし、いくつもの向きに交わる。小さくそろった三角〜四角の皮丘がすき間なく並ぶ",
        "皮溝はくっきりして多方向に交わる。皮丘の大きさに少しばらつきがある",
        "皮溝は見えるが、浅いところがある。皮丘の形・大きさにばらつきがある",
        "皮溝が浅く途切れがち、または一方向にそろい始め、皮丘が大きく横長になっている",
        "皮溝がまばらで、皮丘の区切りがはっきりしない部分が広い",
        "皮溝がほとんど見えず平らに見える、または一方向の溝だけが並ぶ",
      ],
    },
    pores: {
      look: "毛穴の開口の大きさ・数（視野の中で）・形（丸い／縦長・しずく形／となりとつながる）・色（黒っぽい点、白っぽいつまり）、まわりの皮膚との差。",
      anchors: [
        "毛穴の開口がほとんど見えない",
        "小さな点のような開口が少しあり、まわりとの差が小さい",
        "丸い開口がはっきり見えるが、まばら",
        "大きめの開口が多い、または黒っぽい点・つまりが目立つ",
        "大きな開口が視野の多くにあり、縦長・しずく形の毛穴や、となりとつながった毛穴がある",
        "視野全体に大きな開口が密に並ぶ",
      ],
    },
    redness: {
      look: "まわりの皮膚と比べた赤みの濃さと広がり（まだらか、一様か）、細い血管が透けて見えるか、毛穴のまわりだけか。",
      anchors: [
        "まわりと比べた赤みがない",
        "ほとんど分からない程度の、まだらな赤みが一部にある",
        "薄い赤みが、まだらにはっきり見える",
        "薄い赤みが一様に広がっている",
        "中くらいの赤みが一様に広がっている",
        "強い赤みが視野の広い範囲にある",
      ],
    },
    dryness: {
      look: "皮むけ（白い粉のような浮き・薄い膜のような浮き）の大きさと量、ざらつき、つやの鈍さ、浅いひび割れ。",
      anchors: [
        "皮むけ・ざらつきが見えない（ガイドラインの 0）",
        "ごくかすかな白い浮きが一部にあるだけ",
        "かすかな皮むけ・ざらつきがあり、つやが鈍い（ガイドラインの 1）",
        "小さな皮むけに大きめの皮むけが少し混ざり、白っぽく見える（ガイドラインの 2）",
        "小さい皮むけと大きい皮むけが全体にあり、はっきりざらつく。浅いひび割れがあることも（ガイドラインの 3）",
        "大きな皮むけが目立ち、強いざらつきやひび割れがある（ガイドラインの 4）",
      ],
    },
  },
  scalp: {
    hair_count: {
      look: "1つの毛穴から出ている毛の本数（1本・2本・3本以上の毛穴の割合）、毛の無い毛穴、毛穴と毛穴のあいだのすき間、地肌の見え方。健康な方では、多くの毛穴から2〜3本が出ているとされる。",
      anchors: [
        "ほとんどの毛穴から3本以上が出ていて、すき間が狭い",
        "2〜3本の毛穴が中心で、すき間は狭い",
        "2本の毛穴が中心で、1本の毛穴が少し混ざる",
        "1本の毛穴が目立ち始め、すき間がやや広い",
        "1本の毛穴が多く、毛の無い毛穴もある",
        "1本の毛穴と毛の無い毛穴がほとんどで、地肌が広く見える",
      ],
    },
    hair_width: {
      look: "毛の太さ。目盛りがあれば、細い毛＝0.03mm未満、中くらい＝0.03〜0.05mm、太い毛＝0.05mm超（研究で使われる区切り）。目盛りが無ければ、同じ画像の中の毛どうしと、毛穴の大きさと比べる。",
      anchors: [
        "太い毛がほとんど",
        "太い毛が多く、中くらいの毛が少し混ざる",
        "中くらいの毛が中心",
        "中くらいの毛と細い毛が同じくらい",
        "細い毛が多い",
        "細い毛・うぶ毛のような毛がほとんど",
      ],
    },
    hair_variation: {
      look: "太い毛と細い毛の混ざり方（細い毛が全体のどのくらいか）。研究では、健康な方でも細い毛は2割ほどまで見られ、2割を超えると「ばらつきがある」と見る。",
      anchors: [
        "太さがそろっていて、細い毛がほぼ無い",
        "ほぼそろっていて、細い毛は1割に満たない",
        "細い毛が1〜2割ほど混ざる",
        "細い毛が2〜3割ほど混ざる",
        "細い毛が3〜5割ほど混ざる",
        "細い毛が半分以上で、太さの差が大きい",
      ],
    },
    scalp_color: {
      look: "毛穴と毛穴のあいだの地肌の色（照明の色みではなく、まわりとの差で）。あわせて、毛穴の黄色い点（つまり）、毛穴のまわりの茶色い輪、皮むけ（フケのようなもの）、てかりも見る（これらは findings に書く）。",
      anchors: [],
    },
  },
};

function buildSitePrompt(target: "skin" | "scalp", siteName: string): string {
  const what = target === "skin" ? "顔の肌" : "頭皮";
  const guide = SITE_GUIDE[target];
  const items = SITE_ITEMS[target]
    .map((i) => {
      const g = guide[i.id];
      const grades =
        g && g.anchors.length === i.grades.length
          ? i.grades.map((gr, n) => `    ${gr.id}（${gr.label.replace(/^[A-F]:/, "")}）＝${g.anchors[n]}`).join("\n")
          : i.grades.map((gr) => `    ${gr.id}＝${gr.label}`).join("\n");
      return `■ ${i.id}（${i.label}）\n  見るところ：${g?.look ?? ""}\n  段階の目安：\n${grades}`;
    })
    .join("\n\n");
  const siteNote =
    target === "skin"
      ? "場所によって見え方が違います（鼻と額は、ほおより毛穴が目立ちやすいことが分かっています）。段階は場所で手加減せず、見えたまま選んでください。場所の特徴にふれるのは tendency の中だけにしてください。"
      : "研究では、生えぎわ・頭頂部を後頭部と比べて見ます。この画像だけで判断し、ほかの場所との比べは書かないでください。";
  return [
    `添付の画像は、マイクロスコープで${what}（${siteName || "場所は不明"}）を拡大して撮ったものです。皮膚の拡大観察（${target === "skin" ? "ダーモスコピー" : "トリコスコピー"}）で使われている評価の基準に沿って、この画像を読み取ってください。`,
    "",
    "手順：",
    "① まず画像の質を確かめる：ピントが合っているか、白く光る反射がどのくらいあるか、見る対象が写っているか、目盛りがあるか。",
    "② 項目ごとに「見るところ」を観察し、見えたことを具体的に言葉にする。",
    "③ その観察が、どの段階の目安にいちばん近いかを選ぶ。となりの段階と迷うときは、見えている量・広さで決める。同じ画像なら、いつも同じ段階を選ぶ。",
    "",
    "1) items：項目ごとに、段階のID（a〜f。a がいちばん上）を1つと、理由を書いてください。",
    "",
    items,
    "",
    "理由は「何が・どこに・どのくらい見えるか」と「どの目安に当たるか」を書いてください（例：「皮溝が横方向にそろって浅く、皮丘が横長に流れています。d の目安（一方向にそろい始める）に当たります」）。どの画像にも当てはまる文（「〜が見られます」だけ）は書かないでください。",
    "ピントが合っていない・反射が強い・その項目が写っていない・画像では見分けられないときは、段階を na にして、理由にそのことを書いてください。無理に選ばないでください。",
    "",
    "2) findings：この画像で目についたことを、大事な順に最大4件。項目の段階には入らない見え方（てかり、うぶ毛、色のむら、細い血管、毛穴の黄色い点、毛穴のまわりの茶色い輪、フケのような皮むけ など）も書いてください。",
    "それぞれ、何がどう見えるかを1文で書き、その場所を location で示してください。location は {\"x\": 数値, \"y\": 数値}（x は左端0・右端100、y は上端0・下端100）。画像全体のことなら null。",
    "",
    "3) tendency：この場所の傾向を1〜2文で（例：「皮脂が多めで、毛穴が開きぎみです」「乾燥に傾いていて、キメが浅くなっています」「細い毛が混ざり、1本だけの毛穴がやや多めです」）。",
    siteNote,
    "",
    "書き方の決まり：",
    "- 大きさは、目盛りが写っていなければ画像の中での比べで判断し、mm・µm などの数値は書かないでください。",
    "- 色は、照明で画像全体の色みが変わることがあります。全体の色みではなく、まわりと比べた違いで判断してください。",
    "- 病名（脱毛症・皮膚炎・ニキビ・酒さ など）や、病気がある・ないの判断は書かないでください。「老化」という言葉も使わないでください。「〜の傾向」「〜ぎみ」という言い方にします。",
    "- お手入れの助言は、ここでは書かないでください。",
    "- 研究や基準の名前（EEMCO など）は書かず、見えたことと目安だけを書いてください。",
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
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey, aiKeyEncryptionKey], timeoutSeconds: 120 },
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

    const resolved = await resolveAiRoute({
      uid: request.auth?.uid,
      kind: target,
      step: "analysis",
      tier: request.data?.aiTier,
      proExamId: request.data?.proExamId,
    });
    if (!resolved) return { configured: false, items: [], findings: [], tendency: "" };
    const { route, own, pro } = resolved;
    const model = route.model;
    const promptVersion = SITE_PROMPT_VERSION;
    const ai = await callAi(route, {
      system:
        "あなたは、皮膚と毛髪の拡大観察（ダーモスコピー・トリコスコピー）の評価の基準を身につけた観察者です。研究で使われている観察の基準に沿って、画像に見えるものだけを、場所とともに記録します。見えないものは推測せず、診断や病名の断定は行いません。",
      text: buildSitePrompt(target, siteName),
      images: [{ mimeType, base64: imageBase64 }],
    });
    if (!ai.ok) {
      console.warn("analyzeSiteImage failed", route.provider, route.model, ai.status, ai.detail);
      throw aiFailure(route, ai, own);
    }
    const content: string = ai.content;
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
    return { configured: true, items, findings, tendency, model, promptVersion };
  },
);

/* ================= 前回の画像との見比べ（高機能だけ） ================= */
//
// 2026-12-02、ユーザーの決定：高機能（高度）にはっきりした差をつけるため、前回の画像と今回の画像を並べて、
// AIに「前回との違い」を場所つきで読ませる（血管・肌・頭皮）。推奨（標準）では使えない。
// 良し悪しは書かせない（レポートの決まり：変化は事実だけ）。撮り方の違いで見え方が変わることがあるので、
// 見比べられないときは comparable: false を返させる。

const COMPARE_PROMPT_VERSION = "compare-2026-12-02a";

interface CompareImagesRequest {
  target: "capillary" | "skin" | "scalp";
  /** 撮った場所の名前（肌・頭皮のとき。Tゾーン・頭頂部 など）。 */
  siteName?: string;
  previousBase64: string;
  previousMimeType?: string;
  currentBase64: string;
  currentMimeType?: string;
  proExamId?: string;
  aiTier?: "standard" | "pro";
}

interface CompareImagesResult {
  configured: boolean;
  /** 2枚を見比べられたか（同じ対象が、比べられる質で写っているか）。 */
  comparable: boolean;
  /** 全体のまとめ（1〜3文）。見比べられないときは、その理由（撮り方の違い）を1文。 */
  summary: string;
  /** 前回との違い（最大4件）。location は今回の画像の上の位置。 */
  changes: { text: string; location: { x: number; y: number } | null }[];
  /** 前回と変わらなかったこと（1文）。 */
  same: string;
  model?: string;
  promptVersion?: string;
}

const COMPARE_LOOK: Record<"capillary" | "skin" | "scalp", string> = {
  capillary:
    "ループ（ヘアピンの形の毛細血管）の形（まっすぐ・うねり・交差・枝分かれ）、長さ、太さ（とくに先端の丸み）、並びの向きと間隔、先端の列のそろい方、まわりの赤い点や濁り。",
  skin:
    "キメ（皮溝の細さ・深さ・交わり方と、皮丘の形と大きさ）、毛穴の開口の大きさ・数・形・色、まわりと比べた赤みの濃さと広がり、白い粉や薄い膜のような皮むけ、てかり。",
  scalp:
    "1つの毛穴から出ている毛の本数、毛の太さと太さのばらつき（細い毛の混ざり方）、毛の無い毛穴、毛穴と毛穴のすき間、地肌の色（まわりとの差で）、毛穴の黄色い点・茶色い輪、フケのような皮むけ。",
};

function buildComparePrompt(target: "capillary" | "skin" | "scalp", siteName: string): string {
  const what =
    target === "capillary" ? "爪の生え際（爪郭）の毛細血管" : target === "skin" ? `顔の肌（${siteName || "場所は不明"}）` : `頭皮（${siteName || "場所は不明"}）`;
  return [
    `添付の2枚は、同じ方の${what}を、マイクロスコープで拡大して撮ったものです。1枚目が前回、2枚目が今回です。`,
    "2枚を見比べて、前回から今回への見た目の違いを記録してください。",
    "",
    "手順：",
    "① まず2枚の撮り方を比べる：ピント、明るさ・色み、白く光る反射、写っている範囲、倍率。",
    "② 同じ対象が、見比べられる質で写っているかを決める。片方がぼけていて細部が見えない、倍率や写っているものが大きく違う、などのときは comparable を false にし、summary にその理由を1文で書いて、changes は空にする。",
    `③ 見比べられるときは、次のところを比べる：${COMPARE_LOOK[target]}`,
    "④ 違いを、大事な順に最大4件、changes に書く。それぞれ「前回は〜でしたが、今回は〜です」のように、前回と今回の両方を入れた1文にする。場所は今回の画像（2枚目）の上の位置を location で示す（{\"x\": 数値, \"y\": 数値}。x は左端0・右端100、y は上端0・下端100。画像全体のことなら null）。",
    "⑤ 撮り方の違い（明るさ・反射・ピント・写っている範囲）で見え方が変わっただけと思われることは、違いとして書かない。迷うものは「撮り方の違いもありますが」と添える。",
    "⑥ 前回と変わらなかったことを same に1文で書く。",
    "⑦ summary に、全体として何がどう違ったかを1〜3文でまとめる。",
    "",
    "書き方の決まり：",
    "- 見た目の違いだけを書く。「良くなった」「悪くなった」「改善」「悪化」のような良し悪しの言葉は使わない。",
    "- 病名や、病気がある・ないの判断を書かない。原因を言い切らない。お手入れや生活の助言はここでは書かない。",
    "- 目盛りが写っていなければ、mm・µm などの数値は書かない。本数は、数えられるときだけ「前回はおよそ◯本、今回はおよそ◯本」のように書いてよい。",
    "- 2枚のどちらにも当てはまる一般論は書かない。この2枚で実際に見えた違いだけを書く。",
    "- やさしい日本語で、です・ます調。",
    '出力は次の形式の JSON のみ：{"comparable": true, "summary": "まとめ", "changes": [{"text": "前回は〜でしたが、今回は〜です。", "location": {"x": 50, "y": 30}}], "same": "変わらなかったこと"}',
  ].join("\n");
}

/**
 * 前回の画像と今回の画像を見比べる（高機能だけ）。記録はしない（画面が保存のときに残す）。
 * 送るのは画像2枚と対象・場所の名前だけ。氏名・ID・日付は受け取らない。
 */
export const compareImages = onCall<CompareImagesRequest, Promise<CompareImagesResult>>(
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey, aiKeyEncryptionKey], timeoutSeconds: 180 },
  async (request) => {
    await requireActiveStaff(request.auth?.uid);
    const data = request.data;
    const target = data?.target;
    if (target !== "capillary" && target !== "skin" && target !== "scalp") {
      throw new HttpsError("invalid-argument", "対象（血管・肌・頭皮）の指定が必要です。");
    }
    const images: { mimeType: string; base64: string }[] = [];
    for (const [b64, mt] of [
      [data?.previousBase64, data?.previousMimeType],
      [data?.currentBase64, data?.currentMimeType],
    ] as const) {
      if (typeof b64 !== "string" || b64.length === 0) throw new HttpsError("invalid-argument", "前回と今回の画像が必要です。");
      if (b64.length > MAX_IMAGE_BASE64_LENGTH) throw new HttpsError("invalid-argument", "画像が大きすぎます。");
      const mimeType = mt ?? "image/jpeg";
      if (mimeType !== "image/jpeg" && mimeType !== "image/png") {
        throw new HttpsError("invalid-argument", "画像の形式は JPEG か PNG にしてください。");
      }
      images.push({ mimeType, base64: b64 });
    }
    const siteName = typeof data?.siteName === "string" ? data.siteName.slice(0, MAX_LABEL_LENGTH) : "";
    const empty = { comparable: false, summary: "", changes: [], same: "" };

    const resolved = await resolveAiRoute({
      uid: request.auth?.uid,
      kind: target,
      step: "analysis",
      tier: data?.aiTier,
      proExamId: data?.proExamId,
    });
    if (!resolved) return { configured: false, ...empty };
    if (resolved.tier !== "pro") {
      throw new HttpsError("failed-precondition", "前回との見比べは、高機能で使えます。");
    }
    const { route, own, pro } = resolved;
    const ai = await callAi(route, {
      system:
        "あなたは、マイクロスコープの拡大画像を長く見てきた観察担当者です。同じ方の前回と今回の画像を見比べ、見た目の違いだけを、場所とともに記録します。良し悪しの判断、診断や病名の断定はしません。",
      text: buildComparePrompt(target, siteName),
      images,
    });
    if (!ai.ok) {
      console.warn("compareImages failed", route.provider, route.model, ai.status, ai.detail);
      throw aiFailure(route, ai, own);
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(ai.content) as Record<string, unknown>;
    } catch {
      throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    }
    const comparable = parsed.comparable !== false;
    const changes: CompareImagesResult["changes"] = [];
    if (comparable && Array.isArray(parsed.changes)) {
      for (const raw of parsed.changes) {
        if (changes.length >= MAX_CANDIDATES) break;
        if (typeof raw !== "object" || raw === null) continue;
        const { text, location } = raw as Record<string, unknown>;
        if (typeof text !== "string" || text.trim() === "") continue;
        changes.push({ text: text.trim().slice(0, MAX_REASON_LENGTH), location: parseLocation(location) });
      }
    }
    await markProSuccess(pro);
    return {
      configured: true,
      comparable,
      summary: typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, MAX_REASON_LENGTH * 2) : "",
      changes,
      same: comparable && typeof parsed.same === "string" ? parsed.same.trim().slice(0, MAX_REASON_LENGTH) : "",
      model: route.model,
      promptVersion: COMPARE_PROMPT_VERSION,
    };
  },
);

/* ---------- 肌・頭皮のレポートのコメントの下書き ---------- */

interface DraftSiteReportRequest {
  target: "skin" | "scalp";
  /** 場所ごとの結果（スタッフが選んだ段階と、AIが見たこと）。氏名・ID は受け取らない。 */
  sites: { name: string; grades: string[]; findings: string[]; tendency: string }[];
  /** 前回から変わった項目（あれば）。「Tゾーン 毛穴の目立ち：目立つ → やや目立つ」の形。 */
  changes?: string[];
  /** 高機能で、AIが前回と今回の画像を見比べて書いた違い（場所の名前つき）。 */
  compareNotes?: string[];
  /** 前回の記録があるか（無ければ初回。前回のことにはふれさせない）。 */
  hasPrevious?: boolean;
  /** この検査の引換券（標準／高精度）。高精度なら上位のAIとくわしい指示で書く。 */
  proExamId?: string;
  /** サロンのキーで使うときの段（standard＝推奨、pro＝高機能）。 */
  aiTier?: "standard" | "pro";
}

interface DraftSiteReportResult {
  configured: boolean;
  /** 総合のコメント。 */
  summary: string;
  /** お手入れの提案（2〜3件）。 */
  advice: string[];
  /** 書き直しても残った、使わない言い方（スタッフが直す）。 */
  flagged?: string[];
  promptVersion?: string;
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
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey, aiKeyEncryptionKey], timeoutSeconds: 240 },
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
    const compareNotes = cleanList(request.data?.compareNotes, 16, MAX_REASON_LENGTH);
    const hasPrevious = request.data?.hasPrevious === true || changes.length > 0 || compareNotes.length > 0;
    const resolved = await resolveAiRoute({
      uid: request.auth?.uid,
      kind: target,
      step: "report",
      tier: request.data?.aiTier,
      proExamId: request.data?.proExamId,
    });
    if (!resolved) return { configured: false, summary: "", advice: [] };
    const { route, own, pro } = resolved;
    // 高機能（高精度）なら、くわしい指示で書く。
    const high = resolved.tier === "pro";

    const what = target === "skin" ? "肌" : "頭皮";
    const lines = sites.map(
      (site) =>
        `■${site.name}\n  評価：${site.grades.join("、") || "なし"}\n  見えたこと：${site.findings.join(" ") || "なし"}\n  傾向：${site.tendency || "なし"}`,
    );
    const prompt = [
      `マイクロスコープで${what}を観察した結果です。お客様にお渡しするレポートのコメントを書いてください。`,
      ...lines,
      "評価は A〜F の6段階です（A がいちばん上、F がいちばん下。かっこの中は、その段階の見え方）。D・E・F と、頭皮の黄み・赤みを「目立つ点」とします。",
      changes.length > 0
        ? `前回から変わった項目：${changes.join(" / ")}`
        : hasPrevious
          ? "前回と比べて、段階が変わった項目はありませんでした。"
          : "（初回のため前回との比較はありません。コメントの中で、前回のこと・比較できないことには一切ふれないでください。）",
      "",
      "summary（今回の所見）: 4〜6文の流れる文章。次の順に書きます。",
      "  1. はじめの1文で結論を伝えます。目立つ点が無ければ「今の状態を保ちましょう」、あれば「続けて見ていきましょう」の趣旨。",
      "  2. 目立つ点のある場所ごとに、評価の文字（A〜F）と見えたことを使って、どこに何がどう見えたかを書きます。",
      "  3. 場所どうしの違いがあれば1文で（例：Tゾーンは毛穴が目立ち、Uゾーンは乾燥のサインが見られました）。目立たなかった項目は、まとめて1文で軽くふれる程度にします。",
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

    const siteCall = high
      ? { system: SUPER_SITE_SYSTEM, text: buildSuperSitePrompt({ what, target, lines, changes, compareNotes, hasPrevious }) }
      : {
          system:
            "あなたは、肌と頭皮の観察結果を、お客様に分かりやすく伝える担当者です。結果にもとづいて具体的に書き、診断や効能の断定はしません。",
          text: prompt,
        };
    const siteFull = { ...siteCall, maxTokens: 6000 };
    const ai = await callAi(route, siteFull);
    if (!ai.ok) {
      console.warn("draftSiteReport failed", route.provider, route.model, ai.status, ai.detail);
      throw aiFailure(route, ai, own);
    }
    const parseSite = (content: string): { summary: string; advice: string[] } | null => {
      try {
        const parsed = JSON.parse(content) as { summary?: unknown; advice?: unknown };
        return {
          summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, high ? MAX_SUPER_DRAFT_LENGTH : MAX_DRAFT_LENGTH) : "",
          advice: cleanList(parsed.advice, high ? 5 : 3, high ? 400 : 300),
        };
      } catch {
        return null;
      }
    };
    const first = parseSite(ai.content);
    if (!first) throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    const { value, flagged } = await draftWithRules(route, siteFull, first, parseSite, (v) => [v.summary, ...v.advice], "site");
    await markProSuccess(pro);
    return { configured: true, summary: value.summary, advice: value.advice, flagged, promptVersion: high ? `super-${SITE_DRAFT_PROMPT_VERSION}` : SITE_DRAFT_PROMPT_VERSION };
  },
);

/**
 * 下書きを書かせて、使わない言い方（draftRules.ts）が入っていたら、その文だけ1回書き直させる。
 * 書き直しが失敗・読めないときは、最初の下書きを使う。残った言い方は flagged で画面に返す（スタッフが直す）。
 */
async function draftWithRules<T>(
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
  /** 高機能で、AIが前回と今回の画像を見比べて書いた違い。 */
  compareNotes?: string[];
  /** この検査の引換券（標準／高精度）。高精度なら上位のAIとくわしい指示で書く。 */
  proExamId?: string;
  /** サロンのキーで使うときの段（standard＝推奨、pro＝高機能）。 */
  aiTier?: "standard" | "pro";
}

interface DraftReportResult {
  /** APIキーが設定済みかどうか。false のとき summary / advice は空。 */
  configured: boolean;
  /** 所見のまとめの下書き。 */
  summary: string;
  /** アドバイスの下書き。 */
  advice: string;
  /** 書き直しても残った、使わない言い方（スタッフが直す）。 */
  flagged?: string[];
  /** 標準の指示の版（高機能は "super"）。 */
  promptVersion?: string;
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

/**
 * 標準（推奨）のレポート文の指示の版。変えたら上げる（2026-12-12a：28種の旧い説明（原因・症状・未病）を渡すのをやめ、
 * レポートと同じ説明（目安・見え方・この一覧での見方・研究で分かっていること・生活のヒント）を渡す。結論から書く順を決めた）。
 */
const DRAFT_PROMPT_VERSION = "draft-2026-12-12a";

function buildDraftPrompt(input: {
  fingerLabel: string;
  densityPerMm: number | null;
  flowLabel: string | null;
  colorLabel: string | null;
  patterns: DraftReportPatternInput[];
  clinicalFlags: string[];
  changeVsPrevLabel: string | null;
  compareNotes?: string[];
}): string {
  const lines: string[] = [];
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
    "advice（アドバイス）：3〜4文の流れる文章。見られた形の生活のヒントを土台に、この方の結果とのつながりが強いものから、今日からできる具体的な行動を書きます。手がかりに無い食品・栄養素・健康法は持ち込みません。臓器の名前がつく形があるときは、健康診断の数値で確かめておくことを1文入れます。",
  );
  if (input.clinicalFlags.length > 0) {
    lines.push("医療機関で確かめたい所見があるので、advice のはじめに、このレポートを持って医療機関に相談することを穏やかにすすめてください。");
  }
  lines.push("必ず守ること：「原因は〜」と言い切らない。「治る」「改善」「良くなる」「効果」「予防」のような結果を約束する言い方をしない。形の名前は正式名称のまま。入力に無い数値・研究を作らない。撮り方（ピント・明るさ・反射）のことは書かない。");
  lines.push('出力は次の形式の JSON のみとしてください: {"summary": "所見のまとめ", "advice": "アドバイス"}');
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
  { region: REGION, secrets: [openAiApiKey, stripeSecretKey, aiKeyEncryptionKey], timeoutSeconds: 240 },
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

    const resolved = await resolveAiRoute({
      uid: request.auth?.uid,
      kind: "capillary",
      step: "report",
      tier: data.aiTier,
      proExamId: data.proExamId,
    });
    if (!resolved) {
      return { configured: false, summary: "", advice: "" };
    }
    const { route, own, pro } = resolved;
    const high = resolved.tier === "pro";

    const draftInput = {
      fingerLabel,
      densityPerMm,
      flowLabel,
      colorLabel,
      patterns,
      clinicalFlags,
      changeVsPrevLabel,
      compareNotes: cleanList(data.compareNotes, 8, MAX_REASON_LENGTH),
    };

    const capCall =
      high
        ? { system: SUPER_CAPILLARY_SYSTEM, text: buildSuperCapillaryPrompt(draftInput), maxTokens: 6000 }
        : {
            system: [
              "あなたは自由診療クリニックの毛細血管観察レポートの下書きを作るアシスタントです。",
              "文体は、一般の人に向けた平易な日本語で、クリニックの案内のような信頼感のある落ち着いた言い回しにしてください。",
              "summary も advice も、箇条書きではなく、流れる文章で書いてください。見出しや記号での区切りは入れないでください。",
              "独自の比喩や凝った言い回しは使わないでください。",
              "否定的な言い方や、注意書き・免責のような注記は書かないでください。",
              "これは観察の記録と生活アドバイスです。診断や病名の断定、治療や製品の効能の断定はしないでください。入力にない数値や事実を作らないでください。",
              "「血行を促す」「血流が良くなる」「巡りが良くなる」「改善する」のような、行動で体の働きが変わると約束する言い方はしないでください。行動は、行動そのものだけを書きます。",
            ].join("\n"),
            text: buildDraftPrompt(draftInput),
            maxTokens: 4000,
          };
    const ai = await callAi(route, capCall);
    if (!ai.ok) {
      console.warn("draftReportText failed", route.provider, route.model, ai.status, ai.detail);
      throw aiFailure(route, ai, own);
    }
    const max = high ? MAX_SUPER_DRAFT_LENGTH : MAX_DRAFT_LENGTH;
    const parseCap = (content: string): { summary: string; advice: string } | null => {
      try {
        const obj = JSON.parse(content) as { summary?: unknown; advice?: unknown };
        const summary = shortText(obj.summary, max).trim();
        const advice = shortText(obj.advice, max).trim();
        return summary || advice ? { summary, advice } : null;
      } catch {
        return null;
      }
    };
    const first = parseCap(ai.content);
    if (!first) throw new HttpsError("internal", "AIの応答を読み取れませんでした。");
    const { value, flagged } = await draftWithRules(route, capCall, first, parseCap, (v) => [v.summary, v.advice], "capillary");
    await markProSuccess(pro);
    return { configured: true, summary: value.summary, advice: value.advice, flagged, promptVersion: high ? "super" : DRAFT_PROMPT_VERSION };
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
