import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CapturedImage } from "./camera";

// 倍率はアプリの切り出し倍率。カメラ固有のズーム設定値とは別に扱う。
export const shots = [
  { zoom: 1, instruction: "爪の根元で血管の列にピントを合わせます" },
  { zoom: 1, instruction: "隣の血管の列へ移し、重なりを避けます" },
  { zoom: 2, instruction: "血管の折り返しを中央に合わせます" },
  { zoom: 3, instruction: "形を詳しく見たい血管を中央に合わせます" },
  { zoom: 3, instruction: "別の血管に移し、ピントを合わせます" },
] as const;

const modes = [["guide","ガイド撮影"],["manual","手動"],["auto","全自動"]] as const;
type Mode = typeof modes[number][0];
type Session = { first: number };
type TakePhoto = (valid: () => boolean) => Promise<boolean>;

export function useCaptureSequence(enabled: boolean, images: CapturedImage[], cameraOn: boolean,
  recording: boolean, busy: boolean, take: TakePhoto, autoStartMode = false) {
  const [mode, setMode] = useState<Mode>(enabled ? (autoStartMode ? "auto" : "guide") : "manual");
  const [session, setSession] = useState<Session | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const current = useRef<Session | null>(null);
  const shutter = useRef(take);
  // 途中の1枚を削除した場合は、その番号の倍率に戻す。割り当ては検査中だけ保持。
  const slots = useRef(new WeakMap<CapturedImage, number>());
  const used = new Set(images.map(img => slots.current.get(img)));
  const assigned = images.map(img => {
    const saved = slots.current.get(img);
    if (saved != null) return saved;
    const next = shots.findIndex((_, i) => !used.has(i));
    used.add(next);
    return next;
  });
  const index = shots.findIndex((_, i) => !used.has(i));
  const shot = shots[index];
  const guided = enabled && mode !== "manual";
  useLayoutEffect(() => {
    shutter.current = take;
    images.forEach((img, i) => slots.current.set(img, assigned[i]!));
  });

  const stop = useCallback(() => {
    current.current = null;
    setSession(null);
    setSeconds(null);
  }, []);
  const select = useCallback((next: Mode) => {
    stop();
    setMode(next);
  }, [stop]);
  function start() {
    if (mode !== "auto" || !shot || !cameraOn || recording || busy || current.current || document.hidden) return;
    const run = { first: index };
    current.current = run;
    setSession(run);
  }
  useLayoutEffect(() => {
    if (!session) return;
    if (!cameraOn || recording || index < 0) {
      stop();
      return;
    }
    // 1枚ごとにタイマーを作り直し、撮影直前の設定を使う。
    let cancelled = false;
    const valid = () => !cancelled && current.current === session && !document.hidden;
    let timer: number;
    function tick(left: number) {
      if (!valid()) return;
      // 本数確認や同意の画面が映像を覆っている間は、撮影を続けない。
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) {
        stop();
        return;
      }
      setSeconds(left);
      if (left > 0) {
        timer = window.setTimeout(() => tick(left - 1), 1000);
      } else {
        void shutter.current(valid).then(ok => { if (!ok && valid()) stop(); });
      }
    }
    // 各写真の間に位置を変えるための3秒を確保し、その後に2秒の予告。
    tick(index === session.first ? 2 : 5);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") stop(); };
    document.addEventListener("visibilitychange", stop);
    window.addEventListener("pagehide", stop);
    window.addEventListener("blur", stop);
    window.addEventListener("keydown", key);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", stop);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("blur", stop);
      window.removeEventListener("keydown", key);
    };
  }, [session, cameraOn, recording, index, stop]);
  const running = session !== null;
  return {
    enabled, guided, mode, select, index, shot, assigned, seconds, running, stop, start,
    label: running ? "自動撮影を停止" : "自動撮影を開始",
  };
}

type Guide = ReturnType<typeof useCaptureSequence>;

export function PhotoModes({guide, disabled}: {guide: Guide; disabled: boolean}) {
  return (
    <div role="group" aria-label="写真の撮り方" className="grid grid-cols-3 gap-1.5">
      {modes.map(([key, text]) => (
        <button type="button" key={key} aria-pressed={guide.mode === key} style={{padding:"8px 2px"}}
          onClick={() => guide.select(key)} disabled={disabled}
          className={`min-h-12 rounded-[var(--radius)] border text-base font-bold disabled:opacity-50 ${guide.mode === key
            ? "border-[var(--heading)] bg-[var(--heading)] text-white"
            : "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)]"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function PhotoPrompt({guide, hasVideo, full}: {guide: Guide; hasVideo: boolean; full: boolean}) {
  const {index, shot, running, seconds} = guide;
  if (!guide.guided) return null;
  return (
    <>
      <div role="status" aria-live="polite" data-testid="photo-prompt"
        className={`pointer-events-none absolute left-2 top-2 z-10 rounded bg-black/80 px-3 py-2 text-base leading-snug text-white ${full ? "right-2 sm:right-auto" : "right-36 sm:max-w-[26rem]"}`}>
        {shot ? <>
          <strong>{index + 1}枚目 / 5　{shot.zoom}倍</strong>
          <span className="block">{shot.instruction}</span>
        </> : <strong>{hasVideo ? "写真5枚と動画を撮影済み" : "写真5枚完了　次は1倍で10秒間、指を動かさずに録画します"}</strong>}
      </div>
      {running && seconds != null && (
        <div className={`absolute right-2 z-20 flex flex-col items-end gap-2 ${full ? "top-24 sm:top-2" : "top-2"}`}>
          {!full && <button type="button" onPointerDown={e=>e.stopPropagation()} onClick={guide.stop}
            className="min-h-11 rounded bg-[var(--alert)] px-4 text-base font-bold text-white">撮影を停止</button>}
          <output data-testid="photo-countdown" aria-live="assertive" className="pointer-events-none rounded bg-black/85 px-3 py-2 text-xl font-bold text-white tabular-nums">
            {seconds > 2 ? "位置合わせ" : seconds === 0 ? "撮影中" : <>あと <strong className="text-3xl">{seconds}</strong> 秒</>}
          </output>
        </div>
      )}
    </>
  );
}
