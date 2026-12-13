// 肌モード（試作）の撮影ガイド：顔の図に、ゾーンの範囲と、撮る場所（番号つきの丸）を出す。
// いま撮る場所は大きい青の丸、撮り終えた場所はチェックつきの丸にする。

import {
  type GuideSite,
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
        // 見える丸は今までどおり（いま撮る場所 40px・ほか 30px）。押せる範囲は
        // 44px 以上にする決まりのため、ボタン自体は 52px／44px の透明な円にする
        // （2026-12-13。丸そのものを大きくすると、ほおと鼻の丸が重なるため）。
        const size = isCurrent ? 40 : 30;
        const hitSize = isCurrent ? 52 : 44;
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
              width: hitSize,
              height: hitSize,
              minHeight: 44,
              minWidth: 44,
              padding: 0,
              transform: "translate(-50%, -50%)",
              borderRadius: "9999px",
              border: "none",
              background: "transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: size,
                height: size,
                flexShrink: 0,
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
            </span>
          </button>
        );
      })}
      </div>
    </div>
  );
}

/** 図の無いモード（頭皮）の案内：撮る場所を番号つきの一覧で出す。押すと、その場所を撮る場所にする。 */
export function SiteList({
  sites,
  current,
  done,
  onPick,
}: {
  sites: GuideSite[];
  current: string | null;
  done: string[];
  onPick?: (id: string) => void;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {sites.map((site) => {
        const isCurrent = site.id === current;
        const isDone = done.includes(site.id);
        return (
          <li key={site.id}>
            <button
              type="button"
              data-testid="skin-marker"
              data-site={site.id}
              data-state={isCurrent ? "current" : isDone ? "done" : "todo"}
              aria-label={`${site.number} ${site.name}${isCurrent ? "（いま撮る場所）" : isDone ? "（撮影済み）" : ""}`}
              onClick={() => onPick?.(site.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                width: "100%",
                minHeight: 52,
                padding: "6px 12px",
                textAlign: "left",
                borderRadius: "var(--radius)",
                border: `2px solid ${isCurrent ? "var(--accent)" : "var(--border)"}`,
                background: isCurrent ? "rgba(29,95,168,0.10)" : "var(--surface)",
                color: "var(--text)",
                fontSize: 18,
                fontWeight: isCurrent ? 700 : 400,
              }}
            >
              <span
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 34,
                  height: 34,
                  flexShrink: 0,
                  borderRadius: "9999px",
                  background: isCurrent ? "var(--accent)" : isDone ? "var(--heading)" : "var(--paper)",
                  color: isCurrent || isDone ? "#ffffff" : "var(--heading)",
                  fontSize: 16,
                  fontWeight: 700,
                }}
              >
                {isDone && !isCurrent ? "✓" : site.number}
              </span>
              <span>
                {site.name}
                <span style={{ marginLeft: 8, fontSize: 15, fontWeight: 400, color: "var(--dim)" }}>{site.where}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
