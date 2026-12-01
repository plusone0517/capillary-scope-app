// 高精度の解析（クレジットを使う）とチャージの画面（2026-11-30、ユーザーの指示）。
// ・AiTierSelector：AI解析のボタンの上に置く、料金の段（標準・高精度）の選択。残高と「チャージする」つき。
// ・useAiExam：検査1回の支払い。解析とレポートの文章で別々に引く（同じ段のあいだは、やり直しに追加なし）。1つも動かなかったら戻す。
// ・ChargePanel：1,000円単位でチャージ（カード決済は Stripe の画面。カード番号はこのシステムに入らない）。
// ・CreditReturnNotice：カード決済の画面から戻ったときのお知らせ。
// ・CreditPanel：管理 › クレジット（残高・明細。管理者は全サロンの残高と未使用残高の合計）。

import type { AiProvider, OwnAi } from "./api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { api, describeFirebaseError } from "./api";
import { getAccess } from "./access";
import {
  CHARGE_PRESETS,
  ENTRY_LABEL,
  entryDetail,
  isValidCharge,
  PREPAID_NOTICE_YEN,
  proExamsLeft,
  STEP_LABEL,
  STEP_PRICE_YEN,
  TIER_LABEL,
  TIER_MODEL_LABEL,
  TIER_NOTE,
  yen,
  type AiStep,
  type AiTier,
  type ProKind,
} from "./credit";

const primary =
  "min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-40";
const plain =
  "min-h-12 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-lg text-[var(--text)] disabled:opacity-40";
const pressed = "min-h-12 rounded-[var(--radius)] bg-[var(--heading)] px-4 text-lg font-bold text-white";

export function useCredit() {
  return useQuery({ queryKey: ["credit"], queryFn: () => api.getCredit() });
}

/* ---------------- チャージ ---------------- */

export function ChargePanel({ onClose }: { onClose?: () => void }) {
  const trial = Boolean(useCreditConfig().data?.trial);
  const [amount, setAmount] = useState(1000);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = custom.trim() ? Number(custom.replace(/[,，\s円]/g, "")) : amount;
  const valid = isValidCharge(chosen);

  const go = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.startCreditCheckout({ amountYen: chosen });
      if (!res.configured || !res.url) {
        setError("カード決済の準備がまだ済んでいません（決済サービスの登録が必要です）。管理者にお伝えください。");
        setBusy(false);
        return;
      }
      window.location.assign(res.url);
    } catch (e) {
      const code = (e as { code?: string } | null)?.code ?? "";
      setError(
        code.includes("not-found") || code.includes("unimplemented")
          ? "カード決済の準備がまだ済んでいません。管理者にお伝えください。"
          : describeFirebaseError(e),
      );
      setBusy(false);
    }
  };

  return (
    <div data-testid="charge-panel" className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] p-4">
      <p className="text-lg font-bold text-[var(--heading)]">クレジットをチャージする（1クレジット＝1円）</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="チャージする額">
        {CHARGE_PRESETS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={!custom.trim() && amount === v}
            className={!custom.trim() && amount === v ? pressed : plain}
            onClick={() => {
              setAmount(v);
              setCustom("");
            }}
          >
            {yen(v)}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-base text-[var(--dim)]">
        ほかの額（1,000円単位・100,000円まで）
        <input
          aria-label="ほかの額"
          inputMode="numeric"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="例：20000"
          className="w-full max-w-xs rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
        />
      </label>
      <p className="text-base text-[var(--text)]" data-testid="charge-summary">
        {valid
          ? `${yen(chosen)}をチャージします。解析だけなら、標準で${proExamsLeft(chosen, "standard")}回、高精度で${proExamsLeft(chosen)}回分です（レポートの文章は別に、標準${yen(STEP_PRICE_YEN.standard.report)}・高精度${yen(STEP_PRICE_YEN.pro.report)}）。`
          : "1,000円単位で、1,000円から100,000円までの額にしてください。"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primary} disabled={!valid || busy} onClick={go}>
          {busy ? (trial ? "足しています…" : "決済の画面を開いています…") : trial ? "ダミーでチャージする（お金は動きません）" : "カードで支払う"}
        </button>
        {onClose && (
          <button type="button" className={plain} onClick={onClose}>
            やめる
          </button>
        )}
      </div>
      <p className="text-sm text-[var(--dim)]">
        {trial
          ? "試し（ダミー）のサロンなので、決済の画面は開かず、その場でクレジットが足されます。お金は動きません。"
          : "カードの入力は、決済サービス（Stripe）の画面で行います。カード番号はこのシステムには残りません。チャージしたクレジットは、このサロンのスタッフ全員で使えます。"}
      </p>
      {error && (
        <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
          {error}
        </p>
      )}
    </div>
  );
}

/* ---------------- 料金の段（標準・高精度）と、検査1回分の支払い ---------------- */

export function useCreditConfig() {
  // キーの登録・変更がすぐ検査の画面に出るよう、画面を開くたびに読み直す。
  return useQuery({ queryKey: ["creditConfig"], queryFn: () => api.getCreditConfig(), staleTime: 0, refetchOnMount: "always" });
}


/** 試し（ダミー）のサロンのときに出す知らせ。 */
export function TrialNotice({ compact }: { compact?: boolean }) {
  const config = useCreditConfig();
  if (!config.data?.trial) return null;
  return (
    <p
      data-testid="credit-trial"
      className="rounded-[var(--radius)] border-2 px-3 py-2 text-base font-bold"
      style={{ borderColor: "#B45309", color: "#92400E", background: "#FFFBEB" }}
    >
      試し（ダミー）のサロンです。{compact ? "お金は動きません。" : "チャージしてもお金は動きません（決済の画面を通らず、その場で足されます）。AIの解析・文章は本物が動きます。"}
    </p>
  );
}

export type AiExam = ReturnType<typeof useAiExam>;

/**
 * 検査1回のAIの支払い。解析とレポートの文章で、別々に引換券をもらう（解析だけなら解析の分だけ）。
 * ・クレジットの運用前（カード決済の準備前）は、引換券なしの無料の標準で動く（ensure は null）。
 * ・運用中は、選んだ段でその手順を初めて使うときに引く。同じ段のあいだは、解析し直し・書き直しに追加は無い。段を変えたら、その手順の分をもう一度引く。
 * ・その回のAIが1つも成功しなかったら、release(id, false) で戻す（サーバーも、成功した回は戻さない）。
 */
export function useAiExam(kind: ProKind) {
  const queryClient = useQueryClient();
  const config = useCreditConfig();
  const [tier, setTier] = useState<AiTier>("standard");
  const [paid, setPaid] = useState<Partial<Record<AiStep, { id: string; tier: AiTier }>>>({});
  // 画像の解析をどの段で済ませたか（高精度に切り替えたら、解析し直せるように）。
  const [analyzedTier, setAnalyzedTier] = useState<AiTier | null>(null);
  const live = Boolean(config.data?.live);
  // サロンが自分のAIのキーを登録しているとき（2026-12-01）。クレジットは使わず、推奨／高機能を選ぶだけ。
  const ownAi = config.data?.ownAi ?? null;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["credit"] });
    void queryClient.invalidateQueries({ queryKey: ["creditLedger"] });
  };
  const priceOf = (step: AiStep, t: AiTier = tier) => config.data?.stepPrices?.[t]?.[step] ?? STEP_PRICE_YEN[t][step];
  const paidFor = (step: AiStep) => !ownAi && Boolean(paid[step] && paid[step]!.tier === tier);
  return {
    kind,
    live,
    ownAi,
    /** AIを使えるか（サロンのキーがある、またはクレジットの運用中）。 */
    available: Boolean(ownAi) || live,
    ready: !config.isLoading,
    tier,
    setTier,
    priceOf,
    paid,
    paidFor,
    analyzedTier,
    setAnalyzedTier,
    /** この段で使う段。 */
    effectiveTier: (ownAi || live ? tier : "standard") as AiTier,
    /** AIを使う前に呼ぶ。その手順の引換券（運用前は null）を返す。足りないときはエラー。 */
    ensure: async (step: AiStep): Promise<string | null> => {
      if (!config.data) throw new Error("AIの設定を読み込んでいます。少し待ってからもう一度押してください。");
      // サロンのキー：引換券は要らない。段だけを伝える（api.aiTicketArgs）。
      if (ownAi) return `own:${tier}`;
      if (!live) throw new Error(NO_AI_KEY_MESSAGE);
      const have = paid[step];
      if (have && have.tier === tier) return have.id;
      const res = await api.startProExam({ kind, tier, step }).catch((e: unknown) => {
        const code = (e as { code?: string } | null)?.code ?? "";
        if (code.includes("not-found") || code.includes("unimplemented")) {
          throw new Error("クレジットの準備がまだ済んでいません。管理者にお伝えください。");
        }
        throw e;
      });
      setPaid((p) => ({ ...p, [step]: { id: res.proExamId, tier } }));
      refresh();
      return res.proExamId;
    },
    /** AIを使い終わったら呼ぶ。1つも成功しなかった回は戻す。 */
    release: async (proExamId: string | null, anySucceeded: boolean): Promise<void> => {
      if (!proExamId || proExamId.startsWith("own:")) return;
      if (!anySucceeded) {
        const res = await api.refundProExam({ proExamId }).catch(() => ({ refunded: false }));
        if (res.refunded) {
          setPaid((p) => {
            const next = { ...p };
            for (const k of Object.keys(next) as AiStep[]) if (next[k]?.id === proExamId) delete next[k];
            return next;
          });
        }
      }
      refresh();
    },
  };
}

/**
 * AIを1回使う（研究用の画面のように、1つのボタンで1回呼ぶとき）。
 * 支払い（運用前は無し）→ 呼ぶ → 失敗したら（その回が1つも成功していなければ）戻す。
 * 結果に configured: false が返ったときも、使っていないので戻す。
 */
export async function withAiExam<T>(
  exam: AiExam,
  step: AiStep,
  run: (proExamId: string | null) => Promise<T>,
): Promise<T> {
  const id = await exam.ensure(step);
  try {
    const res = await run(id);
    const configured = (res as { configured?: boolean } | null)?.configured;
    await exam.release(id, configured !== false);
    return res;
  } catch (e) {
    await exam.release(id, false);
    throw e;
  }
}

/** キーの無いサロンで、AIを押したときの案内。 */
export const NO_AI_KEY_MESSAGE =
  "このサロンはAIのキーが登録されていません。管理 › AIの設定 で、ChatGPT・Gemini・Claude のどれかのキーを登録すると使えます。";

export const AI_PROVIDER_LABEL: Record<AiProvider, string> = {
  openai: "ChatGPT（OpenAI）",
  gemini: "Gemini（Google）",
  anthropic: "Claude（Anthropic）",
};
/** サロンのキーで使うときの段の呼び方（ユーザーの言葉「推奨バージョンと高機能バージョン」）。 */
export const OWN_TIER_LABEL: Record<AiTier, string> = { standard: "推奨", pro: "高機能" };

/** AIのボタンに出す、料金のついた言い方（step＝解析かレポートの文章か）。 */
export function aiButtonLabel(exam: AiExam, base: string, step: AiStep): string {
  if (exam.ownAi) return `${base}（${OWN_TIER_LABEL[exam.tier]}）`;
  if (!exam.live) return base;
  return exam.paidFor(step)
    ? `${base}（${TIER_LABEL[exam.tier]}・支払い済み）`
    : `${base}（${TIER_LABEL[exam.tier]}・${yen(exam.priceOf(step))}）`;
}

/** 推奨／高機能の選択。キーが無いあいだも、押せない形で出す（何を選べるか分かるように）。 */
function VersionButtons({ exam, disabled, models }: { exam: AiExam; disabled?: boolean; models: OwnAi | null }) {
  return (
    <div role="radiogroup" aria-label="AIのバージョン" className="grid grid-cols-2 gap-2">
      {(["standard", "pro"] as AiTier[]).map((t) => {
        const on = Boolean(models) && exam.tier === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={on}
            data-tier={t}
            disabled={disabled}
            onClick={() => exam.setTier(t)}
            className={`flex flex-col items-start gap-0.5 rounded-[var(--radius)] border-2 px-3 py-2 text-left ${
              on ? "border-[var(--heading)] bg-[var(--accent-bg)]" : "border-[var(--border)] bg-[var(--surface)]"
            }`}
            style={{ minHeight: 64, opacity: models ? 1 : 0.55 }}
          >
            <span className="text-lg font-bold text-[var(--heading)]">{OWN_TIER_LABEL[t]}</span>
            <span className="text-sm text-[var(--dim)]" style={{ overflowWrap: "anywhere" }}>
              {models ? (t === "pro" ? models.proModel : models.standardModel) : t === "pro" ? "くわしく見る（費用は高め）" : "ふだん使い"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function AiTierSelector({ exam, disabled }: { exam: AiExam; disabled?: boolean }) {
  const credit = useCredit();
  const [charging, setCharging] = useState(false);
  if (!exam.ready) return null;

  if (exam.ownAi) {
    const own = exam.ownAi;
    return (
      <div data-testid="ai-tier" data-own="true" className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
        <p className="text-base text-[var(--text)]">
          {own.borrowedFrom ? "使うAI" : "このサロンのAI"}：<strong className="text-[var(--heading)]">{AI_PROVIDER_LABEL[own.provider]}</strong>
          {own.borrowedFrom && <span className="text-[var(--dim)]">（{own.borrowedFrom}のキー）</span>}
        </p>
        <VersionButtons exam={exam} disabled={disabled} models={own} />
        <p className="text-sm text-[var(--dim)]">
          {own.borrowedFrom
            ? `管理者のアカウントなので、${own.borrowedFrom}のキーで解析します。費用は${own.borrowedFrom}が契約しているAIの会社から請求されます。`
            : "AIの費用は、このサロンが契約しているAIの会社から請求されます（このシステムからの請求はありません）。"}
        </p>
      </div>
    );
  }

  if (!exam.live) {
    return (
      <div data-testid="ai-tier" data-live="false" className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
        <VersionButtons exam={exam} disabled models={null} />
        <div role="note" className="rounded-[var(--radius)] border-2 px-3 py-2" style={{ borderColor: "#B45309", background: "#FFFBEB" }}>
        <p className="text-base font-bold" style={{ color: "#92400E" }}>
          AIを使うには、このサロンのAIのキーの登録が要ります。
        </p>
        <p className="text-base text-[var(--text)]">
          {getAccess().role === "staff"
            ? "サロンの責任者に、管理 › AIの設定 でキーを登録してもらってください。記録・本数の計算・ビフォーアフター・レポートは、AIなしで使えます。"
            : "管理 › AIの設定 で、ChatGPT・Gemini・Claude のどれかのキーを登録すると、推奨と高機能を選べます。記録・本数の計算・ビフォーアフター・レポートは、AIなしで使えます。"}
        </p>
        </div>
      </div>
    );
  }

  const balance = credit.data?.balance ?? null;
  const noSalon = credit.data && credit.data.salonId === null;
  // まだ払っていない手順のどれにも残高が届かないとき。
  const unpaid = (["analysis", "report"] as AiStep[]).filter((st) => !exam.paidFor(st));
  const short = balance !== null && unpaid.length > 0 && unpaid.every((st) => balance < exam.priceOf(st));
  const paidSteps = (["analysis", "report"] as AiStep[]).filter((st) => exam.paid[st]);
  return (
    <div data-testid="ai-tier" data-live="true" className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
      <TrialNotice compact />
      <div role="radiogroup" aria-label="AIの料金" className="grid grid-cols-2 gap-2">
        {(["standard", "pro"] as AiTier[]).map((t) => {
          const on = exam.tier === t;
          return (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={on}
              data-tier={t}
              disabled={disabled}
              onClick={() => exam.setTier(t)}
              className={`flex flex-col items-start gap-0.5 rounded-[var(--radius)] border-2 px-3 py-2 text-left ${
                on ? "border-[var(--heading)] bg-[var(--accent-bg)]" : "border-[var(--border)] bg-[var(--surface)]"
              }`}
              style={{ minHeight: 64 }}
            >
              <span className="text-lg font-bold text-[var(--heading)]">
                {TIER_LABEL[t]}
              </span>
              <span className="text-base font-bold text-[var(--text)]" data-testid={`tier-price-${t}`}>
                解析 {yen(exam.priceOf("analysis", t))}・レポートの文章 {yen(exam.priceOf("report", t))}
              </span>
              <span className="text-sm text-[var(--dim)]">
                {TIER_MODEL_LABEL[t]}・{TIER_NOTE[t]}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-sm text-[var(--dim)]">
        解析とレポートの文章は、使った分だけかかります（解析だけなら解析の分だけ）。同じ段のあいだは、解析し直し・書き直しに追加はかかりません。AIが動かなかったときは、自動で戻します。
      </p>
      {paidSteps.length > 0 && (
        <p className="text-base text-[var(--text)]" data-testid="ai-paid">
          この検査で支払い済み：
          {paidSteps.map((st) => `${STEP_LABEL[st]}（${TIER_LABEL[exam.paid[st]!.tier]}）`).join("、")}。
          {paidSteps.some((st) => exam.paid[st]!.tier !== exam.tier) &&
            `${TIER_LABEL[exam.tier]}に切り替えると、これから使う分は${TIER_LABEL[exam.tier]}の料金になります。`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-base text-[var(--text)]" data-testid="credit-balance">
          {noSalon
            ? "サロンに入っていないアカウントでは、AI解析を使えません"
            : balance === null
              ? "残高を読み込んでいます…"
              : `残高 ${yen(balance)}`}
        </span>
        {short && !noSalon && (
          <span className="text-base font-bold" style={{ color: "#C1272D" }}>
            残高が足りません
          </span>
        )}
        {!noSalon && !charging && (
          <button
            type="button"
            className="rounded-[var(--radius)] border border-[var(--accent)] px-3 text-base font-bold text-[var(--accent-strong)]"
            style={{ minHeight: 40 }}
            onClick={() => setCharging(true)}
          >
            チャージする
          </button>
        )}
      </div>
      {charging && <ChargePanel onClose={() => setCharging(false)} />}
    </div>
  );
}

/* ---------------- カード決済の画面から戻ったとき ---------------- */

export function CreditReturnNotice() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<"success" | "cancel" | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("credit");
    if (v !== "success" && v !== "cancel") return;
    setState(v);
    params.delete("credit");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    // 支払いの知らせがサーバーに届くまで数秒かかることがあるので、少しのあいだ読み直す。
    if (v === "success") {
      let n = 0;
      const t = window.setInterval(() => {
        void queryClient.invalidateQueries({ queryKey: ["credit"] });
        void queryClient.invalidateQueries({ queryKey: ["creditLedger"] });
        if (++n >= 5) window.clearInterval(t);
      }, 2000);
      return () => window.clearInterval(t);
    }
  }, [queryClient]);
  useEffect(() => {
    if (!state) return;
    const t = window.setTimeout(() => setState(null), 20000);
    return () => window.clearTimeout(t);
  }, [state]);
  if (!state) return null;
  return (
    <div
      role="status"
      data-testid="credit-return"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--accent-bg)] px-4 py-3 text-lg text-[var(--heading)]"
    >
      <span className="font-bold">
        {state === "success"
          ? "チャージの支払いを受け付けました。残高への反映まで数秒かかることがあります。"
          : "チャージは取りやめました（支払いはされていません）。"}
      </span>
      <button type="button" className="ml-auto text-base text-[var(--dim)] underline" onClick={() => setState(null)}>
        閉じる
      </button>
    </div>
  );
}

/* ---------------- 管理 › クレジット ---------------- */

function formatAt(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CreditPanel({ salons }: { salons: { id: string; name: string }[] }) {
  const admin = getAccess().role === "admin";
  const credit = useCredit();
  const ledger = useQuery({ queryKey: ["creditLedger"], queryFn: () => api.listCreditLedger() });
  const accounts = useQuery({ queryKey: ["creditAccounts"], queryFn: () => api.listCreditAccounts(), enabled: admin });
  const [charging, setCharging] = useState(false);
  const salonName = useMemo(() => new Map(salons.map((s) => [s.id, s.name])), [salons]);
  const total = (accounts.data?.accounts ?? []).reduce((a, x) => a + x.balance, 0);
  const balance = credit.data?.balance ?? null;
  const noSalon = credit.data && credit.data.salonId === null;

  return (
    <section aria-label="クレジット" className="flex flex-col gap-5">
      <h2 className="text-xl font-bold text-[var(--heading)]">クレジット</h2>
      <TrialNotice />

      <div className="flex flex-col gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        {noSalon ? (
          <p className="text-base text-[var(--dim)]">
            このアカウントはサロンに入っていないので、残高がありません。自分でチャージ・高精度の解析をするときは、スタッフのタブで自分の行のサロンを選んでください。
          </p>
        ) : (
          <>
            <p className="text-base text-[var(--dim)]">このサロンの残高</p>
            <p className="text-4xl font-bold text-[var(--heading)]" data-testid="credit-panel-balance">
              {balance === null ? "…" : yen(balance)}
            </p>
            <p className="text-base text-[var(--text)]">
              料金は、標準が解析 {yen(STEP_PRICE_YEN.standard.analysis)}・レポートの文章 {yen(STEP_PRICE_YEN.standard.report)}、高精度が解析 {yen(STEP_PRICE_YEN.pro.analysis)}・レポートの文章 {yen(STEP_PRICE_YEN.pro.report)}です。解析だけなら、あと標準で{proExamsLeft(balance, "standard")}回、高精度で{proExamsLeft(balance)}回できます。
            </p>
            {charging ? (
              <ChargePanel onClose={() => setCharging(false)} />
            ) : (
              <button type="button" className={`${primary} self-start`} onClick={() => setCharging(true)}>
                チャージする
              </button>
            )}
          </>
        )}
      </div>

      {admin && (
        <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 className="text-lg font-bold text-[var(--heading)]">全サロンの残高（管理者だけ）</h3>
          <p className="text-base text-[var(--text)]" data-testid="credit-total">
            未使用残高の合計：<strong>{yen(total)}</strong>
          </p>
          <p className="text-sm text-[var(--dim)]">
            前払いのクレジットは、資金決済法の「前払式支払手段」にあたります。基準日（3月31日・9月30日）の未使用残高の合計が{yen(PREPAID_NOTICE_YEN)}を超えると、財務局への届出と保証金の供託が要ります。
          </p>
          {total >= PREPAID_NOTICE_YEN * 0.8 && (
            <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
              合計が届出の目安（{yen(PREPAID_NOTICE_YEN)}）に近づいています。専門家に相談してください。
            </p>
          )}
          {(accounts.data?.accounts ?? []).length > 0 && (
            <ul className="flex flex-col gap-1">
              {accounts.data!.accounts
                .slice()
                .sort((a, b) => b.balance - a.balance)
                .map((a) => (
                  <li key={a.salonId} className="flex justify-between border-b border-[var(--border)] py-1 text-base">
                    <span>{salonName.get(a.salonId) ?? a.salonId}</span>
                    <span className="font-bold">{yen(a.balance)}</span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-lg font-bold text-[var(--heading)]">明細（新しい順）</h3>
        {ledger.error && (
          <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
            {describeFirebaseError(ledger.error)}
          </p>
        )}
        {ledger.data && ledger.data.entries.length === 0 && <p className="text-base text-[var(--dim)]">まだ明細はありません。</p>}
        {ledger.data && ledger.data.entries.length > 0 && (
          <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
            <table data-testid="credit-ledger" className="w-full text-base" style={{ borderCollapse: "collapse", minWidth: 640 }}>
              <thead>
                <tr className="bg-[var(--paper)] text-left text-sm text-[var(--dim)]">
                  <th className="px-3 py-2 font-bold">日時</th>
                  {admin && <th className="px-3 py-2 font-bold">サロン</th>}
                  <th className="px-3 py-2 font-bold">内容</th>
                  <th className="px-3 py-2 text-right font-bold">金額</th>
                  <th className="px-3 py-2 text-right font-bold">残高</th>
                  <th className="px-3 py-2 font-bold">スタッフ</th>
                </tr>
              </thead>
              <tbody>
                {ledger.data.entries.map((e) => (
                  <tr key={e.id} data-testid="credit-row" className="border-t border-[var(--border)]">
                    <td className="whitespace-nowrap px-3 py-2">{formatAt(e.at)}</td>
                    {admin && <td className="px-3 py-2">{salonName.get(e.salonId) ?? e.salonId}</td>}
                    <td className="px-3 py-2">
                      {ENTRY_LABEL[e.type] ?? e.type}
                      {entryDetail(e)}
                      {e.note && <span className="block text-sm text-[var(--dim)]">{e.note}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-bold" style={e.amount < 0 ? undefined : { color: "#1D5FA8" }}>
                      {e.amount > 0 ? "+" : ""}
                      {e.amount.toLocaleString("ja-JP")}円
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{yen(e.balanceAfter)}</td>
                    <td className="px-3 py-2">{e.byName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
