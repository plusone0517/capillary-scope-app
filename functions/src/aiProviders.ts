// AIの会社ごとの呼び出しをそろえる（2026-12-01、ユーザーの指示「APIキーをユーザーに登録してもらう。
// Gemini・Claude・ChatGPT から選んで、推奨バージョンと高機能バージョンに設定できるように」）。
//
// - サロンが自分のキーを登録していれば、そのキー・その会社・そのサロンが選んだモデルで呼ぶ（費用はサロンの請求）。
// - 登録が無ければ、メディプロのキー（OpenAI）とクレジットで呼ぶ（credits.ts）。
// - キーは AES-256-GCM で暗号化して salonAi/{salonId} に置く。読めるのは Functions だけ（ルールの最後の全面拒否）。
//   暗号の鍵は Secret Manager の AI_KEY_ENCRYPTION_KEY（デプロイのワークフローが無ければ作る）。
//
// 各社のデータの扱い（2026-12-01 に公開資料で確かめた）：
// - OpenAI：API で送った内容は学習に使わない（既定）。不正の監視のため最長30日保存。
// - Google Gemini：支払いを登録した使い方（Paid Services）なら製品の改善に使わない。無料の枠は改善に使う。
//   また規約で「診療の場での利用・医療の助言」を禁じている（ai.google.dev/terms、2026-03-23 版）。
// - Anthropic：商用の規約で、送った内容をモデルの学習に使わない。原則30日以内に消す（規約違反の疑いは90日）。

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { defineSecret } from "firebase-functions/params";
import { HttpsError } from "firebase-functions/v2/https";

export type Provider = "openai" | "gemini" | "anthropic";
export const PROVIDERS: Provider[] = ["openai", "gemini", "anthropic"];
export const PROVIDER_LABEL: Record<Provider, string> = {
  openai: "ChatGPT（OpenAI）",
  gemini: "Gemini（Google）",
  anthropic: "Claude（Anthropic）",
};

/** はじめに選んでおく「推奨」と「高機能」（サロンが変えられる）。2026-12-01 時点。 */
export const DEFAULT_MODELS: Record<Provider, { standard: string; pro: string }> = {
  openai: { standard: "gpt-6-luna", pro: "gpt-6.2-sol" },
  // 安定版（stable）のもの。プレビュー版は本番に向かないため既定にしない。
  gemini: { standard: "gemini-2.5-flash", pro: "gemini-2.5-pro" },
  anthropic: { standard: "claude-sonnet-5-5", pro: "claude-opus-5-5" },
};

export const aiKeyEncryptionKey = defineSecret("AI_KEY_ENCRYPTION_KEY");

function masterKey(): Buffer {
  let raw = "";
  try {
    raw = aiKeyEncryptionKey.value();
  } catch {
    raw = "";
  }
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== 32) throw new HttpsError("failed-precondition", "キーを守る設定がまだ済んでいません。管理者にお伝えください。");
  return key;
}

export type EncryptedKey = { iv: string; tag: string; data: string };

export function encryptKey(plain: string): EncryptedKey {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

export function decryptKey(enc: EncryptedKey): string {
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(enc.iv, "base64"));
  decipher.setAuthTag(Buffer.from(enc.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(enc.data, "base64")), decipher.final()]).toString("utf8");
}

export type AiImage = { mimeType: string; base64: string };

export type AiRoute = {
  provider: Provider;
  apiKey: string;
  model: string;
  /** OpenAI の推論系モデルの考える深さ（none / low / medium / high）。ほかの会社では使わない。 */
  effort?: string;
};

export type AiCall = {
  system: string;
  text: string;
  images?: AiImage[];
  /** 返す文の長さの上限（Anthropic で必須）。 */
  maxTokens?: number;
};

/** 会社の返事。ok のとき content は JSON の文字列（取り出したもの）。 */
export type AiResult = { ok: true; content: string } | { ok: false; status: number; detail: string };

const OPENAI_REASONING = /^(gpt-5|gpt-6|o\d)/i;

async function callOpenAi(route: AiRoute, call: AiCall): Promise<AiResult> {
  const content: unknown[] = [{ type: "text", text: call.text }];
  for (const img of call.images ?? []) {
    content.push({ type: "image_url", image_url: { url: `data:${img.mimeType};base64,${img.base64}` } });
  }
  const reasoning = OPENAI_REASONING.test(route.model);
  const send = (effort: string | null) =>
    fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${route.apiKey}` },
      body: JSON.stringify({
        model: route.model,
        ...(reasoning ? (effort ? { reasoning_effort: effort } : {}) : { temperature: 0.2 }),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: call.system },
          { role: "user", content },
        ],
      }),
    });
  // 考える深さをモデルが受け付けないとき（400）は、none → 指定なし の順に1回ずつ送り直す。
  let res = await send(reasoning ? route.effort ?? "low" : null);
  if (reasoning && res.status === 400) {
    if ((route.effort ?? "low") !== "none") res = await send("none");
    if (res.status === 400) res = await send(null);
  }
  if (!res.ok) return { ok: false, status: res.status, detail: (await res.text()).slice(0, 300) };
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content;
  return typeof text === "string" ? { ok: true, content: text } : { ok: false, status: 502, detail: "no content" };
}

async function callGemini(route: AiRoute, call: AiCall): Promise<AiResult> {
  const parts: unknown[] = [{ text: call.text }];
  for (const img of call.images ?? []) parts.push({ inline_data: { mime_type: img.mimeType, data: img.base64 } });
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(route.model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": route.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: call.system }] },
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    },
  );
  if (!res.ok) return { ok: false, status: res.status, detail: (await res.text()).slice(0, 300) };
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  return text ? { ok: true, content: extractJson(text) } : { ok: false, status: 502, detail: "no content" };
}

async function callAnthropic(route: AiRoute, call: AiCall): Promise<AiResult> {
  const content: unknown[] = [];
  for (const img of call.images ?? []) {
    content.push({ type: "image", source: { type: "base64", media_type: img.mimeType, data: img.base64 } });
  }
  content.push({ type: "text", text: `${call.text}\n\n返事は、決められた形の JSON だけにしてください（前後に文章を付けない）。` });
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": route.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: route.model,
      max_tokens: call.maxTokens ?? 4000,
      system: call.system,
      messages: [{ role: "user", content }],
    }),
  });
  if (!res.ok) return { ok: false, status: res.status, detail: (await res.text()).slice(0, 300) };
  const data = (await res.json()) as { content?: { type?: string; text?: string }[] };
  const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  return text ? { ok: true, content: extractJson(text) } : { ok: false, status: 502, detail: "no content" };
}

/** 文の中から JSON の部分（最初の { から最後の } まで）を取り出す。 */
export function extractJson(text: string): string {
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  return s >= 0 && e > s ? text.slice(s, e + 1) : text;
}

/** どの会社でも同じ形で呼ぶ。JSON の文字列を返す。 */
export async function callAi(route: AiRoute, call: AiCall): Promise<AiResult> {
  try {
    if (route.provider === "gemini") return await callGemini(route, call);
    if (route.provider === "anthropic") return await callAnthropic(route, call);
    return await callOpenAi(route, call);
  } catch (e) {
    return { ok: false, status: 0, detail: e instanceof Error ? e.message : String(e) };
  }
}

/** 会社の返事の失敗を、スタッフに分かる言葉にする。 */
export function aiFailure(route: AiRoute, r: { status: number }, own: boolean): HttpsError {
  const who = PROVIDER_LABEL[route.provider];
  if (own && (r.status === 401 || r.status === 403)) {
    return new HttpsError("failed-precondition", `${who}のキーが使えませんでした。管理 › AIの設定 で、キーを確かめてください。`);
  }
  if (own && r.status === 404) {
    return new HttpsError("failed-precondition", `${who}に「${route.model}」というモデルが見つかりませんでした。管理 › AIの設定 で、モデルを選び直してください。`);
  }
  if (r.status === 429) {
    return new HttpsError("resource-exhausted", `${who}の利用の上限に達しました。時間をおくか、${who}の管理画面で支払いと上限を確かめてください。`);
  }
  return new HttpsError("internal", "AI解析に失敗しました。時間をおいてもう一度お試しください。");
}

const MODEL_EXCLUDE = /(audio|realtime|tts|transcribe|whisper|dall-e|image|embedding|moderation|search|computer-use|robotics|live|codex|instruct|babbage|davinci|aqa|veo|imagen|lyria|learnlm)/i;

/** そのキーで使えるモデルの一覧（画像を読めそうな、文章を返すものだけ）。キーの確かめにも使う。 */
export async function listModels(provider: Provider, apiKey: string): Promise<{ ok: true; models: string[] } | { ok: false; status: number }> {
  try {
    if (provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${apiKey}` } });
      if (!res.ok) return { ok: false, status: res.status };
      const data = (await res.json()) as { data?: { id?: string }[] };
      const ids = (data.data ?? []).map((m) => m.id ?? "").filter((id) => /^(gpt-|o\d|chatgpt)/i.test(id) && !MODEL_EXCLUDE.test(id));
      return { ok: true, models: [...new Set(ids)].sort().reverse() };
    }
    if (provider === "gemini") {
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
        headers: { "x-goog-api-key": apiKey },
      });
      if (!res.ok) return { ok: false, status: res.status };
      const data = (await res.json()) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
      const ids = (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m) => (m.name ?? "").replace(/^models\//, ""))
        .filter((id) => /^gemini-/i.test(id) && !MODEL_EXCLUDE.test(id));
      return { ok: true, models: [...new Set(ids)].sort().reverse() };
    }
    const res = await fetch("https://api.anthropic.com/v1/models?limit=100", {
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    });
    if (!res.ok) return { ok: false, status: res.status };
    const data = (await res.json()) as { data?: { id?: string }[] };
    const ids = (data.data ?? []).map((m) => m.id ?? "").filter((id) => /^claude-/i.test(id));
    return { ok: true, models: [...new Set(ids)] };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ---- サロンの設定（salonAi/{salonId}）。Functions だけが読み書きする ----

export type StoredKey = { enc: EncryptedKey; last4: string; at: number; byName: string };
export type SalonAiDoc = {
  provider?: Provider;
  standardModel?: string;
  proModel?: string;
  keys?: Partial<Record<Provider, StoredKey>>;
  /** Gemini のキーが「支払いを登録した有料の使い方」だと、登録した人が確かめたか。 */
  geminiPaid?: boolean;
};

export async function readSalonAi(salonId: string | null): Promise<SalonAiDoc | null> {
  if (!salonId) return null;
  const { getFirestore } = await import("firebase-admin/firestore");
  const snap = await getFirestore().doc(`salonAi/${salonId}`).get();
  return snap.exists ? (snap.data() as SalonAiDoc) : null;
}

/** サロンが自分のキーで使える状態か。使えるなら会社とモデルを返す。 */
export function ownAiOf(doc: SalonAiDoc | null): { provider: Provider; standardModel: string; proModel: string } | null {
  if (!doc?.provider || !PROVIDERS.includes(doc.provider) || !doc.keys?.[doc.provider]) return null;
  if (doc.provider === "gemini" && doc.geminiPaid !== true) return null;
  const d = DEFAULT_MODELS[doc.provider];
  return {
    provider: doc.provider,
    standardModel: doc.standardModel || d.standard,
    proModel: doc.proModel || d.pro,
  };
}

/**
 * AIで使うサロンの設定を決める（2026-12-01、ユーザーの指摘「管理者画面でAPIキーつないでるから、AIの選択ボタンは出して」）。
 * - 自分のサロンにキーがあれば、そのキー。スタッフ・責任者は、自分のサロンのキーだけ（ほかのサロンのキーは使わない）。
 * - 管理者（メディプロ）は、自分のサロンが無い・自分のサロンにキーが無いとき、キーを登録したサロンのうち最初の1つを借りる。
 *   借りたときは borrowedFrom にそのサロンの名前を入れ、画面に「◯◯のキーを使います」と出す。
 */
export async function usableSalonAi(
  salonId: string | null,
  isAdmin: boolean,
): Promise<{ salonId: string; doc: SalonAiDoc; borrowedFrom: string | null } | null> {
  if (salonId) {
    const doc = await readSalonAi(salonId);
    if (doc && ownAiOf(doc)) return { salonId, doc, borrowedFrom: null };
  }
  if (!isAdmin) return null;
  const { getFirestore } = await import("firebase-admin/firestore");
  const db = getFirestore();
  const snap = await db.collection("salonAi").get();
  const docs = [...snap.docs].sort((a, b) => a.id.localeCompare(b.id));
  for (const d of docs) {
    const doc = d.data() as SalonAiDoc;
    if (!ownAiOf(doc) || d.id === salonId) continue;
    const salon = await db.doc(`salons/${d.id}`).get();
    if (salon.exists && salon.data()?.active === false) continue;
    const name = salon.data()?.name;
    return { salonId: d.id, doc, borrowedFrom: typeof name === "string" && name ? name : "登録したサロン" };
  }
  return null;
}
