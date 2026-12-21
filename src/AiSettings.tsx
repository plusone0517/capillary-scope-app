// 管理者は自社、責任者は所属店だけ。保存時はサーバーでも所属と権限を確認する。
import { DEMO_KEY, makeDemoClient, type AiSettingsClient } from "./aiSettingsDemo";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { getAccess } from "./access";
import { api, describeFirebaseError, type AiTarget, type AiProvider, type SalonAiView, type SalonRecord } from "./api";
import { AI_PROVIDER_LABEL } from "./ProMode";

const PROVIDERS: AiProvider[] = ["openai", "gemini", "anthropic"];
const PROVIDER_NOTE: Record<AiProvider, string> = {
  openai: "OpenAI の管理画面（API keys）で作ったキー。送った画像は学習に使われません。",
  gemini: "Google AI Studio で、支払い（請求先）を登録したプロジェクトのキー。",
  anthropic: "Anthropic の管理画面（Console）で作ったキー。送った画像は学習に使われません。",
};

const card = "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3";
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

const demo = import.meta.env.VITE_APP_STAGE === "dev";

export function AiSettingsPanel({ salons, onRegister }: { salons: SalonRecord[]; onRegister?: () => void }) {
  const access = getAccess();
  const admin = access.role === "admin";
  const [mode, setMode] = useState<"company" | "salon" | "staff">(admin ? "company" : "salon");
  const [client] = useState<AiSettingsClient>(() => demo ? makeDemoClient() : api);
  if (!admin && access.role !== "manager") return null;
  const company = admin && (!demo || mode === "company");
  const salonId = demo ? "sample" : access.salonId;
  const name = demo ? "見本サロン" : salons.find(s => s.id === salonId)?.name;
  const target: AiTarget | null = company ? { scope: "company" } : salonId ? { scope: "salon", salonId } : null;
  return (
    <section aria-label="AIの設定" className="flex flex-col gap-3">
      {demo && (
        <div className="flex flex-col gap-2 border-l-4 border-amber-600 bg-amber-50 p-3">
          <p className="font-bold">操作見本　実際のキーは入力できません。保存・接続テストはこの画面内だけで試せます。</p>
          {admin && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="表示する役割">
              {(["company", "salon", "staff"] as const).map(m => (
                <button key={m} type="button" aria-pressed={mode === m} className={mode === m ? primary : plain} onClick={() => setMode(m)}>
                  {{ company: "メディプロ", salon: "サロン責任者", staff: "一般スタッフ" }[m]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {demo && mode === "staff" ? (
        <div className={card}>一般スタッフは所属サロンのAIを利用できます。キーの設定画面は表示されません。</div>
      ) : (
        <>
          <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <h2 className="text-xl font-bold text-[var(--heading)]">{company ? "メディプロ専用のAI設定" : `${name || "所属サロン"}のAI設定`}</h2>
              <p className="mt-1 text-base">{company ? "自社の業務で使うキーを管理します。サロンの登録は不要です。" : "この店舗の責任者がキーを管理し、所属スタッフが利用します。"}</p>
            </div>
            {company && (demo || (!salons.length && onRegister)) && (
              <button type="button" className={plain} onClick={demo ? () => setMode("salon") : onRegister}>
                {demo ? "サロン側の画面を見る" : "サロンを登録する"}
              </button>
            )}
          </div>
          {target ? <OwnerSettings key={company ? "company" : "salon/" + salonId} target={target} client={client} />
            : <Alert>所属するサロンを管理者に登録してもらってください。</Alert>}
        </>
      )}
    </section>
  );
}

function OwnerSettings({ target, client }: { target: AiTarget; client: AiSettingsClient }) {
  const settings = useQuery({
    queryKey: ["salonAi", demo, target],
    queryFn: () => client.getSalonAi(target),
    retry: false,
    gcTime: 0,
  });
  if (settings.error) return <Alert>{describeFirebaseError(settings.error)}</Alert>;
  if (!settings.data) return <p role="status">設定を確認しています…</p>;
  return <AiSettingsForm target={target} client={client} settings={settings.data} />;
}

function AiSettingsForm({ target, client, settings }: { target: AiTarget; client: AiSettingsClient; settings: SalonAiView }) {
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
    setApiKey("");
  }, [provider, settings]);

  const serverDefault = settings.systemDefault && provider === "openai";
  const canTest = hasKey || serverDefault;
  const modelList = useMutation({
    mutationFn: () => client.listSalonAiModels({ ...target, provider }),
    onSuccess: (result) => setModels(result.models),
    gcTime: 0,
  });
  const choices = useMemo(() => {
    const all = new Set<string>([...(models)]);
    all.add(settings.defaults[provider].standard);
    all.add(settings.defaults[provider].pro);
    if (standardModel) all.add(standardModel);
    if (proModel) all.add(proModel);
    return [...all];
  }, [models, settings, provider, standardModel, proModel]);

  const refresh = () => {
    for (const key of (demo ? ["salonAi"] : ["salonAi", "creditConfig"])) void queryClient.invalidateQueries({ queryKey: [key] });
  };
  const save = useMutation({
    gcTime: 0,
    mutationFn: (withModels: boolean) =>
      client.saveSalonAi({
        ...target,
        provider,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(withModels ? { standardModel, proModel } : {}),
        ...(provider === "gemini" ? { geminiPaid } : {}),
      }),
    onSuccess: (res) => {
      setApiKey("");
      modelList.reset();
      setModels(res.models);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => client.removeSalonAiKey({ ...target, provider }),
    onSuccess: () => { modelList.reset(); setApiKey(""); setModels([]); refresh(); },
  });
  const busy = save.isPending || remove.isPending || modelList.isPending;
  const available = models;
  const missing = (m: string) => available.length > 0 && !available.includes(m);

  return (
    <div className="flex flex-col gap-4">
      <p
        data-testid="ai-status"
        className="rounded-[var(--radius)] border-2 px-3 py-2 text-base font-bold"
        style={
          settings.ready || settings.systemDefault
            ? { borderColor: "#177055", color: "#12523E", background: "#EBF8F2" }
            : { borderColor: "#B45309", color: "#92400E", background: "#FFFBEB" }
        }
      >
        {settings.systemDefault ? "自社サーバーのOpenAIキーを使用中です。ここで登録すると自社のAI処理が切り替わります。" : settings.ready && settings.provider
          ? `登録済み　${AI_PROVIDER_LABEL[settings.provider]}（推奨 ${settings.standardModel ?? settings.defaults[settings.provider].standard}／高機能 ${settings.proModel ?? settings.defaults[settings.provider].pro}）`
          : target.scope === "company" ? "自社キー未登録　サロンのキーは使用しません。" : "店舗キー未登録　クレジットのご利用状況は「クレジット」で確認できます。"}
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
                disabled={busy}
                onClick={() => { if (provider !== p) { setApiKey(""); setModels([]); modelList.reset(); save.reset(); remove.reset(); setProvider(p); } }}
                className={`flex flex-col items-start gap-1 rounded-[var(--radius)] border-2 px-3 py-2 text-left ${
                  on ? "border-[var(--heading)] bg-[var(--accent-bg)]" : "border-[var(--border)] bg-[var(--surface)]"
                }`}
                style={{ minHeight: 72 }}
              >
                <span className="text-lg font-bold text-[var(--heading)]">{AI_PROVIDER_LABEL[p]}</span>
                <span className="text-sm text-[var(--dim)]">
                  {k ? `キー登録済み（…${k.last4}）` : p === "openai" && settings.systemDefault ? "自社サーバーで設定済み" : "未登録"}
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
            readOnly={demo}
            disabled={busy}
            value={apiKey}
            onChange={(e) => { if (!demo) setApiKey(e.target.value); }}
            placeholder={demo ? "「見本キーを入れる」を押してください" : provider === "openai" ? "sk-…" : provider === "anthropic" ? "sk-ant-…" : "AIza…"}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {demo && <button type="button" className={plain} disabled={busy} onClick={() => setApiKey(DEMO_KEY)}>見本キーを入れる</button>}
          <button
            type="button"
            className={primary}
            disabled={busy || (!apiKey.trim() && !hasKey) || (provider === "gemini" && !geminiPaid)}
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
          <button type="button" className={plain} disabled={busy || !canTest || Boolean(apiKey.trim())}
            onClick={() => void modelList.mutate()}>
            {modelList.isPending ? "確認中…" : "接続テスト"}
          </button>
          {hasKey && (
            <button type="button" className={plain} disabled={busy} onClick={() => {
              if (demo || window.confirm(`${AI_PROVIDER_LABEL[provider]}の登録キーを削除しますか？`)) remove.mutate();
            }}>
              このキーを消す
            </button>
          )}
        </div>
        <p className="text-sm text-[var(--dim)]">接続テストは登録済みのキーでモデル一覧を確認します。お客様の画像は送りません。</p>
        {canTest && modelList.isSuccess && !modelList.isPending && !apiKey && (
          <p role="status" className="font-bold text-emerald-800">{demo ? "見本での接続確認が完了しました（外部通信なし）。" : "接続を確認しました。モデル一覧を取得できました。"}</p>
        )}
        {modelList.error && <Alert>{describeFirebaseError(modelList.error)}</Alert>}
        {save.error && <Alert>{describeFirebaseError(save.error)}</Alert>}
        {remove.error && <Alert>{describeFirebaseError(remove.error)}</Alert>}
      </div>

      <div className={`${card} flex flex-col gap-3`}>
        <h3 className="text-lg font-bold text-[var(--heading)]">3. 使用するモデル</h3>
        {!hasKey && <p className="text-base text-[var(--dim)]">キーの登録後にモデルを選択できます。</p>}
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
            disabled={!hasKey || busy || Boolean(apiKey.trim()) || (provider === "gemini" && !geminiPaid)}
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
      </div>
    </div>
  );
}
