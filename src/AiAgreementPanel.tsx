// AIの当たり具合（管理 › AIの当たり具合）。解析の指示の版ごとに、スタッフがAIの判定をどれだけ直したかを並べる。
// 数え方は aiAgreement.ts。スタッフの最終の判定と比べた数字で、専門家の判定との一致ではない。

import { useQuery } from "@tanstack/react-query";
import { api, describeFirebaseError } from "./api";
import { capillaryAgreement, siteAgreement } from "./aiAgreement";
import { capillaryPatternByCode, patternNumberByCode } from "./patterns";

const card = "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3";
const pct = (v: number | null) => (v === null ? "―" : `${Math.round(v * 100)}%`);
const patternName = (code: string) => `No.${patternNumberByCode[code] ?? "―"} ${capillaryPatternByCode[code]?.name ?? code}`;

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-sm text-[var(--dim)]">{label}</span>
      <span className="text-2xl font-bold tabular-nums text-[var(--heading)]">{value}</span>
    </div>
  );
}

export function AiAgreementPanel() {
  const data = useQuery({ queryKey: ["aiAgreement"], queryFn: () => api.listAiAgreementData() });
  if (data.error) return <p role="alert" className="text-base text-[var(--alert)]">{describeFirebaseError(data.error)}</p>;
  if (!data.data) return <p className="text-base text-[var(--dim)]">読み込んでいます…</p>;
  const cap = capillaryAgreement(data.data.reviews);
  const site = siteAgreement(data.data.sites);
  return (
    <section aria-label="AIの当たり具合" className="flex flex-col gap-3">
      <h2 className="text-lg font-bold text-[var(--heading)]">血管の形（28種）</h2>
      {cap.length > 0 && <p className="text-base text-[var(--dim)]">
        モデルと解析の指示の版ごとに、スタッフが保存した結果との一致を集計しています。対象画像は異なるため、数値だけでモデルの優劣は判断できません。
      </p>}
      {cap.length === 0 && <p className="text-base text-[var(--dim)]">AIを使った記録はまだありません。</p>}
      {cap.map((r) => (
        <div key={JSON.stringify([r.version, r.model])} data-testid="agreement-capillary" className={`${card} flex flex-col gap-2`}>
          <p className="text-base font-bold text-[var(--heading)]">
            {r.model}（{r.records}件） <span className="font-normal text-[var(--dim)]">{r.version}</span>
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Cell label="AIの形をそのまま残した" value={pct(r.keptRate)} />
            <Cell label="保存した形をAIが拾えた" value={pct(r.coveredRate)} />
            <Cell label="直しなし" value={pct(r.unchangedRate)} />
          </div>
          {r.topRemoved.length > 0 && (
            <p className="text-base text-[var(--dim)]">
              よく外した：{r.topRemoved.map((x) => `${patternName(x.code)}（${x.count}）`).join("、")}
            </p>
          )}
          {r.topAdded.length > 0 && (
            <p className="text-base text-[var(--dim)]">
              よく足した：{r.topAdded.map((x) => `${patternName(x.code)}（${x.count}）`).join("、")}
            </p>
          )}
        </div>
      ))}
      <h2 className="text-lg font-bold text-[var(--heading)]">肌・頭皮の評価</h2>
      {site.length === 0 && <p className="text-base text-[var(--dim)]">AIを使った記録はまだありません。</p>}
      {site.map((r) => (
        <div key={r.version} data-testid="agreement-site" className={`${card} flex flex-col gap-2`}>
          <p className="text-base font-bold text-[var(--heading)]">
            {r.version}（{r.pairs}項目）
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Cell label="同じ段階" value={pct(r.exactRate)} />
            <Cell label="1段階以内" value={pct(r.nearRate)} />
          </div>
          <ul className="flex flex-col text-base text-[var(--dim)]">
            {r.byItem.map((x) => (
              <li key={x.item.id}>
                {x.item.label.replace(/（.*）/, "")}：{pct(x.exactRate)}（{x.pairs}）
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
