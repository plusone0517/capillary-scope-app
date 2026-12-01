// 管理 › AIの設定（2026-12-01、ユーザーの指示「APIキーをユーザーに登録してもらう。Gemini・Claude・ChatGPT から選んで、
// 推奨バージョンと高機能バージョンに設定できるように。課金よりソフトとカメラの販売で売り上げる」）。
// キーはサロンごとに1つ（管理者かサロンの責任者が登録）。キーは Functions が会社に確かめてから暗号化して保管し、
// 画面には末尾4文字だけ出す。キーの無いサロンは、クレジット（メディプロのキー）を使うときだけAIを使える。

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { getAccess } from "./access";
import { api, describeFirebaseError, type AiProvider, type SalonAiView, type SalonRecord } from "./api";
import { AI_PROVIDER_LABEL } from "./ProMode";

const PROVIDERS: AiProvider[] = ["openai", "gemini", "anthropic"];
const PROVIDER_NOTE: Record<AiProvider, string> = {
  openai: "OpenAI の管理画面（API keys）で作ったキー。送った画像は学習に使われません。",
  gemini: "Google AI Studio で、支払い（請求先）を登録したプロジェクトのキー。",
  anthropic: "Anthropic の管理画面（Console）で作ったキー。送った画像は学習に使われません。",
};

const card = "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5";
const field =
  "min-h-12 w-full rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]";
const primary =
  "min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-base font-bold text-white disabled:opacity-50";
const plain =
  "min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)] disabled:opacity-50";

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
      {children}
    </p>
  );
}

function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" });
}

export function AiSettingsPanel({ salons }: { salons: SalonRecord[] }) {
  const access = getAccess();
  const admin = access.role === "admin";
  const [salonId, setSalonId] = useState<string>(access.salonId ?? salons[0]?.id ?? "");
  const settings = useQuery({
    queryKey: ["salonAi", salonId],
    queryFn: () => api.getSalonAi({ salonId }),
    enabled: Boolean(salonId),
  });

  if (!salonId) {
    return (
      <section aria-label="AIの設定" className={card}>
        <h2 className="text-xl font-bold text-[var(--heading)]">AIの設定</h2>
        <p className="mt-2 text-base text-[var(--dim)]">
          {admin ? "まずサロンを登録してください（サロンのタブ）。" : "このアカウントはサロンに入っていません。管理者にお伝えください。"}
        </p>
      </section>
    );
  }
  return (
    <section aria-label="AIの設定" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-bold text-[var(--heading)]">AIの設定</h2>
        <p className="text-base text-[var(--text)]">
          このサロンでAIを使うには、AIの会社のキーを1つ登録します。AIの費用は、その会社からサロンに直接請求されます。キーはこのシステムの中で暗号化して保管し、画面には末尾の4文字だけを出します。
        </p>
      </div>
      {admin && salons.length > 1 && (
        <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]" style={{ maxWidth: 420 }}>
          設定するサロン
          <select className={field} value={salonId} onChange={(e) => setSalonId(e.target.value)}>
            {salons.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {admin && (
        <p className="text-base text-[var(--dim)]">
          管理者のアカウントは、自分のサロンにキーが無いとき、メディプロのキー（ChatGPT）でAIを使います（クレジットは使いません）。ここで登録するのは、サロンが使うキーです。
        </p>
      )}
      {settings.error && <Alert>{describeFirebaseError(settings.error)}</Alert>}
      {settings.data && <AiSettingsForm key={salonId} salonId={salonId} settings={settings.data} />}
    </section>
  );
}

function AiSettingsForm({ salonId, settings }: { salonId: string; settings: SalonAiView }) {
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState<AiProvider>(settings.provider ?? "openai");
  const [apiKey, setApiKey] = useState("");
  const [geminiPaid, setGeminiPaid] = useState(settings.geminiPaid);
  const [models, setModels] = useState<string[]>([]);
  const sameProvider = settings.provider === provider;
  const [standardModel, setStandardModel] = useState(
    (sameProvider ? settings.standardModel : null) ?? settings.defaults[provider].standard,
  );
  const [proModel, setProModel] = useState((sameProvider ? settings.proModel : null) ?? settings.defaults[provider].pro);
  const hasKey = Boolean(settings.keys[provider]);

  // 会社を切り替えたら、その会社の設定（無ければおすすめ）に合わせる。
  useEffect(() => {
    const same = settings.provider === provider;
    setStandardModel((same ? settings.standardModel : null) ?? settings.defaults[provider].standard);
    setProModel((same ? settings.proModel : null) ?? settings.defaults[provider].pro);
    setModels([]);
    setApiKey("");
  }, [provider, settings]);

  const modelList = useQuery({
    queryKey: ["salonAiModels", salonId, provider],
    queryFn: () => api.listSalonAiModels({ salonId, provider }),
    enabled: hasKey,
    staleTime: 10 * 60 * 1000,
  });
  const choices = useMemo(() => {
    const all = new Set<string>([...(models.length ? models : modelList.data?.models ?? [])]);
    all.add(settings.defaults[provider].standard);
    all.add(settings.defaults[provider].pro);
    if (standardModel) all.add(standardModel);
    if (proModel) all.add(proModel);
    return [...all];
  }, [models, modelList.data, settings, provider, standardModel, proModel]);

  const refresh = () => {
    for (const key of ["salonAi", "creditConfig", "salonAiModels"]) void queryClient.invalidateQueries({ queryKey: [key] });
  };
  const save = useMutation({
    mutationFn: (withModels: boolean) =>
      api.saveSalonAi({
        salonId,
        provider,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(withModels ? { standardModel, proModel } : {}),
        ...(provider === "gemini" ? { geminiPaid } : {}),
      }),
    onSuccess: (res) => {
      setApiKey("");
      if (res.models.length) setModels(res.models);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.removeSalonAiKey({ salonId, provider }),
    onSuccess: refresh,
  });
  const available = models.length ? models : modelList.data?.models ?? [];
  const missing = (m: string) => available.length > 0 && !available.includes(m);

  return (
    <div className="flex flex-col gap-4">
      <p
        data-testid="ai-status"
        className="rounded-[var(--radius)] border-2 px-3 py-2 text-base font-bold"
        style={
          settings.ready
            ? { borderColor: "#1D5FA8", color: "#0B2545", background: "#EEF4FB" }
            : { borderColor: "#B45309", color: "#92400E", background: "#FFFBEB" }
        }
      >
        {settings.ready && settings.provider
          ? `AIを使えます：${AI_PROVIDER_LABEL[settings.provider]}（推奨 ${settings.standardModel ?? settings.defaults[settings.provider].standard}／高機能 ${settings.proModel ?? settings.defaults[settings.provider].pro}）`
          : "まだAIを使えません。下で会社を選んで、キーを登録してください。"}
      </p>

      <div className={`${card} flex flex-col gap-3`}>
        <h3 className="text-lg font-bold text-[var(--heading)]">1. AIの会社</h3>
        <div role="radiogroup" aria-label="AIの会社" className="grid gap-2 sm:grid-cols-3">
          {PROVIDERS.map((p) => {
            const on = provider === p;
            const k = settings.keys[p];
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={on}
                data-provider={p}
                onClick={() => setProvider(p)}
                className={`flex flex-col items-start gap-1 rounded-[var(--radius)] border-2 px-3 py-2 text-left ${
                  on ? "border-[var(--heading)] bg-[var(--accent-bg)]" : "border-[var(--border)] bg-[var(--surface)]"
                }`}
                style={{ minHeight: 72 }}
              >
                <span className="text-lg font-bold text-[var(--heading)]">{AI_PROVIDER_LABEL[p]}</span>
                <span className="text-sm text-[var(--dim)]">
                  {k ? `キー登録済み（…${k.last4}）` : "キーはまだありません"}
                  {settings.provider === p && settings.ready ? "・使用中" : ""}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-sm text-[var(--dim)]">{PROVIDER_NOTE[provider]}</p>
        {provider === "gemini" && (
          <div className="flex flex-col gap-2 rounded-[var(--radius)] border-2 p-3" style={{ borderColor: "#B45309", background: "#FFFBEB" }}>
            <p className="text-base text-[var(--text)]">
              Gemini の無料の枠では、送った画像や文章が Google の製品の改善に使われます。お客様の画像を送るので、<strong>支払い（請求先）を登録したキーだけ</strong>使えます。
            </p>
            <p className="text-base text-[var(--text)]">
              また、Google の規約では、診療の場での利用・医療の助言には使えないとされています。クリニックでお使いのときは、ChatGPT か Claude をおすすめします。
            </p>
            <label className="flex items-start gap-2 text-base font-medium text-[var(--text)]">
              <input
                type="checkbox"
                checked={geminiPaid}
                onChange={(e) => setGeminiPaid(e.target.checked)}
                style={{ width: 22, height: 22, minHeight: 22, marginTop: 3, flex: "0 0 auto" }}
              />
              <span>支払い（請求先）を登録したプロジェクトのキーであることを確かめました。</span>
            </label>
          </div>
        )}
      </div>

      <div className={`${card} flex flex-col gap-3`}>
        <h3 className="text-lg font-bold text-[var(--heading)]">2. キー</h3>
        {hasKey && (
          <p className="text-base text-[var(--text)]" data-testid="ai-key-info">
            登録済み：…{settings.keys[provider]!.last4}（{formatDay(settings.keys[provider]!.at)}・{settings.keys[provider]!.byName}）
          </p>
        )}
        <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
          {hasKey ? "新しいキーに替えるときだけ貼る" : "キーを貼る"}
          <input
            className={field}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={provider === "openai" ? "sk-…" : provider === "anthropic" ? "sk-ant-…" : "AIza…"}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={primary}
            disabled={save.isPending || (!apiKey.trim() && !hasKey) || (provider === "gemini" && !geminiPaid)}
            onClick={() => save.mutate(false)}
          >
            {save.isPending
              ? "会社に確かめています…"
              : apiKey.trim()
                ? "キーを確かめて保存する"
                : settings.provider === provider
                  ? "保存する"
                  : `${AI_PROVIDER_LABEL[provider]}に切り替える`}
          </button>
          {hasKey && (
            <button type="button" className={plain} disabled={remove.isPending} onClick={() => remove.mutate()}>
              このキーを消す
            </button>
          )}
        </div>
        {save.error && <Alert>{describeFirebaseError(save.error)}</Alert>}
        {remove.error && <Alert>{describeFirebaseError(remove.error)}</Alert>}
      </div>

      <div className={`${card} flex flex-col gap-3`}>
        <h3 className="text-lg font-bold text-[var(--heading)]">3. 推奨と高機能のバージョン</h3>
        <p className="text-base text-[var(--text)]">
          検査の画面で「推奨」と「高機能」を選べます。それぞれに使うAIのバージョンを決めます。はじめは、おすすめが入っています。
        </p>
        {!hasKey && <p className="text-base text-[var(--dim)]">キーを登録すると、使えるバージョンの一覧が出ます。</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
            推奨（ふだん使う）
            <select className={field} value={standardModel} onChange={(e) => setStandardModel(e.target.value)} disabled={!hasKey}>
              {choices.map((m) => (
                <option key={m} value={m}>
                  {m}
                  {m === settings.defaults[provider].standard ? "（おすすめ）" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
            高機能（くわしく見たいとき）
            <select className={field} value={proModel} onChange={(e) => setProModel(e.target.value)} disabled={!hasKey}>
              {choices.map((m) => (
                <option key={m} value={m}>
                  {m}
                  {m === settings.defaults[provider].pro ? "（おすすめ）" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(missing(standardModel) || missing(proModel)) && (
          <p className="text-base font-bold" style={{ color: "#92400E" }}>
            選んだバージョンが、このキーで使える一覧にありません。一覧の中から選び直してください。
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={primary}
            disabled={!hasKey || save.isPending || (provider === "gemini" && !geminiPaid)}
            onClick={() => save.mutate(true)}
          >
            バージョンを保存する
          </button>
          <button
            type="button"
            className={plain}
            disabled={!hasKey}
            onClick={() => {
              setStandardModel(settings.defaults[provider].standard);
              setProModel(settings.defaults[provider].pro);
            }}
          >
            おすすめに戻す
          </button>
        </div>
        {modelList.error && <Alert>{describeFirebaseError(modelList.error)}</Alert>}
      </div>
    </div>
  );
}
