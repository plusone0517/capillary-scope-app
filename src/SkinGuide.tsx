// 肌モード（試作）の撮影ガイド：顔の図に、ゾーンの範囲と、撮る場所（番号つきの丸）を出す。
// いま撮る場所は大きい青の丸、撮り終えた場所はチェックつきの丸にする。

import {
  skinFaceImage,
  skinFaceLabels,
  skinMarkerPosition,
  skinSiteById,
  skinZonePath,
  type SkinFace,
  type SkinSiteId,
} from "./skinSites";

/** 図のうち見せる範囲（図全体に対する比）。髪の上からあごの下まで。 */
const FACE_CROP = { x: 0.15, y: 0.04, w: 0.7, h: 0.76 };

export function SkinFaceMap({
  face,
  order,
  current,
  done,
  onPick,
}: {
  face: SkinFace;
  /** 今回撮る場所（コースの順）。 */
  order: SkinSiteId[];
  current: SkinSiteId | null;
  done: SkinSiteId[];
  /** 丸を押したとき（その場所を撮る場所にする）。 */
  onPick?: (id: SkinSiteId) => void;
}) {
  // 図のうち、顔のまわりだけを見せる（肩と余白を切って、操作の欄を縦に長くしない）。
  // 丸の位置は図全体に対する比のまま使えるよう、図と丸を同じ箱（inner）に入れて箱ごとずらす。
  const crop = FACE_CROP;
  return (
    <div
      className="relative mx-auto w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)]"
      style={{ aspectRatio: `${crop.w} / ${crop.h}`, maxWidth: 300 }}
    >
      <div
        style={{
          position: "absolute",
          width: `${100 / crop.w}%`,
          aspectRatio: "1 / 1",
          left: `${(-crop.x / crop.w) * 100}%`,
          top: `${(-crop.y / crop.h) * 100}%`,
        }}
      >
      <img
        src={skinFaceImage[face]}
        alt={`顔の図（${skinFaceLabels[face]}）`}
        className="absolute inset-0 h-full w-full object-cover"
        draggable={false}
      />
      {/* ゾーンの範囲。いま撮る場所のゾーンだけ濃く見せる。 */}
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
      >
        {order.map((id) => {
          const on = id === current;
          return (
            <path
              key={id}
              data-testid="skin-zone"
              data-site={id}
              d={skinZonePath[face][id]}
              fill={on ? "rgba(29,95,168,0.30)" : "rgba(29,95,168,0.08)"}
              stroke={on ? "rgba(29,95,168,0.95)" : "rgba(29,95,168,0.35)"}
              strokeWidth={on ? 0.7 : 0.4}
              strokeLinejoin="round"
            />
          );
        })}
      </svg>
      {order.map((id) => {
        const site = skinSiteById[id];
        const p = skinMarkerPosition[face][id];
        const isCurrent = id === current;
        const isDone = done.includes(id);
        // 大きさと色はインラインで決める（styles.css の button の指定は Tailwind のクラスより強い）。
        const size = isCurrent ? 40 : 30;
        return (
          <button
            key={id}
            type="button"
            data-testid="skin-marker"
            data-site={id}
            data-state={isCurrent ? "current" : isDone ? "done" : "todo"}
            aria-label={`${site.number} ${site.name}${isCurrent ? "（いま撮る場所）" : isDone ? "（撮影済み）" : ""}`}
            onClick={() => onPick?.(id)}
            style={{
              position: "absolute",
              left: `${p.x * 100}%`,
              top: `${p.y * 100}%`,
              width: size,
              height: size,
              minHeight: 0,
              minWidth: 0,
              padding: 0,
              transform: "translate(-50%, -50%)",
              borderRadius: "9999px",
              border: `${isCurrent ? 3 : 2}px solid #ffffff`,
              background: isCurrent ? "var(--accent)" : isDone ? "var(--heading)" : "rgba(255,255,255,0.92)",
              color: isCurrent || isDone ? "#ffffff" : "var(--heading)",
              boxShadow: isCurrent ? "0 0 0 4px rgba(29,95,168,0.35)" : "0 1px 3px rgba(11,37,69,0.35)",
              fontSize: isCurrent ? 19 : 15,
              fontWeight: 700,
              lineHeight: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {isDone && !isCurrent ? "✓" : site.number}
          </button>
        );
      })}
      </div>
    </div>
  );
}
