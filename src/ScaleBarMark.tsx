// 画像に重ねる目盛り（長さの分かる短い線と、その長さの表示）。
// 画像そのものには描き込まない（解析に使う画像はそのまま残す）。画面とレポートで重ねて出す。
// 長さは、その画像の1ピクセルの長さ（µm）から計算する。SVG の中（画像のピクセルの座標）で使う。
import { pickScaleBar } from "./scopeField";

export function ScaleBarMark({
  imageWidthPx,
  imageHeightPx,
  umPerPx,
}: {
  imageWidthPx: number;
  imageHeightPx: number;
  umPerPx: number;
}) {
  const bar = pickScaleBar(imageWidthPx, umPerPx);
  if (!bar) return null;
  const unit = imageWidthPx / 400;
  const x0 = unit * 8;
  const x1 = x0 + bar.lengthPx;
  const y = imageHeightPx - unit * 8;
  const tick = unit * 2.6;
  const segments: [number, number, number, number][] = [
    [x0, y, x1, y],
    [x0, y - tick, x0, y + tick],
    [x1, y - tick, x1, y + tick],
  ];
  return (
    <g pointerEvents="none" data-testid="scale-bar" aria-label={`目盛り ${bar.label}`}>
      {segments.map(([ax, ay, bx, by], i) => (
        <line
          key={`shadow-${i}`}
          x1={ax}
          y1={ay}
          x2={bx}
          y2={by}
          stroke="rgba(0,0,0,0.6)"
          strokeWidth={unit * 2.4}
          strokeLinecap="round"
        />
      ))}
      {segments.map(([ax, ay, bx, by], i) => (
        <line
          key={`line-${i}`}
          x1={ax}
          y1={ay}
          x2={bx}
          y2={by}
          stroke="#ffffff"
          strokeWidth={unit * 1.1}
          strokeLinecap="round"
        />
      ))}
      <text
        x={(x0 + x1) / 2}
        y={y - unit * 4.5}
        textAnchor="middle"
        fontSize={unit * 6.5}
        fontWeight="bold"
        fill="#ffffff"
        stroke="rgba(0,0,0,0.7)"
        strokeWidth={unit * 0.9}
        paintOrder="stroke"
      >
        {bar.label}
      </text>
    </g>
  );
}
