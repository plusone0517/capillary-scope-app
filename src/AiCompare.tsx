// 高機能で、AIが前回と今回の画像を見比べた結果の表示（2026-12-02、ユーザーの決定）。
// 違いは今回の画像の上に番号の印で示し、同じ番号で文を並べる。良し悪しは書かない（AIにも書かせていない）。

import type { AiCompareResult } from "./api";
import { MarkedImage } from "./MarkedImage";

/** 違いの文の一覧（番号つき）と、変わらなかったこと。 */
export function AiCompareNotes({ compare, numbered = true }: { compare: AiCompareResult; numbered?: boolean }) {
  if (!compare.comparable) return null;
  // 違いが見当たらなかった回は、変わらなかったことだけを出す。
  if (compare.changes.length === 0) {
    const text = compare.same || compare.summary;
    return text ? (
      <p data-testid="ai-compare" className="r-small">
        {text}
      </p>
    ) : null;
  }
  return (
    <div data-testid="ai-compare" className="flex flex-col gap-1">
      {compare.changes.map((c, i) => (
        <p key={i} className="r-small" style={{ display: "flex", gap: 6 }}>
          {numbered && (
            <span
              aria-hidden
              style={{
                flex: "0 0 auto",
                minWidth: 20,
                height: 20,
                borderRadius: 9999,
                background: "var(--accent)",
                color: "#fff",
                fontSize: 12,
                fontWeight: 700,
                lineHeight: "20px",
                textAlign: "center",
                marginTop: 3,
              }}
            >
              {i + 1}
            </span>
          )}
          <span>{c.text}</span>
        </p>
      ))}
      {compare.same && <p className="r-small">{compare.same}</p>}
    </div>
  );
}

/** 見比べの結果を、今回の画像（印つき）と文で出す。血管のレポート用。 */
export function AiCompareBlock({ compare, currentSrc }: { compare: AiCompareResult; currentSrc: string | null }) {
  if (!compare.comparable) return null;
  if (compare.changes.length === 0) {
    if (!compare.same && !compare.summary) return null;
    return (
      <div className="r-nobreak mt-3 flex flex-col gap-1">
        <h3 className="r-small" style={{ fontWeight: 700, color: "var(--heading)" }}>
          前回の画像と見比べて（AI）
        </h3>
        <AiCompareNotes compare={compare} />
      </div>
    );
  }
  return (
    <div className="r-nobreak mt-3 flex flex-col gap-2">
      <h3 className="r-small" style={{ fontWeight: 700, color: "var(--heading)" }}>
        前回の画像と見比べて（AI）
      </h3>
      <div className="r-stack" style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 3fr)", gap: 12, alignItems: "start" }}>
        {currentSrc ? (
          <MarkedImage src={currentSrc} alt="今回の画像（前回との違いの場所）" findings={compare.changes} className="r-compare-img rounded" />
        ) : (
          <span />
        )}
        <AiCompareNotes compare={compare} />
      </div>
    </div>
  );
}
