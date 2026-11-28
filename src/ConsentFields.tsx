// 同意の記録欄（一般検査・研究用の両方で使う）。
// 判定ルールは consent.ts にあり、ここは入力だけを受け持つ。
// 主な使い方は「説明を画面に出して、同意を確認する」（ConsentDialog）。
// 下の選択肢は、記録の内容を見るため・紙や口頭で確かめた内容をスタッフが入れるためのもの。

import { useState } from "react";
import { ConsentDialog } from "./ConsentDialog";
import {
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
  customerName = null,
}: {
  /** 説明の画面に出すお名前。 */
  customerName?: string | null;
  value: ConsentState;
  onChange: (next: ConsentState) => void;
  /** 同じ画面に複数置く場合に radio の name が衝突しないようにする。 */
  idPrefix?: string;
  className?: string;
  /** 一般検査用の省スペース表示（説明文を省き、見出しと間隔を詰める）。 */
  compact?: boolean;
}) {
  // 範囲の整合（同意なしなら範囲を持たない等）は normalizeConsent に任せる。
  // ここで直した内容は「スタッフが入力した」記録になる。
  const set = (patch: Partial<ConsentState>) =>
    onChange(normalizeConsent({ ...value, ...patch, method: "staff" }));
  const [open, setOpen] = useState(false);
  const complete = isConsentComplete(value);

  return (
    <section
      aria-label="同意の記録"
      className={`flex flex-col ${compact ? "gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3" : "gap-4"} ${className}`}
    >
      <h2 className={`font-bold text-[var(--text)] ${compact ? "text-base" : "text-xl"}`}>
        同意の記録
      </h2>
      {!compact && (
        <p className="text-base leading-relaxed text-[var(--dim)]">
          説明を画面に出して、お客様に選んでいただいた内容を記録します。未確認のままの記録は、AIの解析にも、事例の紹介にも、研究にも使いません。
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`min-h-12 rounded-[var(--radius)] px-4 text-base font-bold ${
            complete
              ? "border-2 border-[var(--accent)] bg-[var(--surface)] text-[var(--accent-strong)]"
              : "bg-[var(--accent)] text-white"
          }`}
        >
          {complete ? "説明を画面に出して、確認し直す" : "説明を画面に出して、同意を確認する"}
        </button>
        <span role="status" className="text-base text-[var(--dim)]">
          {complete
            ? value.method === "screen"
              ? "画面で確認済み"
              : "スタッフが入力済み"
            : "まだ確認していません"}
        </span>
      </div>
      {open && (
        <ConsentDialog
          customerName={customerName}
          initial={value}
          onRecord={(next) => {
            onChange(next);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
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
              <label
                key={scope}
                className={optionClass(value.caseScope === scope)}
              >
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
    </section>
  );
}
