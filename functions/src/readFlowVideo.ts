import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { measurementClip, measurementPart } from "./flowVideo";
import { isRecordId } from "./reportScope";

type Request = {id: string; path: string; offset: number; generation?: string};

// Storage の直接取得が止まった端末用。URL・QRトークンは発行しない。
export const readFlowVideo = onCall<Request>(
  { region: "asia-northeast1", timeoutSeconds: 30 },
  async ({auth, data}) => {
    if (!auth) throw new HttpsError("unauthenticated", "ログインし直してください。");
    const deny = () => new HttpsError("permission-denied", "この検査の動画を確認できません。");
    if (!isRecordId(data?.id)) throw deny();
    const db = getFirestore();
    const clip = await db.runTransaction(async tx => {
      const [staff, obs] = await tx.getAll(db.collection("staff").doc(auth.uid),
        db.collection("observations").doc(data.id));
      const record = obs.data();
      if (!record || !isRecordId(record.patientId)) throw deny();
      const patient = await tx.get(db.collection("patients").doc(record.patientId));
      return measurementClip(data.id, staff.data(), patient.data(), record);
    }, { readOnly: true });
    if (!clip) throw deny();
    const changed = () => new HttpsError("failed-precondition", "動画が変わりました。レポートから開き直してください。");
    if (clip.path !== data.path) throw changed();
    const bucket = getStorage().bucket("medipro-capillary-scope-tokyo");
    try {
      const [meta] = await bucket.file(clip.path).getMetadata();
      const total = Number(meta.size);
      const generation = String(meta.generation);
      const range = measurementPart(data.offset, data.generation, total, generation);
      if (!range || meta.contentType?.split(";")[0] !== clip.mime) throw changed();
      const [chunk] = await bucket.file(clip.path, {generation}).download({...range, validation:false});
      if (chunk.length !== range.end - range.start + 1) throw changed();
      return {offset:range.start, total, generation, mime:clip.mime, data:chunk.toString("base64")};
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      if ((e as {code?:number})?.code === 404) throw new HttpsError("not-found", "動画が見つかりません。");
      throw new HttpsError("unavailable", "動画を取得できませんでした。");
    }
  }
);
