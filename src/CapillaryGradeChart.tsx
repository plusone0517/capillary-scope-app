// 血管のレポートの「今回の評価」。肌・頭皮と同じ見た目（文字・6目盛りのバー・前回からの変化）。
// 項目が2つなので、レーダーチャートは出さない（3項目以上のときだけ意味がある）。

import { CAPILLARY_GRADE_VERSION, densityGrade, shapeGrade } from "./capillaryGrades";
import { capillaryPatternByCode } from "./patterns";
import { countReason } from "./densityReading";
import { GradeRow } from "./SiteGradeChart";

type Input = { patterns: string[]; flagCount: number; density: number | null };

export function CapillaryGradeChart({
  now,
  previous,
  trialMode = false,
}: {
  now: Input;
  /** 前回の観察（あれば「前回 C → 今回 B」を出す）。 */
  previous?: Input | null;
  trialMode?: boolean;
}) {
  const shape = shapeGrade(now.patterns, now.flagCount);
  const density = densityGrade(now.density);
  const reason = countReason(now.density);
  const hasShape=shape.score!=null && now.patterns.some(p=>Object.hasOwn(capillaryPatternByCode,p));
  const hasCount=density.score!=null && now.density!=null && now.density>=0;
  if (!hasShape && !hasCount) return null;
  const prevShape = previous?.patterns.some(p=>Object.hasOwn(capillaryPatternByCode,p)) ? shapeGrade(previous.patterns, previous.flagCount).score : null;
  const prevDensity = previous ? densityGrade(previous.density).score : null;
  return (
    <div data-testid="capillary-grade-chart" className="r-small r-keep">
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {hasShape && <GradeRow id="shape" label="形の整い" score={shape.score} prevScore={prevShape} detail={shape.detail} />}
        {hasCount && <GradeRow id="density" label="本数" score={density.score} prevScore={prevDensity} detail={reason ? density.detail+"。"+reason.reason : density.detail} />}
      </div>
      <p className="r-src" style={{ marginTop: 6 }}>
        A〜Fは、撮影した範囲の形と本数を分けた目安です。詳しい見方は最後にまとめています。
        {trialMode
          ? `本数の区切りは仮のもので、このスコープでの値が集まったら見直します（${CAPILLARY_GRADE_VERSION}）。`
          : ""}
      </p>
    </div>
  );
}
