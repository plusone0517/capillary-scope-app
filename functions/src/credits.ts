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
 *   試しを始めると、1,000円分のダミーのクレジットを入れる。やめると、残高を0に戻す。明細には「ダミー」と書く。
 *   AI（OpenAI）の費用は本当にかかる。
 */

import { ownAiOf, usableSalonAi } from "./aiProviders";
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
/** 管理者がメディプロのキーで使うとき、画面に出す名前。 */
const MEDIPRO_KEY_LABEL = "メディプロ";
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
  return { live: creditLive() || trial, trial };
}

/** 画面が料金と、クレジットの運用が始まっているかを知るため。 */
export const getCreditConfig = onCall<
  void,
  Promise<{
    live: boolean;
    trial: boolean;
    stepPrices: Record<AiTier, Record<AiStep, number>>;
    /** サロンが自分のAIのキーで使えるとき、その会社とモデル（このときクレジットは使わない）。 */
    ownAi: { provider: string; standardModel: string; proModel: string; borrowedFrom: string | null } | null;
  }>
>({ region: REGION, secrets: [stripeSecretKey, mediproOpenAiKey] }, async (request) => {
  const m = await loadMember(request.auth?.uid);
  const { live, trial } = await liveFor(m.salonId);
  const mine = await usableSalonAi(m.salonId, false);
  let ownAi: { provider: string; standardModel: string; proModel: string; borrowedFrom: string | null } | null = null;
  const mineAi = mine ? ownAiOf(mine.doc) : null;
  if (mineAi) ownAi = { ...mineAi, borrowedFrom: null };
  else if (m.isAdmin && secretValue(mediproOpenAiKey)) {
    // 管理者（メディプロ）は、メディプロのキーで使う（salonAi.ts の resolveAiRoute と同じ決め方）。
    ownAi = {
      provider: "openai",
      standardModel: process.env.OPENAI_VISION_MODEL || "gpt-6-luna",
      proModel: proModel().model,
      borrowedFrom: MEDIPRO_KEY_LABEL,
    };
  } else if (m.isAdmin) {
    const borrowed = await usableSalonAi(m.salonId, true);
    const b = borrowed ? ownAiOf(borrowed.doc) : null;
    if (b) ownAi = { ...b, borrowedFrom: borrowed?.borrowedFrom ?? null };
  }
  return { live, trial, stepPrices: STEP_PRICE_YEN, ownAi };
});

/** 試しのクレジットの明細を1件足す（残高も合わせる）。 */
async function addTrialEntry(salonId: string, m: Member, amount: number, note: string): Promise<number> {
  const db = getFirestore();
  const accountRef = db.doc(`creditAccounts/${salonId}`);
  const ledgerRef = db.collection("creditLedger").doc();
  return db.runTransaction(async (tx) => {
    const account = await tx.get(accountRef);
    const now = (account.data()?.balance as number | undefined) ?? 0;
    const after = amount === -Infinity ? 0 : now + amount;
    const delta = after - now;
    tx.set(accountRef, { balance: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (delta !== 0) {
      tx.set(ledgerRef, {
        salonId,
        type: "adjust",
        amount: delta,
        balanceAfter: after,
        at: FieldValue.serverTimestamp(),
        byUid: m.uid,
        byName: m.name,
        note,
        trial: true,
      });
    }
    return after;
  });
}

/**
 * 試しのサロンにする・やめる（管理者だけ）。始めるとダミーの 1,000円分を入れる（残高が1,000円より少ないとき、1,000円まで）。
 * やめると、残高を0に戻す（ダミーのクレジットを残さない）。
 */
export const setSalonCreditTrial = onCall<
  { salonId: string; on: boolean },
  Promise<{ trial: boolean; balance: number }>
>({ region: REGION }, async (request) => {
  const m = await loadMember(request.auth?.uid);
  const me = await getFirestore().doc(`staff/${m.uid}`).get();
  if (me.data()?.role !== "admin") throw new HttpsError("permission-denied", "試しの設定は管理者だけができます。");
  const salonId = String(request.data?.salonId ?? "");
  const on = request.data?.on === true;
  const salonRef = getFirestore().doc(`salons/${salonId}`);
  const salon = await salonRef.get();
  if (!salonId || !salon.exists) throw new HttpsError("not-found", "サロンが見つかりません。");
  await salonRef.set({ creditTrial: on, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  let balance: number;
  if (on) {
    const account = await getFirestore().doc(`creditAccounts/${salonId}`).get();
    const now = (account.data()?.balance as number | undefined) ?? 0;
    balance =
      now < TRIAL_START_YEN
        ? await addTrialEntry(salonId, m, TRIAL_START_YEN - now, "試しのはじめのクレジット（ダミー）")
        : now;
  } else {
    balance = await addTrialEntry(salonId, m, -Infinity, "試しを終えたので0に戻しました（ダミー）");
  }
  return { trial: on, balance };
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
    await addTrialEntry(salonId, m, amount, "ダミーのチャージ（お金は動いていません）");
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
  { kind: ProKind; tier?: AiTier; step?: AiStep },
  Promise<{ proExamId: string; balance: number; price: number; tier: AiTier; step: AiStep }>
>(
  { region: REGION },
  async (request) => {
    const m = await loadMember(request.auth?.uid);
    const salonId = requireSalon(m);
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
      const account = await tx.get(accountRef);
      const now = (account.data()?.balance as number | undefined) ?? 0;
      if (now < price) {
        throw new HttpsError(
          "resource-exhausted",
          `クレジットが足りません（残り${now.toLocaleString()}円、${tier === "pro" ? "高精度" : "標準"}の${STEP_LABEL[step]}は${price}円）。チャージしてください。`,
        );
      }
      const after = now - price;
      tx.set(accountRef, { balance: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.set(examRef, {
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
    if (!snap.exists || !d || d.uid !== uid) throw new HttpsError("permission-denied", "高精度の引換券が正しくありません。");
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
      const account = await tx.get(accountRef);
      const after = ((account.data()?.balance as number | undefined) ?? 0) + d.price;
      tx.set(accountRef, { balance: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.update(examRef, { refunded: true });
      tx.set(db.collection("creditLedger").doc(), {
        salonId: d.salonId,
        type: "refund",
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
