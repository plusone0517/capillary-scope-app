import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { isRecordId } from "./reportScope";

function field(value:unknown,max:number):string {
  if(value==null)return "";
  if(typeof value!=="string" || value.length>max || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value))
    throw new HttpsError("invalid-argument","発行元の文字数と入力内容を確認してください。");
  return value.trim();
}
function profile(data:FirebaseFirestore.DocumentData){
  const logo=field(data.logo,55000);
  if(logo && !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(logo))
    throw new HttpsError("invalid-argument","ロゴ画像を選び直してください。");
  return {name:field(data.name,60),address:field(data.address,90),phone:field(data.phone,30),logo};
}

// QR には公開欄だけを返す。店舗文書、会員情報や他の設定を含めない。
export async function reportIssuer(ids:unknown) {
  if(ids===undefined || (Array.isArray(ids) && !ids.length))return {name:"メディプロ医薬",company:true};
  if(!Array.isArray(ids) || ids.length!==1 || !isRecordId(ids[0]))return null;
  const shop=(await getFirestore().collection("salons").doc(ids[0]).get()).data();
  if(!shop)return null;
  const fallback=typeof shop.name==="string" ? shop.name.trim() : "";
  try{
    const info=profile(shop.reportIssuer??{});
    return info.name||fallback ? {...info,name:info.name||fallback} : null;
  }catch{return fallback ? {name:fallback} : null;}
}

export const saveReportIssuer=onCall({region:"asia-northeast1"},async request=>{
  const uid=request.auth?.uid;
  if(!uid)throw new HttpsError("unauthenticated","ログインが必要です。");
  const input=request.data;
  const deny=()=>new HttpsError("permission-denied","所属サロンの責任者だけが変更できます。");
  if(!isRecordId(input?.salonId))throw deny();
  const db=getFirestore();
  return db.runTransaction(async tx=>{
    const staff=(await tx.get(db.collection("staff").doc(uid))).data();
    if(!staff || staff.active!==true || staff.role!=="manager" || staff.salonId!==input.salonId)throw deny();
    const ref=db.collection("salons").doc(staff.salonId);
    const shop=(await tx.get(ref)).data();
    if(!shop || shop.active===false)throw deny();
    const info=profile(input);
    tx.update(ref,{reportIssuer:info,updatedAt:FieldValue.serverTimestamp()});
    tx.set(db.collection("auditLogs").doc(),{actorUid:uid,actorName:staff.name??"",action:"salon.update",
      targetType:"salon",targetId:ref.id,patientId:null,salonIds:[ref.id],at:FieldValue.serverTimestamp(),detail:"レポート発行元の変更"});
    return {ok:true};
  });
});
