// QRコードで開くレポート（お客様のスマホ）と、ルーツマイルへの取り込み（2026-12-12）。
//
// - QR の中身は、このアプリのアドレス `/r/{reportId}#t={token}`。トークンは
//   issueClaimToken が発行した受け取りトークン（サーバーにはハッシュだけ）。
// - openSharedReport：ログインなしで呼べる。トークンが合い、期限内で、
//   無効にされていなければ、そのレポートの表示に要るものだけを返す
//   （連絡先・メモ・お渡しの記録は返さない）。印刷したレポートと同じ扱い。
//   ルーツマイルへ取り込んだあとも、期限内なら見られる。
// - consumeClaimForRoots：ルーツマイルの Functions だけが呼べる（Google の
//   ID トークンで、ルーツマイルの実行アカウントであることを確かめる）。
//   1回だけ使える。会員の記録に残すための要約と画像のアドレスを返す。

import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { createHash, createPublicKey, randomUUID, verify as verifySignature } from "node:crypto";
import { reportIssuer } from "./reportIssuer";
import { isRecordId, sameStore, scopedImages, validReportOwner } from "./reportScope";
import { byteRange, canPlay, type VideoGrant } from "./reportVideo";
import { PATTERN_SUMMARIES } from "./patterns";

const REGION = "asia-northeast1";
const BUCKET = "medipro-capillary-scope-tokyo";
/** 画面のアドレス（QR に入れる）。 */
export const APP_ORIGIN = "https://medipro-capillary-scope.web.app";
/** ルーツマイルの Functions の実行アカウント（roots-of-mile の docs で確認）。 */
const ROOTS_CALLER = "363077003641-compute@developer.gserviceaccount.com";
/** ルーツマイル側が ID トークンを作るときの audience。 */
export const ROOTS_AUDIENCE = `https://${REGION}-medipro-capillary-scope.cloudfunctions.net/consumeClaimForRoots`;

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;

type ClaimCheck = {
  claimRef: FirebaseFirestore.DocumentReference;
  claim: FirebaseFirestore.DocumentData;
};

/** トークンが合い、期限内で、無効にされていないクレームを探す。合わなければ同じ言い方で断る。 */
async function findValidClaim(reportId: unknown, token: unknown): Promise<ClaimCheck> {
  if (typeof reportId !== "string" || !ID_PATTERN.test(reportId) || typeof token !== "string" || !TOKEN_PATTERN.test(token)) {
    throw new HttpsError("not-found", "このQRコードではレポートを開けません。");
  }
  const snap = await getFirestore()
    .collection("claims")
    .where("reportId", "==", reportId)
    .where("tokenHash", "==", hashToken(token))
    .limit(1)
    .get();
  const doc = snap.docs[0];
  if (!doc) throw new HttpsError("not-found", "このQRコードではレポートを開けません。");
  const claim = doc.data();
  if (claim.revoked) {
    throw new HttpsError("failed-precondition", "このQRコードは新しいものに置き換わりました。お店で新しいQRコードをお受け取りください。");
  }
  const expiresAt = claim.expiresAt as Timestamp | undefined;
  if (!expiresAt || expiresAt.toMillis() < Date.now()) {
    throw new HttpsError("deadline-exceeded", "このQRコードの有効期限が切れています。");
  }
  return { claimRef: doc.ref, claim };
}

/** Firestore の値を JSON にできる形へ。日時は {__ts: ミリ秒}。 */
export function serialize(value: unknown): unknown {
  if (value instanceof Timestamp) return { __ts: value.toMillis() };
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = serialize(v);
    return out;
  }
  return value;
}

/** Storage の画像を、トークンつきのアドレスで返す（無ければトークンを付ける）。読めなければ空。 */
async function publicUrl(path: string): Promise<string> {
  try {
    const file = getStorage().bucket(BUCKET).file(path);
    const [meta] = await file.getMetadata();
    const tokens = String(meta.metadata?.firebaseStorageDownloadTokens ?? "");
    let token = tokens.split(",").find((t) => t.trim())?.trim();
    if (!token) {
      token = randomUUID();
      await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
    }
    return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  } catch {
    return "";
  }
}


function millisOf(v: unknown): number {
  return v instanceof Timestamp ? v.toMillis() : typeof v === "string" ? Date.parse(v) || 0 : 0;
}

type Patient = { displayName: string; memberNumber: string | null };

function patientSummary(d: FirebaseFirestore.DocumentData): Patient {
  return {
    displayName: typeof d.displayName === "string" ? d.displayName : "",
    memberNumber: typeof d.memberNumber === "string" && d.memberNumber ? d.memberNumber : null,
  };
}

function imagePathsOf(obs: FirebaseFirestore.DocumentData | undefined): string[] {
  return ((obs?.images ?? []) as { storagePath?: string }[])
    .map((m) => m.storagePath)
    .filter((p): p is string => typeof p === "string" && p.length > 0);
}

async function urlMap(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const p of [...new Set(paths)]) out[p] = await publicUrl(p);
  return out;
}

export type SharedReport = {issuer?: Awaited<ReturnType<typeof reportIssuer>>} & (
  | {
      kind: "capillary";
      reportId: string;
      expiresAt: string;
      importedAt: string | null;
      patient: Patient;
      finalizedAt: string | null;
      videoAvailable?: boolean;
      observation: { id: string; data: unknown };
      previous: { id: string; data: unknown } | null;
      history: { id: string; observedAt: string; value: number | null }[];
      urls: Record<string, string>;
    }
  | {
      kind: "siteExam";
      reportId: string;
      expiresAt: string;
      importedAt: string | null;
      patient: Patient;
      exam: { id: string; data: unknown };
      previous: { id: string; data: unknown } | null;
      urls: Record<string, string>;
    });

async function buildSharedReport(reportId: string, claim: FirebaseFirestore.DocumentData, claimId?: string): Promise<SharedReport> {
  const db = getFirestore();
  const reportSnap = await db.doc(`reports/${reportId}`).get();
  if (!reportSnap.exists) throw new HttpsError("not-found", "このQRコードではレポートを開けません。");
  const report = reportSnap.data()!;
  const denied = () => new HttpsError("not-found", "このQRコードではレポートを開けません。");
  if (!isRecordId(report.patientId)) throw denied();
  const customer = (await db.collection("patients").doc(report.patientId).get()).data();
  if (!customer || !sameStore(customer.salonIds, report.salonIds)) throw denied();
  const patient = patientSummary(customer);
  const base = {
    ...(claimId ? {issuer:await reportIssuer(report.salonIds)} : {}),
    reportId,
    expiresAt: (claim.expiresAt as Timestamp).toDate().toISOString(),
    importedAt: claim.usedAt instanceof Timestamp ? claim.usedAt.toDate().toISOString() : null,
    patient,
  };

  if (report.kind === "siteExam") {
    if (!validReportOwner(report, customer)) throw denied();
    // 前回＝同じお客様・同じ対象で、この回より前のいちばん新しい記録（見てよいサロンのものだけ）。
    const others = await db
      .collection("reports")
      .where("patientId", "==", report.patientId)
      .where("kind", "==", "siteExam")
      .get();
    let previous: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    for (const d of others.docs) {
      const x = d.data();
      if (d.id === reportId || x.target !== report.target) continue;
      if (!sameStore(x.salonIds, report.salonIds)) continue;
      if (!(String(x.observedAt) < String(report.observedAt))) continue;
      if (!previous || String(x.observedAt) > String(previous.data().observedAt)) previous = d;
    }
    const sitePaths = (data: FirebaseFirestore.DocumentData | undefined) =>
      ((data?.sites ?? []) as { storagePath?: string }[])
        .map((s) => s.storagePath)
        .filter((p): p is string => typeof p === "string" && p.length > 0);
    return {
      kind: "siteExam",
      ...base,
      exam: { id: reportId, data: serialize(report) },
      previous: previous ? { id: previous.id, data: serialize(previous.data()) } : null,
      urls: await urlMap([
        ...scopedImages(sitePaths(report), report.patientId, reportId),
        ...(previous ? scopedImages(sitePaths(previous.data()), report.patientId, previous.id) : []),
      ]),
    };
  }

  if (!isRecordId(report.observationId)) throw denied();
  const obsSnap = await db.doc(`observations/${report.observationId}`).get();
  if (!obsSnap.exists) throw new HttpsError("not-found", "このQRコードではレポートを開けません。");
  const obs = obsSnap.data()!;
  if (!validReportOwner(report, customer, obs)) throw denied();
  const sameCustomer = await db.collection("observations").where("patientId", "==", obs.patientId).get();
  const mine = millisOf(obs.recordedAt);
  const earlier = sameCustomer.docs
    .filter((d) => d.id !== obsSnap.id && sameStore(d.data().salonIds, report.salonIds))
    .filter((d) => millisOf(d.data().recordedAt) < mine || (millisOf(d.data().recordedAt) === mine && d.id < obsSnap.id))
    .sort((a, b) => millisOf(a.data().recordedAt) - millisOf(b.data().recordedAt) || a.id.localeCompare(b.id));
  const prev = earlier[earlier.length - 1] ?? null;
  const history = [...earlier, obsSnap].map((d) => ({
    id: d.id,
    observedAt: new Date(millisOf(d.data()?.recordedAt)).toISOString(),
    value: typeof d.data()?.densityPerMm === "number" ? (d.data()!.densityPerMm as number) : null,
  }));
  return {
    kind: "capillary",
    ...base,
    finalizedAt: report.finalizedAt instanceof Timestamp ? report.finalizedAt.toDate().toISOString() : null,
    videoAvailable: !!claimId && canPlay(claim.videoGrant, claimId, report, customer, obs),
    observation: { id: obsSnap.id, data: serialize({ ...obs, videos: [] }) },
    previous: prev ? { id: prev.id, data: serialize({ ...prev.data(), videos: [] }) } : null,
    history,
    urls: await urlMap([
      ...scopedImages(imagePathsOf(obs), report.patientId, obsSnap.id),
      ...(prev ? scopedImages(imagePathsOf(prev.data()), report.patientId, prev.id) : []),
    ]),
  };
}

// Each block requires the valid QR and its original file version. Never create
// a persistent video URL, even when the viewer asks to play the recording.
async function videoBlock(reportId:string, {claimRef, claim}: ClaimCheck, offset: unknown) {
  const video = claim.videoGrant as VideoGrant | undefined;
  const denied = () => new HttpsError("not-found","この動画は再生できません。");
  if (!video) throw denied();
  const range = byteRange(offset, video.bytes);
  if (!range) throw denied();
  const db=getFirestore();
  const report=(await db.doc("reports/"+reportId).get()).data();
  if (!report || !isRecordId(report.patientId) || !isRecordId(report.observationId)) throw denied();
  const [patient,obs] = await Promise.all([
    db.doc("patients/"+report.patientId).get(), db.doc("observations/"+report.observationId).get(),
  ]);
  if (!canPlay(video,claimRef.id,report,patient.data(),obs.data())) throw denied();
  const file=getStorage().bucket(BUCKET).file(video.path);
  try {
    const [meta]=await file.getMetadata();
    if (String(meta.generation)!==video.generation || Number(meta.size)!==video.bytes ||
        meta.contentType?.split(";")[0]!==video.mime) throw denied();
    const pinned=getStorage().bucket(BUCKET).file(video.path,{generation:video.generation});
    const [data]=await pinned.download({...range,validation:false});
    if (data.length!==range.end-range.start+1 || claim.expiresAt.toMillis()<=Date.now()) throw denied();
    if (range.start===0) await db.collection("auditLogs").add({
      actorUid:"shared-report", actorName:"QRコード", action:"report.sharedView", targetType:"claim",
      targetId:claimRef.id, patientId:null, salonIds:[], at:FieldValue.serverTimestamp(),detail:"video",
    });
    return { offset:range.start, total:video.bytes, mime:video.mime, data:data.toString("base64") };
  } catch { throw denied(); }
}

/** QR で開くレポート。ログインは要らない（トークンが鍵）。 */
export const openSharedReport = onCall<{ reportId?: string; token?: string; videoOffset?:number }>(
  { region: REGION },
  async (request) => {
    const { reportId, token } = request.data ?? {};
    const { claimRef, claim } = await findValidClaim(reportId, token);
    if (request.data.videoOffset !== undefined) {
      return videoBlock(reportId as string, {claimRef,claim}, request.data.videoOffset);
    }
    const result = await buildSharedReport(reportId as string, claim, claimRef.id);
    await getFirestore().collection("auditLogs").add({
      actorUid: "shared-report",
      actorName: "QRコード",
      action: "report.sharedView",
      targetType: "claim",
      targetId: claimRef.id,
      patientId: null,
      salonIds: [],
      at: FieldValue.serverTimestamp(),
      detail: `reportId=${reportId}`,
    });
    return result;
  },
);

/* ============ ルーツマイルからの取り込み（サーバー間） ============ */

type Jwk = { kid: string; n: string; e: string; kty: string; alg?: string };
let certCache: { at: number; keys: Jwk[] } | null = null;

async function googleKeys(): Promise<Jwk[]> {
  if (certCache && Date.now() - certCache.at < 60 * 60 * 1000) return certCache.keys;
  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!res.ok) throw new Error("certs");
  const body = (await res.json()) as { keys?: Jwk[] };
  certCache = { at: Date.now(), keys: body.keys ?? [] };
  return certCache.keys;
}

function b64urlJson(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
}

/** Google の ID トークンを確かめ、呼び出し元のアカウントを返す。合わなければ null。 */
export async function verifyGoogleIdToken(
  idToken: string,
  audience: string,
  keys: Jwk[],
  now = Date.now(),
): Promise<string | null> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== "RS256") return null;
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = createPublicKey({ key: { kty: "RSA", n: jwk.n, e: jwk.e }, format: "jwk" });
  const ok = verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"));
  if (!ok) return null;
  if (payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com") return null;
  if (payload.aud !== audience) return null;
  const exp = typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  if (exp < now - 60_000) return null;
  if (payload.email_verified !== true || typeof payload.email !== "string") return null;
  return payload.email;
}

function patternName(code: string): string {
  return PATTERN_SUMMARIES.find((p) => p.code === code)?.name ?? code;
}

/** ルーツマイルの会員の記録に残す要約（健康データはこの形でだけ渡す）。 */
function importRecordOf(shared: SharedReport, token: string) {
  const viewUrl = `${APP_ORIGIN}/r/${shared.reportId}#t=${token}`;
  if (shared.kind === "capillary") {
    const o = shared.observation.data as Record<string, unknown>;
    const images = imagePathsOfSerialized(o).map((p) => shared.urls[p]).filter(Boolean);
    return {
      kind: "capillary" as const,
      reportId: shared.reportId,
      observedAt: new Date(((o.recordedAt as { __ts?: number })?.__ts) ?? Date.now()).toISOString(),
      densityPerMm: typeof o.densityPerMm === "number" ? o.densityPerMm : null,
      patterns: ((o.patterns as string[] | undefined) ?? []).map((code) => ({ code, name: patternName(code) })),
      summary: typeof o.summaryNote === "string" ? o.summaryNote : "",
      advice: typeof o.adviceNote === "string" ? o.adviceNote : "",
      referral: o.referralGiven === true,
      images,
      viewUrl,
    };
  }
  const e = shared.exam.data as Record<string, unknown>;
  const sites = ((e.sites as { siteId: string; storagePath?: string; grades?: Record<string, string> }[]) ?? []).map((s) => ({
    siteId: s.siteId,
    grades: s.grades ?? {},
    image: s.storagePath ? shared.urls[s.storagePath] ?? "" : "",
  }));
  const comment = e.comment as { summary?: string; care?: string[] } | undefined;
  return {
    kind: e.target === "scalp" ? ("scalp" as const) : ("skin" as const),
    reportId: shared.reportId,
    observedAt: typeof e.observedAt === "string" ? e.observedAt : new Date().toISOString(),
    sites,
    summary: typeof comment?.summary === "string" ? comment.summary : "",
    viewUrl,
  };
}

function imagePathsOfSerialized(o: Record<string, unknown>): string[] {
  const list = (o.images as { storagePath?: string; isPrimary?: boolean }[] | undefined) ?? [];
  const primary = list.filter((m) => m.isPrimary);
  return [...primary, ...list.filter((m) => !m.isPrimary)]
    .map((m) => m.storagePath)
    .filter((p): p is string => typeof p === "string" && p.length > 0);
}

/**
 * ルーツマイルの Functions から呼ぶ取り込み口（POST、JSON {reportId, token, memberId}）。
 * Authorization: Bearer <Google の ID トークン>（audience は ROOTS_AUDIENCE）。
 * 同じQRで2回は取り込めない（usedAt が正）。
 */
export const consumeClaimForRoots = onRequest({ region: REGION }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method" });
    return;
  }
  const auth = String(req.headers.authorization ?? "");
  const idToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  let caller: string | null = null;
  try {
    caller = idToken ? await verifyGoogleIdToken(idToken, ROOTS_AUDIENCE, await googleKeys()) : null;
  } catch {
    caller = null;
  }
  if (caller !== ROOTS_CALLER) {
    res.status(403).json({ error: "forbidden" });
    return;
  }
  const { reportId, token, memberId } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof memberId !== "string" || !ID_PATTERN.test(memberId)) {
    res.status(400).json({ error: "memberId" });
    return;
  }
  try {
    const { claimRef, claim } = await findValidClaim(reportId, token);
    const shared = await buildSharedReport(reportId as string, claim);
    const db = getFirestore();
    const result = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(claimRef);
      const current = fresh.data();
      if (!current || current.revoked || current.expiresAt?.toMillis() <= Date.now()) {
        throw new HttpsError("failed-precondition", "このQRコードは利用できません。");
      }
      const used = current.usedAt;
      if (used) {
        return { already: true, sameMember: fresh.data()?.usedByMemberId === memberId };
      }
      tx.update(claimRef, { usedAt: FieldValue.serverTimestamp(), usedByMemberId: memberId });
      return { already: false, sameMember: true };
    });
    if (result.already) {
      // 同じ会員の2回目（ルーツマイル側の保存が途中で失敗したときの取り直し）は、同じ記録を返す。
      if (result.sameMember) {
        res.status(200).json({ record: importRecordOf(shared, token as string), again: true });
        return;
      }
      res.status(409).json({ error: "used-by-other" });
      return;
    }
    await db.collection("auditLogs").add({
      actorUid: "roots-mile-functions",
      actorName: "ルーツマイル",
      action: "claim.consume",
      targetType: "claim",
      targetId: claimRef.id,
      patientId: null,
      salonIds: [],
      at: FieldValue.serverTimestamp(),
      detail: `memberId=${memberId} reportId=${reportId}`,
    });
    res.status(200).json({ record: importRecordOf(shared, token as string) });
  } catch (e) {
    if (e instanceof HttpsError) {
      res.status(e.code === "deadline-exceeded" ? 410 : e.code === "failed-precondition" ? 410 : 404).json({ error: e.code });
      return;
    }
    res.status(500).json({ error: "internal" });
  }
});
