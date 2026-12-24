// 本数を、画像（視野）ごとに数えて平均する欄（一般検査・研究用で共用）。
// 画像ごとに「数える」か「評価できない」を記録する。数えた視野の平均が、その回の本数になる。
// 「数える」を押すと全画面の計測画面（DensityCounter）が開く。
import { useEffect, useState } from "react";
import { readImagePixels } from "./scaleDetect";
import { readTips, tipText, type TipReading } from "./tipReading";
import { ReviewTips } from "./ReviewTips";
import { DensityCounter } from "./DensityCounter";
import {
  loopWidthAcrossFields,
  pruneFields,
  summarizeFields,
  type FieldCounts,
} from "./densityFields";
import type { FrameInfo } from "./scopeField";

export type FieldImage = {
  /** 画像の鍵（保存前はプレビューURL、保存後は保存先のパス）。 */
  key: string;
  url: string;
  /** その画像を撮ったときの映像の情報（アプリで撮った画像だけ）。 */
  frame?: FrameInfo | null;
  isPrimary?: boolean;
  tipReading?: TipReading;
};

const smallButton =
  "min-h-12 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-bold text-[var(--text)]";
const accentButton =
  "min-h-12 flex-1 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-4 text-base font-bold text-[var(--accent-strong)] disabled:border-[var(--border)] disabled:text-[var(--dim)]";

export function DensityFieldsPanel({
  images,
  value,
  onChange,
  onRead,
}: {
  /** この観察の画像（並び順）。無ければ数えられない。 */
  images: FieldImage[];
  value: FieldCounts;
  onChange: (next: FieldCounts) => void;
  onRead?: (key: string, result: TipReading) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const keys = images.map((img) => img.key);
  const keySignature = keys.join("\n");

  // 画像を消したら、その画像の記録も外す（消した画像の本数を平均に残さない）。
  useEffect(() => {
    const pruned = pruneFields(keys, value);
    if (pruned !== value) onChange(pruned);
    // keys は毎回作り直されるので、中身（keySignature）で見る。onChange は呼び出し側で毎回作られる。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySignature, value]);

  const summary = summarizeFields(keys, value);
  const widths = loopWidthAcrossFields(
    keys.flatMap((key) => {
      const c = value[key];
      return c && c.status === "counted" ? [c.measurement] : [];
    }),
  );
  const primary = images.find(img=>img.isPrimary) ?? images[0];
  const open = openKey ? images.find((img) => img.key === openKey) : undefined;
  const openCount = open ? value[open.key] : undefined;

  if (images.length === 0) {
    return (
      <p className="text-base text-[var(--dim)]">
        画像を入れると数えられます。
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div aria-live="polite" data-testid="field-summary">
        {summary.meanDensity != null ? (
          <p className="text-base text-[var(--text)]">
            <span className="text-2xl font-bold text-[var(--heading)]">
              {summary.meanDensity}
            </span>{" "}
            本/mm
            <span className="ml-2 text-[var(--dim)]">
              {summary.countedCount >= 2
                ? `（${summary.countedCount}視野の平均：${summary.densities.join("、")}）`
                : "（1視野）"}
            </span>
          </p>
        ) : (
          <p className="text-base text-[var(--dim)]">
            「数える」で位置を確認すると本数が記録されます。
          </p>
        )}
        {summary.countedCount === 1 && (
          <p className="text-base text-[var(--dim)]">
            {images.some((img) => !value[img.key])
              ? "もう1枚も数えると、2か所の平均になります。"
              : "となりをもう1枚撮って数えると、2か所の平均になります。"}
          </p>
        )}
        {widths && (
          <p className="text-base text-[var(--text)]">
            ループの幅：平均 <span className="font-bold">{widths.meanUm}</span>{" "}
            µm、最大 <span className="font-bold">{widths.maxUm}</span> µm
            <span className="ml-2 text-[var(--dim)]">
              （{widths.measuredCount}本を測定）
            </span>
          </p>
        )}
      </div>

      <ul className="flex flex-col gap-2">
        {images.map((img, i) => {
          const c = value[img.key];
          const label = `画像${i + 1}${img.isPrimary ? "（代表）" : ""}`;
          return (
            <li
              key={img.key}
              data-testid="field-row"
              className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2"
            >
              <div className="flex items-center gap-3">
                <img
                  src={img.url}
                  onLoad={event => {
                    if (!onRead || img.tipReading || c) return;
                    const pixels = readImagePixels(event.currentTarget);
                    if (pixels) onRead(img.key, readTips(pixels, img.frame));
                  }}
                  alt=""
                  className="h-14 w-20 flex-none rounded object-cover"
                  style={{ width: "5rem", height: "3.5rem" }}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-[var(--text)]">
                    {label}
                  </p>
                  <p className="text-base text-[var(--text)]">
                    {!c && (
                      <span className="text-[var(--dim)]">
                        {img.tipReading ? tipText(img.tipReading) : "まだ数えていません"}
                      </span>
                    )}
                    {c?.status === "counted" && (
                      <>
                        <span className="font-bold">
                          {c.measurement.densityPerMm}
                        </span>{" "}
                        本/mm
                        <span className="ml-1 text-[var(--dim)]">
                          （{c.measurement.count}本／
                          {c.measurement.lengthMm.toFixed(2)}mm）
                        </span>
                      </>
                    )}
                    {c?.status === "not_evaluable" &&
                      "評価できない（数えない）"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {c?.status !== "not_evaluable" && (
                  <button
                    type="button"
                    className={accentButton}
                    aria-label={`${label}の本数を${c ? "数え直す" : "数える"}`}
                    disabled={!img.url}
                    onClick={() => setOpenKey(img.key)}
                  >
                    {c ? "数え直す" : "数える"}
                  </button>
                )}
                {c?.status === "not_evaluable" ? (
                  <button
                    type="button"
                    className={smallButton}
                    aria-label={`${label}の「評価できない」を取り消す`}
                    onClick={() => {
                      const next = { ...value };
                      delete next[img.key];
                      onChange(next);
                    }}
                  >
                    取り消す
                  </button>
                ) : (
                  <button
                    type="button"
                    className={smallButton}
                    aria-label={`${label}を「評価できない」にする`}
                    onClick={() =>
                      onChange({
                        ...value,
                        [img.key]: { status: "not_evaluable" },
                      })
                    }
                  >
                    評価できない
                  </button>
                )}
              </div>
              {img===primary && img.url && c?.status==="counted" && c.measurement.count>0 &&
                <ReviewTips url={img.url} measurement={c.measurement}
                  save={measurement=>onChange({...value,[img.key]:{status:"counted",measurement}})}/>}
            </li>
          );
        })}
      </ul>

      {open && (
        <DensityCounter
          imageUrl={open.url}
          frame={open.frame ?? null}
          initial={
            openCount?.status === "counted" ? openCount.measurement : null
          }
          onClose={() => setOpenKey(null)}
          onDone={(m) => {
            onChange({
              ...value,
              [open.key]: { status: "counted", measurement: m },
            });
            setOpenKey(null);
          }}
        />
      )}
    </div>
  );
}
