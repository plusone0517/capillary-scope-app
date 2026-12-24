import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { isRecordId } from "./reportScope";
import { canReadPhoto } from "./photoScope";

export const readStoredPhoto = onCall<{id:string;path:string}>(
  {region:"asia-northeast1",timeoutSeconds:20,concurrency:8,memory:"512MiB"},
  async ({auth,data})=>{
    if (!auth) throw new HttpsError("unauthenticated","ログインし直してください。");
    const deny = ()=>new HttpsError("permission-denied","この写真を確認できません。");
    if (!isRecordId(data?.id) || typeof data?.path!=="string" || data.path.length>512) throw deny();
    const db=getFirestore();
    await db.runTransaction(async tx=>{
      const [staff,obs]=await tx.getAll(db.collection("staff").doc(auth.uid),db.collection("observations").doc(data.id));
      const record=obs.data();
      if (!record || !isRecordId(record.patientId)) throw deny();
      const patient=await tx.get(db.collection("patients").doc(record.patientId));
      if (!canReadPhoto(data.id,data.path,staff.data(),patient.data(),record)) throw deny();
    },{readOnly:true});
    const bucket=getStorage().bucket("medipro-capillary-scope-tokyo");
    try {
      const [meta]=await bucket.file(data.path).getMetadata();
      const mimeType=meta.contentType?.split(";")[0];
      const size=Number(meta.size);
      if (!Number.isSafeInteger(size) || size<1 || size>7*1024*1024 || !meta.generation ||
          !mimeType || !/^image\/(jpeg|png|webp)$/.test(mimeType) || meta.contentEncoding==="gzip")
        throw new HttpsError("failed-precondition","写真の形式かサイズを確認してください。");
      const [bytes]=await bucket.file(data.path,{generation:String(meta.generation)}).download();
      if (bytes.length!==size) throw new HttpsError("data-loss","画像が不完全です。");
      return {mimeType,dataBase64:bytes.toString("base64")};
    } catch(e) {
      if (e instanceof HttpsError) throw e;
      if ((e as {code?:number}).code===404) throw new HttpsError("not-found","写真が見つかりません。");
      throw new HttpsError("unavailable","写真を取得できませんでした。");
    }
  }
);
