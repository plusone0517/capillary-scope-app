import type { ObservationRecord } from "./api";
import type { FieldCounts, FieldSummary } from "./densityFields";
import { zoomLabel } from "./zoomLabel";
import { measurements } from "./fieldReview";
import { PatternDiagram } from "./PatternDiagram";
import { patternNumberByCode } from "./patterns";
import { percentText } from "./shapeComments";
import { tipText } from "./tipReading";

const confidenceLabels = { high: "高", medium: "中", low: "低" };

export function PatternCaption({code}:{code:string}) {
  return <figcaption className="r-small font-bold rp-pattern-caption">
    <span>28型の模式図</span>{" "}<b>No.{patternNumberByCode[code]}</b>
  </figcaption>;
}

export function PatternEvidence({ obs, code, name, research }: {
  obs: ObservationRecord; code: string; name: string; research?: boolean;
}) {
  const match = obs.patternMatches?.find(m => m.code === code);
  if (!match) return null;
  const index = obs.images.findIndex(img => img.id === match.imageKey);
  const frame = obs.patternFrames?.find(img => img.id === match.imageKey);
  const image = obs.images[index] ?? frame;
  // 他の画像や代表画像で代用すると印の場所が変わってしまう。
  if (!image) return null;
  const point=match.location && [match.location.x,match.location.y].every(v=>Number.isFinite(v)&&v>=0&&v<=100) ? match.location : null;
  const source = frame ? `動画の場面 ${frame.number}` : `画像${index + 1}`;
  return (
    <div className="r-match px-4 pt-3" data-testid="pattern-evidence">
      <figure className="min-w-0">
        <PatternCaption code={code}/>
        <PatternDiagram code={code} title={name + "の模式図"} className="h-36 w-full rounded border border-[var(--border)]" />
      </figure>
      <figure className="min-w-0">
        <figcaption className="r-small font-bold">{source}{match.partial && "（一部のみ）"}{!frame && <span className="rp-capture">{zoomLabel(measurements(obs).get(match.imageKey), obs.images[index]?.frame)}</span>}</figcaption>
        <div className="flex h-36 items-center justify-center rounded bg-[var(--paper)]">
          {image.url ? (
            <div className="relative max-w-full">
              <img src={image.url} alt={name + "の照合画像"} className="block max-h-36 max-w-full" />
              {point && (
                <span aria-hidden data-testid="pattern-location" style={{
                  position: "absolute", left: point.x + "%", top: point.y + "%",
                  transform: "translate(-50%,-50%)", width: 20, height: 20, borderRadius: "50%",
                  border: "2px solid white", boxShadow: "0 0 0 2px var(--accent), inset 0 0 0 1px var(--accent)",
                }} />
              )}
            </div>
          ) : <span className="r-small">画像を表示できません</span>}
        </div>
      </figure>
      <div className="min-w-0">
        <p className="r-small font-bold">この形が見えた枚数</p>
        {research && match.reason && <p className="r-body">{match.reason}</p>}
        <p className="r-small">
          {match.totalFrames}枚のうち{match.hitFrames}枚{percentText(match)}
          {research && <> ／ AIの確信度　{confidenceLabels[match.confidence]}</>}
        </p>
        {!match.location && <p className="r-small">写真のどの部分かは特定できていません。</p>}
      </div>
    </div>
  );
}

export function CountDetails({ obs, fields, summary, valid, pending, research }: {
  obs: ObservationRecord; fields: FieldCounts; summary: FieldSummary; valid: boolean; pending: boolean; research?: boolean;
}) {
  const min = Math.min(...summary.densities);
  const max = Math.max(...summary.densities);
  const lines = obs.images.flatMap((image, i) => {
    const field = fields[image.id];
    const label = `画像${i + 1}${image.isPrimary ? "（代表）" : ""}`;
    if (field?.status === "not_evaluable") return [label + "　先端の位置を再確認するため集計から除外"];
    if (field?.status === "counted") {
      if (!valid || obs.images.length === 1) return [];
      const m = field.measurement;
      return [`${label}　${m.lengthMm.toFixed(2)} mmで${m.count}本（${m.densityPerMm} 本/mm）`];
    }
    if (research && image.tipReading && (valid || obs.densityPerMm == null)) {
      return [label + "　" + tipText(image.tipReading)];
    }
    return [];
  });
  const unverified = research && (valid || obs.densityPerMm == null) && pending;
  return (
    <>
      {valid && summary.countedCount >= 2 && (
        <p className="r-small">
          {min === max
            ? "確認したすべての画像で、1mmあたりの本数は同じでした。"
            : `画像ごとに${min}〜${max} 本/mmで、最も多い画像と少ない画像の差は${Number((max - min).toFixed(1))} 本/mmでした。`}
        </p>
      )}
      {valid && summary.countedCount === 1 && (
        <p className="r-small">1か所の計測値です。隣の場所も数えると、場所による違いを比べられます。</p>
      )}
      {lines.length > 0 && (
        <div className="mt-2 border-t border-[var(--border)] pt-2">
          {lines.map(line => <p key={line} className="r-small">{line}</p>)}
          {unverified && <p className="r-small font-bold">先端候補は自動検出の参考値です。平均や評価には含めていません。</p>}
        </div>
      )}
    </>
  );
}
