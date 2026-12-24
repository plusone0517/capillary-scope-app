// Stored numbers are option indices. Never reorder options without a new version.
export const version="scope-baseline-20261224-v1";
const intensity=["ない","少し","ときどき","よくある","いつも"];
const elapsed=["1時間未満","1〜3時間未満","3時間以上","今日はなし"];
export const questions=[
 ["condition","今日の体調",["とても良い","良い","ふつう","悪い","とても悪い"]],
 ["cold","最近の手足の冷え",intensity],
 ["fatigue","最近の疲れやすさ",intensity],
 ["sleep","昨夜の睡眠時間",["5時間未満","5〜6時間未満","6〜7時間未満","7〜8時間未満","8時間以上"]],
 ["exercise","普段の運動",["週0日","週1〜2日","週3〜4日","週5日以上"]],
 ["smoking","喫煙",["吸わない","以前吸っていた","現在吸っている"]],
 ["alcohol","飲酒",["飲まない","週1日未満","週1〜2日","週3〜4日","週5日以上"]],
 ["treatment","現在治療中の病気（複数選択可）",["なし","高血圧","糖尿病","脂質異常症","心臓・血管の病気","膠原病","その他","回答しない"]],
 ["medication","現在の服薬",["なし","あり","回答しない"]],
 ["supplement","サプリメントの利用",["なし","あり"]],
 ["meal","最後の食事から",elapsed],
 ["activity","最後の運動から",elapsed],
 ["caffeine","最後のカフェイン摂取から",elapsed],
] as const;
export const staffFields=[
 ["device","使用機器",["Nスコープ","その他"]],
 ["quality","写真の鮮明さ",["鮮明","一部不鮮明","不鮮明","写真なし"]],
 ["movie","動画の鮮明さ",["鮮明","一部不鮮明","不鮮明","動画なし"]],
 ["revision","AI候補の修正",["AI未使用","変更なし","形","本数","形と本数","その他"]],
] as const;
export const notice="今回の回答と測定値、測定条件、登録済みの年代・性別を毛細血管の評価基準づくりのために保存します。研究用の候補には氏名、連絡先、写真、動画を含めません。倫理審査で承認された研究に限り、開始前にお知らせします。参加は任意で、同意後も受付で撤回できます。集計・公表済みの結果は取り除けないことがあります。";
export type Choices=Record<string,number[]>;
export function checkChoices(input:unknown, staff=false):input is Choices {
 if(!input || typeof input!=="object" || Array.isArray(input))return false;
 const list=staff?staffFields:questions;
 return Object.entries(input).every(([key,values])=>{
   const field=list.find(q=>q[0]===key);
   if(!field || !Array.isArray(values) || !values.length || values.length>field[2].length ||
      new Set(values).size!==values.length || !values.every(n=>Number.isInteger(n)&&n>=0&&n<field[2].length))return false;
   return values.length===1 || (key==="treatment"&&!values.includes(0)&&!values.includes(7));
 });
}
export function permitted(staff:any,obs:any,patient:any,store:(a:unknown,b:unknown)=>boolean){
 return staff?.active===true && !!obs && !!patient && store(obs.salonIds,patient.salonIds) &&
 (staff.role==="admin" || (["staff","manager"].includes(staff.role)&&store(obs.salonIds,[staff.salonId])));
}
export function ageBand(birth:unknown,date:Date){
 if(typeof birth!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(birth)||!Number.isFinite(date.getTime()))return null;
 const d=new Date(birth);
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==birth)return null;
 const day=new Date(date.getTime()+9*3600000).toISOString().slice(0,10);
 const age=Number(day.slice(0,4))-Number(birth.slice(0,4))-Number(day.slice(5)<birth.slice(5));
 return age<0||age>120?null:Math.min(90,10*Math.floor(age/10));
}
