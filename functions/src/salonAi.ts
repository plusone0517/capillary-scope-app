// サロンのAIの設定（キー・会社・推奨と高機能のモデル）と、AIを呼ぶときの行き先の決め方。
// 2026-12-01、ユーザーの決定：キーはサロンごとに1つ（管理者かサロンの責任者が登録）。
// キーの無いサロンは、クレジット（メディプロのキー）を使うときだけAIを使える。

import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  aiKeyEncryptionKey,
  type AiRoute,
  decryptKey,
  DEFAULT_MODELS,
  encryptKey,
  listModels,
  ownAiOf,
  PROVIDER_LABEL,
  PROVIDERS,
  type Provider,
  readSalonAi,
  type SalonAiDoc,
  usableSalonAi,
} from "./aiProviders";
import { type AiStep, type AiTier, type ProKind, proModel, takeProCall } from "./credits";

const REGION = "asia-northeast1";
const openAiApiKey = defineSecret("OPENAI_API_KEY");

type Who = { uid: string; name: string; role: "admin" | "manager" | "staff"; salonId: string | null };

async function loadWho(uid: string | undefined): Promise<Who> {
  if (!uid) throw new HttpsError("unauthenticated", "ログインが必要です。");
  const snap = await getFirestore().doc(`staff/${uid}`).get();
  const d = snap.data();
  if (!snap.exists || d?.active !== true) throw new HttpsError("permission-denied", "スタッフ登録がありません。");
  return {
    uid,
    name: typeof d.displayName === "string" && d.displayName ? d.displayName : typeof d.email === "string" ? d.email : "",
    role: d.role === "admin" || d.role === "manager" ? d.role : "staff",
    salonId: typeof d.salonId === "string" && d.salonId ? d.salonId : null,
  };
}

/** そのサロンの設定を見てよいか（管理者は全部、ほかは自分のサロンだけ）。変えてよいのは管理者と、そのサロンの責任者。 */
function targetSalon(who: Who, requested: unknown, forWrite: boolean): string {
  const salonId = typeof requested === "string" && requested ? requested : who.salonId;
  if (!salonId) throw new HttpsError("failed-precondition", "サロンを選んでください。");
  if (who.role !== "admin" && salonId !== who.salonId) throw new HttpsError("permission-denied", "ほかのサロンの設定は見られません。");
  if (forWrite && who.role === "staff") throw new HttpsError("permission-denied", "AIの設定は、サロンの責任者か管理者が変えられます。");
  return salonId;
}

function isProvider(v: unknown): v is Provider {
  return typeof v === "string" && (PROVIDERS as string[]).includes(v);
}

export type SalonAiView = {
  salonId: string;
  provider: Provider | null;
  standardModel: string | null;
  proModel: string | null;
  geminiPaid: boolean;
  /** 登録してあるキー（末尾4文字と、登録した日・人だけ。キーそのものは返さない）。 */
  keys: Partial<Record<Provider, { last4: string; at: number; byName: string }>>;
  ready: boolean;
  defaults: Record<Provider, { standard: string; pro: string }>;
};

function view(salonId: string, doc: SalonAiDoc | null): SalonAiView {
  const keys: SalonAiView["keys"] = {};
  for (const p of PROVIDERS) {
    const k = doc?.keys?.[p];
    if (k) keys[p] = { last4: k.last4, at: k.at, byName: k.byName };
  }
  return {
    salonId,
    provider: doc?.provider ?? null,
    standardModel: doc?.standardModel ?? null,
    proModel: doc?.proModel ?? null,
    geminiPaid: doc?.geminiPaid === true,
    keys,
    ready: ownAiOf(doc) !== null,
    defaults: DEFAULT_MODELS,
  };
}

export const getSalonAi = onCall<{ salonId?: string }, Promise<SalonAiView>>({ region: REGION }, async (request) => {
  const who = await loadWho(request.auth?.uid);
  const salonId = targetSalon(who, request.data?.salonId, false);
  return view(salonId, await readSalonAi(salonId));
});

/**
 * 会社を選ぶ・キーを登録する・モデルを選ぶ。キーを渡したときは、その会社にモデルの一覧を問い合わせて、使えるキーか確かめてから保存する。
 */
export const saveSalonAi = onCall<
  {
    salonId?: string;
    provider: Provider;
    apiKey?: string;
    standardModel?: string;
    proModel?: string;
    geminiPaid?: boolean;
  },
  Promise<{ settings: SalonAiView; models: string[] }>
>({ region: REGION, secrets: [aiKeyEncryptionKey] }, async (request) => {
  const who = await loadWho(request.auth?.uid);
  const salonId = targetSalon(who, request.data?.salonId, true);
  const provider = request.data?.provider;
  if (!isProvider(provider)) throw new HttpsError("invalid-argument", "AIの会社を選んでください。");
  const ref = getFirestore().doc(`salonAi/${salonId}`);
  const before = (await readSalonAi(salonId)) ?? {};
  const update: Record<string, unknown> = { provider, updatedAt: FieldValue.serverTimestamp() };

  let models: string[] = [];
  let storedKey: Record<string, unknown> | null = null;
  const apiKey = typeof request.data?.apiKey === "string" ? request.data.apiKey.trim() : "";
  if (apiKey) {
    if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) {
      throw new HttpsError("invalid-argument", "キーの形が正しくありません。コピーしたキーをそのまま貼ってください。");
    }
    const check = await listModels(provider, apiKey);
    if (!check.ok) {
      throw new HttpsError(
        "failed-precondition",
        check.status === 401 || check.status === 403 || check.status === 400
          ? `${PROVIDER_LABEL[provider]}がこのキーを受け付けませんでした。キーを確かめてください。`
          : `${PROVIDER_LABEL[provider]}につながりませんでした。時間をおいてもう一度お試しください。`,
      );
    }
    models = check.models;
    storedKey = { enc: encryptKey(apiKey), last4: apiKey.slice(-4), at: Date.now(), byName: who.name };
  } else if (before.keys?.[provider]) {
    const check = await listModels(provider, decryptKey(before.keys[provider]!.enc));
    if (check.ok) models = check.models;
  }
  if (!apiKey && !before.keys?.[provider]) {
    throw new HttpsError("failed-precondition", `${PROVIDER_LABEL[provider]}のキーを貼ってください。`);
  }

  // モデル：渡されたものを使う。会社を変えたときは、その会社の初めの選択に戻す。
  const changed = before.provider !== provider;
  const clean = (v: unknown) => (typeof v === "string" && /^[\w.:\-/]{2,100}$/.test(v.trim()) ? v.trim() : null);
  update.standardModel = clean(request.data?.standardModel) ?? (changed ? DEFAULT_MODELS[provider].standard : before.standardModel ?? DEFAULT_MODELS[provider].standard);
  update.proModel = clean(request.data?.proModel) ?? (changed ? DEFAULT_MODELS[provider].pro : before.proModel ?? DEFAULT_MODELS[provider].pro);
  if (typeof request.data?.geminiPaid === "boolean") update.geminiPaid = request.data.geminiPaid;
  if (provider === "gemini" && (update.geminiPaid ?? before.geminiPaid) !== true) {
    throw new HttpsError("failed-precondition", "Gemini は、支払いを登録したキーだけ使えます（無料の枠では、送った画像が Google の製品の改善に使われるため）。確かめてチェックを入れてください。");
  }

  await ref.set(update, { merge: true });
  // set は「keys.openai」のような点つきの名前を、入れ子にせずそのまま項目名にするので、キーは update で入れる。
  if (storedKey) await ref.update({ [`keys.${provider}`]: storedKey });
  await getFirestore().collection("auditLogs").add({
    actorUid: who.uid,
    actorName: who.name,
    salonIds: [salonId],
    at: FieldValue.serverTimestamp(),
    action: apiKey ? "salon.aiKey" : "salon.aiSettings",
    targetType: "salon",
    targetId: salonId,
    detail: `provider=${provider} standard=${String(update.standardModel)} pro=${String(update.proModel)}${apiKey ? ` key=…${apiKey.slice(-4)}` : ""}`,
  });
  return { settings: view(salonId, await readSalonAi(salonId)), models };
});

export const removeSalonAiKey = onCall<{ salonId?: string; provider: Provider }, Promise<SalonAiView>>(
  { region: REGION },
  async (request) => {
    const who = await loadWho(request.auth?.uid);
    const salonId = targetSalon(who, request.data?.salonId, true);
    const provider = request.data?.provider;
    if (!isProvider(provider)) throw new HttpsError("invalid-argument", "AIの会社を選んでください。");
    const ref = getFirestore().doc(`salonAi/${salonId}`);
    await ref.set({ updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    await ref.update({ [`keys.${provider}`]: FieldValue.delete() });
    await getFirestore().collection("auditLogs").add({
      actorUid: who.uid,
      actorName: who.name,
      salonIds: [salonId],
      at: FieldValue.serverTimestamp(),
      action: "salon.aiKeyRemove",
      targetType: "salon",
      targetId: salonId,
      detail: `provider=${provider}`,
    });
    return view(salonId, await readSalonAi(salonId));
  },
);

export const listSalonAiModels = onCall<{ salonId?: string; provider: Provider }, Promise<{ models: string[] }>>(
  { region: REGION, secrets: [aiKeyEncryptionKey] },
  async (request) => {
    const who = await loadWho(request.auth?.uid);
    const salonId = targetSalon(who, request.data?.salonId, true);
    const provider = request.data?.provider;
    if (!isProvider(provider)) throw new HttpsError("invalid-argument", "AIの会社を選んでください。");
    const doc = await readSalonAi(salonId);
    const stored = doc?.keys?.[provider];
    if (!stored) return { models: [] };
    const res = await listModels(provider, decryptKey(stored.enc));
    if (!res.ok) throw new HttpsError("failed-precondition", `${PROVIDER_LABEL[provider]}からモデルの一覧を取れませんでした。キーを確かめてください。`);
    return { models: res.models };
  },
);

/**
 * AIを呼ぶ行き先を決める。
 * - サロンのキーがあれば、そのキー（クレジットは使わない）。tier は画面で選んだ「推奨／高機能」。
 * - 管理者（メディプロ）は、自分のサロンにキーが無ければ、メディプロのキー（OpenAI）をクレジットなしで使う。
 *   メディプロのキーも無ければ、キーを登録したサロンのキーを借りる。
 * - ほかは、メディプロのキー（OpenAI）とクレジットの引換券。引換券が無ければ使えない。
 * 戻り値が null のときは、メディプロのキーが設定されていない（configured: false を返す）。
 */
export async function resolveAiRoute(args: {
  uid: string | undefined;
  kind: ProKind;
  step: AiStep;
  tier: unknown;
  proExamId: unknown;
}): Promise<{ route: AiRoute; own: boolean; tier: AiTier; pro: { id: string; tier: AiTier } | null } | null> {
  const who = await loadWho(args.uid);
  const isAdmin = who.role === "admin";
  const tier: AiTier = args.tier === "pro" ? "pro" : "standard";
  let mediproKey = "";
  try {
    mediproKey = openAiApiKey.value();
  } catch {
    mediproKey = "";
  }
  // 自分のサロンのキーがあれば、それを使う。
  let usable = await usableSalonAi(who.salonId, false);
  // 管理者（メディプロ）は、自分のサロンにキーが無ければ、メディプロのキーを使う（クレジットは使わない）。
  if (!usable && isAdmin && mediproKey) {
    return { route: mediproRoute(mediproKey, tier === "pro", args.step), own: false, tier, pro: null };
  }
  // メディプロのキーも無い管理者は、キーを登録したサロンのキーを借りる。
  if (!usable && isAdmin) usable = await usableSalonAi(who.salonId, true);
  const doc = usable?.doc ?? null;
  const own = ownAiOf(doc);
  if (own && doc?.keys?.[own.provider]) {
    const apiKey = decryptKey(doc.keys[own.provider]!.enc);
    const model = tier === "pro" ? own.proModel : own.standardModel;
    const effort =
      args.step === "analysis"
        ? tier === "pro"
          ? proModel().effort
          : process.env.OPENAI_VISION_EFFORT || "medium"
        : tier === "pro"
          ? proModel().textEffort
          : "low";
    return { route: { provider: own.provider, apiKey, model, effort }, own: true, tier, pro: null };
  }

  // メディプロのキー＋クレジット。
  if (!mediproKey) return null;
  const pro = await takeProCall(args.uid, args.proExamId, args.kind, args.step);
  if (!pro) {
    throw new HttpsError(
      "failed-precondition",
      "このサロンはAIのキーが登録されていません。管理 › AIの設定 で、ChatGPT・Gemini・Claude のどれかのキーを登録してください。",
    );
  }
  return { route: mediproRoute(mediproKey, pro.tier === "pro", args.step), own: false, tier: pro.tier, pro };
}

/** メディプロのキー（OpenAI）で呼ぶときのモデルと考える深さ。 */
function mediproRoute(apiKey: string, high: boolean, step: AiStep): AiRoute {
  const model =
    step === "analysis"
      ? high
        ? proModel().model
        : process.env.OPENAI_VISION_MODEL || "gpt-6-luna"
      : high
        ? proModel().model
        : process.env.OPENAI_TEXT_MODEL || "gpt-6-luna";
  const effort =
    step === "analysis"
      ? high
        ? proModel().effort
        : process.env.OPENAI_VISION_EFFORT || "medium"
      : high
        ? proModel().textEffort
        : "low";
  return { provider: "openai", apiKey, model, effort };
}
