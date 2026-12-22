/**
 * クレジット（前払い）と高精度の解析（2026-11-30、ユーザーの指示）。
 *
 * - サロンごとに残高を持つ（creditAccounts/{salonId}）。1クレジット＝1円。
 * - チャージは Stripe のカード決済（Checkout）。1,000円単位。カード番号はこのシステムに入らない。
 *   支払いが済むと Stripe から stripeWebhook に知らせが届き、残高を足す（同じ支払いを2回足さない）。
 * - 料金は「解析」と「レポートの文章」に分けて、それぞれ STEP_PRICE_YEN（標準＝解析20円・文章10円、高精度＝解析100円・文章50円）。
 *   startProExam({kind, tier, step}) で残高から引き、その段・その手順だけに使える引換券（proExams/{id}）を渡す。
 *   同じ引換券のあいだは、解析し直し・書き直しに追加はかからない。1つも成功しなかった回は refundProExam で戻す。
 * - 残高・明細・引換券は、Functions だけが書く（ルールで画面からの書き込みを止めてある）。
 * - Stripe のキーが入っていない（未設定・"none"）あいだは { configured: false } を返す。
 * - 試しのサロン（salons/{id}.creditTrial、2026-12-01、ユーザーの指示「最初1000にしたダミーつくって試したい」）：
 *   Stripe のキーが無くても、そのサロンだけ運用中と同じに動く。チャージは決済の画面を通さず、すぐ足す（お金は動かない）。
 *   試しを始めると、1,000円分のダミーのクレジットを入れる。終了時はお試し分だけを取り除く。購入・付与は通常残高に記録する。
 *   AI（OpenAI）の費用は本当にかかる。
 */

import { aiOwner, ownAiOf, readOwnerAi } from "./aiProviders";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import Stripe from "stripe";

const REGION = "asia-northeast1";

/**
 * 値段（円＝クレジット）。2026-11-30、ユーザーの指示で2段（標準＝luna、高精度＝sol）×2つの手順（解析・レポートの文章）に分けた。
 * 画面（src/credit.ts）と同じにそろえること。
 */
export type AiTier = "standard" | "pro";
export type AiStep = "analysis" | "report";
export const STEP_PRICE_YEN: Record<AiTier, Record<AiStep, number>> = {
  standard: { analysis: 20, report: 10 },
  pro: { analysis: 100, report: 50 },
};
const STEP_LABEL: Record<AiStep, string> = { analysis: "解析", report: "レポートの文章" };
/** チャージできる額（円）。1,000円単位。 */
export const CHARGE_STEP_YEN = 1000;
export const CHARGE_MIN_YEN = 1000;
export const CHARGE_MAX_YEN = 100000;
/** 引換券が使える時間（ミリ秒）と、使える回数（画像の解析＋レポートの下書き。送り直しの分を含む）。 */
const PRO_EXAM_TTL_MS = 60 * 60 * 1000;
const PRO_EXAM_MAX_CALLS: Record<AiStep, Record<ProKind, number>> = {
  analysis: { capillary: 10, skin: 8, scalp: 8 },
  report: { capillary: 5, skin: 5, scalp: 5 },
};

export type ProKind = "capillary" | "skin" | "scalp";

/** 高精度で使うモデルと考える深さ（環境変数で変えられる）。文章の下書きは、少し深く考えさせる。 */
export function proModel(): { model: string; effort: string; textEffort: string } {
  return {
    model: process.env.OPENAI_PRO_MODEL || "gpt-6.2-sol",
    effort: process.env.OPENAI_PRO_EFFORT || "low",
    textEffort: process.env.OPENAI_PRO_TEXT_EFFORT || "medium",
  };
}

export const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
/** メディプロのキー（index.ts・salonAi.ts と同じ秘密）。getCreditConfig が、管理者が使えるかを知るため。 */
const mediproOpenAiKey = defineSecret("OPENAI_API_KEY");
export const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");

function secretValue(s: ReturnType<typeof defineSecret>): string {
  try {
    const v = s.value().trim();
    return v && v.toLowerCase() !== "none" ? v : "";
  } catch {
    return "";
  }
}

interface Member {
  uid: string;
  name: string;
  salonId: string | null;
  isAdmin: boolean;
}

async function loadMember(uid: string | undefined): Promise<Member> {
  if (!uid) throw new HttpsError("unauthenticated", "ログインが必要です。");
  const snap = await getFirestore().doc(`staff/${uid}`).get();
  const d = snap.data();
  if (!snap.exists || d?.active !== true) throw new HttpsError("permission-denied", "スタッフ登録がありません。");
  return {
    uid,
    name: typeof d.displayName === "string" && d.displayName ? d.displayName : typeof d.email === "string" ? d.email : "",
    salonId: typeof d.salonId === "string" && d.salonId ? d.salonId : null,
    isAdmin: d.role === "admin",
  };
}

function requireSalon(m: Member): string {
  if (!m.salonId) {
    throw new HttpsError(
      "failed-precondition",
      "サロンに入っていないアカウントでは、クレジットを使えません。管理の画面で、自分の行のサロンを選んでください。",
    );
  }
  return m.salonId;
}

/** カード決済の準備ができているか（＝クレジットの運用を始めているか）。 */
function creditLive(): boolean {
  return secretValue(stripeSecretKey) !== "";
}

/** 試しを始めたときに入れる、ダミーのクレジット（円）。 */
export const TRIAL_START_YEN = 1000;

async function isTrialSalon(salonId: string | null): Promise<boolean> {
  if (!salonId) return false;
  const snap = await getFirestore().doc(`salons/${salonId}`).get();
  return snap.data()?.creditTrial === true;
}

/** このサロンでクレジットを使うか（本当の運用中、または試しのサロン）。 */
async function liveFor(salonId: string | null): Promise<{ live: boolean; trial: boolean }> {
  const trial = await isTrialSalon(salonId);
  const enabled = salonId && !trial && !creditLive()
    ? (await getFirestore().doc(`creditAccounts/${salonId}`).get()).data()?.grantsEnabled === true : false;
  return { live: creditLive() || trial || enabled, trial };
}

/** 画面が料金と、クレジットの運用が始まっているかを知るため。 */
export const getCreditConfig = onCall<
  void,
  Promise<{
    live: boolean;
    trial: boolean;
    stepPrices: Record<AiTier, Record<AiStep, number>>;
    /** サロンが自分のAIのキーで使えるとき、その会社とモデル（このときクレジットは使わない）。 */
    ownAi: ReturnType<typeof ownAiOf>;
    separateAiKeys: true;
  }>
>({ region: REGION, secrets: [stripeSecretKey, mediproOpenAiKey] }, async (request) => {
  const m = await loadMember(request.auth?.uid);
  const owner = await aiOwner(m.isAdmin, m.salonId);
  const doc = await readOwnerAi(owner);
  let ownAi = ownAiOf(doc);
  // 会社用の登録前だけ既存の自社サーバーキーを継続。明示的な削除後は自動復帰しない。
  if (owner.company && !doc && secretValue(mediproOpenAiKey)) {
    ownAi = { provider: "openai", standardModel: process.env.OPENAI_VISION_MODEL || "gpt-6-luna", proModel: proModel().model };
  }
  const { live, trial } = owner.company ? { live: false, trial: false } : await liveFor(owner.id);
  return { live: live && Boolean(secretValue(mediproOpenAiKey)), trial, stepPrices: STEP_PRICE_YEN, ownAi, separateAiKeys: true };
});

type GrantRequest = {
  salonId: string;
  salonName: string;
  amountYen: number;
  expectedBalance: number;
  requestId: string;
  note?: string;
};

function validStore(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

function readBalance(value: unknown): number {
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new HttpsError("failed-precondition", "残高を確認できません。明細を確認してください。");
  return value;
}

// 権限と残高は確定時に再確認。通信のやり直しでは同じ明細を返す。
export const grantSalonCredit = onCall<GrantRequest, Promise<{balance:number; duplicate:boolean}>>(
  { region: REGION }, async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "ログインが必要です。");
    const {salonId, salonName, amountYen, expectedBalance, requestId, note = ""} = request.data ?? {};
    if (!validStore(salonId) || typeof salonName !== "string" || !salonName.trim()
      || !Number.isSafeInteger(amountYen) || amountYen < 1 || amountYen > CHARGE_MAX_YEN
      || !Number.isSafeInteger(expectedBalance) || expectedBalance < 0
      || typeof requestId !== "string" || !/^[a-f0-9-]{36}$/.test(requestId)
      || typeof note !== "string" || note.length > 100) {
      throw new HttpsError("invalid-argument", "サロンと付与額（1〜100,000円の整数）を確認してください。");
    }
    const db = getFirestore();
    const accountRef = db.doc(`creditAccounts/${salonId}`);
    const entryRef = db.doc(`creditLedger/grant_${requestId}`);
    return db.runTransaction(async tx => {
      const admin = (await tx.get(db.doc(`staff/${uid}`))).data();
      if (admin?.active !== true || admin.role !== "admin")
        throw new HttpsError("permission-denied", "クレジットの付与はメディプロ管理者専用です。");
      const done = (await tx.get(entryRef)).data();
      if (done) {
        if (done.byUid !== uid || done.salonId !== salonId || done.amount !== amountYen
            || done.note !== note.trim() || done.balanceBefore !== expectedBalance)
          throw new HttpsError("already-exists", "別の付与で使った確認番号です。明細を確認してください。");
        return {balance: done.balanceAfter as number, duplicate: true};
      }
      const shop = (await tx.get(db.doc(`salons/${salonId}`))).data();
      if (!shop || shop.active === false || shop.name !== salonName || shop.creditTrial === true)
        throw new HttpsError("failed-precondition", "店舗の状態が変わりました。営業中でお試しを終了した店舗を選んでください。");
      const account = (await tx.get(accountRef)).data();
      const before = readBalance(account?.balance);
      if (before !== expectedBalance || account?.trialId)
        throw new HttpsError("failed-precondition", "残高または試用状態が変わりました。残高を再確認してください。");
      const after = readBalance(before + amountYen);
      const at = FieldValue.serverTimestamp();
      const name = admin.displayName || "メディプロ管理者";
      tx.set(accountRef, {balance:after, updatedAt:at, grantsEnabled:true}, {merge:true});
      tx.create(entryRef, {salonId, type:"grant", amount:amountYen, balanceBefore:before,
        balanceAfter:after, byUid:uid, byName:name, note:note.trim(), at, trial:false});
      tx.create(db.collection("auditLogs").doc(), {actorUid:uid, actorName:name, at, salonIds:[],
        action:"salon.creditGrant", targetType:"salon", targetId:salonId,
        detail:{salonName, amountYen, balanceBefore:before, balanceAfter:after, entryId:entryRef.id}});
      return {balance:after, duplicate:false};
    });
  }
);

// 新しい試用期間は専用残高を使う。旧方式の試用中は、従来の残高を継続利用する。
function wallet(account: FirebaseFirestore.DocumentData | undefined, trial: boolean) {
  const field = trial && account?.trialId ? "trialBalance" : "balance";
  return {field, value:readBalance(account?.[field]), trialId:trial ? account?.trialId || "legacy" : null};
}

export const setSalonCreditTrial = onCall<
  {salonId:string; on:boolean}, Promise<{trial:boolean; balance:number}>
>({region:REGION}, async request => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated","ログインが必要です。");
  const {salonId,on} = request.data ?? {};
  if (!validStore(salonId) || typeof on !== "boolean") throw new HttpsError("invalid-argument","サロンを確認してください。");
  const db = getFirestore();
  const shopRef=db.doc(`salons/${salonId}`), accountRef=db.doc(`creditAccounts/${salonId}`);
  const entry=db.collection("creditLedger").doc();
  return db.runTransaction(async tx => {
    const admin=(await tx.get(db.doc(`staff/${uid}`))).data();
    if (admin?.role!=="admin" || admin.active!==true) throw new HttpsError("permission-denied","管理者専用です。");
    const shop=(await tx.get(shopRef)).data();
    if (!shop || (on && shop.active===false)) throw new HttpsError("failed-precondition","サロンの状態を確認してください。");
    const account=(await tx.get(accountRef)).data();
    const prev=wallet(account,shop.creditTrial===true);
    if ((shop.creditTrial===true)===on) return {trial:on,balance:prev.value};
    const at=FieldValue.serverTimestamp();
    const patch: FirebaseFirestore.DocumentData = {trialBalance:on?TRIAL_START_YEN:0, trialId:on?entry.id:null, updatedAt:at};
    if (!on && prev.trialId==="legacy" && prev.value>0) {
      // 過去の試用残高に購入分が混ざっている可能性がある場合、自動的に消さない。
      const history=await tx.get(db.collection("creditLedger").where("salonId","==",salonId));
      if (history.empty || history.docs.some(d=>["charge","grant"].includes(d.data().type)) ||
          !history.docs.some(d=>d.data().trial===true) || account?.grantsEnabled)
        throw new HttpsError("failed-precondition","旧試用残高に購入分が含まれる可能性があります。残高を変更せずに停止しました。明細をご確認ください。");
      patch.legacyTrialBalance=prev.value;
      patch.balance=0;
    }
    tx.update(shopRef,{creditTrial:on,updatedAt:at});
    tx.set(accountRef,patch,{merge:true});
    tx.create(entry,{salonId,type:"adjust",trial:true,amount:on?TRIAL_START_YEN:-prev.value,
      balanceAfter:on?TRIAL_START_YEN:0,byUid:uid,byName:admin.displayName||"メディプロ管理者",at,
      note:on?"お試し開始":"お試し終了"});
    return {trial:on,balance:on?TRIAL_START_YEN:readBalance(patch.balance ?? account?.balance)};
  });
});

/* ---------------- チャージ（カード決済の画面を開く） ---------------- */

/** チャージのあと戻ってくる先として認めるアドレス（ほかの場所へ飛ばさない）。 */
const RETURN_ORIGINS = [
  "https://medipro-capillary-scope.web.app",
  "https://medipro-capillary-scope.firebaseapp.com",
  "http://localhost:5173",
  "http://localhost:5199",
];

export const createCreditCheckout = onCall<
  { amountYen: number; returnOrigin?: string },
  Promise<{ configured: boolean; url: string | null }>
>({ region: REGION, secrets: [stripeSecretKey] }, async (request) => {
  const m = await loadMember(request.auth?.uid);
  const salonId = requireSalon(m);
  const amount = Number(request.data?.amountYen);
  if (
    !Number.isInteger(amount) ||
    amount < CHARGE_MIN_YEN ||
    amount > CHARGE_MAX_YEN ||
    amount % CHARGE_STEP_YEN !== 0
  ) {
    throw new HttpsError(
      "invalid-argument",
      `チャージは${CHARGE_MIN_YEN.toLocaleString()}円から${CHARGE_MAX_YEN.toLocaleString()}円まで、${CHARGE_STEP_YEN.toLocaleString()}円単位です。`,
    );
  }
  const origin = RETURN_ORIGINS.includes(String(request.data?.returnOrigin)) ? String(request.data?.returnOrigin) : RETURN_ORIGINS[0];
  // 試しのサロンは、決済の画面を通さず、その場でダミーのクレジットを足す（お金は動かない）。
  if (await isTrialSalon(salonId)) {
    const db = getFirestore();
    const ref = db.doc(`creditAccounts/${salonId}`);
    await db.runTransaction(async tx => {
      const shop = (await tx.get(db.doc(`salons/${salonId}`))).data();
      if (shop?.creditTrial !== true || shop.active === false) throw new HttpsError("failed-precondition", "お試しの状態が変わりました。");
      const current = wallet((await tx.get(ref)).data(),true);
      const after = readBalance(current.value + amount);
      const at = FieldValue.serverTimestamp();
      tx.set(ref,{[current.field]:after,updatedAt:at},{merge:true});
      tx.create(db.collection("creditLedger").doc(),{salonId, type:"adjust",trial:true,amount,balanceAfter:after,
        at,byUid:m.uid,byName:m.name,note:"お試しチャージ（決済なし）"});
    });
    return { configured: true, url: `${origin}/?credit=success` };
  }
  const key = secretValue(stripeSecretKey);
  if (!key) return { configured: false, url: null };

  const salonSnap = await getFirestore().doc(`salons/${salonId}`).get();
  const salonName = typeof salonSnap.data()?.name === "string" ? salonSnap.data()!.name : "";

  const stripe = new Stripe(key);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    locale: "ja",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "jpy",
          unit_amount: amount,
          product_data: {
            name: `AI解析クレジット ${amount.toLocaleString()}円分`,
            description: salonName ? `${salonName}（毛細血管 観察・記録システム）` : "毛細血管 観察・記録システム",
          },
        },
      },
    ],
    // 誰のどのサロンのチャージかは、ここにだけ持たせる（支払いの知らせで読み返す）。
    metadata: { salonId, uid: m.uid, amountYen: String(amount) },
    payment_intent_data: { metadata: { salonId, uid: m.uid, amountYen: String(amount) } },
    success_url: `${origin}/?credit=success`,
    cancel_url: `${origin}/?credit=cancel`,
  });
  return { configured: true, url: session.url ?? null };
});

/* ---------------- 支払いの知らせ（Stripe → ここ） ---------------- */

async function addCharge(session: Stripe.Checkout.Session): Promise<void> {
  if (session.payment_status !== "paid") return;
  const salonId = session.metadata?.salonId;
  const uid = session.metadata?.uid ?? "";
  const amount = Number(session.metadata?.amountYen);
  // 決めた額と、実際に支払われた額が合うときだけ足す。
  if (!salonId || !Number.isInteger(amount) || amount <= 0 || session.amount_total !== amount || session.currency !== "jpy") {
    console.error("checkout session did not match", session.id);
    return;
  }
  const db = getFirestore();
  const ledgerRef = db.doc(`creditLedger/charge_${session.id}`);
  const accountRef = db.doc(`creditAccounts/${salonId}`);
  const staffSnap = uid ? await db.doc(`staff/${uid}`).get() : null;
  const byName = (staffSnap?.data()?.displayName as string | undefined) || (staffSnap?.data()?.email as string | undefined) || "";
  await db.runTransaction(async (tx) => {
    const [done, account] = await Promise.all([tx.get(ledgerRef), tx.get(accountRef)]);
    if (done.exists) return; // 同じ支払いの知らせが2回来ても、1回だけ足す。
    const balance = (account.data()?.balance as number | undefined) ?? 0;
    const after = balance + amount;
    tx.set(accountRef, { balance: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(ledgerRef, {
      salonId,
      type: "charge",
      amount,
      balanceAfter: after,
      at: FieldValue.serverTimestamp(),
      byUid: uid,
      byName,
      stripeSessionId: session.id,
    });
  });
}

export const stripeWebhook = onRequest(
  { region: REGION, secrets: [stripeSecretKey, stripeWebhookSecret] },
  async (req, res) => {
    const key = secretValue(stripeSecretKey);
    const whsec = secretValue(stripeWebhookSecret);
    if (!key || !whsec) {
      res.status(503).send("not configured");
      return;
    }
    let event: Stripe.Event;
    try {
      event = new Stripe(key).webhooks.constructEvent(req.rawBody, String(req.headers["stripe-signature"] ?? ""), whsec);
    } catch {
      res.status(400).send("bad signature");
      return;
    }
    try {
      if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
        await addCharge(event.data.object as Stripe.Checkout.Session);
      }
      res.status(200).send("ok");
    } catch (e) {
      console.error("webhook failed", e);
      res.status(500).send("error"); // Stripe が送り直す
    }
  },
);

/* ---------------- 高精度の解析（引換券） ---------------- */

export const startProExam = onCall<
  { kind: ProKind; tier?: AiTier; step?: AiStep; trial?: boolean },
  Promise<{ proExamId: string; balance: number; price: number; tier: AiTier; step: AiStep }>
>(
  { region: REGION },
  async (request) => {
    const m = await loadMember(request.auth?.uid);
    const salonId = requireSalon(m);
    const owner = await aiOwner(m.isAdmin, salonId);
    if (owner.company || ownAiOf(await readOwnerAi(owner))) {
      throw new HttpsError("failed-precondition", "AIの設定が変わりました。画面を更新してください。");
    }
    const kind = request.data?.kind;
    if (kind !== "capillary" && kind !== "skin" && kind !== "scalp") {
      throw new HttpsError("invalid-argument", "検査の種類が必要です。");
    }
    const tier: AiTier = request.data?.tier === "standard" ? "standard" : "pro";
    const step: AiStep = request.data?.step === "report" ? "report" : "analysis";
    const price = STEP_PRICE_YEN[tier][step];
    const db = getFirestore();
    const accountRef = db.doc(`creditAccounts/${salonId}`);
    const examRef = db.collection("proExams").doc();
    const ledgerRef = db.collection("creditLedger").doc();
    const balance = await db.runTransaction(async (tx) => {
      const shop = (await tx.get(db.doc(`salons/${salonId}`))).data();
      const trial = shop?.creditTrial === true;
      if (!shop || shop.active === false || (request.data.trial === true) !== trial)
        throw new HttpsError("failed-precondition","サロンの状態が変わりました。再読み込みしてください。");
      const current = wallet((await tx.get(accountRef)).data(),trial);
      const now = current.value;
      if (now < price) {
        throw new HttpsError(
          "resource-exhausted",
          `クレジットが足りません（残り${now.toLocaleString()}円、${tier === "pro" ? "高精度" : "標準"}の${STEP_LABEL[step]}は${price}円）。チャージしてください。`,
        );
      }
      const after = now - price;
      tx.set(accountRef, { [current.field]: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.set(examRef, {
        trialId: current.trialId,
        salonId,
        uid: m.uid,
        kind,
        tier,
        step,
        price,
        createdAt: Date.now(),
        expiresAt: Date.now() + PRO_EXAM_TTL_MS,
        calls: 0,
        maxCalls: PRO_EXAM_MAX_CALLS[step][kind],
        succeeded: false,
        refunded: false,
        ledgerId: ledgerRef.id,
      });
      tx.set(ledgerRef, {
        salonId,
        type: "use",
        trial,
        amount: -price,
        balanceAfter: after,
        at: FieldValue.serverTimestamp(),
        byUid: m.uid,
        byName: m.name,
        kind,
        tier,
        step,
        proExamId: examRef.id,
        model: tier === "pro" ? proModel().model : process.env.OPENAI_VISION_MODEL || "gpt-6-luna",
      });
      return after;
    });
    return { proExamId: examRef.id, balance, price, tier, step };
  },
);

/**
 * 解析・下書きの前に呼ぶ。引換券が使えるなら、使った回数を1つ増やして、その料金の段（標準／高精度）を返す。
 * 引換券が無いとき：クレジットの運用前（カード決済の準備前）は null（無料の標準）。運用が始まっていたらエラー。
 * 使えない引換券はエラー（勝手にほかの段にしない）。
 * 呼び出し元の関数には secrets に stripeSecretKey を渡しておくこと（運用中かの判定に使う）。
 */
export async function takeProCall(
  uid: string | undefined,
  proExamId: unknown,
  salonId: string,
  kind: ProKind,
  step: AiStep,
): Promise<{ id: string; tier: AiTier } | null> {
  if (proExamId === undefined || proExamId === null || proExamId === "") {
    const salonSnap = uid ? await getFirestore().doc(`staff/${uid}`).get() : null;
    const callerSalon = (salonSnap?.data()?.salonId as string | undefined) || null;
    if ((await liveFor(callerSalon)).live) {
      throw new HttpsError(
        "failed-precondition",
        "AI解析にはクレジットが必要です。標準か高精度を選んで、もう一度お試しください。",
      );
    }
    return null;
  }
  if (typeof proExamId !== "string" || !uid) throw new HttpsError("invalid-argument", "高精度の引換券が正しくありません。");
  const ref = getFirestore().doc(`proExams/${proExamId}`);
  let tier: AiTier = "pro";
  await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.data();
    if (!snap.exists || !d || d.uid !== uid || d.salonId !== salonId) throw new HttpsError("permission-denied", "高精度の引換券が正しくありません。");
    if (d.kind !== kind) throw new HttpsError("invalid-argument", "この検査の引換券ではありません。");
    // 手順の無い旧い引換券（解析とレポートの両方に使えた）は、そのまま通す。
    if (d.step && d.step !== step) {
      throw new HttpsError("invalid-argument", `この引換券は${STEP_LABEL[d.step as AiStep] ?? ""}の分です。`);
    }
    if (d.refunded) throw new HttpsError("failed-precondition", "この高精度の解析は、取り消し済みです。");
    if (Date.now() > d.expiresAt) throw new HttpsError("deadline-exceeded", "この検査のAIの時間（1時間）が過ぎました。もう一度始めてください。");
    if (d.calls >= d.maxCalls) throw new HttpsError("resource-exhausted", "この検査で高精度に解析できる枚数を超えました。");
    tier = d.tier === "standard" ? "standard" : "pro";
    tx.update(ref, { calls: FieldValue.increment(1) });
  });
  return { id: proExamId, tier };
}

/** 1枚でも解析できたら、その回は使ったことにする（取り消しで戻さない）。 */
export async function markProSuccess(pro: { id: string; tier?: AiTier } | null): Promise<void> {
  if (!pro) return;
  await getFirestore().doc(`proExams/${pro.id}`).update({ succeeded: true }).catch(() => undefined);
}

export const refundProExam = onCall<{ proExamId: string }, Promise<{ refunded: boolean; balance: number | null }>>(
  { region: REGION },
  async (request) => {
    const m = await loadMember(request.auth?.uid);
    const id = request.data?.proExamId;
    if (typeof id !== "string" || !id) throw new HttpsError("invalid-argument", "引換券が必要です。");
    const db = getFirestore();
    const examRef = db.doc(`proExams/${id}`);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(examRef);
      const d = snap.data();
      if (!snap.exists || !d || d.uid !== m.uid) throw new HttpsError("permission-denied", "この引換券は取り消せません。");
      if (d.succeeded || d.refunded) return { refunded: false, balance: null };
      const accountRef = db.doc(`creditAccounts/${d.salonId}`);
      const account = (await tx.get(accountRef)).data();
      const trial = Boolean(d.trialId);
      const current = wallet(account,trial);
      if (trial && (current.trialId !== d.trialId || (d.trialId === "legacy" &&
          (await tx.get(db.doc(`salons/${d.salonId}`))).data()?.creditTrial !== true))) {
        tx.update(examRef, {refunded:true, expiredTrial:true});
        return {refunded:false, balance:null};
      }
      const after = readBalance(current.value + d.price);
      tx.set(accountRef, { [current.field]: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.update(examRef, { refunded: true });
      tx.set(db.collection("creditLedger").doc(), {
        salonId: d.salonId,
        type: "refund",
        trial,
        amount: d.price,
        balanceAfter: after,
        at: FieldValue.serverTimestamp(),
        byUid: m.uid,
        byName: m.name,
        kind: d.kind,
        tier: d.tier ?? null,
        step: d.step ?? null,
        proExamId: id,
        note: d.step === "report" ? "文章を作れなかったため戻しました" : "解析できなかったため戻しました",
      });
      return { refunded: true, balance: after };
    });
  },
);
