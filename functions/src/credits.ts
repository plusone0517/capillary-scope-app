/**
 * クレジット（前払い）と高精度の解析（2026-11-30、ユーザーの指示）。
 *
 * - サロンごとに残高を持つ（creditAccounts/{salonId}）。1クレジット＝1円。
 * - チャージは Stripe のカード決済（Checkout）。1,000円単位。カード番号はこのシステムに入らない。
 *   支払いが済むと Stripe から stripeWebhook に知らせが届き、残高を足す（同じ支払いを2回足さない）。
 * - 高精度の解析は検査1回 PRO_PRICE_YEN 円。startProExam で残高から引き、引換券（proExams/{id}）を渡す。
 *   画像の解析（analyzeImagePatterns / analyzeSiteImage）は、引換券があるときだけ上位のモデルで動く。
 *   1枚も解析できなかった回は refundProExam で戻す。
 * - 残高・明細・引換券は、Functions だけが書く（ルールで画面からの書き込みを止めてある）。
 * - Stripe のキーが入っていない（未設定・"none"）あいだは { configured: false } を返す。
 */

import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import Stripe from "stripe";

const REGION = "asia-northeast1";

/** 高精度の解析1回（検査1回）の値段（円＝クレジット）。 */
export const PRO_PRICE_YEN = 200;
/** チャージできる額（円）。1,000円単位。 */
export const CHARGE_STEP_YEN = 1000;
export const CHARGE_MIN_YEN = 1000;
export const CHARGE_MAX_YEN = 100000;
/** 高精度の引換券が使える時間（ミリ秒）と、解析できる画像の数（撮り直し・送り直しの分を含む）。 */
const PRO_EXAM_TTL_MS = 30 * 60 * 1000;
const PRO_EXAM_MAX_CALLS: Record<ProKind, number> = { capillary: 7, skin: 5, scalp: 5 };

export type ProKind = "capillary" | "skin" | "scalp";

/** 高精度で使うモデルと考える深さ（環境変数で変えられる）。 */
export function proModel(): { model: string; effort: string } {
  return {
    model: process.env.OPENAI_PRO_MODEL || "gpt-6.2-sol",
    effort: process.env.OPENAI_PRO_EFFORT || "low",
  };
}

export const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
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
  const key = secretValue(stripeSecretKey);
  if (!key) return { configured: false, url: null };

  const origin = RETURN_ORIGINS.includes(String(request.data?.returnOrigin)) ? String(request.data?.returnOrigin) : RETURN_ORIGINS[0];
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

export const startProExam = onCall<{ kind: ProKind }, Promise<{ proExamId: string; balance: number; price: number }>>(
  { region: REGION },
  async (request) => {
    const m = await loadMember(request.auth?.uid);
    const salonId = requireSalon(m);
    const kind = request.data?.kind;
    if (kind !== "capillary" && kind !== "skin" && kind !== "scalp") {
      throw new HttpsError("invalid-argument", "検査の種類が必要です。");
    }
    const db = getFirestore();
    const accountRef = db.doc(`creditAccounts/${salonId}`);
    const examRef = db.collection("proExams").doc();
    const ledgerRef = db.collection("creditLedger").doc();
    const balance = await db.runTransaction(async (tx) => {
      const account = await tx.get(accountRef);
      const now = (account.data()?.balance as number | undefined) ?? 0;
      if (now < PRO_PRICE_YEN) {
        throw new HttpsError(
          "resource-exhausted",
          `クレジットが足りません（残り${now.toLocaleString()}円、高精度の解析は1回${PRO_PRICE_YEN}円）。チャージしてください。`,
        );
      }
      const after = now - PRO_PRICE_YEN;
      tx.set(accountRef, { balance: after, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.set(examRef, {
        salonId,
        uid: m.uid,
        kind,
        price: PRO_PRICE_YEN,
        createdAt: Date.now(),
        expiresAt: Date.now() + PRO_EXAM_TTL_MS,
        calls: 0,
        maxCalls: PRO_EXAM_MAX_CALLS[kind],
        succeeded: false,
        refunded: false,
        ledgerId: ledgerRef.id,
      });
      tx.set(ledgerRef, {
        salonId,
        type: "use",
        amount: -PRO_PRICE_YEN,
        balanceAfter: after,
        at: FieldValue.serverTimestamp(),
        byUid: m.uid,
        byName: m.name,
        kind,
        proExamId: examRef.id,
        model: proModel().model,
      });
      return after;
    });
    return { proExamId: examRef.id, balance, price: PRO_PRICE_YEN };
  },
);

/**
 * 解析の前に呼ぶ。引換券が使えるなら、使った回数を1つ増やして上位のモデルを返す。
 * 引換券が無いときは null（ふつうの解析）。使えない引換券はエラー（勝手にふつうの解析にしない）。
 */
export async function takeProCall(uid: string | undefined, proExamId: unknown, kind: ProKind): Promise<{ id: string } | null> {
  if (proExamId === undefined || proExamId === null || proExamId === "") return null;
  if (typeof proExamId !== "string" || !uid) throw new HttpsError("invalid-argument", "高精度の引換券が正しくありません。");
  const ref = getFirestore().doc(`proExams/${proExamId}`);
  await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.data();
    if (!snap.exists || !d || d.uid !== uid) throw new HttpsError("permission-denied", "高精度の引換券が正しくありません。");
    if (d.kind !== kind) throw new HttpsError("invalid-argument", "この検査の引換券ではありません。");
    if (d.refunded) throw new HttpsError("failed-precondition", "この高精度の解析は、取り消し済みです。");
    if (Date.now() > d.expiresAt) throw new HttpsError("deadline-exceeded", "高精度の解析の時間（30分）が過ぎました。もう一度始めてください。");
    if (d.calls >= d.maxCalls) throw new HttpsError("resource-exhausted", "この検査で高精度に解析できる枚数を超えました。");
    tx.update(ref, { calls: FieldValue.increment(1) });
  });
  return { id: proExamId };
}

/** 1枚でも解析できたら、その回は使ったことにする（取り消しで戻さない）。 */
export async function markProSuccess(pro: { id: string } | null): Promise<void> {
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
        proExamId: id,
        note: "解析できなかったため戻しました",
      });
      return { refunded: true, balance: after };
    });
  },
);
