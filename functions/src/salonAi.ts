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
  aiOwner,
  readOwnerAi,
  type AiOwner,
  type SalonAiDoc,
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

type SettingsTarget = { scope?: "company" | "salon"; salonId?: string };

async function settingsOwner(who: Who, target: SettingsTarget | undefined): Promise<AiOwner> {
  // 旧画面の管理者による店舗宛ての書き込みも拒否する。
  if (who.role === "admin" && target?.scope === "company" && target.salonId === undefined)
    return aiOwner(true, null);
  if (who.role === "manager" && target?.scope !== "company" && who.salonId &&
      target?.salonId === who.salonId && (target.scope === "salon" || target.scope === undefined))
    return aiOwner(false, who.salonId);
  throw new HttpsError("permission-denied", "このアカウントでは指定のAI設定を操作できません。画面を更新してください。");
}

function serverKey() {
  const key = openAiApiKey.value()?.trim();
  return key && key.toLowerCase() !== "none" ? key : "";
}

function isProvider(v: unknown): v is Provider {
  return typeof v === "string" && (PROVIDERS as string[]).includes(v);
}

export type SalonAiView = {
  salonId: string | null;
  scope: "company" | "salon";
  systemDefault: boolean;
  provider: Provider | null;
  standardModel: string | null;
  proModel: string | null;
  geminiPaid: boolean;
  /** 登録してあるキー（末尾4文字と、登録した日・人だけ。キーそのものは返さない）。 */
  keys: Partial<Record<Provider, { last4: string; at: number; byName: string }>>;
  ready: boolean;
  defaults: Record<Provider, { standard: string; pro: string }>;
};

function view(owner: AiOwner, doc: SalonAiDoc | null): SalonAiView {
  const keys: SalonAiView["keys"] = {};
  for (const p of PROVIDERS) {
    const k = doc?.keys?.[p];
    if (k) keys[p] = { last4: k.last4, at: k.at, byName: k.byName };
  }
  return {
    salonId: owner.id,
    scope: owner.company ? "company" : "salon",
    systemDefault: owner.company && !doc && Boolean(serverKey()),
    provider: doc?.provider ?? null,
    standardModel: doc?.standardModel ?? null,
    proModel: doc?.proModel ?? null,
    geminiPaid: doc?.geminiPaid === true,
    keys,
    ready: ownAiOf(doc) !== null,
    defaults: DEFAULT_MODELS,
  };
}

export const getSalonAi = onCall<SettingsTarget, Promise<SalonAiView>>({ region: REGION, secrets: [openAiApiKey] }, async (request) => {
  const who = await loadWho(request.auth?.uid);
  const owner = await settingsOwner(who, request.data);
  return view(owner, await readOwnerAi(owner));
});

/**
 * 会社を選ぶ・キーを登録する・モデルを選ぶ。キーを渡したときは、その会社にモデルの一覧を問い合わせて、使えるキーか確かめてから保存する。
 */
export const saveSalonAi = onCall<
  SettingsTarget & {
    provider: Provider;
    apiKey?: string;
    standardModel?: string;
    proModel?: string;
    geminiPaid?: boolean;
  },
  Promise<{ settings: SalonAiView; models: string[] }>
>({ region: REGION, secrets: [aiKeyEncryptionKey] }, async (request) => {
  const who = await loadWho(request.auth?.uid);
  const owner = await settingsOwner(who, request.data);
  const provider = request.data?.provider;
  if (!isProvider(provider)) throw new HttpsError("invalid-argument", "AIの会社を選んでください。");
  const ref = getFirestore().doc(owner.path);
  const before = (await readOwnerAi(owner)) ?? {};
  const update: Record<string, unknown> = { provider, updatedAt: FieldValue.serverTimestamp() };

  let models: string[] = [];
  let storedKey: Record<string, unknown> | null = null;
  const apiKey = typeof request.data?.apiKey === "string" ? request.data.apiKey.trim() : "";
  if (apiKey) {
    if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) {
      throw new HttpsError("invalid-argument", "キーの形が正しくありません。コピーしたキーをそのまま貼ってください。");
    }
    if (provider === "gemini" && request.data.geminiPaid !== true)
      throw new HttpsError("failed-precondition", "有料のプロジェクトであることを確認してください。");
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
    if (!check.ok) throw new HttpsError("failed-precondition", "接続を確認できません。設定は変更していません。");
    models = check.models;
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

  // ネストしたキーと利用会社を同時に切り替え、監査ログと一緒に確定する。
  if (storedKey) update.keys = { [provider]: storedKey };
  const batch = getFirestore().batch();
  batch.set(ref, update, { merge: true });
  batch.set(getFirestore().collection("auditLogs").doc(), {
    actorUid: who.uid,
    actorName: who.name,
    salonIds: owner.company ? [] : [owner.id],
    at: FieldValue.serverTimestamp(),
    action: apiKey ? "salon.aiKey" : "salon.aiSettings",
    targetType: owner.company ? "company" : "salon",
    targetId: owner.id ?? "medipro",
    detail: `provider=${provider} standard=${String(update.standardModel)} pro=${String(update.proModel)}${apiKey ? ` key=…${apiKey.slice(-4)}` : ""}`,
  });
  await batch.commit();
  return { settings: view(owner, await readOwnerAi(owner)), models };
});

export const removeSalonAiKey = onCall<SettingsTarget & { provider: Provider }, Promise<SalonAiView>>(
  { region: REGION },
  async (request) => {
    const who = await loadWho(request.auth?.uid);
    const owner = await settingsOwner(who, request.data);
    const provider = request.data?.provider;
    if (!isProvider(provider)) throw new HttpsError("invalid-argument", "AIの会社を選んでください。");
    const ref = getFirestore().doc(owner.path);
    const batch = getFirestore().batch();
    batch.update(ref, { [`keys.${provider}`]: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
    batch.set(getFirestore().collection("auditLogs").doc(), {
      actorUid: who.uid,
      actorName: who.name,
      salonIds: owner.company ? [] : [owner.id],
      at: FieldValue.serverTimestamp(),
      action: "salon.aiKeyRemove",
      targetType: owner.company ? "company" : "salon",
      targetId: owner.id ?? "medipro",
      detail: `provider=${provider}`,
    });
    await batch.commit();
    return view(owner, await readOwnerAi(owner));
  },
);

export const listSalonAiModels = onCall<SettingsTarget & { provider: Provider }, Promise<{ models: string[] }>>(
  { region: REGION, secrets: [aiKeyEncryptionKey, openAiApiKey] },
  async (request) => {
    const who = await loadWho(request.auth?.uid);
    const owner = await settingsOwner(who, request.data);
    const provider = request.data?.provider;
    if (!isProvider(provider)) throw new HttpsError("invalid-argument", "AIの会社を選んでください。");
    const doc = await readOwnerAi(owner);
    const stored = doc?.keys?.[provider];
    const key = stored ? decryptKey(stored.enc) : owner.company && !doc && provider === "openai" ? serverKey() : "";
    if (!key) throw new HttpsError("failed-precondition", "登録済みのキーがありません。");
    const res = await listModels(provider, key);
    if (!res.ok) throw new HttpsError("failed-precondition", `${PROVIDER_LABEL[provider]}からモデルの一覧を取れませんでした。キーを確かめてください。`);
    return { models: res.models };
  },
);

/** 管理者は自社専用。店舗は自店のキー、または購入済みクレジットの経路だけを使う。 */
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
  const owner = await aiOwner(isAdmin, who.salonId);
  const doc = await readOwnerAi(owner);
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
  const mediproKey = serverKey();
  if (!mediproKey) return null;
  if (owner.company) {
    if (doc) return null;
    return { route: mediproRoute(mediproKey, tier === "pro", args.step), own: false, tier, pro: null };
  }
  const pro = await takeProCall(args.uid, args.proExamId, owner.id, args.kind, args.step);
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
