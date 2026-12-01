// 同意の記録欄（一般検査・研究用・肌・頭皮で使う）。
// 判定ルールは consent.ts にあり、ここは入力だけを受け持つ。
// 2026-12-01、ユーザーの指示「同意は一括で、同意ボタン1つ。詳細に分けなくていい」「同意は2回目以降はその顧客では表示しない」：
// - 主な使い方は「説明を画面に出して、同意をもらう」→ お客様が「同意する」を1回押す（ConsentDialog）。
// - いただいた同意は顧客の記録にも残し（api.saveCustomerConsent）、次の観察からはそれを使って、画面を出さない。
// - 個別の選択肢（A・B・C）は、同意いただけなかったときなどのために、閉じた欄に残してある（スタッフが入力）。

import { useEffect, useRef, useState } from "react";
import { api, describeFirebaseError } from "./api";
import { ConsentDialog } from "./ConsentDialog";
import type { CustomerRecord } from "./customer";
import {
  UNCONFIRMED_CONSENT,
  caseScopeLabels,
  consentAnswerLabels,
  isConsentComplete,
  normalizeConsent,
  type CaseScope,
  type ConsentAnswer,
  type ConsentState,
} from "./consent";

// styles.css の `input { width: 100%; min-height: 48px; padding: … }` は
// レイヤー外の指定で Tailwind のクラスより強いため、ラジオの大きさは
// インラインスタイルで固定する（指定しないと丸が横に広がる）。
const radioStyle = {
  width: "1.5rem",
  height: "1.5rem",
  minHeight: 0,
  padding: 0,
  flexShrink: 0,
} as const;

const optionClass = (selected: boolean) =>
  `flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[var(--radius)] border px-4 text-base text-[var(--text)] ${
    selected
      ? "border-2 border-[var(--accent)] bg-[var(--paper)] font-bold"
      : "border-[var(--border)] bg-[var(--surface)]"
  }`;

const ANSWERS: ConsentAnswer[] = ["granted", "declined", "unconfirmed"];
const SCOPES: CaseScope[] = ["internal", "anonymous"];

function AnswerGroup({
  legend,
  name,
  value,
  onChange,
  compact = false,
}: {
  legend: string;
  name: string;
  value: ConsentAnswer;
  onChange: (next: ConsentAnswer) => void;
  compact?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend
        className={`text-base font-medium text-[var(--text)] ${compact ? "mb-1" : "mb-2"}`}
      >
        {legend}
      </legend>
      <div className="flex flex-wrap gap-2">
        {ANSWERS.map((answer) => (
          <label
            key={answer}
            className={optionClass(value === answer)}
          >
            <input
              type="radio"
              style={radioStyle}
              name={name}
              checked={value === answer}
              onChange={() => onChange(answer)}
            />
            {consentAnswerLabels[answer]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ConsentFields({
  value,
  onChange,
  idPrefix = "consent",
  className = "",
  compact = false,
  customer = null,
}: {
  /** いま選んでいるお客様。前にいただいた同意があれば、それを使う。 */
  customer?: CustomerRecord | null;
  value: ConsentState;
  onChange: (next: ConsentState) => void;
  /** 同じ画面に複数置く場合に radio の name が衝突しないようにする。 */
  idPrefix?: string;
  className?: string;
  /** 一般検査用の省スペース表示（説明文を省き、見出しと間隔を詰める）。 */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // いまの同意がどのお客様のものか（前回の同意を使っているときは、その日付も）。
  const [owner, setOwner] = useState<{ customerId: string | null; reusedAt: string | null } | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const complete = isConsentComplete(value);

  const persist = (next: ConsentState, customerId: string | null) => {
    if (!customerId || !isConsentComplete(next)) return;
    setSaveError(null);
    api.saveCustomerConsent({ customerId, consent: next }).catch((e: unknown) => setSaveError(describeFirebaseError(e)));
  };

  // お客様を選んだ・変えたとき：前にいただいた同意があれば、それを使う（同意の画面は出さない）。
  useEffect(() => {
    const id = customer?.id ?? null;
    if (owner && owner.customerId === id) return;
    const current = valueRef.current;
    const currentComplete = isConsentComplete(current);
    // この画面で、お客様を選ぶ前にいただいた同意。
    const recordedBeforeCustomer = owner !== null && owner.customerId === null && currentComplete;
    // ほかのお客様の同意（お客様を選び直したとき）。
    const belongsToOther = owner !== null && owner.customerId !== null;
    if (!id) {
      if (belongsToOther) {
        setOwner(null);
        onChange({ ...UNCONFIRMED_CONSENT });
      }
      return;
    }
    if (recordedBeforeCustomer) {
      setOwner({ customerId: id, reusedAt: null });
      persist(current, id);
      return;
    }
    if (owner === null && currentComplete) {
      // 保存済みの観察を開いたとき：その回に記録した同意をそのまま使う（顧客の最新で上書きしない）。
      setOwner({ customerId: id, reusedAt: null });
      return;
    }
    if (customer?.consent) {
      onChange(customer.consent.state);
      setOwner({ customerId: id, reusedAt: customer.consent.at ?? "" });
      return;
    }
    setOwner({ customerId: id, reusedAt: null });
    if (belongsToOther && currentComplete) onChange({ ...UNCONFIRMED_CONSENT });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id]);

  const record = (next: ConsentState) => {
    onChange(next);
    const id = customer?.id ?? null;
    setOwner({ customerId: id, reusedAt: null });
    persist(next, id);
  };
  // 範囲の整合（同意なしなら範囲を持たない等）は normalizeConsent に任せる。
  // ここで直した内容は「スタッフが入力した」記録になる。
  const set = (patch: Partial<ConsentState>) => record(normalizeConsent({ ...value, ...patch, method: "staff" }));

  const allGranted =
    value.aiAnalysis === "granted" && value.caseUse === "granted" && value.futureResearch === "granted";
  const reusedAt = owner?.reusedAt;
  const dayText = (iso: string) => (iso ? new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" }) : "");

  return (
    <section
      aria-label="同意の記録"
      className={`flex flex-col ${compact ? "gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3" : "gap-4"} ${className}`}
    >
      <h2 className={`font-bold text-[var(--text)] ${compact ? "text-base" : "text-xl"}`}>同意の記録</h2>
      {complete ? (
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" data-testid="consent-status" className="text-base font-bold text-[var(--text)]">
            {reusedAt !== null && reusedAt !== undefined
              ? `前回${reusedAt ? `（${dayText(reusedAt)}）` : ""}いただいた同意を使います`
              : value.method === "screen"
                ? "同意をいただきました（画面で確認）"
                : "スタッフが記録しました"}
            {!allGranted && "（同意いただけなかった項目があります）"}
          </span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="min-h-11 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
          >
            確認し直す
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="min-h-12 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-base font-bold text-white"
          >
            説明を画面に出して、同意をもらう
          </button>
          <span role="status" data-testid="consent-status" className="text-base text-[var(--dim)]">
            まだ確認していません
          </span>
        </div>
      )}
      {!compact && !complete && (
        <p className="text-base leading-relaxed text-[var(--dim)]">
          同意をいただくまで、AIの解析は使えません。いただいた同意は、このお客様の次の観察から自動で使います。
        </p>
      )}
      {saveError && (
        <p role="alert" className="text-base font-bold" style={{ color: "#C1272D" }}>
          お客様の記録に同意を残せませんでした（この観察には記録されています）：{saveError}
        </p>
      )}
      {open && (
        <ConsentDialog
          customerName={customer?.displayName ?? null}
          onRecord={(next) => {
            record(next);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
      <details className="flex flex-col gap-3">
        <summary className="cursor-pointer text-base text-[var(--dim)]">
          項目ごとに記録する（同意いただけなかったときなど）
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <AnswerGroup
            legend="A. AIによる解析のために、画像と所見を送ることへの同意"
            name={`${idPrefix}-ai`}
            value={value.aiAnalysis}
            onChange={(aiAnalysis) => set({ aiAnalysis })}
            compact={compact}
          />
          <AnswerGroup
            legend="B. 事例として紹介することへの同意"
            name={`${idPrefix}-case`}
            value={value.caseUse}
            onChange={(caseUse) => set({ caseUse })}
            compact={compact}
          />
          {value.caseUse === "granted" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-base font-medium text-[var(--text)]">紹介してよい範囲</legend>
              <div className="flex flex-wrap gap-2">
                {SCOPES.map((scope) => (
                  <label key={scope} className={optionClass(value.caseScope === scope)}>
                    <input
                      type="radio"
                      style={radioStyle}
                      name={`${idPrefix}-scope`}
                      checked={value.caseScope === scope}
                      onChange={() => set({ caseScope: scope })}
                    />
                    {caseScopeLabels[scope]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <AnswerGroup
            legend="C. 将来、研究に利用することへの同意"
            name={`${idPrefix}-research`}
            value={value.futureResearch}
            onChange={(futureResearch) => set({ futureResearch })}
            compact={compact}
          />
        </div>
      </details>
    </section>
  );
}
