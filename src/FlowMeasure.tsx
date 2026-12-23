// 血流速度の試作計測（半自動・時空間画像法）。
//
// 手順:
// 1. 動画の1フレームを表示し、測りたい毛細血管に沿って始点・終点の2点を打つ。
// 2. その線上の画素を全フレーム分並べた時空間画像（縞模様）を生成する。
// 3. 時刻の異なる行の模様を照合して位置の変化を求める。自動推定（動画の3区間）
//    と、手動（縞に沿って2点を打つ）の両方を用意する。
// 速度は「試作・参考値」。校正値（μm/px）がある場合のみ mm/秒を出す。
//
// コマの表示時刻で速度を求める。非対応端末のシーク処理は区別して記録する。

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { LoadingState } from "./States";

type Point = { x: number; y: number };

import { assessFlow, checkedSpeed, readTrace, sameLine, type FlowCheck, type Kymograph } from "./flowSegments";
import { FlowPreview } from "./MeasurementLevels";

type Props = {
  observationId: string;
  videoUrl: string;
  /**
   * 保存済み動画の Storage パス。指定がある場合はダウンロードURLではなく
   * SDK の認証つき取得（getBlob）で実体を取り、Blob URL にしてから読む。
   * ダウンロードURLのままだと cross-origin で canvas の画素読み取りが
   * ブロックされる（SecurityError）ため。
   */
  videoStoragePath?: string | null;
  initialCalibrationUmPerPx: number | null;
  savedCheck?: FlowCheck;
  savedResult: {
    pxPerSec: number;
    mmPerSec: number | null;
    method: string;
  } | null;
  draft?:boolean;
  onClose: () => void;
};

const MAX_ANALYSIS_WIDTH = 960;
const MAX_SAMPLES = 600;

import { bounded, FlowLoadError, loadMessage, prepareFrame, readFlowBlob, seekTo } from "./flowVideo";

export function FlowMeasure({
  observationId,
  videoUrl,
  videoStoragePath = null,
  initialCalibrationUmPerPx,
  savedCheck,
  savedResult,
  draft=false,
  onClose,
}: Props) {
  const queryClient = useQueryClient();
  const sourceRef=useRef<Blob|null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const kymoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [attempt, retry] = useState(0);
  const [loadingText, setLoadingText] = useState("保存した動画を読み込んでいます…");
  const analysisSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const [phase, setPhase] = useState<"frame" | "building" | "kymo">("frame");
  const [error, setError] = useState<string | null>(null);
  const [frameReady, setFrameReady] = useState(false);
  const [linePoints, setLinePoints] = useState<Point[]>([]);
  const [buildProgress, setBuildProgress] = useState(0);
  const [check,setCheck]=useState<FlowCheck>();
  const timesRef=useRef<number[]>([]);
  const [kymo, setKymo] = useState<Kymograph | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualPoints, setManualPoints] = useState<Point[]>([]);
  const [manualSpeed,setManualSpeed]=useState<number|null>(null);
  const [calibration, setCalibration] = useState(
    initialCalibrationUmPerPx != null ? String(initialCalibrationUmPerPx) : "",
  );
  const [replacement,approve]=useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  useEffect(()=>approve(false),[check,calibration,manualSpeed,manualMode,savedResult?.pxPerSec,initialCalibrationUmPerPx]);

  // 同じ保存先の表示用URLが更新されても解析をやり直さない。
  const directUrl = videoStoragePath ? "" : videoUrl;
  useEffect(() => {
    const controller = new AbortController();
    const {signal}=controller;
    const video=document.createElement("video");
    let ownedUrl="";
    function release() {
      if(videoRef.current===video){videoRef.current=null;sourceRef.current=null;}
      video.pause();
      video.removeAttribute("src");
      video.load();
      if(ownedUrl)URL.revokeObjectURL(ownedUrl);
      ownedUrl="";
    }
    setPhase("frame");
    setFrameReady(false);
    setCheck(undefined);
    setLinePoints([]);
    setKymo(null);
    setManualMode(false);
    setManualSpeed(null);
    setSavedNote(null);
    setError(null);
    setLoadingText("保存した動画を読み込んでいます…");
    void (async () => {
      try {
        const blob=videoStoragePath ?
          await readFlowBlob(api,observationId,videoStoragePath,signal,setLoadingText) :
          await bounded(fetch(directUrl,{signal}).then(r=>{
            if(!r.ok)throw new Error();
            return r.blob();
          }),signal,20000,"通信を確認して、動画をもう一度読み込んでください。");
        if(signal.aborted)return;
        sourceRef.current=blob;
        ownedUrl=URL.createObjectURL(blob);
        signal.throwIfAborted();
        setLoadingText("計測する場面を開いています…");
        await prepareFrame(video,ownedUrl,signal);
        if(signal.aborted)return;
        const scale=Math.min(1, MAX_ANALYSIS_WIDTH/Math.max(video.videoWidth,video.videoHeight));
        const w=Math.max(2,Math.round(video.videoWidth*scale));
        const h=Math.max(2,Math.round(video.videoHeight*scale));
        analysisSizeRef.current={w,h};
        const canvas=frameCanvasRef.current;
        if(!canvas)return;
        canvas.width=w;
        canvas.height=h;
        try {
          const ctx=canvas.getContext("2d");
          if(!ctx)throw new Error();
          ctx.drawImage(video,0,0,w,h);
          ctx.getImageData(0,0,1,1);
        } catch {
          throw new FlowLoadError("動画から画像を取り出せません。別のブラウザでもう一度お試しください。");
        }
        videoRef.current=video;
        setFrameReady(true);
      } catch(e) {
        if(signal.aborted)return;
        controller.abort();
        release();
        setError(loadMessage(e));
      }
    })();
    return ()=>{controller.abort();release()};
  }, [attempt,observationId,directUrl,videoStoragePath]);

  // 線が変わるたびに代表フレームへ線を描き直す。
  useEffect(() => {
    if (phase !== "frame" || !frameReady) return;
    const video = videoRef.current;
    const canvas = frameCanvasRef.current;
    if (!video || !canvas) return;
    const { w, h } = analysisSizeRef.current;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    ctx2d.drawImage(video, 0, 0, w, h);
    ctx2d.strokeStyle = "#ffcf3f";
    ctx2d.fillStyle = "#ffcf3f";
    ctx2d.lineWidth = Math.max(2, w / 240);
    for (const p of linePoints) {
      ctx2d.beginPath();
      ctx2d.arc(p.x, p.y, Math.max(5, w / 90), 0, Math.PI * 2);
      ctx2d.fill();
    }
    if (linePoints.length === 2) {
      const [a, b] = linePoints as [Point, Point];
      ctx2d.beginPath();
      ctx2d.moveTo(a.x, a.y);
      ctx2d.lineTo(b.x, b.y);
      ctx2d.stroke();
    }
  }, [linePoints, phase, frameReady]);

  // 時空間画像を canvas に描く（手動モードの点と線も重ねる）。
  useEffect(() => {
    if (phase !== "kymo" || !kymo) return;
    const canvas = kymoCanvasRef.current;
    if (!canvas) return;
    canvas.width = kymo.width;
    canvas.height = kymo.frames;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    const img = ctx2d.createImageData(kymo.width, kymo.frames);
    for (let i = 0; i < kymo.width * kymo.frames; i++) {
      const v = Math.max(0, Math.min(255, Math.round(kymo.data[i] ?? 0)));
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx2d.putImageData(img, 0, 0);
    if (manualPoints.length > 0) {
      ctx2d.strokeStyle = "#ffcf3f";
      ctx2d.fillStyle = "#ffcf3f";
      ctx2d.lineWidth = Math.max(1.5, kymo.width / 240);
      for (const p of manualPoints) {
        ctx2d.beginPath();
        ctx2d.arc(p.x, p.y, Math.max(3, kymo.width / 110), 0, Math.PI * 2);
        ctx2d.fill();
      }
      if (manualPoints.length === 2) {
        const [a, b] = manualPoints as [Point, Point];
        ctx2d.beginPath();
        ctx2d.moveTo(a.x, a.y);
        ctx2d.lineTo(b.x, b.y);
        ctx2d.stroke();
      }
    }
  }, [phase, kymo, manualPoints]);

  const canvasPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement,
  ): Point => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0,Math.min(canvas.width-1,((e.clientX - rect.left) / rect.width) * canvas.width)),
      y: Math.max(0,Math.min(canvas.height-1,((e.clientY - rect.top) / rect.height) * canvas.height)),
    };
  };

  const handleFrameTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = frameCanvasRef.current;
    if (!canvas || !frameReady || phase==="building" || save.isPending) return;
    const p = canvasPoint(e, canvas);
    setLinePoints((prev) => (prev.length >= 2 ? [p] : [...prev, p]));
    setSavedNote(null);
    setPhase("frame");
    setKymo(null);
    setManualMode(false);
    setManualSpeed(null);
    setCheck(undefined);
  };

  const handleKymoTap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = kymoCanvasRef.current;
    if (!canvas || !manualMode || !kymo || save.isPending) return;
    const point=canvasPoint(e,canvas);
    const next=manualPoints.length===1 ? [manualPoints[0],point] : [point];
    setManualPoints(next);
    setManualSpeed(null);
    setSavedNote(null);
    if(next.length!==2)return;
    const [a,b]=next;
    const times=timesRef.current;
    const at=(p:Point)=>times[Math.min(times.length-1,Math.max(0,Math.floor(p.y)))];
    const seconds=Math.abs(at(a)-at(b));
    if(seconds>0 && Math.abs(a.y-b.y)>=3 && Math.abs(a.x-b.x)>=1) {
      setManualSpeed(Math.abs(b.x-a.x)*kymo.pxScale/seconds);
    }
  };

  const buildKymograph = useCallback(async () => {
    const video = videoRef.current;
    if (!video || linePoints.length !== 2) return;
    const [p1, p2] = linePoints as [Point, Point];
    const { w, h } = analysisSizeRef.current;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    if (!duration) {
      setError("動画の長さを取得できませんでした");
      return;
    }
    setError(null);
    setPhase("building");
    setBuildProgress(0);
    setCheck(undefined);
    setSavedNote(null);
    setManualMode(false);
    setManualSpeed(null);
    setManualPoints([]);

    const length=Math.hypot(p2.x-p1.x,p2.y-p1.y);
    const lineLen=Math.max(2,Math.round(length)+1);
    if(lineLen<32){
      setCheck({version:1,parts:[null,null,null],issue:"line"});
      setPhase("frame");
      return;
    }
    const dx=-(p2.y-p1.y)/length*18,dy=(p2.x-p1.x)/length*18;
    const offsets=[-1,1].filter(sign=>[p1,p2].every(p=>p.x+sign*dx>=0 && p.x+sign*dx<w &&
      p.y+sign*dy>=0 && p.y+sign*dy<h));
    const sampleCount = Math.min(
      MAX_SAMPLES,
      Math.max(30, Math.round(duration * 60)),
    );
    const references=offsets.map(()=>new Float32Array(lineLen*sampleCount));
    const work = document.createElement("canvas");
    const anchor=video.currentTime;
    work.width = w;
    work.height = h;
    const wctx = work.getContext("2d", { willReadFrequently: true });
    if (!wctx) {
      setError("解析の準備に失敗しました");
      setPhase("frame");
      return;
    }

    const rows: Float32Array[] = [];
    const timestamps: number[] = [];
    let prevRow: Float32Array | null = null;
    const collect=(t:number,timed:boolean)=>{
      const img = wctx.getImageData(0, 0, w, h);
      const row = new Float32Array(lineLen);
      for (let s = 0; s < lineLen; s++) {
        const frac = lineLen === 1 ? 0 : s / (lineLen - 1);
        const x = p1.x + (p2.x - p1.x) * frac;
        const y = p1.y + (p2.y - p1.y) * frac;
        const x0 = Math.max(0, Math.min(w - 1, Math.floor(x)));
        const y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
        const x1 = Math.min(w - 1, x0 + 1);
        const y1 = Math.min(h - 1, y0 + 1);
        const fx = x - Math.floor(x);
        const fy = y - Math.floor(y);
        const sample = (xx: number, yy: number): number => {
          const idx = (yy * w + xx) * 4;
          const r = img.data[idx] ?? 0;
          const g = img.data[idx + 1] ?? 0;
          const b = img.data[idx + 2] ?? 0;
          return 0.299 * r + 0.587 * g + 0.114 * b;
        };
        row[s] =
          sample(x0, y0) * (1 - fx) * (1 - fy) +
          sample(x1, y0) * fx * (1 - fy) +
          sample(x0, y1) * (1 - fx) * fy +
          sample(x1, y1) * fx * fy;
        for(let side=0;side<offsets.length;side++){
          const sign=offsets[side];
          const cx=Math.min(w-1,Math.max(0,Math.round(x+dx*sign)));
          const cy=Math.min(h-1,Math.max(0,Math.round(y+dy*sign)));
          references[side][rows.length*lineLen+s]=sample(cx,cy);
        }
      }
      // 同じコマの再サンプル（重複フレーム）は時間軸に数えない。
      let duplicate = false;
      if (!timed && prevRow) {
        let diff = 0;
        for (let s = 0; s < lineLen; s++) {
          diff += Math.abs((row[s] ?? 0) - (prevRow[s] ?? 0));
        }
        duplicate = diff / lineLen < 0.15;
      }
      if (!duplicate) {
        rows.push(row);
        timestamps.push(t);
        prevRow = row;
      }
    };
    let timed=false;
    const active=()=>videoRef.current===video;
    const source=sourceRef.current;
    if(source && typeof VideoDecoder!=="undefined"){
      try{
        const {timedFrames}=await import("./timedFrames");
        if(!active())return;
        timed=await timedFrames(source,video,wctx,sampleCount,active,t=>collect(t,true),setBuildProgress);
      }catch{
        // A browser may support HTML playback but lack a compatible decoder.
        // The fallback starts from zero and never mixes the two time bases.
      }
    }
    if(!active())return;
    if(!timed) {
      try {
        rows.length=0;timestamps.length=0;prevRow=null;
        for (let i = 0; i < sampleCount; i++) {
          const t = (i / sampleCount) * Math.max(0, duration - 0.02);
          await seekTo(video, t);
          if(!active())return;
          wctx.drawImage(video, 0, 0, w, h);
          collect(t,false);
          if (i % 15 === 0) {
            setBuildProgress(Math.round(((i + 1) / sampleCount) * 100));
            await new Promise((r) => setTimeout(r, 0));
          }
        }
        await seekTo(video,anchor);
        if(!active())return;
      } catch (e) {
        if(videoRef.current!==video)return;
        setError(e instanceof FlowLoadError ? e.message : "動画の解析に失敗しました。もう一度読み込んでください。");
        setPhase("frame");
        return;
      }
    }

    if (rows.length < 8) {
      setCheck({version:1,parts:[null,null,null],issue:"time"});
      setPhase("frame");
      return;
    }
    const data = new Float32Array(lineLen * rows.length);
    rows.forEach((row, i) => data.set(row, i * lineLen));
    const built: Kymograph = {
      data,
      width: lineLen,
      frames: rows.length,
      fps: rows.length / duration,
      durationSec: duration,
      pxScale: Math.hypot((p2.x-p1.x)*video.videoWidth/w,(p2.y-p1.y)*video.videoHeight/h)/(lineLen-1),
    };
    timesRef.current=timestamps;
    setKymo(built);
    const trace=readTrace({algorithm:timed?"ncc-2":"seek-2",sourceW:video.videoWidth,sourceH:video.videoHeight,
      w,h,durationMs:Math.round(duration*1000),frames:rows.length,start:p1,end:p2});
    setCheck({...assessFlow(built,timestamps,references.map(r=>r.subarray(0,data.length))),trace});
    setPhase("kymo");
  }, [linePoints]);

  const calibNum = (() => {
    const t = calibration.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();

  const autoPx = check ? checkedSpeed(check) : null;
  const speedPxPerSec = manualMode ? manualSpeed : autoPx;
  const savedLine=readTrace(savedCheck?.trace);
  const video=videoRef.current;
  const canRestore=frameReady && savedLine && video && video.videoWidth===savedLine.sourceW &&
    video.videoHeight===savedLine.sourceH && Math.round(video.duration*1000)===savedLine.durationMs;
  const same=!!(savedLine && check?.trace && sameLine(savedLine,check.trace));
  const matching=same && check?.trace?.frames===savedLine?.frames && check?.issue==="ok" &&
    check.parts.every((v,i)=>v===savedCheck?.parts[i]);
  const needsApproval=savedResult!=null && speedPxPerSec!=null && (savedResult.pxPerSec!==speedPxPerSec ||
    savedResult.method!==(manualMode?"manual":"auto") || initialCalibrationUmPerPx!==calibNum ||
    (!!savedLine && !manualMode && (!same || check?.parts.some((v,i)=>v!==savedCheck?.parts[i]))));
  const refresh=async()=>{
    await Promise.all(["observation","observations","subjectHistory"].map(name=>
      queryClient.invalidateQueries({queryKey:name==="observation" ? [name,observationId] : [name]})));
  };
  const save = useMutation({
    mutationFn: async () => {
      if(needsApproval && !replacement)throw new Error("変更内容を確認してください。");
      if (!check) throw new Error("先に動画を解析してください。");
      return api.saveFlowMeasurement({
        id: observationId,
        videoPath:videoStoragePath??"",
        expected:{px:savedResult?.pxPerSec??null,scale:initialCalibrationUmPerPx,check:savedCheck},
        calibrationUmPerPx: calibNum,
        speedPxPerSec,
        method:manualMode ? "manual":"auto",
        check,
      });
    },
    onSuccess: async () => {
      await refresh();
      setSavedNote(speedPxPerSec==null ? "確認できた範囲と次の撮影のポイントを保存しました。" : calibNum ? "計測結果を保存しました。レポートに速さを載せます。" : "計測結果を保存しました。レポートに速さを載せるには動画の目盛りを確認します。");
    },
    onError: (e) =>
      setError(e instanceof Error ? `保存できませんでした：${e.message}` : "保存できませんでした"),
  });

  const clearSaved = useMutation({
    mutationFn: () => api.clearFlowMeasurement({ id: observationId,videoPath:videoStoragePath??"" }),
    onSuccess: async () => {
      await refresh();
      setSavedNote("保存済みの計測結果を取り消しました。");
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "取り消しに失敗しました"),
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-wide text-[var(--heading)]">
          血流速度の計測
        </h1>
        <button
          type="button"
          onClick={onClose}
          className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
        >
          {draft?"作成前の確認に戻る":"レポートに戻る"}
        </button>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--paper)] p-4 text-base leading-relaxed text-[var(--text)]">
        <p>
          結果は参考値です。診断や正常・異常の判定には使いません。
        </p>
        <p className="mt-1">
          前・中・後の3区間のうち、2区間以上で動きを追えると速度を、全区間で追えるとばらつきを表示します。指とカメラを固定し、折り返しを避けて線を引きます。
        </p>
      </div>

      {savedNote && <p role="status" className="text-lg font-bold text-[var(--accent)]">{savedNote}</p>}
      {savedCheck && !check && phase==="frame" && linePoints.length===0 && <FlowPreview check={savedCheck} px={savedResult?.pxPerSec??null} scale={initialCalibrationUmPerPx} manual={false}/>}
      {(savedResult || savedCheck) && (
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
          <p className="text-lg font-bold text-[var(--heading)]">保存済みの計測結果</p>
          {savedResult && <p className="mt-1 text-xl font-bold text-[var(--heading)]">
            血流速度（参考値）：
            {savedResult.mmPerSec != null
              ? `${savedResult.mmPerSec.toFixed(2)} mm/秒`
              : `${savedResult.pxPerSec.toFixed(1)} ピクセル/秒（校正値なし）`}
            （{savedResult.method === "manual" ? "手動" : "自動推定"}）
          </p>}
          <button
            type="button"
            disabled={clearSaved.isPending || save.isPending || phase==="building"}
            onClick={() => clearSaved.mutate()}
            className="mt-2 min-h-11 rounded border border-[var(--border)] px-4 text-base text-[var(--alert)] disabled:opacity-40"
          >
            この結果を取り消す
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="text-lg font-medium text-[var(--alert)]">
          {error}
        </p>
      )}

      <section aria-label="手順1：測る血管の線を引く" className="flex flex-col gap-3">
        <h2 className="text-xl font-bold text-[var(--text)]">
          手順1：測りたい毛細血管に沿って、始点と終点の2点をタップ
        </h2>
        {canRestore && savedLine && <button type="button" className="ns-tool"
          disabled={phase==="building"||save.isPending||clearSaved.isPending}
          onClick={()=>{
            setLinePoints([savedLine.start,savedLine.end]);setPhase("frame");setKymo(null);setCheck(undefined);
            setManualMode(false);setManualSpeed(null);setManualPoints([]);setSavedNote(null);setError(null);
            setCalibration(initialCalibrationUmPerPx==null?"":String(initialCalibrationUmPerPx));
          }}>保存した線を呼び出す</button>}
        {!frameReady && !error && (
          <LoadingState compact label={loadingText} />
        )}
        {error && phase==="frame" && <button type="button"
          className="min-h-14 self-start rounded-[var(--radius)] border border-[var(--accent)] px-5 text-lg font-bold text-[var(--accent)]"
          onClick={()=>retry(n=>n+1)}>動画をもう一度読み込む</button>}
        <canvas
          hidden={!frameReady}
          style={{display:frameReady ? "block" : "none"}}
          ref={frameCanvasRef}
          aria-label="動画の1フレーム。タップして線の始点と終点を指定"
          className="w-full cursor-crosshair rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)]"
          onPointerDown={handleFrameTap}
        />
        {frameReady && <><p className="text-base text-[var(--dim)]" aria-live="polite">
          {linePoints.length === 0 &&
            "血管の流れの始まり側をタップしてください（1点目）。"}
          {linePoints.length === 1 &&
            "流れの終わり側をタップしてください（2点目）。"}
          {linePoints.length === 2 &&
            "線が引けました。打ち直す場合は、もう一度タップすると1点目からやり直します。"}
        </p>
        <button
          type="button"
          disabled={linePoints.length !== 2 || phase === "building" || save.isPending || clearSaved.isPending}
          onClick={() => void buildKymograph()}
          className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-6 text-xl font-bold text-white disabled:opacity-40"
        >
          {phase === "building"
            ? `時空間画像を作っています… ${buildProgress}%`
            : "血流速度と安定性を解析する"}
        </button></>}
      </section>

      {phase === "kymo" && kymo && (
        <details className="rounded-[var(--radius)] border border-[var(--border)] bg-white p-3">
          <summary className="cursor-pointer py-2 text-lg font-bold text-[var(--heading)]">解析に使った縞模様を見る{autoPx!=null && "・手動で確認する"}</summary>
          <p className="text-base leading-relaxed text-[var(--text)]">
            横軸が血管に沿った位置、縦軸が時間（上から下へ流れます）です。流れる血球が斜めの縞になって見え、その傾きが速さです。解析したコマ数は平均で約
            {kymo.fps.toFixed(1)} コマ/秒（解析した{kymo.frames}コマ÷動画の長さ
            {kymo.durationSec.toFixed(1)}秒）。
          </p>
          <canvas
            ref={kymoCanvasRef}
            aria-label="時空間画像。手動モードでは縞に沿って2点をタップ"
            className={`w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--video-bg)] ${
              manualMode ? "cursor-crosshair" : ""
            }`}
            style={{ imageRendering: "pixelated",maxHeight:"52dvh" }}
            onPointerDown={handleKymoTap}
          />
          {autoPx!=null && <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={!manualMode}
              disabled={save.isPending}
              onClick={() => {setManualMode(false);setManualPoints([]);setManualSpeed(null);setSavedNote(null);}}
              className={`min-h-14 rounded-full px-5 text-lg font-medium ${
                !manualMode
                  ? "bg-[var(--accent)] font-bold text-white"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              自動推定
            </button>
            <button
              type="button"
              disabled={autoPx==null || save.isPending}
              aria-pressed={manualMode}
              onClick={() => {
                setManualSpeed(null);setSavedNote(null);
                setManualMode(true);
                setManualPoints([]);
              }}
              className={`min-h-14 rounded-full px-5 text-lg font-medium ${
                manualMode
                  ? "bg-[var(--accent)] font-bold text-white"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              手動で縞に沿って2点を打つ
            </button>
          </div>}
          {manualMode && (
            <p className="text-base text-[var(--dim)]" aria-live="polite">
              {manualPoints.length < 2
                ? "1本の縞に沿って、上の点と下の点の2か所をタップしてください。"
                 : manualSpeed ? "2点から傾きを決めました。打ち直す場合はもう一度タップしてください。" : "同じ縞に沿って、間隔を広げて2点を選び直してください。"}
            </p>
          )}

        </details>
      )}
      {check && (
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="text-xl font-bold text-[var(--heading)]">手順2　{manualMode?"手動の計測値":"自動解析の結果"}を確認する</h2>
            <FlowPreview check={check} px={speedPxPerSec} scale={calibNum} manual={manualMode}/>
            {check.trace?.algorithm==="seek-2" && <p>互換モードで再生位置から速さを推定しました。コマの選択により差が出る場合があります。</p>}
            {savedLine && savedCheck && check.trace && !manualMode && <div className="ns-replay" role="status">
              <b>{savedLine.algorithm!==check.trace.algorithm?"保存時とコマの読み取り方法が異なります。":!same?"保存時と別の線です。":matching?"同じ線で3区間とも保存値と一致しました。":"同じ線での再解析結果です。"}</b>
              <p>前半・中盤・後半の順（ピクセル/秒）</p>
              {[savedCheck,check].map((c,i)=><p key={i}>{i?"今回":"保存時"}　{c.parts.map(v=>v==null?"―":v.toFixed(3)).join(" ／ ")}　{c.trace?.frames}コマ</p>)}
              {calibNum!==initialCalibrationUmPerPx && <p>校正値が変わっています。mm/秒への換算も変わります。</p>}
            </div>}
            {check.issue!=="ok" && !manualMode && <>
              <p className="mt-3 text-base">
                {autoPx!=null ? "速さは2区間で確認できました。安定性には3区間の記録が必要です。" : ""}
                {check.issue==="motion" || check.issue==="time" ?
                  "動画全体が揺れていたり、短い場合は指とカメラを固定して10秒間撮り直します。" :
                  "同じ動画で、反射を避けて血管のまっすぐな部分に線を引き直します。"}
              </p>
              <button type="button" disabled={save.isPending || clearSaved.isPending || !frameReady}
                className="mt-2 min-h-14 rounded-[var(--radius)] border border-[var(--accent)] px-4 text-lg font-bold text-[var(--accent)]"
                onClick={()=>{
                  setLinePoints([]); setPhase("frame"); setKymo(null); setCheck(undefined);
                  setManualPoints([]); setManualSpeed(null); setManualMode(false); setSavedNote(null); setError(null);
                  frameCanvasRef.current?.scrollIntoView({block:"center"});
                }}>同じ動画で測る位置を選び直す</button>
            </>}
            {autoPx!=null && <>
            <label className="mt-3 flex flex-col gap-1 text-base font-medium text-[var(--text)]">
              校正値：1ピクセルあたりの長さ（μm/px）
              <input
                aria-label="校正値（μm/px）"
                inputMode="decimal"
                className="min-h-14 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 text-lg text-[var(--text)]"
                value={calibration}
                disabled={save.isPending}
                onChange={(e) => {setCalibration(e.target.value);setSavedNote(null);}}
                placeholder="例：1.25（目盛りで校正した値を入力）"
              />
            </label>
            <p className="mt-1 text-base text-[var(--dim)]">
              校正値が未入力の場合はピクセル/秒までを表示し、mm/秒は出しません。校正値はこの観察に保存されます。
            </p>
            {calibration.trim() && !calibNum && <p role="alert">校正値は0より大きい数字で入力してください。</p>}
            </>}
            {needsApproval && <label className="ns-approve"><input type="checkbox" checked={replacement}
              onChange={e=>approve(e.target.checked)}/> 保存値との違いを確認し、今回の結果で更新する</label>}
            {savedResult && autoPx==null ? <p>保存済みの速度はそのままです。位置を変えてもう一度お試しください。</p> :
            <button
              type="button"
              disabled={(!!needsApproval && !replacement) || save.isPending || clearSaved.isPending || (manualMode && manualSpeed==null) ||
                (autoPx!=null && !!calibration.trim() && !calibNum)}
              onClick={() => save.mutate()}
              className="mt-3 min-h-14 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-40"
            >
              {save.isPending ? "保存しています…" : autoPx==null ? "スタッフ用に撮影の確認事項を保存する" : "この結果を所見に保存する"}
            </button>}
            {savedNote && <button type="button" onClick={onClose} className="ml-3 min-h-14 rounded border px-4">{draft?"6項目を再確認する":"レポートで確認する"}</button>}
        </section>
      )}
    </div>
  );
}
