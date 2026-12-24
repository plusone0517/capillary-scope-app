// レポートの「評価の根拠」の欄（血管・肌・頭皮で共通）。文は src/gradeBasis.ts。
import { GRADE_BASIS_NOTE, type BasisLine } from "./gradeBasis";

export function GradeBasis({ lines, items }: { lines: BasisLine[]; items?: string[] }) {
  const shown = items ? lines.filter((l) => items.includes(l.item)) : lines;
  if (shown.length === 0) return null;
  return (
    <div data-testid="grade-basis" className="r-small" style={{ marginTop: 10 }}>
      <p className="font-bold" style={{ color: "var(--heading)" }}>評価の根拠</p>
      {shown.map((l) => (
        <p key={l.item} data-testid="grade-basis-line" style={{ marginTop: 4 }}>
          <span className="font-bold">{l.item}：</span>
          {l.text}
        </p>
      ))}
      <p style={{ marginTop: 4 }}>{GRADE_BASIS_NOTE}</p>
    </div>
  );
}
