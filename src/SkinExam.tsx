// 肌モード（試作）：顔の図で撮る場所を案内し、場所ごとに1枚ずつ撮る。
//
// いまは撮影の案内までの試作で、撮った画像はまだ保存しない（解析とレポートはこれから作る）。
// 撮った画像は「画像を保存する」で端末に保存できる（解析の作り込みに使う画像を集めるため）。
// 肌は、角質のめくれ（乾燥のサイン）が見えなくなるので、オイルを使わずに撮る。

import { useState } from "react";
import {
  CaptureControls,
  CaptureIntro,
  CaptureMediaDisplay,
  useCapturePanel,
} from "./CapturePanel";
import type { CapturedImage } from "./camera";
import type { SimpleGo } from "./SimpleExam";
import { SkinFaceMap } from "./SkinGuide";
import {
  nextSite,
  sitesOfCourse,
  skinCourseLabels,
  skinFaceLabels,
  skinSiteById,
  type SkinCourse,
  type SkinFace,
  type SkinSiteId,
} from "./skinSites";

const FACE_KEY = "capillary-skin:face";
const COURSE_KEY = "capillary-skin:course";

function loadChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = window.localStorage.getItem(key);
    if (v && (allowed as readonly string[]).includes(v)) return v as T;
  } catch {
    // 読めないときは既定にする。
  }
  return fallback;
}

function saveChoice(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 保存できなくても、その場の表示は変わる。
  }
}

function fileNameOf(id: SkinSiteId, img: CapturedImage): string {
  const ext = img.mimeType === "image/png" ? "png" : "jpg";
  return `hada-${skinSiteById[id].number}-${id}.${ext}`;
}

function download(id: SkinSiteId, img: CapturedImage) {
  const a = document.createElement("a");
  a.href = `data:${img.mimeType};base64,${img.dataBase64}`;
  a.download = fileNameOf(id, img);
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const choiceButton = (on: boolean): React.CSSProperties => ({
  minHeight: 48,
  padding: "0 16px",
  borderRadius: "var(--radius)",
  border: `2px solid ${on ? "var(--accent)" : "var(--border)"}`,
  background: on ? "var(--accent)" : "var(--surface)",
  color: on ? "#ffffff" : "var(--text)",
  fontSize: 16,
  fontWeight: on ? 700 : 400,
});

export function SkinNewScreen({ go }: { go: SimpleGo }) {
  const [face, setFace] = useState<SkinFace>(() => loadChoice(FACE_KEY, ["female", "male"], "female"));
  const [course, setCourse] = useState<SkinCourse>(() => loadChoice(COURSE_KEY, ["quick", "full"], "full"));
  const [shots, setShots] = useState<Partial<Record<SkinSiteId, CapturedImage>>>({});
  // 丸や「撮り直す」で選んだ場所（選んでいなければ、まだ撮っていない最初の場所）。
  const [picked, setPicked] = useState<SkinSiteId | null>(null);

  const order = sitesOfCourse(course);
  const current = picked && order.includes(picked) ? picked : nextSite(order, shots);
  const done = order.filter((id) => shots[id]);
  const currentSite = current ? skinSiteById[current] : null;

  // 撮影の部品には画像を持たせず、撮った1枚を「いま撮る場所」に割り当てる。
  const cap = useCapturePanel({
    images: [],
    primaryIndex: 0,
    onChange: (next) => {
      if (next.length === 0 || !current) return;
      // 1枚目は「いま撮る場所」に、2枚目からは（まとめて取り込んだとき）まだ撮っていない場所に順に入れる。
      setShots((prev) => {
        const out = { ...prev, [current]: next[0] };
        for (const img of next.slice(1)) {
          const site = nextSite(order, out);
          if (!site) break;
          out[site] = img;
        }
        return out;
      });
      setPicked(null);
    },
    video: null,
    onVideoChange: () => {},
  });

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-wide text-[var(--heading)]">肌の観察（試作）</h1>
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          一覧に戻る
        </button>
      </div>

      <div className="flex flex-col gap-8 lg:grid lg:h-[calc(100dvh-16.44rem)] lg:min-h-[400px] lg:grid-cols-[minmax(400px,470px)_minmax(0,1fr)] lg:gap-6">
        <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:pr-1">
          <p className="order-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] px-4 py-3 text-base leading-relaxed text-[var(--text)]">
            試作です。撮った画像はまだ記録に保存されません（「画像を保存する」で、この端末に保存できます）。
          </p>

          <section aria-label="撮る場所" className="order-2 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">1. 撮る場所</h2>
            <div className="flex flex-wrap gap-2" role="group" aria-label="コース">
              {(Object.keys(skinCourseLabels) as SkinCourse[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={course === c}
                  style={choiceButton(course === c)}
                  onClick={() => {
                    setCourse(c);
                    setPicked(null);
                    saveChoice(COURSE_KEY, c);
                  }}
                >
                  {skinCourseLabels[c]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="顔の図">
              <span className="text-base text-[var(--dim)]">顔の図：</span>
              {(Object.keys(skinFaceLabels) as SkinFace[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={face === f}
                  style={choiceButton(face === f)}
                  onClick={() => {
                    setFace(f);
                    saveChoice(FACE_KEY, f);
                  }}
                >
                  {skinFaceLabels[f]}
                </button>
              ))}
            </div>
            <SkinFaceMap face={face} order={order} current={current} done={done} onPick={setPicked} />
            <div
              data-testid="skin-current"
              className="rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-3"
            >
              {currentSite ? (
                <>
                  <p className="text-xl font-bold text-[var(--heading)]">
                    {currentSite.number}　{currentSite.name}　を撮ります
                  </p>
                  <p className="text-lg leading-relaxed text-[var(--text)]">
                    {currentSite.where}に、スコープを軽く当てます。オイルは使いません。
                  </p>
                  <p className="text-base text-[var(--dim)]">ここで見るもの：{currentSite.looksAt}</p>
                  <p className="mt-1 text-base text-[var(--dim)]">
                    映像が合ったら、下の「{currentSite.name}を撮影する」を押します。
                  </p>
                </>
              ) : (
                <p className="text-xl font-bold text-[var(--heading)]">
                  {order.length}か所を撮り終えました
                </p>
              )}
            </div>
          </section>

          <CaptureIntro support={cap.support} className="order-3" title="2. 撮影" />
          <CaptureControls
            cap={cap}
            className="order-5"
            stillOnly
            captureLabel={currentSite ? `${currentSite.name}を撮影する` : "すべて撮り終えました"}
            captureDisabled={!currentSite}
          />
          <section aria-label="撮った画像" className="order-6 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">3. 撮った画像</h2>
            <ul className="flex flex-col gap-2">
              {order.map((id) => {
                const site = skinSiteById[id];
                const img = shots[id];
                return (
                  <li
                    key={id}
                    data-testid="skin-shot-row"
                    className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2"
                  >
                    {img ? (
                      <img
                        src={img.previewUrl}
                        alt={`${site.name}の画像`}
                        className="h-16 w-24 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <span className="flex h-16 w-24 shrink-0 items-center justify-center rounded bg-[var(--paper)] text-sm text-[var(--dim)]">
                        まだ
                      </span>
                    )}
                    <span className="min-w-0 flex-1 text-lg text-[var(--text)]">
                      {site.number}　{site.name}
                    </span>
                    {img && (
                      <>
                        <button
                          type="button"
                          style={{ ...choiceButton(false), minHeight: 44, padding: "0 12px" }}
                          onClick={() => setPicked(id)}
                          aria-label={`${site.name}を撮り直す`}
                        >
                          撮り直す
                        </button>
                        <button
                          type="button"
                          style={{ ...choiceButton(false), minHeight: 44, padding: "0 12px" }}
                          onClick={() => download(id, img)}
                          aria-label={`${site.name}の画像を保存する`}
                        >
                          保存
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              disabled={done.length === 0}
              onClick={() => {
                for (const id of done) {
                  const img = shots[id];
                  if (img) download(id, img);
                }
              }}
              className="min-h-14 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-40"
            >
              画像を保存する（{done.length}枚）
            </button>
          </section>

        </div>
        <div className="contents lg:order-2 lg:block lg:min-h-0">
          <CaptureMediaDisplay
            cap={cap}
            className="order-4 lg:h-full"
            stillOnly
            fullscreenNote={currentSite ? `${currentSite.number}　${currentSite.name}` : "すべて撮り終えました"}
            captureDisabled={!currentSite}
          />
        </div>
      </div>
    </div>
  );
}
