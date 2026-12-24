import {getFirestore,FieldValue} from "firebase-admin/firestore";
import {onCall,HttpsError} from "firebase-functions/v2/https";
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import {isRecordId,sameStore} from "./reportScope";
import {PATTERN_CODE_SET} from "./patterns";
import {ageBand,checkChoices,notice,permitted,version} from "./surveySchema";

const region="asia-northeast1";
const deny=()=>new HttpsError("permission-denied","この観察の回答を操作できません。");
const invalid=()=>new HttpsError("invalid-argument","回答内容を確認してください。");
const numberOrNull=(v:unknown,min=0,max=100000)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
const codes=(v:unknown)=>Array.isArray(v)?[...new Set(v.filter(x=>PATTERN_CODE_SET.has(x)))]:[];
// Never copy Firestore documents, paths, free text, contact details or media to candidate records.
export function snapshot(input:any,o:any,p:any){
 const date=o.recordedAt?.toDate?.() ?? new Date(NaN);
 const review=o.patternReview;
 const metrics:Record<string,number|null>={};
 for(const key of ["width","spacing","speed","stability","maxGapUm","umPerPx"]){
   metrics[key]=numberOrNull(input.metrics?.[key]);
 }
 const validFinger=/^(left|right)_(thumb|index|middle|ring|little)$/.test(o.finger);
 return {version,answers:input.answers,staff:input.staff,ageBand:ageBand(p.birthDate,date),
   sex:["female","male","other"].includes(p.sex)?p.sex:null,
   hourJST:Number.isFinite(date.getTime())?(date.getUTCHours()+9)%24:null,
   finger:validFinger&&typeof o.finger==="string"?o.finger:null,
   roomC:numberOrNull(o.conditions?.roomTempC,-10,60),restMinutes:numberOrNull(o.conditions?.restMinutes,0,1440),
   fingertipC:numberOrNull(input.temp,0,50),magnification:numberOrNull(input.zoom,1,5000),
   shape:input.shape?{count:input.shape.count,watch:input.shape.watch}:null,
   densityPerMm:numberOrNull(o.densityPerMm),patterns:codes(o.patterns),
   ai:review?.aiApplied===true?{proposed:codes(review.aiCodes),added:codes(review.added),removed:codes(review.removed)}:null,
   metrics};
}
export const baselineSurvey=onCall({region},async req=>{
 const uid=req.auth?.uid,d=req.data;
 if(!uid)throw deny();
 if(!isRecordId(d?.patientId))throw invalid();
 // Explicit cleanup for app writes, including projects without Firestore event delivery.
 if(d.action==="syncConsent"||d.action==="syncVisit"){
   const db=getFirestore(),patientRef=db.collection("patients").doc(d.patientId);
   const staffRef=db.collection("staff").doc(uid);
   if(d.action==="syncVisit"&&!isRecordId(d.id))throw invalid();
   const refs=await db.runTransaction(async tx=>{
     const [staff,patient]=await tx.getAll(staffRef,patientRef);
     if(!permitted(staff.data(),patient.data(),patient.data(),sameStore))throw deny();
     if(d.action==="syncVisit")return [db.collection("baselineResponses").doc(d.id)];
     if(patient.data()?.consent?.state?.futureResearch==="granted")return [];
     const rows=await tx.get(db.collection("baselineResponses").where("patientId","==",d.patientId));
     return rows.docs.map(r=>r.ref);
   });
   for(const ref of refs)await db.runTransaction(async tx=>{
     const [staff,patient,response,visit]=await tx.getAll(staffRef,patientRef,ref,db.collection("observations").doc(ref.id));
     const r=response.data(),p=patient.data(),o=visit.data();
     if(!permitted(staff.data(),p,p,sameStore))throw deny();
     if(!r||r.patientId!==d.patientId||!sameStore(r.salonIds,p?.salonIds))return;
     const removed=!o||o.patientId!==r.patientId||!sameStore(o.salonIds,r.salonIds);
     if(removed||o?.consent?.futureResearch!=="granted"||p?.consent?.state?.futureResearch!=="granted"){
       if(r.candidateId)tx.delete(db.collection("baselineCandidates").doc(r.candidateId));
       if(removed)tx.delete(ref);
       else if(r.candidateId)tx.update(ref,{candidateId:null,research:false,withdrawnAt:FieldValue.serverTimestamp(),withdrawnBy:uid});
     }
   });
   return {ok:true};
 }
 if(!isRecordId(d?.id))throw invalid();
 const db=getFirestore(),ref=db.collection("baselineResponses").doc(d.id);
 return db.runTransaction(async tx=>{
   const [staff,visit,person,existing]=await tx.getAll(db.collection("staff").doc(uid),
     db.collection("observations").doc(d.id),db.collection("patients").doc(d.patientId),ref);
   const o=visit.data(),p=person.data(),old=existing.data();
   if(!o||!p||o.patientId!==d.patientId||!permitted(staff.data(),o,p,sameStore)||
      (old && (old.patientId!==d.patientId||!sameStore(old.salonIds,o.salonIds))))throw deny();
   if(d.action==="withdraw"){
     if(old?.candidateId){
       tx.delete(db.collection("baselineCandidates").doc(old.candidateId));
       tx.update(ref,{candidateId:null,research:false,withdrawnAt:FieldValue.serverTimestamp(),withdrawnBy:uid});
     }
     return {ok:true};
   }
   if(d.action!=="save"||d.version!==version||!isRecordId(d.requestId)||typeof d.research!=="boolean"||
      !checkChoices(d.answers)||!Object.keys(d.answers).length||!checkChoices(d.staff)||
      (d.temp!==null&&numberOrNull(d.temp,0,50)===null)||(d.zoom!==null&&numberOrNull(d.zoom,1,5000)===null))throw invalid();
   if(d.shape!=null&&(!Number.isInteger(d.shape.count)||d.shape.count<1||d.shape.count>500||
      !Number.isInteger(d.shape.watch)||d.shape.watch<0||d.shape.watch>d.shape.count))throw invalid();
   if(old){
     if(old.requestId===d.requestId&&old.by===uid)return {ok:true};
     throw new HttpsError("already-exists","回答は保存済みです。");
   }
   if(o.status!=="draft"||o.createdBy!==uid)throw deny();
   if(d.research&&(o.consent?.futureResearch!=="granted"||p.consent?.state?.futureResearch==="declined"))
     throw new HttpsError("failed-precondition","研究同意を確認してください。");
   const data=snapshot(d,o,p);
   const candidate=d.research?db.collection("baselineCandidates").doc():null;
   if(candidate)tx.create(candidate,data);
   tx.create(ref,{...data,patientId:d.patientId,salonIds:o.salonIds??[],by:uid,requestId:d.requestId,
     recordedAt:o.recordedAt??null,submittedAt:FieldValue.serverTimestamp(),research:d.research,
     notice,candidateId:candidate?.id??null});
   return {ok:true};
 });
});

// Re-read current documents so delayed events cannot recreate or transfer consent.
export const cleanBaselineSurvey=onDocumentWritten({region,document:"observations/{id}",retry:true},async e=>{
 const db=getFirestore(),ref=db.collection("baselineResponses").doc(e.params.id);
 await db.runTransaction(async tx=>{
   const r=(await tx.get(ref)).data();
   if(!r)return;
   const o=(await tx.get(db.collection("observations").doc(e.params.id))).data();
   const remove=!o||o.patientId!==r.patientId||!sameStore(o.salonIds,r.salonIds);
   if(r.candidateId&&(remove||o?.consent?.futureResearch!=="granted")){
     tx.delete(db.collection("baselineCandidates").doc(r.candidateId));
     if(!remove)tx.update(ref,{candidateId:null,research:false,withdrawnAt:FieldValue.serverTimestamp()});
   }
   if(remove)tx.delete(ref);
 });
});

export const cleanPatientSurveys=onDocumentWritten({region,document:"patients/{id}",retry:true},async e=>{
 const after=e.data?.after.data(),before=e.data?.before.data();
 if(!before || (after&&sameStore(before.salonIds,after.salonIds)&&
    before.consent?.state?.futureResearch===after.consent?.state?.futureResearch))return;
 const db=getFirestore(),patientRef=db.collection("patients").doc(e.params.id);
 const rows=await db.collection("baselineResponses").where("patientId","==",e.params.id).get();
 for(const row of rows.docs)await db.runTransaction(async tx=>{
   const [person,response]=await tx.getAll(patientRef,row.ref);
   const p=person.data(),r=response.data();
   if(!r||r.patientId!==e.params.id)return;
   const remove=!p||!sameStore(p.salonIds,r.salonIds);
   if(r.candidateId&&(remove||p?.consent?.state?.futureResearch!=="granted")){
     tx.delete(db.collection("baselineCandidates").doc(r.candidateId));
     if(!remove)tx.update(row.ref,{candidateId:null,research:false,withdrawnAt:FieldValue.serverTimestamp()});
   }
   if(remove)tx.delete(row.ref);
 });
});
