// 撮影パネル：スコープ（USBカメラ）のライブプレビュー、静止画撮影、
// 画像ファイル取り込み、撮影済み画像の管理（最大5枚・代表画像の指定）。
//
// 対応環境は Windows PC（Chrome/Edge）と iPad（Safari）。
// 撮影は video要素 + canvas のみ。デバイス一覧は許可取得後に読み直す
// （Safariは許可前にラベルが返らないため）。
//
// 構成：状態と操作ロジックは useCapturePanel フックに集約し、表示は
// CaptureIntro（見出しと注意）／CaptureMediaDisplay（映像・画像の表示面）／
// CaptureToolbar（上部の調整）／CaptureControls（操作部）に分ける。
// 観察入力画面では、横幅の広い画面（lg以上）で「左＝操作・フォーム（カラム内
// スクロール）、右＝画像画面（全面）」の分割レイアウトに組み替えられるよう、
// メディア表示部はレスポンシブに切り替わる（lg未満は従来どおり上部sticky固定）。

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  createBestFrameTracker,
blobToCapturedVideo,
captureFromVideo,
computeZoomRect,
createSharpnessMeter,
cropFromZoomRect,
detectCameraSupport,
detectRecorderSupport,
fileToCaptured,
fileToCapturedVideo,
isIPad,
measureSharpness,
pickRecorderMimeType,
type CaptureOptions,
type CapturedImage,
type CapturedVideo,
type SharpnessMeter,
} from "./camera";
import { PhotoModes, PhotoPrompt, shots, useCaptureSequence } from "./CaptureSequence";
import { zoomLabel } from "./zoomLabel";
import { ImageQualityHint } from "./ImageQualityHint";

export const MAX_IMAGES = shots.length;
// 録画の長さ。10秒で自動的に止める（2026-11-28 ユーザー決定。20秒は長かった）。
const MAX_RECORD_SEC = 10;

/** 手動で選んだカメラを次回も使うため、deviceId を保存するキー。 */
const CAMERA_STORAGE_KEY = "capillary-scope-camera-device-id";

/** 選んだ解像度プリセットを次回も使うため保存するキー。 */
const RESOLUTION_STORAGE_KEY = "capillary-scope-camera-resolution";

/** 選べる解像度のプリセット。「最大」はカメラの上限まで要求する。 */
const RESOLUTION_PRESETS = [
  { key: "max", label: "最大（カメラの上限）", width: 3840, height: 2160 },
  { key: "1920x1080", label: "1920 × 1080", width: 1920, height: 1080 },
  { key: "1280x720", label: "1280 × 720", width: 1280, height: 720 },
  { key: "640x480", label: "640 × 480", width: 640, height: 480 },
] as const;

type ResolutionKey = (typeof RESOLUTION_PRESETS)[number]["key"];

function readSavedResolution(): ResolutionKey {
  try {
    const saved = localStorage.getItem(RESOLUTION_STORAGE_KEY);
    return RESOLUTION_PRESETS.some((p) => p.key === saved)
      ? (saved as ResolutionKey)
      : "max";
  } catch {
    return "max";
  }
}

function saveResolution(key: ResolutionKey): void {
  try {
    localStorage.setItem(RESOLUTION_STORAGE_KEY, key);
  } catch {
    // 保存できなくても撮影は続けられるため、そのまま進める。
  }
}

/**
 * getCapabilities() のうち、このアプリで使う項目だけを切り出した型。
 * brightness / zoom はブラウザの型定義に無い環境があるため独自に持つ。
 */
type TrackCaps = {
  width?: { min?: number; max?: number };
  height?: { min?: number; max?: number };
  brightness?: { min: number; max: number; step?: number };
  zoom?: { min: number; max: number; step?: number };
  /** 対応するフォーカス方式（"single-shot" / "continuous" / "manual" / "none"）。 */
  focusMode?: string[];
  focusDistance?: { min: number; max: number; step?: number };
};

function readTrackCaps(track: MediaStreamTrack): TrackCaps {
  try {
    if (typeof track.getCapabilities !== "function") return {};
    return track.getCapabilities() as TrackCaps;
  } catch {
    return {};
  }
}

function readTrackSetting(track: MediaStreamTrack, key: string): number | null {
  try {
    const settings = track.getSettings() as Record<string, unknown>;
    const value = settings[key];
    return typeof value === "number" ? value : null;
  } catch {
    return null;
  }
}

/**
 * ハードウェア制御（明るさ・ズーム・フォーカス）をトラックへ当てる。
 * 失敗しても撮影は続ける。完了を待ちたい呼び出し（AFなど）のため Promise を返す。
 */
function applyAdvanced(
  track: MediaStreamTrack,
  set: Record<string, number | string>,
): Promise<void> {
  try {
    return track
      .applyConstraints({ advanced: [set] } as MediaTrackConstraints)
      .catch(() => undefined);
  } catch {
    // 未対応の環境では何もしない（ソフトウェア側の表示にフォールバックする）。
    return Promise.resolve();
  }
}

/** getSettings() から文字列の設定値（focusMode など）を安全に読む。 */
function readTrackSettingString(
  track: MediaStreamTrack,
  key: string,
): string | null {
  try {
    const settings = track.getSettings() as Record<string, unknown>;
    const value = settings[key];
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

function readSavedDeviceId(): string {
  try {
    return localStorage.getItem(CAMERA_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveDeviceId(id: string): void {
  try {
    if (id) localStorage.setItem(CAMERA_STORAGE_KEY, id);
    else localStorage.removeItem(CAMERA_STORAGE_KEY);
  } catch {
    // 保存できなくても撮影は続けられるため、そのまま進める。
  }
}

/**
 * 列挙したカメラから、スコープらしいものを優先して1台選ぶ。
 * 優先順位：ラベルに「Anyty」（3R Solution のカメラブランド）を含むもの →
 * USB等の外部カメラらしいもの → 先頭。
 * 内蔵カメラがあるPCでもスコープを掴むための自動選択。
 */
function pickPreferredCamera(
  cams: MediaDeviceInfo[],
): MediaDeviceInfo | undefined {
  if (cams.length === 0) return undefined;
  const byLabel = (re: RegExp) => cams.find((c) => re.test(c.label ?? ""));
  return (
    byLabel(/anyty/i) ??
    byLabel(/usb|uvc|scope/i) ??
    cams.find(
      (c) => !/integrated|internal|built-?in|内蔵|facetime/i.test(c.label ?? ""),
    ) ??
    cams[0]
  );
}

/** getUserMedia の失敗理由を、利用者向けの平易な文に分ける。 */
function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "カメラの許可が必要です。ブラウザのアドレスバー横の設定で、このサイトへのカメラ許可をオンにしてから、もう一度「カメラを開始」を押してください。";
    case "NotReadableError":
    case "AbortError":
      return "カメラが他のソフトで使用中です。そのソフトを閉じてから「カメラを再検出」を押してください。";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "カメラが見つかりません。スコープの接続を確かめて「カメラを再検出」を押してください。";
    default:
      return `カメラを起動できませんでした${name ? `（${name}）` : ""}。スコープの接続と、ブラウザのカメラ許可を確認してください。`;
  }
}

type Props = {
  capillaryGuide?: boolean;
  defaultAutoPhotos?: boolean;
  images: CapturedImage[];
  primaryIndex: number;
  onChange: (images: CapturedImage[], primaryIndex: number) => void;
  video: CapturedVideo | null;
  onVideoChange: (video: CapturedVideo | null) => void;
};

/** 撮影まわりの状態と操作をまとめたフック。表示部品はこれを受け取って描く。 */
export function useCapturePanel({
  capillaryGuide = false,
  defaultAutoPhotos = false,
  images,
  primaryIndex,
  onChange,
  video,
  onVideoChange,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const recordTimerRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);
  const [support] = useState(detectCameraSupport);
  const [recorderOk] = useState(detectRecorderSupport);
  const [ipad] = useState(isIPad);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  // 前回手動で選んだカメラがあれば、最初からその deviceId を選択状態にする。
  const [deviceId, setDeviceId] = useState<string>(() => readSavedDeviceId());
  const [activeLabel, setActiveLabel] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  // ===== カメラ調整（解像度・明るさ・ズーム・フォーカス）=====
  /** プレビュー枠の要素。撮影時のデジタルズーム切り出し計算に使う。 */
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const [resolutionKey, setResolutionKeyState] =
    useState<ResolutionKey>(readSavedResolution);
  // startStream（依存なしで固定）から最新のプリセットを読めるよう ref にも持つ。
  const resolutionKeyRef = useRef(resolutionKey);
  useEffect(() => {
    resolutionKeyRef.current = resolutionKey;
  }, [resolutionKey]);
  /** 起動中トラックの能力（明るさ・ズームのハードウェア制御の有無など）。 */
  const [trackCaps, setTrackCaps] = useState<TrackCaps>({});
  /** 実際に開けた解像度（表示用）。 */
  const [currentSize, setCurrentSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  /** ソフトウェア明るさ補正（%）。ハードウェア制御が無い場合に使う。 */
  const [brightnessPct, setBrightnessPct] = useState(100);
  /** ハードウェア明るさの現在値（capabilities の単位のまま）。 */
  const [hwBrightness, setHwBrightness] = useState<number | null>(null);
  /** ハードウェアズームの現在値（capabilities の単位のまま）。 */
  const [hwZoom, setHwZoom] = useState<number | null>(null);
  /** デジタルズーム倍率（1〜3）。ハードウェアズームが無い場合に使う。 */
  const [manualZoom, setDigitalZoom] = useState(1);
  const guide = useCaptureSequence(capillaryGuide, images, cameraOn, recording, busy, takePhoto, defaultAutoPhotos);
  const { stop: stopSequence } = guide;
  // ガイドではカメラの機種ごとに異なる目盛りを使わず、常に元映像から切り出す。
  const digitalZoom = guide.guided ? (recording ? 1 : guide.shot?.zoom ?? 1) : manualZoom;
  /** デジタルズームの表示位置（-1〜1、中心からのずれ）。 */
  const [digitalPan, setDigitalPan] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (guide.guided) setDigitalPan({x: 0, y: 0});
  }, [guide.guided, guide.index, cameraOn]);

  // ===== フォーカス（ハードウェアAF／手動／合い具合の目安）=====
  /** ハードウェア手動フォーカスの現在値（capabilities の単位のまま）。 */
  const [hwFocusDistance, setHwFocusDistance] = useState<number | null>(null);
  /** 連続AFがオンかどうか。 */
  const [continuousAf, setContinuousAfState] = useState(false);
  /** ワンショットAFの実行状態。 */
  const [focusState, setFocusState] = useState<"idle" | "working" | "done">(
    "idle",
  );
  const focusTimerRef = useRef<number | null>(null);
  /**
   * ピントの合い具合（目安）。ハードウェア制御が出ていないカメラ向けに、
   * プレビュー映像のシャープネスを測る。max はカメラ開始後の最大値で、
   * バーの伸び具合（相対評価）に使う。
   */
  const [sharpness, setSharpness] = useState<{ value: number; max: number } | null>(
    null,
  );
  const sharpnessMeterRef = useRef<SharpnessMeter | null>(null);
  const sharpnessMaxRef = useRef(0);

  // 最小値と最大値が同じカメラでは、アプリ側で調整する。
  const brightnessRange = trackCaps.brightness && trackCaps.brightness.max > trackCaps.brightness.min
    ? trackCaps.brightness : undefined;
  const cameraRange = trackCaps.zoom && trackCaps.zoom.max > trackCaps.zoom.min
    ? trackCaps.zoom : undefined;
  const zoomRange = guide.guided ? undefined : cameraRange;
  // カメラ側のズームを使っているときの値（使っていない・いちばん小さい値のときは null）。
  // 撮影・録画のときに、その画像の長さの計算に使う情報として覚える。
  const cameraZoomRef = useRef<number | null>(null);
  cameraZoomRef.current =
    cameraRange && hwZoom != null && hwZoom !== cameraRange.min ? hwZoom : null;
  const activeCameraZoom = (): number | null => cameraZoomRef.current;
  /** 明るさ：ハードウェア制御が使えるか（使えない場合はソフトウェア補正）。 */
  const brightnessMode: "hw" | "sw" = brightnessRange ? "hw" : "sw";
  /** ズーム：ハードウェア制御が使えるか（使えない場合はデジタルズーム）。 */
  const zoomMode: "hw" | "digital" = zoomRange ? "hw" : "digital";
  const focusDistanceRange = trackCaps.focusDistance;
  // 手動でカメラ側を拡大した後は、二重に拡大しないよう元の倍率を確認する。
  const baseZoom = cameraRange?.min;
  const restoringZoom = guide.guided && baseZoom !== undefined && hwZoom != null && hwZoom !== baseZoom;
  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!restoringZoom || !cameraOn || !track || baseZoom == null) return;
    let disposed = false;
    void applyAdvanced(track, { zoom: baseZoom }).then(() => {
      if (disposed || track !== streamRef.current?.getVideoTracks()[0]) return;
      const actual = readTrackSetting(track, "zoom");
      if (actual !== baseZoom) {
        guide.select("manual");
        setCameraError("カメラ側のズームを戻せませんでした。手動で倍率を確認してください。");
      } else setHwZoom(actual);
    });
    return () => { disposed = true; };
  }, [restoringZoom, cameraOn, baseZoom, guide.select]);
  const focusModes = trackCaps.focusMode ?? [];
  /** ワンショットAF（ボタンを押して1回合わせる）が使えるか。 */
  const hasSingleShotAf = focusModes.includes("single-shot");
  /** 連続AF（常時合わせ続ける）が使えるか。 */
  const hasContinuousAf = focusModes.includes("continuous");
  /**
   * フォーカスのハードウェア制御が何かしら使えるか。
   * 使えない場合はシャープネスによる「合い具合の目安」にフォールバックする。
   */
  const hasHwFocus = hasSingleShotAf || hasContinuousAf || focusDistanceRange != null;

  /** カメラの能力範囲に収まる解像度プリセットだけを候補にする。 */
  const resolutionOptions = RESOLUTION_PRESETS.filter((preset) => {
    if (preset.key === "max") return true;
    const w = trackCaps.width;
    const h = trackCaps.height;
    if (w?.max != null && preset.width > w.max) return false;
    if (w?.min != null && preset.width < w.min) return false;
    if (h?.max != null && preset.height > h.max) return false;
    if (h?.min != null && preset.height < h.min) return false;
    return true;
  });

  const setBrightnessValue = useCallback(
    (value: number) => {
      const track = streamRef.current?.getVideoTracks()[0];
      if (brightnessRange && track) {
        const clamped = Math.min(
          brightnessRange.max,
          Math.max(brightnessRange.min, value),
        );
        setHwBrightness(clamped);
        applyAdvanced(track, { brightness: clamped });
      } else {
        setBrightnessPct(Math.min(150, Math.max(50, value)));
      }
    },
    [brightnessRange],
  );

  const setZoomValue = useCallback(
    (value: number) => {
      const track = streamRef.current?.getVideoTracks()[0];
      if (zoomRange && track) {
        const clamped = Math.min(zoomRange.max, Math.max(zoomRange.min, value));
        setHwZoom(clamped);
        applyAdvanced(track, { zoom: clamped });
      } else {
        const clamped = Math.min(3, Math.max(1, value));
        setDigitalZoom(clamped);
        if (clamped <= 1) setDigitalPan({ x: 0, y: 0 });
      }
    },
    [zoomRange],
  );

  /** ズームと表示位置を初期状態に戻す（明るさはそのまま）。 */
  const resetZoomView = useCallback(() => {
    if (zoomRange) setZoomValue(zoomRange.min);
    else {
      setDigitalZoom(1);
      setDigitalPan({ x: 0, y: 0 });
    }
  }, [zoomRange, setZoomValue]);

  /** ハードウェアの手動フォーカス（focusDistance）を当てる。 */
  const setFocusDistanceValue = useCallback(
    (value: number) => {
      const track = streamRef.current?.getVideoTracks()[0];
      if (!focusDistanceRange || !track) return;
      const clamped = Math.min(
        focusDistanceRange.max,
        Math.max(focusDistanceRange.min, value),
      );
      setHwFocusDistance(clamped);
      applyAdvanced(track, { focusDistance: clamped });
    },
    [focusDistanceRange],
  );

  /** 連続AFのオン/オフを当てる。オフ側は manual があれば manual、なければ none。 */
  const setContinuousAf = useCallback(
    (on: boolean) => {
      const track = streamRef.current?.getVideoTracks()[0];
      if (!track) return;
      setContinuousAfState(on);
      const modes = trackCaps.focusMode ?? [];
      applyAdvanced(track, {
        focusMode: on ? "continuous" : modes.includes("manual") ? "manual" : "none",
      });
    },
    [trackCaps.focusMode],
  );

  /** ワンショットAF：focusMode に single-shot を当てて1回ピント合わせさせる。 */
  const runSingleShotAf = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    if (focusTimerRef.current != null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    setFocusState("working");
    await applyAdvanced(track, { focusMode: "single-shot" });
    // UVC のAF動作は非同期に進み完了通知もないため、少し置いてから完了表示にする。
    focusTimerRef.current = window.setTimeout(() => {
      setFocusState("done");
      focusTimerRef.current = window.setTimeout(() => {
        setFocusState("idle");
        focusTimerRef.current = null;
      }, 2500);
    }, 1200);
  }, []);

  // ハードウェアのフォーカス制御が出ていない間だけ、プレビューの
  // シャープネスを周期的に測って「ピントの合い具合（目安）」を更新する。
  useEffect(() => {
    if (!cameraOn || hasHwFocus) {
      setSharpness(null);
      sharpnessMaxRef.current = 0;
      return;
    }
    const id = window.setInterval(() => {
      const videoEl = videoRef.current;
      if (!videoEl) return;
      if (!sharpnessMeterRef.current) {
        sharpnessMeterRef.current = createSharpnessMeter();
      }
      const value = measureSharpness(videoEl, sharpnessMeterRef.current);
      if (value == null) return;
      if (value > sharpnessMaxRef.current) sharpnessMaxRef.current = value;
      setSharpness({ value, max: sharpnessMaxRef.current });
    }, 300);
    return () => window.clearInterval(id);
  }, [cameraOn, hasHwFocus]);

  const stopStream = useCallback(() => {
    stopSequence();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      discardRecordingRef.current = true;
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActiveLabel("");
    setCameraOn(false);
    setTrackCaps({});
    setCurrentSize(null);
    setHwBrightness(null);
    setHwZoom(null);
    setHwFocusDistance(null);
    setContinuousAfState(false);
    setFocusState("idle");
    if (focusTimerRef.current != null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    setSharpness(null);
    sharpnessMaxRef.current = 0;
  }, [stopSequence]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }, []);

  const startRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || recording) return;
    const mimeType = pickRecorderMimeType();
    if (!mimeType) {
      setCameraError(
        "このブラウザでは動画の録画が使えません。下の「動画ファイルから取り込む」をお使いください。",
      );
      return;
    }
    setCameraError(null);
    try {
      const recorder = new MediaRecorder(stream, { mimeType });
      // 録画しながら、いちばん鮮明な場面を覚えておく（0.4秒ごとに測る）。
      const cameraZoom = activeCameraZoom();
      const tracker = videoRef.current
        ? createBestFrameTracker(videoRef.current, cameraZoom)
        : null;
      // 録画は画面全体を録る（アプリのズームは動画にかからない）。切り出す静止画の長さの計算に使う。
      const recordedFrame =
        videoRef.current && videoRef.current.videoWidth > 0
          ? {
              frameWidth: videoRef.current.videoWidth,
              frameHeight: videoRef.current.videoHeight,
              fraction: 1,
              cameraZoom,
            }
          : null;
      let ticks = 0;
      chunksRef.current = [];
      discardRecordingRef.current = false;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        if (recordTimerRef.current != null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setRecording(false);
        const elapsed = (Date.now() - recordStartRef.current) / 1000;
        const discard = discardRecordingRef.current;
        discardRecordingRef.current = false;
        recorderRef.current = null;
        if (discard) return;
        // 録画が止まってから動画の変換と代表画像の選択が終わるまで保存操作を待つ。
        setBusy(true);
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        // 録画中に選んでおいた、いちばん鮮明な場面を動画に添える。
        const picked = tracker ? tracker.finish().catch(() => null) : Promise.resolve(null);
        void Promise.all([blobToCapturedVideo(blob, elapsed), picked])
          .then(([captured, bestStill]) =>
            onVideoChange({
              ...captured,
              ...(bestStill ? { bestStill } : {}),
              ...(recordedFrame ? { frame: recordedFrame } : {}),
            }),
          )
          .catch(() =>
            setCameraError("動画の保存用データへの変換に失敗しました"),
          )
          .finally(()=>setBusy(false));
      };
      recorderRef.current = recorder;
      recordStartRef.current = Date.now();
      setRecordElapsed(0);
      recorder.start(250);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - recordStartRef.current) / 1000;
        setRecordElapsed(elapsed);
        if (ticks++ % 2 === 0) tracker?.sample();
        if (elapsed >= MAX_RECORD_SEC) stopRecording();
      }, 200);
    } catch {
      setCameraError("動画の録画を開始できませんでした");
    }
  }, [recording, onVideoChange, stopRecording]);

  const handleVideoFile = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setCameraError(null);
    try {
      onVideoChange(await fileToCapturedVideo(file));
    } catch {
      setCameraError("動画ファイルを取り込めませんでした");
    } finally {
      setBusy(false);
      if (videoFileInputRef.current) videoFileInputRef.current.value = "";
    }
  };

  const removeVideo = () => {
    if (video) URL.revokeObjectURL(video.previewUrl);
    onVideoChange(null);
  };

  const startStream = useCallback(async (targetDeviceId: string) => {
    stopSequence();
    setCameraError(null);
    // 解像度は ideal のみで要求する（exact で要求すると、対応外のカメラで
    // OverconstrainedError になり起動できないため）。
    const preset =
      RESOLUTION_PRESETS.find((p) => p.key === resolutionKeyRef.current) ??
      RESOLUTION_PRESETS[0];
    const sizeIdeal: MediaTrackConstraints = {
      width: { ideal: preset.width },
      height: { ideal: preset.height },
    };
    const openStream = (video: MediaTrackConstraints) =>
      navigator.mediaDevices.getUserMedia({ video, audio: false });
    try {
      let stream: MediaStream;
      if (targetDeviceId) {
        try {
          stream = await openStream({
            deviceId: { exact: targetDeviceId },
            ...sizeIdeal,
          });
        } catch {
          // 指定したカメラで開けない場合は、条件を落として取り直す。
          stream = await openStream(sizeIdeal);
        }
      } else {
        stream = await openStream(sizeIdeal);
      }
      // 許可が取れたあとに一覧を読み直すと、カメラ名（ラベル）が出る。
      const all = await navigator.mediaDevices
        .enumerateDevices()
        .catch(() => [] as MediaDeviceInfo[]);
      const cams = all.filter((d) => d.kind === "videoinput");
      setDevices(cams);
      // 対象の指定がない、または指定したカメラがもう無い場合は、
      // 保存済みの選択 → スコープらしいカメラの順で自動選択する。
      const targetExists =
        targetDeviceId !== "" &&
        cams.some((c) => c.deviceId === targetDeviceId);
      if (!targetExists) {
        const activeId = stream.getVideoTracks()[0]?.getSettings().deviceId;
        const savedId = readSavedDeviceId();
        const chosen =
          (savedId
            ? cams.find((c) => c.deviceId === savedId)?.deviceId
            : undefined) ?? pickPreferredCamera(cams)?.deviceId;
        if (chosen && chosen !== activeId) {
          try {
            const scoped = await openStream({
              deviceId: { exact: chosen },
              ...sizeIdeal,
            });
            stream.getTracks().forEach((track) => track.stop());
            stream = scoped;
          } catch {
            // 優先カメラで開けなければ、開いている映像のまま続ける。
          }
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraOn(true);
      const track = stream.getVideoTracks()[0];
      track?.addEventListener?.("ended", () => {
        if (streamRef.current !== stream) return;
        stopStream();
        setCameraError("カメラの接続が切れました。接続を確認して、もう一度開始してください。");
      }, { once: true });
      track?.addEventListener?.("mute", () => {
        if (streamRef.current === stream) stopSequence();
      });
      const activeId = track?.getSettings().deviceId;
      if (activeId) setDeviceId(activeId);
      setActiveLabel(track?.label ?? "");
      if (track) {
        // 起動できたら能力（明るさ・ズームのハードウェア制御の範囲など）と
        // 実際の解像度を読み、調整バーの初期値にする。
        const caps = readTrackCaps(track);
        setTrackCaps(caps);
        const settings = track.getSettings();
        setCurrentSize(
          settings.width && settings.height
            ? { width: settings.width, height: settings.height }
            : null,
        );
        if (caps.brightness) {
          const current = readTrackSetting(track, "brightness");
          setHwBrightness(
            current ??
              Math.round(((caps.brightness.min + caps.brightness.max) / 2) * 100) /
                100,
          );
        }
        if (caps.zoom) {
          const current = readTrackSetting(track, "zoom");
          setHwZoom(current ?? caps.zoom.min);
        }
        if (caps.focusDistance) {
          const current = readTrackSetting(track, "focusDistance");
          setHwFocusDistance(current ?? caps.focusDistance.min);
        }
        setContinuousAfState(
          readTrackSettingString(track, "focusMode") === "continuous",
        );
      }
    } catch (err) {
      setCameraError(describeCameraError(err));
      setCameraOn(false);
    }
  }, [stopSequence, stopStream]);

  /** USBの挿し直しなどに、ページ再読み込みなしで列挙と接続をやり直す。 */
  const redetectCamera = useCallback(async () => {
    stopStream();
    await startStream("");
  }, [startStream, stopStream]);

  /** 解像度プリセットの変更：保存し、カメラ起動中なら新しい解像度で開き直す。 */
  const changeResolution = useCallback(
    (key: ResolutionKey) => {
      setResolutionKeyState(key);
      resolutionKeyRef.current = key;
      saveResolution(key);
      if (cameraOn) void startStream(deviceId);
    },
    [cameraOn, deviceId, startStream],
  );

  // 初回マウント時にデバイス一覧（許可前は名前なし）を取得する。
  // USBの抜き挿し（devicechange）でも一覧を読み直す。
  useEffect(() => {
    if (support.kind !== "ok") return;
    let cancelled = false;
    const refreshDevices = () => {
      navigator.mediaDevices
        .enumerateDevices()
        .then((all) => {
          if (cancelled) return;
          setDevices(all.filter((d) => d.kind === "videoinput"));
        })
        .catch(() => undefined);
    };
    refreshDevices();
    navigator.mediaDevices.addEventListener?.("devicechange", refreshDevices);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener?.(
        "devicechange",
        refreshDevices,
      );
      if (recordTimerRef.current != null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      stopStream();
    };
  }, [support.kind, stopStream]);

  const capturing = useRef(false);
  async function takePhoto(valid: () => boolean): Promise<boolean> {
    const videoEl = videoRef.current;
    const stream = streamRef.current;
    const track = stream?.getVideoTracks()[0];
    if (!valid() || busy || restoringZoom || recording || capturing.current || images.length >= MAX_IMAGES) return false;
    if (!videoEl || !cameraOn || !track || track.readyState !== "live" || track.muted ||
        videoEl.readyState < 2 || videoEl.paused || !videoEl.videoWidth || !videoEl.videoHeight) {
      setCameraError("映像を確認できません。カメラの映像が動いてから撮影してください。");
      return false;
    }
    capturing.current = true;
    setCameraError(null);
    setBusy(true);
    try {
      // プレビューの見た目（ソフトウェア明るさ補正・デジタルズームの
      // 切り取り範囲）を撮影画像にもそのまま反映する。
      const options: CaptureOptions = {};
      if (brightnessMode === "sw" && brightnessPct !== 100) {
        options.brightnessPct = brightnessPct;
      }
      if (zoomMode === "digital" && digitalZoom > 1 && videoEl.videoWidth) {
        const vw = videoEl.videoWidth;
        const vh = videoEl.videoHeight;
        const box = previewBoxRef.current;
        // ガイドではプレビューの縦横比にかかわらず、縦・横とも指定倍率で切り出す。
        const containerW = guide.guided ? vw : box?.clientWidth || vw;
        const containerH = guide.guided ? vh : box?.clientHeight || vh;
        const rect = computeZoomRect(
          containerW,
          containerH,
          vw,
          vh,
          digitalZoom,
          digitalPan.x,
          digitalPan.y,
        );
        options.sourceRect = cropFromZoomRect(rect, containerW, containerH, vw, vh);
      }
      options.cameraZoom = activeCameraZoom();
      const captured = await captureFromVideo(videoEl, options);
      if (!valid() || streamRef.current !== stream || track.readyState !== "live") {
        URL.revokeObjectURL(captured.previewUrl);
        return false;
      }
      const next = [...images];
      const before = guide.guided ? guide.assigned.findIndex(n => n > guide.index) : -1;
      const at = before === -1 ? next.length : before;
      next.splice(at, 0, captured);
      onChange(next, !images.length ? 0 : primaryIndex + (at <= primaryIndex ? 1 : 0));
      return true;
    } catch {
      setCameraError("撮影できませんでした。映像を確認して、もう一度撮影してください。");
      return false;
    } finally {
      capturing.current = false;
      setBusy(false);
    }
  }

  const handleCapture = async () => {
    if (guide.mode !== "auto") await takePhoto(() => true);
    else if (guide.running) guide.stop();
    else {
      setCameraError(null);
      guide.start();
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setCameraError(null);
    try {
      const next = [...images];
      for (const file of Array.from(files)) {
        if (next.length >= MAX_IMAGES) break;
        if (!file.type.startsWith("image/")) continue;
        next.push(await fileToCaptured(file));
      }
      onChange(next, images.length === 0 && next.length > 0 ? 0 : primaryIndex);
    } catch (e) {
      setCameraError(
        e instanceof Error ? e.message : "画像の取り込みに失敗しました",
      );
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeImage = (index: number) => {
    const removed = images[index];
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    const next = images.filter((_, i) => i !== index);
    let nextPrimary = primaryIndex;
    if (index === primaryIndex) nextPrimary = 0;
    else if (index < primaryIndex) nextPrimary = primaryIndex - 1;
    onChange(next, next.length === 0 ? 0 : nextPrimary);
  };

  return {
    guide,
    // 親から受けた値
    images,
    primaryIndex,
    onChange,
    video,
    // 内部の状態と参照
    videoRef,
    previewBoxRef,
    fileInputRef,
    videoFileInputRef,
    // カメラ調整（解像度・明るさ・ズーム・フォーカス）
    resolutionKey,
    resolutionOptions,
    changeResolution,
    currentSize,
    brightnessMode,
    brightnessRange,
    brightnessPct,
    hwBrightness,
    setBrightnessValue,
    zoomMode,
    zoomRange,
    hwZoom,
    digitalZoom,
    setZoomValue,
    digitalPan,
    setDigitalPan,
    resetZoomView,
    // フォーカス（ハードウェアAF／手動／合い具合の目安）
    hasHwFocus,
    hasSingleShotAf,
    hasContinuousAf,
    continuousAf,
    setContinuousAf,
    runSingleShotAf,
    focusState,
    focusDistanceRange,
    hwFocusDistance,
    setFocusDistanceValue,
    sharpness,
    support,
    recorderOk,
    ipad,
    devices,
    deviceId,
    setDeviceId,
    activeLabel,
    cameraOn,
    cameraError,
    busy: busy || restoringZoom,
    recording,
    recordElapsed,
    // 操作
    startStream,
    redetectCamera,
    stopStream,
    startRecording,
    stopRecording,
    handleCapture,
    handleFiles,
    handleVideoFile,
    removeImage,
    removeVideo,
  };
}

export type CapturePanelApi = ReturnType<typeof useCapturePanel>;

// 上のボタンと「カメラの調整」のスライダーで同じ範囲・現在値を使う。
function cameraSliders(cap: CapturePanelApi) {
  const { brightnessRange, hwBrightness, brightnessPct, zoomRange, hwZoom, digitalZoom } = cap;
  function hardware(range: NonNullable<TrackCaps["zoom"]>, current: number | null) {
    const { min, max } = range;
    const step = range.step && range.step > 0 ? range.step : (max - min) / 100;
    const value = current ?? min;
    return {
      min, max, step, value,
      label: String(Number(value.toFixed(3))),
      // ハードウェアの刻みを守り、約10回の操作で全域を調整できるようにする。
      ticks: Math.max(1, Math.round((max - min) / step / 10)),
    };
  }
  return {
    brightnessSlider: brightnessRange
      ? hardware(brightnessRange, hwBrightness)
      : { min: 50, max: 150, step: 1, ticks: 10, value: brightnessPct, label: `${brightnessPct}%` },
    zoomSlider: zoomRange
      ? hardware(zoomRange, hwZoom)
      : { min: 1, max: 3, step: 0.1, ticks: 5, value: digitalZoom, label: `${digitalZoom.toFixed(1)}倍` },
  };
}

function CameraStepper({ name, slider, onChange, disabled }: {
  name: "ズーム" | "明るさ";
  slider: ReturnType<typeof cameraSliders>["zoomSlider"];
  onChange: (value: number) => void;
  disabled: boolean;
}) {
  const { min, max, step, ticks, value, label } = slider;
  const move = (direction: number) => {
    const nextTick = Math.round((value - min) / step) + direction * ticks;
    onChange(Math.min(max, Math.max(min, Number((min + nextTick * step).toFixed(8)))));
  };
  return (
    <div className="flex items-center">
      <button type="button" aria-label={name === "ズーム" ? "縮小" : "暗くする"}
        disabled={disabled || value <= min} onClick={() => move(-1)}>−</button>
      <div className="min-w-[68px] text-center font-bold leading-tight tabular-nums">
        <div className="text-sm text-[var(--dim)]">{name}</div>
        <output aria-label={name + "の現在値"} className="text-[var(--heading)]">{label}</output>
      </div>
      <button type="button" aria-label={name === "ズーム" ? "拡大" : "明るくする"}
        disabled={disabled || value >= max} onClick={() => move(1)}>＋</button>
    </div>
  );
}

export function CaptureToolbar({ cap }: { cap: CapturePanelApi }) {
  if (cap.support.kind !== "ok") return null;
  const { zoomSlider, brightnessSlider } = cameraSliders(cap);
  return (
    <div className="capture-tools no-print ml-auto flex flex-wrap items-center justify-center gap-x-5 gap-y-2 max-lg:order-last max-lg:basis-full"
      role="group" aria-label="撮影の調整" title={cap.cameraOn ? undefined : "カメラを開始すると調整できます"}>
      <div className="flex items-center gap-2">
        <CameraStepper name="ズーム" slider={zoomSlider} onChange={cap.setZoomValue} disabled={!cap.cameraOn || cap.guide.guided} />
        <button type="button" className="zoom-reset"
          onClick={cap.guide.guided ? () => cap.guide.select("manual") : cap.resetZoomView}
          disabled={!cap.cameraOn || (cap.guide.guided ? cap.guide.running || cap.recording || cap.busy : zoomSlider.value <= zoomSlider.min)}>
          {cap.guide.guided ? "手動に切替" : "ズームを戻す"}
        </button>
      </div>
      <CameraStepper name="明るさ" slider={brightnessSlider} onChange={cap.setBrightnessValue} disabled={!cap.cameraOn} />
    </div>
  );
}

/** 見出しと、端末・ブラウザに関する注意。操作カラムの先頭に置く。 */
export function CaptureIntro({
  support,
  className = "",
  id,
  title = "1. 撮影",
}: {
  support: CapturePanelApi["support"];
  className?: string;
  /** 見出し。静止画だけを撮る画面（肌の観察）では差し替える。 */
  title?: string;
  /** ステップ表示からのスクロール先にする場合のアンカーID。 */
  id?: string;
}) {
  return (
    <div id={id} className={`flex flex-col gap-4 ${className}`}>
      <h2 className="text-xl font-bold text-[var(--text)]">{title}</h2>

      {support.kind === "iphone" && (
        <div
          role="alert"
          className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] p-4 text-lg leading-relaxed text-[var(--text)]"
        >
          この端末ではスコープを使えません。パソコンかiPadで開いてください。画像の取り込みは使えます。
        </div>
      )}
      {support.kind === "unsupported" && (
        <div
          role="alert"
          className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] p-4 text-lg leading-relaxed text-[var(--text)]"
        >
          このブラウザではカメラを使えません。Chrome か Edge で開いてください。画像の取り込みは使えます。
        </div>
      )}
    </div>
  );
}

/**
 * メディア表示部：ライブ映像・撮影済み画像・取り込み済み動画の再生。
 * lg未満では従来どおり画面上部に sticky 固定される帯として振る舞い、
 * lg以上では分割レイアウトの右カラム全面（高さいっぱい）に広がる。
 * 取り込み済み動画の再生は lg未満では操作部側（CaptureControls）に出し、
 * lg以上ではこの表示面に出す。
 */
export function CaptureMediaDisplay({
  cap,
  className = "",
  afterImages,
  stillOnly = false,
  fullscreenNote,
  captureDisabled = false,
  stageImage,
  stageNode,
  alignment,
}: {
  alignment?: { url: string; opacity: number };
  /** カメラが止まっているあいだ、枠いっぱいに出すもの（血管：AIの印つきの画像）。stageImage より優先。 */
  stageNode?: ReactNode;
  /** カメラが止まっているあいだ、枠に大きく出す画像（肌・頭皮：いま見ている場所の画像）。 */
  stageImage?: { src: string; alt: string } | null;
  /** 撮影ボタンを押せなくする（撮る場所がもう残っていないとき）。 */
  captureDisabled?: boolean;
  cap: CapturePanelApi;
  className?: string;
  /** 静止画だけを撮る画面（肌の観察）。全画面の録画ボタンを出さない。 */
  stillOnly?: boolean;
  /** 全画面のとき、撮影ボタンの横に出す一言（いま撮る場所など）。 */
  fullscreenNote?: string;
  /** 撮った画像の一覧のすぐ下に出すもの（動画からの切り出しの案内など）。 */
  afterImages?: ReactNode;
}) {
  const {
    images,
    primaryIndex,
    onChange,
    video,
    videoRef,
    previewBoxRef,
    support,
    cameraOn,
    busy,
    recorderOk,
    recording,
    recordElapsed,
    removeImage,
    removeVideo,
    startRecording,
    stopRecording,
    handleCapture,
    brightnessMode,
    brightnessPct,
    zoomMode,
    digitalZoom,
    digitalPan,
    setDigitalPan,
  } = cap;

  // ===== 全画面撮影モード =====
  // プレビュー枠そのものを全画面にする（映像要素を動かさないので、
  // 撮影・デジタルズームの計算は通常時とそのまま共用できる）。
  // 第一手段は Fullscreen API、使えない環境（iPad Safari等）では
  // position:fixed のオーバーレイ表示にフォールバックする。
  const [fsActive, setFsActive] = useState(false);
  /** ネイティブの全画面が効いているか（false の間はオーバーレイ表示）。 */
  const [fsNative, setFsNative] = useState(false);
  const nativeFsRef = useRef(false);

  const enterFullscreen = useCallback(() => {
    setFsActive(true);
    const box = previewBoxRef.current as
      | (HTMLDivElement & {
          webkitRequestFullscreen?: () => void;
        })
      | null;
    if (!box) return;
    try {
      if (typeof box.requestFullscreen === "function") {
        const result = box.requestFullscreen() as unknown;
        if (result instanceof Promise) {
          result
            .then(() => {
              nativeFsRef.current = true;
            })
            .catch(() => {
              // 拒否された場合はオーバーレイ表示のまま続ける。
              nativeFsRef.current = false;
            });
        } else {
          nativeFsRef.current = true;
        }
      } else if (typeof box.webkitRequestFullscreen === "function") {
        box.webkitRequestFullscreen();
        nativeFsRef.current = true;
      }
    } catch {
      nativeFsRef.current = false;
    }
  }, [previewBoxRef]);

  const exitFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    nativeFsRef.current = false;
    setFsNative(false);
    setFsActive(false);
  }, []);

  // Escやブラウザ側の操作でネイティブ全画面が終わったら表示状態を同期する。
  useEffect(() => {
    const onFsChange = () => {
      if (document.fullscreenElement) {
        nativeFsRef.current = true;
        setFsNative(true);
        setFsActive(true);
      } else if (nativeFsRef.current) {
        nativeFsRef.current = false;
        setFsNative(false);
        setFsActive(false);
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // オーバーレイ表示中は Esc で抜けられるようにし、背後のスクロールを止める。
  useEffect(() => {
    if (!fsActive || fsNative) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitFullscreen();
    };
    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [fsActive, fsNative, exitFullscreen]);

  // 画面遷移などでこの部品が消えるときは、ネイティブ全画面を残さない。
  useEffect(() => {
    return () => {
      if (nativeFsRef.current && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  const fsOverlay = fsActive && !fsNative;

  // デジタルズーム表示用：プレビュー枠と映像の実解像度を測る。
  const [boxSize, setBoxSize] = useState({ width: 0, height: 0 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);

  useEffect(() => {
    const box = previewBoxRef.current;
    if (!box) return;
    const update = () =>
      setBoxSize({ width: box.clientWidth, height: box.clientHeight });
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, [previewBoxRef, support.kind]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const update = () =>
      setNaturalSize({ width: el.videoWidth, height: el.videoHeight });
    update();
    el.addEventListener("loadedmetadata", update);
    el.addEventListener("resize", update);
    return () => {
      el.removeEventListener("loadedmetadata", update);
      el.removeEventListener("resize", update);
    };
  }, [videoRef, cameraOn]);

  const digitalActive =
    zoomMode === "digital" && digitalZoom > 1 && cameraOn;
  // 余白まで拡大写真に入れず、保存される領域だけを表示する。
  const fit = naturalSize.width && naturalSize.height
    ? Math.min(boxSize.width / naturalSize.width, boxSize.height / naturalSize.height) : 0;
  const viewW = cap.guide.guided ? naturalSize.width * fit : boxSize.width;
  const viewH = cap.guide.guided ? naturalSize.height * fit : boxSize.height;
  const zoomRect =
    digitalActive && boxSize.width > 0 && naturalSize.width > 0
      ? computeZoomRect(
          viewW,
          viewH,
          naturalSize.width,
          naturalSize.height,
          digitalZoom,
          digitalPan.x,
          digitalPan.y,
        )
      : null;

  const handlePanStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!zoomRect) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      panX: digitalPan.x,
      panY: digitalPan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handlePanMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId || !zoomRect) return;
    const maxShiftX = (zoomRect.width - viewW) / 2;
    const maxShiftY = (zoomRect.height - viewH) / 2;
    setDigitalPan({
      x:
        maxShiftX > 0
          ? Math.min(
              1,
              Math.max(-1, drag.panX + (e.clientX - drag.startX) / maxShiftX),
            )
          : 0,
      y:
        maxShiftY > 0
          ? Math.min(
              1,
              Math.max(-1, drag.panY + (e.clientY - drag.startY) / maxShiftY),
            )
          : 0,
    });
  };
  const handlePanEnd = () => {
    dragRef.current = null;
  };

  const videoStyle: CSSProperties = {};
  if (brightnessMode === "sw" && brightnessPct !== 100) {
    // ソフトウェア明るさ補正はプレビューにも同じ値を当てる。
    videoStyle.filter = `brightness(${brightnessPct / 100})`;
  }
  if (zoomRect) {
    videoStyle.left = zoomRect.left + (boxSize.width - viewW) / 2;
    videoStyle.top = zoomRect.top + (boxSize.height - viewH) / 2;
    if (cap.guide.guided) {
      const { top, left, width, height } = zoomRect;
      videoStyle.clipPath = `inset(${-top}px ${width+left-viewW}px ${height+top-viewH}px ${-left}px)`;
    }
    videoStyle.width = zoomRect.width;
    videoStyle.height = zoomRect.height;
    videoStyle.maxWidth = "none";
    videoStyle.objectFit = "fill";
  }

  if (support.kind !== "ok" && images.length === 0 && !video && !stageImage) return null;

  return (
    <div
      // 幅の狭い画面（iPadの縦など）：映像を出しているあいだだけ上に固定する。カメラが止まっているときは固定せず、
      // 黒い枠も出さない（枠が画面をふさいで、AI解析のボタンや結果が見えなくなっていた。2026-12-01）。
      className={`${cameraOn || fsOverlay ? "sticky top-[108px]" : images.length === 0 && !video ? "static max-lg:hidden" : "static"} ${fsOverlay ? "z-[100]" : "z-30"} -mx-4 flex flex-col gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-4 py-2 shadow-[0_8px_16px_-12px_rgba(0,0,0,0.4)] sm:-mx-6 sm:px-6 lg:static lg:z-auto lg:mx-0 lg:min-h-0 lg:gap-3 lg:border-b-0 lg:bg-transparent lg:px-0 lg:py-0 lg:shadow-none ${className}`}
    >
      {support.kind === "ok" && (
        <div
          ref={previewBoxRef}
          onPointerDown={handlePanStart}
          onPointerMove={handlePanMove}
          onPointerUp={handlePanEnd}
          onPointerCancel={handlePanEnd}
          className={
            fsActive
              ? `fixed inset-0 z-[100] h-full w-full overflow-hidden bg-[var(--video-bg)] ${zoomRect ? "cursor-grab touch-none" : ""}`
              : `relative h-[34dvh] overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)] sm:h-[38dvh] lg:block lg:h-auto lg:min-h-0 lg:flex-1 ${cameraOn ? "" : "max-lg:hidden"} ${zoomRect ? "cursor-grab touch-none" : ""}`
          }
        >
          <video
            ref={videoRef}
            playsInline
            muted
            aria-label="スコープのライブプレビュー"
            style={videoStyle}
            className="absolute inset-0 h-full w-full object-contain"
          />
          {cameraOn && !recording && <PhotoPrompt guide={cap.guide} hasVideo={!!video} full={fsActive} />}
          {cameraOn && !cap.guide.guided && (digitalActive || (cap.zoomRange && cap.hwZoom!=null && cap.hwZoom!==cap.zoomRange.min)) &&
            <span data-testid="live-zoom" className="pointer-events-none absolute right-2 top-16 z-10 rounded bg-black/75 px-3 py-1 text-base font-bold text-white">
              {digitalActive ? "デジタル "+digitalZoom.toFixed(1)+"倍" : "カメラ設定値 "+cap.hwZoom}
            </span>}
          {cameraOn && alignment && !digitalActive && <>
            <img src={alignment.url} alt="前回の写真を重ねて表示中" data-testid="scope-overlay"
              style={{opacity:alignment.opacity}} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
            <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/75 px-3 py-1 text-base text-white">前回の写真を重ねて表示中</span>
          </>}
          {!cameraOn &&
            (stageNode ? (
              <div data-testid="stage-node" className="absolute inset-0 flex">
                {stageNode}
              </div>
            ) : stageImage ? (
              <img src={stageImage.src} alt={stageImage.alt} data-testid="stage-image" className="absolute inset-0 h-full w-full object-contain" />
            ) : images.length > 0 ? (
              // カメラが止まっているあいだは、代表画像を大きく出す（黒い枠のままにしない。2026-12-10）。
              <img
                src={(images[primaryIndex] ?? images[0])!.previewUrl}
                alt="代表画像"
                data-testid="stage-image"
                className="absolute inset-0 h-full w-full object-contain"
              />
            ) : (
              <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-base text-white/75">
                カメラは停止中です
              </p>
            ))}
          {recording && (
            <p
              className="absolute left-2 top-2 rounded bg-[var(--alert)] px-2 py-0.5 text-sm font-bold text-white"
              aria-live="polite"
            >
              ● 録画中 {recordElapsed.toFixed(0)}秒
            </p>
          )}
          {cameraOn && !fsActive && !cap.guide.running && (
            <button
              type="button"
              onClick={enterFullscreen}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute right-2 top-2 z-10 min-h-11 rounded-[var(--radius)] bg-black/55 px-4 text-base font-bold text-white backdrop-blur-sm"
            >
              全画面で撮影
            </button>
          )}
          {fsActive && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-center gap-2 bg-gradient-to-t from-black/75 via-black/50 to-transparent px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-10 sm:gap-3 sm:px-5"
            >
              <div className="hidden min-w-0 flex-1 items-center gap-2 sm:flex">
                <div className="flex items-center gap-1.5">
                  {images.slice(0, 3).map((img, i) => (
                    <img
                      key={img.previewUrl}
                      src={img.previewUrl}
                      alt={`撮影済みの画像 ${i + 1}`}
                      className="h-11 w-14 shrink-0 rounded border border-white/40 object-cover"
                    />
                  ))}
                  {images.length > 3 && (
                    <span className="text-sm font-bold text-white">
                      +{images.length - 3}
                    </span>
                  )}
                  {video && (
                    <span className="flex h-11 w-14 shrink-0 items-center justify-center rounded border border-white/40 bg-black/50 text-xs font-bold text-white">
                      動画
                      {video.durationSec != null &&
                        ` ${video.durationSec.toFixed(0)}秒`}
                    </span>
                  )}
                </div>
                <p className="truncate text-sm font-medium text-white/90">
                  {fullscreenNote ?? (
                    <>
                      画像{images.length}枚
                      {video ? "・動画1本" : ""}
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !cap.guide.running && (!cameraOn || busy || recording || captureDisabled || images.length >= MAX_IMAGES)
                }
                onClick={() => void handleCapture()}
                className="min-h-[4.5rem] shrink-0 rounded-full bg-[var(--accent)] px-7 text-xl font-bold text-white shadow-lg disabled:cursor-not-allowed disabled:opacity-40"
              >
                {images.length >= MAX_IMAGES ? "撮影上限" : cap.guide.mode === "auto" ? cap.guide.label : "撮影"}
              </button>
              {recording ? (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="min-h-14 shrink-0 rounded-full bg-[var(--alert)] px-5 text-lg font-bold text-white shadow-lg"
                >
                  ■ 止める {recordElapsed.toFixed(0)}秒
                </button>
              ) : recorderOk && !video && !stillOnly && !cap.guide.running ? (
                <button
                  type="button"
                  disabled={!cameraOn || busy}
                  onClick={startRecording}
                  className="min-h-14 shrink-0 rounded-full border border-white/50 bg-white/10 px-5 text-lg font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ● 録画
                </button>
              ) : null}
              <button
                type="button"
                onClick={exitFullscreen}
                className="min-h-14 shrink-0 rounded-full border border-white/50 bg-white/10 px-5 text-lg font-bold text-white"
              >
                閉じる
              </button>
            </div>
          )}
        </div>
      )}
      {images.length > 0 && (
        <div className="lg:shrink-0">
          <p className="mb-1 text-base font-medium text-[var(--text)]">
            画像（{images.length}枚）。押した画像が代表になります
          </p>
          <ul className={`flex gap-2 overflow-x-auto pb-1 ${cap.guide.enabled && cameraOn ? "" : "lg:flex-wrap lg:overflow-x-visible"}`}>
            {images.map((img, i) => (
              <li
                key={img.previewUrl}
                className={`flex w-24 shrink-0 flex-col gap-1 ${cap.guide.enabled && cameraOn ? "lg:w-28" : "lg:w-36"}`}
              >
                <button
                  type="button"
                  disabled={busy || cap.guide.running}
                  onClick={() => onChange(images, i)}
                  aria-label={`画像 ${i + 1} を代表画像にする`}
                  aria-pressed={i === primaryIndex}
                  className="relative block overflow-hidden rounded"
                >
                  <img
                    src={img.previewUrl}
                    alt={`観察画像 ${i + 1}`}
                    className="aspect-[4/3] w-full object-cover"
                  />
                  {cap.guide.enabled && <span className="photo-zoom photo-zoom-small" data-testid="shot-zoom">
                    {zoomLabel(undefined,img.frame) || "倍率不明"}
                  </span>}
                  {i === primaryIndex && (
                    <span className="absolute inset-x-0 bottom-0 bg-[var(--accent)] px-1 py-0.5 text-center text-xs font-bold text-white">
                      代表画像
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={busy || cap.guide.running}
                  onClick={() => removeImage(i)}
                  aria-label={`画像 ${i + 1} を削除`}
                  className="min-h-11 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--alert)]"
                >
                  削除
                </button>
              </li>
            ))}
          </ul>
          {/* 代表画像が読み取りにくいときだけ、撮り直しの案内を出す。 */}
          <ImageQualityHint
            imageUrl={(images[primaryIndex] ?? images[0])?.previewUrl ?? null}
            className="mt-2"
          />
        </div>
      )}
      {afterImages}
      {video && (
        <div className="hidden flex-col gap-2 lg:flex lg:shrink-0">
          <p className="text-lg font-medium text-[var(--text)]">
            取り込み済みの動画
            {video.durationSec != null && `（約${video.durationSec.toFixed(0)}秒）`}
          </p>
          <video
            src={video.previewUrl}
            controls
            playsInline
            aria-label="取り込み済みの観察動画"
            className="aspect-video w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)] lg:max-h-[30dvh]"
          />
          <button
            type="button"
            onClick={removeVideo}
            aria-label="動画を削除"
            className="min-h-11 self-start rounded border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--alert)]"
          >
            動画を削除する
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 操作部：カメラ選択・開始/停止、撮影ボタン、動画の撮影コントロール、
 * ファイル取り込み、エラー表示。取り込み済み動画の再生ブロックは
 * lg未満でのみここに出す（lg以上は CaptureMediaDisplay 側）。
 */
export function CaptureControls({
  cap,
  className = "",
  stillOnly = false,
  captureLabel,
  captureDisabled = false,
  hideMainActions = false,
}: {
  /** 撮影ボタンと「画像ファイルから取り込む」を出さない（肌・頭皮の画面は、撮る場所の案内の中に同じボタンを置く）。 */
  hideMainActions?: boolean;
  /** 撮影ボタンを押せなくする（撮る場所がもう残っていないとき）。 */
  captureDisabled?: boolean;
  cap: CapturePanelApi;
  className?: string;
  /** 静止画だけを撮る画面（肌の観察）。動画の録画・取り込みを出さない。 */
  stillOnly?: boolean;
  /** 撮影ボタンの文字。渡したときは「あと◯枚」を出さない。 */
  captureLabel?: string;
}) {
  const {
    images,
    video,
    fileInputRef,
    videoFileInputRef,
    support,
    recorderOk,
    ipad,
    devices,
    deviceId,
    setDeviceId,
    activeLabel,
    cameraOn,
    cameraError,
    busy,
    recording,
    recordElapsed,
    startStream,
    redetectCamera,
    stopStream,
    startRecording,
    stopRecording,
    handleCapture,
    handleFiles,
    handleVideoFile,
    removeVideo,
    resolutionKey,
    resolutionOptions,
    changeResolution,
    currentSize,
    brightnessMode,
    brightnessPct,
    setBrightnessValue,
    zoomMode,
    digitalZoom,
    setZoomValue,
    resetZoomView,
    hasHwFocus,
    hasSingleShotAf,
    hasContinuousAf,
    continuousAf,
    setContinuousAf,
    runSingleShotAf,
    focusState,
    focusDistanceRange,
    hwFocusDistance,
    setFocusDistanceValue,
    sharpness,
  } = cap;

  const { brightnessSlider, zoomSlider } = cameraSliders(cap);
  const focusDistanceSlider = focusDistanceRange
    ? {
        min: focusDistanceRange.min,
        max: focusDistanceRange.max,
        step:
          focusDistanceRange.step ??
          (focusDistanceRange.max - focusDistanceRange.min) / 100,
        value: hwFocusDistance ?? focusDistanceRange.min,
        label: `${Math.round((hwFocusDistance ?? focusDistanceRange.min) * 100) / 100}`,
      }
    : null;
  /** 合い具合バーの伸び（カメラ開始後の最大値を100%とした相対表示）。 */
  const sharpnessPct =
    sharpness && sharpness.max > 0
      ? Math.min(100, (sharpness.value / sharpness.max) * 100)
      : 0;
  /** ソフトウェア補正（明るさ・デジタルズーム）が効いているか。動画には反映されない。 */
  const softwareCorrections = [
    zoomMode === "digital" && digitalZoom > 1 ? "デジタルズーム" : "",
    brightnessMode === "sw" && brightnessPct !== 100 ? "明るさ補正" : "",
  ].filter(Boolean).join("・");

  return (
    <section aria-label="撮影の操作" className={`flex flex-col gap-4 ${className}`}>
      {support.kind === "ok" && (
        <>
          {cap.guide.enabled && <PhotoModes guide={cap.guide} disabled={recording || busy} />}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-base font-medium text-[var(--text)]">
              カメラ
              <select
                aria-label="カメラ（スコープ）を選ぶ"
                disabled={cap.guide.running || busy || recording}
                className="min-h-14 w-full min-w-0 truncate rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
                value={deviceId}
                onChange={(e) => {
                  setDeviceId(e.target.value);
                  // 手動で選んだカメラは次回も使うため保存する
                  // （「自動」を選んだら保存を消す）。
                  saveDeviceId(e.target.value);
                  if (cameraOn) void startStream(e.target.value);
                }}
              >
                <option value="">自動（スコープを優先）</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId || `cam-${i}`} value={d.deviceId}>
                    {d.label || `カメラ ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
            {cameraOn ? (
              <button
                type="button"
                onClick={stopStream}
                className="min-h-14 shrink-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg font-medium text-[var(--text)]"
              >
                カメラを止める
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startStream(deviceId)}
                className="min-h-14 shrink-0 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white"
              >
                カメラを開始
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={cap.guide.running || busy || recording}
              onClick={() => void redetectCamera()}
              className="min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-medium text-[var(--text)]"
            >
              カメラを再検出
            </button>
            {!cameraOn && devices.length === 0 && (
              <p className="text-base font-medium text-[var(--alert)]">
                カメラが見つかりません。スコープの接続を確かめて「カメラを再検出」を押してください。
              </p>
            )}
          </div>

          {cameraOn && (
            <details className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2">
              <summary className="min-h-11 cursor-pointer py-2 text-lg font-bold text-[var(--text)]">
                カメラの調整（明るさ・ズーム・ピント）
              </summary>
              <div className="flex flex-col gap-4 pb-2 pt-2">

              <label className="flex flex-col gap-1 text-base font-medium text-[var(--text)]">
                解像度
                <select
                  aria-label="解像度を選ぶ"
                  disabled={recording || cap.guide.running || busy}
                  className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 text-lg text-[var(--text)] disabled:opacity-40"
                  value={resolutionKey}
                  onChange={(e) =>
                    changeResolution(e.target.value as ResolutionKey)
                  }
                >
                  {resolutionOptions.map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                {currentSize && (
                  <span className="text-sm font-normal text-[var(--dim)]">
                    現在の映像：{currentSize.width} × {currentSize.height}
                  </span>
                )}
              </label>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="cap-brightness"
                  className="flex items-center gap-2 text-base font-medium text-[var(--text)]"
                >
                  明るさ
                  <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-xs font-normal text-[var(--dim)]">
                    {brightnessMode === "hw" ? "カメラ側" : "補正"}
                  </span>
                  <span className="ml-auto text-base font-bold">
                    {brightnessSlider.label}
                  </span>
                </label>
                <input
                  id="cap-brightness"
                  type="range"
                  aria-label="明るさ"
                  className="min-h-11 w-full"
                  style={{ accentColor: "var(--accent)" }}
                  min={brightnessSlider.min}
                  max={brightnessSlider.max}
                  step={brightnessSlider.step}
                  value={brightnessSlider.value}
                  onChange={(e) => setBrightnessValue(Number(e.target.value))}
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="cap-zoom"
                  className="flex items-center gap-2 text-base font-medium text-[var(--text)]"
                >
                  ズーム
                  <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-xs font-normal text-[var(--dim)]">
                    {zoomMode === "hw" ? "カメラ側" : "補正"}
                  </span>
                  <span className="ml-auto text-base font-bold">
                    {zoomSlider.label}
                  </span>
                </label>
                <input
                  id="cap-zoom"
                  disabled={cap.guide.guided}
                  type="range"
                  aria-label="ズーム"
                  className="min-h-11 w-full"
                  style={{ accentColor: "var(--accent)" }}
                  min={zoomSlider.min}
                  max={zoomSlider.max}
                  step={zoomSlider.step}
                  value={zoomSlider.value}
                  onChange={(e) => setZoomValue(Number(e.target.value))}
                />
                <div className="flex flex-wrap items-center gap-3">
                  {zoomMode === "digital" && digitalZoom > 1 && (
                    <span className="text-sm text-[var(--dim)]">
                      拡大中は、プレビューをドラッグすると表示位置を動かせます
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={cap.guide.running || recording || busy}
                    onClick={cap.guide.guided ? () => cap.guide.select("manual") : resetZoomView}
                    className="min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-medium text-[var(--text)]"
                  >
                    {cap.guide.guided ? "手動に切替" : "ズームを戻す"}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-2 text-base font-medium text-[var(--text)]">
                  {hasHwFocus ? "フォーカス（ピント）" : "ピントの合い具合"}
                  <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-xs font-normal text-[var(--dim)]">
                    {hasHwFocus ? "カメラ側" : "目安"}
                  </span>
                </p>

                {hasSingleShotAf && (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={focusState === "working"}
                      onClick={() => void runSingleShotAf()}
                      className="min-h-14 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {focusState === "working"
                        ? "ピントを合わせています…"
                        : "オートフォーカス"}
                    </button>
                    {focusState === "done" && (
                      <span
                        aria-live="polite"
                        className="text-base font-bold text-[var(--accent-strong)]"
                      >
                        ピントを合わせました
                      </span>
                    )}
                  </div>
                )}

                {hasContinuousAf && (
                  <button
                    type="button"
                    aria-pressed={continuousAf}
                    onClick={() => setContinuousAf(!continuousAf)}
                    className="min-h-14 self-start rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg font-medium text-[var(--text)]"
                  >
                    連続オートフォーカス：{continuousAf ? "オン" : "オフ"}
                  </button>
                )}

                {focusDistanceSlider && (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cap-focus-distance"
                      className="flex items-center gap-2 text-base font-medium text-[var(--text)]"
                    >
                      手動フォーカス
                      <span className="ml-auto text-base font-bold">
                        {focusDistanceSlider.label}
                      </span>
                    </label>
                    <input
                      id="cap-focus-distance"
                      type="range"
                      aria-label="手動フォーカス"
                      className="min-h-11 w-full"
                      style={{ accentColor: "var(--accent)" }}
                      min={focusDistanceSlider.min}
                      max={focusDistanceSlider.max}
                      step={focusDistanceSlider.step}
                      value={focusDistanceSlider.value}
                      onChange={(e) =>
                        setFocusDistanceValue(Number(e.target.value))
                      }
                    />
                  </div>
                )}

                {!hasHwFocus && (
                  <div className="flex flex-col gap-1">
                    <div
                      className="h-3 w-full overflow-hidden rounded bg-[var(--border)]"
                      role="img"
                      aria-label={`ピントの合い具合の目安：${sharpness ? Math.round(sharpness.value) : "計測中"}`}
                    >
                      <div
                        className="h-full"
                        style={{
                          width: `${sharpnessPct}%`,
                          background: "var(--accent)",
                        }}
                      />
                    </div>
                    <p className="text-sm leading-relaxed text-[var(--dim)]">
                      現在の値：
                      <span className="font-bold text-[var(--text)]">
                        {sharpness ? Math.round(sharpness.value) : "―"}
                      </span>
                      （カメラ開始後の最大値を100%として表示）。このカメラはブラウザからピント調整ができないため、合い具合の目安だけを表示します。スコープのピントリングを回して、数値が一番大きくなるところに合わせてください。
                    </p>
                  </div>
                )}
              </div>

              </div>
            </details>
          )}

          {!hideMainActions && (
          <button
            type="button"
            disabled={!cap.guide.running && (!cameraOn || busy || recording || captureDisabled || images.length >= MAX_IMAGES)}
            onClick={() => void handleCapture()}
            className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-xl font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            {images.length >= MAX_IMAGES
              ? `撮影は最大${MAX_IMAGES}枚までです`
              : cap.guide.mode === "auto" ? cap.guide.label
              : (captureLabel ?? `撮影する（あと${MAX_IMAGES - images.length}枚）`)}
          </button>
          )}

          {cameraOn && !cap.guide.running && !stillOnly && !video && recorderOk && softwareCorrections && (
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              {softwareCorrections}は録画に反映されません。
            </p>
          )}
          {!stillOnly && !video && !cap.guide.running && (
            recording ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xl font-bold text-[var(--alert)]" aria-live="polite">
                  ● 録画中 {recordElapsed.toFixed(0)}秒 / {MAX_RECORD_SEC}秒
                </p>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="min-h-14 rounded-[var(--radius)] bg-[var(--alert)] px-5 text-lg font-bold text-white"
                >
                  録画を止める
                </button>
              </div>
            ) : recorderOk ? (
              <button
                type="button"
                disabled={!cameraOn || busy}
                onClick={startRecording}
                className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                動画を録画する（{MAX_RECORD_SEC}秒）
              </button>
            ) : (
              <p className="text-base text-[var(--dim)]">
                このブラウザでは録画できません。動画は「動画を取り込む」から入れてください。
              </p>
            )
          )}
        </>
      )}

      <input
        ref={videoFileInputRef}
        type="file"
        accept="video/webm,video/mp4"
        aria-label="動画ファイルから取り込む"
        className="hidden"
        onChange={(e) => void handleVideoFile(e.target.files?.[0] ?? null)}
      />

      {video && (
        <div className="flex flex-col gap-2 lg:hidden">
          <p className="text-lg font-medium text-[var(--text)]">
            取り込み済みの動画
            {video.durationSec != null && `（約${video.durationSec.toFixed(0)}秒）`}
          </p>
          <video
            src={video.previewUrl}
            controls
            playsInline
            aria-label="取り込み済みの観察動画"
            className="aspect-video w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)]"
          />
          <button
            type="button"
            onClick={removeVideo}
            aria-label="動画を削除"
            className="min-h-11 self-start rounded border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--alert)]"
          >
            動画を削除する
          </button>
        </div>
      )}

      {/* ファイルからの取り込み（スコープの専用ソフトで保存した画像・動画）。説明は付けず、ボタンだけ。 */}
      <div className="grid grid-cols-2 gap-2">
        {!hideMainActions && (
          <button
            type="button"
            disabled={busy || cap.guide.running}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-14 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg font-medium text-[var(--text)] disabled:opacity-40"
          >
            画像を取り込む
          </button>
        )}
        {!stillOnly && (
          <button
            type="button"
            disabled={busy || cap.guide.running || recording || video != null}
            onClick={() => videoFileInputRef.current?.click()}
            className="min-h-14 rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-lg font-medium text-[var(--text)] disabled:opacity-40"
          >
            動画を取り込む
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          aria-label="画像ファイルから取り込む"
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
      </div>

      {cameraError && (
        <p role="alert" className="text-lg font-medium text-[var(--alert)]">
          {cameraError}
        </p>
      )}

    </section>
  );
}

/** 従来どおりの縦積み構成（見出し→メディア→操作）。分割レイアウトを使わない場合の入口。 */
export function CapturePanel(props: Props) {
  const cap = useCapturePanel(props);
  return (
    <>
      <CaptureIntro support={cap.support} />
      <CaptureMediaDisplay cap={cap} />
      <CaptureControls cap={cap} />
    </>
  );
}
