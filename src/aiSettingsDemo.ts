// 開発版のAI設定専用。実際のAPIやストレージとは接続せず、画面を閉じると破棄する。
import type { api, AiProvider, AiTarget, SalonAiView } from "./api";

export type AiSettingsClient = Pick<typeof api, "getSalonAi" | "saveSalonAi" | "listSalonAiModels" | "removeSalonAiKey">;

const defaults: SalonAiView["defaults"] = {
  openai: { standard: "OpenAI 標準（見本）", pro: "OpenAI 高機能（見本）" },
  gemini: { standard: "Gemini 標準（見本）", pro: "Gemini 高機能（見本）" },
  anthropic: { standard: "Claude 標準（見本）", pro: "Claude 高機能（見本）" },
};
export const DEMO_KEY = "sample-only-0000";

export function makeDemoClient(): AiSettingsClient {
  const data = new Map<string, SalonAiView>();
  const id = (a: AiTarget) => a.scope === "company" ? "company" : "salon/" + a.salonId;
  const models = (p: AiProvider) => Object.values(defaults[p]);
  function read(a: AiTarget): SalonAiView {
    return data.get(id(a)) ?? {
      scope: a.scope, salonId: a.salonId ?? null, systemDefault: false, provider: null,
      keys: {}, standardModel: null, proModel: null, ready: false, geminiPaid: false, defaults,
    };
  }
  return {
    async getSalonAi(a) { return read(a); },
    async saveSalonAi(a) {
      const current = read(a);
      const p = a.provider;
      if ((a.apiKey && a.apiKey !== DEMO_KEY) || (!a.apiKey && !current.keys[p]))
        throw new Error("見本のキーを選んでください。");
      const keys = a.apiKey ? { ...current.keys, [p]: { last4: "0000", at: Date.now(), byName: "操作見本" } } : current.keys;
      const settings = {
        ...current, provider: p, keys, ready: true, geminiPaid: a.geminiPaid ?? current.geminiPaid,
        standardModel: a.standardModel ?? defaults[p].standard, proModel: a.proModel ?? defaults[p].pro,
      };
      data.set(id(a), settings);
      return { settings, models: models(p) };
    },
    async listSalonAiModels(a) {
      if (!read(a).keys[a.provider]) throw new Error("未登録です。");
      return { models: models(a.provider) };
    },
    async removeSalonAiKey(a) {
      const current = read(a);
      const keys = { ...current.keys };
      delete keys[a.provider];
      const settings = { ...current, keys, ready: Boolean(current.provider && keys[current.provider]) };
      data.set(id(a), settings);
      return settings;
    },
  };
}
