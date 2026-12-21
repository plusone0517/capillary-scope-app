// 肌・頭皮のレポートの「評価」（A〜F の6段階）。
// 項目ごとに、撮った場所の平均を文字とバーで出し、レーダーチャートで前回と重ねる。
// 数字の元は、スタッフが確かめて選んだ段階（AIの候補のままではない）。

import { gradeScore, itemAverages, pairedPreviousAverages, scoreLetter, type ExamItem, type SiteGrades } from "./examItems";

const PREV_COLOR = "#7b8494";

function Radar({ now, before }: { now: (number | null)[]; before: (number | null)[] | null }) {
  const n = now.length;
  const C = 110;
  const R = 92;
  const at = (i: number, score: number) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    const r = (R * score) / 6;
    return [C + r * Math.cos(angle), C + r * Math.sin(angle)] as const;
  };
  const ring = (score: number) =>
    Array.from({ length: n }, (_, i) => at(i, score).map((v) => v.toFixed(1)).join(",")).join(" ");
  const shape = (scores: (number | null)[]) =>
    scores
      .map((s, i) => (s === null ? null : at(i, s).map((v) => v.toFixed(1)).join(",")))
      .filter(Boolean)
      .join(" ");
  const enough = (scores: (number | null)[]) => scores.filter((s) => s !== null).length >= 3;
  return (
    <g>
      {[1, 2, 3, 4, 5, 6].map((s) => (
        <polygon key={s} points={ring(s)} fill="none" stroke="var(--border)" strokeWidth={s === 6 ? 1.5 : 1} />
      ))}
      {Array.from({ length: n }, (_, i) => {
        const [x, y] = at(i, 6);
        return <line key={i} x1={C} y1={C} x2={x} y2={y} stroke="var(--border)" strokeWidth={1} />;
      })}
      {before && enough(before) && (
        <polygon points={shape(before)} fill="none" stroke={PREV_COLOR} strokeWidth={2} strokeDasharray="5 4" />
      )}
      {enough(now) && (
        <polygon points={shape(now)} fill="var(--accent)" fillOpacity={0.14} stroke="var(--accent)" strokeWidth={2.5} />
      )}
      {now.map((s, i) => {
        if (s === null) return null;
        const [x, y] = at(i, s);
        return <circle key={i} cx={x} cy={y} r={4} fill="var(--accent)" stroke="#ffffff" strokeWidth={1.5} />;
      })}
    </g>
  );
}

export function SiteGradeChart({
  items,
  siteIds,
  grades,
  previous,
}: {
  items: ExamItem[];
  /** 今回、画像のある場所。 */
  siteIds: string[];
  grades: Record<string, SiteGrades>;
  /** 前回の記録（あれば重ねる）。 */
  previous?: { grades: Record<string, SiteGrades> } | null;
}) {
  const now = itemAverages(items, siteIds, grades);
  if (now.every((a) => a.score === null)) return null;
  // 前回は、今回と同じ場所どうしで比べる（場所がそろわない項目は、前回を出さない）。
  const before = previous ? pairedPreviousAverages(items, siteIds, grades, previous.grades) : null;
  const hasBefore = Boolean(before?.some((score) => score !== null));
  const n = now.length;
  const C = 110;
  const labelAt = (i: number) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [C + 110 * Math.cos(angle), C + 110 * Math.sin(angle)] as const;
  };
  const summary = now.map((a) => `${a.item.label} ${a.score === null ? "評価なし" : scoreLetter(a.score)}`).join("、");

  return (
    <div data-testid="site-grade-chart" className="r-small">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(340px, 100%), 1fr))", gap: 16, alignItems: "center" }}>
        <svg viewBox="-104 -24 428 268" role="img" aria-label={`評価のレーダーチャート。${summary}`} style={{ width: "100%", height: "auto", maxWidth: 440, justifySelf: "center", breakInside: "avoid" }}>
          <Radar now={now.map((a) => a.score)} before={hasBefore ? before : null} />
          {now.map((a, i) => {
            const [x, y] = labelAt(i);
            const anchor = Math.abs(x - C) < 8 ? "middle" : x > C ? "start" : "end";
            return (
              <text key={a.item.id} x={x} y={y} textAnchor={anchor} dominantBaseline="middle" fontSize={17} fontWeight={700} fill="var(--heading)">
                {a.item.label}
              </text>
            );
          })}
          <text x={C + 4} y={C - 92 + 12} fontSize={12} fill="var(--dim)">
            A
          </text>
          <text x={C + 4} y={C - 15 + 12} fontSize={12} fill="var(--dim)">
            F
          </text>
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {now.map((a, i) => (
            <GradeRow
              key={a.item.id}
              id={a.item.id}
              label={a.item.label}
              score={a.score}
              prevScore={hasBefore ? (before![i] ?? null) : null}
            />
          ))}
        </div>
      </div>
      <p className="r-src" style={{ marginTop: 6 }}>
        A〜F の6段階です（A がいちばん上）。{siteIds.length > 1 ? "2か所以上で評価した項目は、その平均を出しています。" : ""}
        {hasBefore ? "青い線が今回、点線が前回です（同じ場所どうしで比べています）。" : ""}
      </p>
    </div>
  );
}

/** 評価の1行（文字・6目盛りのバー・前回からの変化）。血管のレポートでも使う。 */
export function GradeRow({
  id,
  label,
  score,
  prevScore,
  detail,
}: {
  id: string;
  label: string;
  score: number | null;
  prevScore: number | null;
  /** 項目名の下に添える言葉（血管の「1mmあたり6.4本」など）。 */
  detail?: string;
}) {
  const letter = score === null ? "―" : scoreLetter(score);
  const filled = score === null ? 0 : Math.round(score);
  const prevLetter = prevScore === null ? null : scoreLetter(prevScore);
  return (
    <div data-testid="site-grade-row" data-item={id} className="r-nobreak" style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span
        data-testid="site-grade-letter"
        style={{
          flex: "none",
          width: "2.2em",
          height: "2.2em",
          borderRadius: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 700,
          fontSize: "1.25em",
          color: score === null ? "var(--dim)" : "#ffffff",
          background: score === null ? "var(--border)" : "var(--accent)",
        }}
      >
        {letter}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, color: "var(--heading)" }}>{label}</span>
          {/* 補助の表示も小さくしない（印刷で 18pt 未満になるため。2026-12-13）。 */}
          {score !== null && prevLetter && (
            <span data-testid="site-grade-change" style={{ color: "var(--dim)" }}>
              {prevLetter === letter ? "前回と同じ" : `前回 ${prevLetter} → 今回 ${letter}`}
            </span>
          )}
        </div>
        {detail && (
          <div data-testid="grade-detail" style={{ color: "var(--dim)" }}>
            {detail}
          </div>
        )}
        <div style={{ display: "flex", gap: 3, marginTop: 5 }} aria-hidden="true">
          {[1, 2, 3, 4, 5, 6].map((s) => (
            <span key={s} style={{ flex: 1, height: 9, borderRadius: 2, background: s <= filled ? "var(--accent)" : "var(--border)" }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** 表の中の、1か所ぶんの評価（文字を大きく、言葉を添える）。 */
export function GradeCell({ item, gradeId }: { item: ExamItem; gradeId: string | undefined }) {
  const g = item.grades.find((x) => x.id === gradeId);
  if (!g || gradeScore(item, gradeId) === null || !g.letter) return null;
  return (
    <>
      <span style={{ fontWeight: 700, color: "var(--accent-strong)", marginRight: 6 }}>{g.letter}</span>
      {g.label}
    </>
  );
}
