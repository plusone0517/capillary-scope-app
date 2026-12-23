// 肌・頭皮モード（試作）：撮る場所を案内し、場所ごとに1枚ずつ撮る。
// 肌は顔の図（Tゾーン・Uゾーン・鼻）、頭皮は一覧（生えぎわ・頭頂部・後頭部）で案内する。
//
// 進める順は、画像の読み込み → 解析 → レポート（2026-11-29、ユーザーの方針）。解析は SkinAnalysis.tsx、レポートは SiteReport.tsx。
// 撮った画像はまだ記録に保存しない（解析とレポートはこれから作る）。
// 撮った画像は「画像を保存する」で端末に保存できる（解析の作り込みに使う画像を集めるため）。
// 肌は、角質のめくれ（乾燥のサイン）が見えなくなるので、オイルを使わずに撮る。

import { WordingCheck } from "./WordingCheck";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, describeFirebaseError, type AnalyzeSiteImageResult, type StoredAiCompare } from "./api";
import { NOT_EVALUABLE, aiGradesOf, gradeScore, reviewOf } from "./examItems";
import { SCALP_GRADE_BASIS, SKIN_GRADE_BASIS } from "./gradeBasis";
import { compareSites } from "./siteCompare";
import { gradeLabel } from "./siteReportGuide";
import {
  CaptureControls,
  CaptureToolbar,
  CaptureIntro,
  CaptureMediaDisplay,
  saveDeviceId,
  useCapturePanel,
} from "./CapturePanel";
import type { CapturedImage } from "./camera";
import { canUseAi, UNCONFIRMED_CONSENT, type ConsentState } from "./consent";
import { ConsentFields } from "./ConsentFields";
import { CustomerPicker, usePreselectedCustomer } from "./CustomerPicker";
import type { CustomerRecord } from "./customer";
import { SITE_REPORT_GUIDE_VERSION } from "./siteReportGuide";
import type { SkinMeasures } from "./skinMeasure";
import { scalpItems, skinItems, type SiteGrades } from "./examItems";
import type { SimpleGo } from "./SimpleExam";
import { ReportStep } from "./SiteReport";
import { AnalysisStep } from "./SkinAnalysis";
import { AiTierSelector, aiButtonLabel, useAiExam } from "./ProMode";
import { SiteList, SkinFaceMap } from "./SkinGuide";
import { scalpSites } from "./scalpSites";
import {
  nextSite,
  skinFaceLabels,
  skinSites,
  type GuideSite,
  type SkinFace,
  type SkinSiteId,
} from "./skinSites";

export type SiteExamKind = "skin" | "scalp";

const EXAMS: Record<
  SiteExamKind,
  { title: string; filePrefix: string; sites: GuideSite[]; howTo: (site: GuideSite) => string }
> = {
  skin: {
    title: "肌の検査",
    filePrefix: "hada",
    sites: skinSites,
    howTo: (site) => `${site.where}に、スコープを軽く当てます。オイルは使いません。`,
  },
  scalp: {
    title: "頭皮の検査",
    filePrefix: "touhi",
    sites: scalpSites,
    howTo: (site) => `${site.where}の髪を分けて、地肌にスコープを軽く当てます。オイルは使いません。`,
  },
};

const FACE_KEY = "capillary-skin:face";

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

function fileNameOf(prefix: string, site: GuideSite, img: CapturedImage): string {
  const ext = img.mimeType === "image/png" ? "png" : "jpg";
  return `${prefix}-${site.number}-${site.id.replace("_", "")}.${ext}`;
}

function download(prefix: string, site: GuideSite, img: CapturedImage) {
  const a = document.createElement("a");
  a.href = `data:${img.mimeType};base64,${img.dataBase64}`;
  a.download = fileNameOf(prefix, site, img);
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

export function SiteExamScreen({
  go,
  kind,
  research,
  customerId,
  onRestart,
}: {
  /** 保存のあと「次の検査をはじめる」を押したとき（親が画面を作り直す）。 */
  onRestart?: () => void;
  /** 顧客の画面から開いたときの、その顧客。 */
  customerId?: string;
  go: SimpleGo;
  kind: SiteExamKind;
  /** 研究のとき。いまは一般と同じ画面で、研究用の項目はこれから足す。 */
  research: boolean;
}) {
  const exam = EXAMS[kind];
  const [face, setFace] = useState<SkinFace>(() => loadChoice(FACE_KEY, ["female", "male"], "female"));
  const [shots, setShots] = useState<Partial<Record<string, CapturedImage>>>({});
  // 丸や「撮り直す」で選んだ場所（選んでいなければ、まだ撮っていない最初の場所）。
  const [picked, setPicked] = useState<string | null>(null);
  // 大きく見ている画像の場所（一覧の画像を押したとき）。
  const [viewing, setViewing] = useState<string | null>(null);
  // 進み具合：0＝画像、1＝解析、2＝レポート。
  const [step, setStep] = useState<0 | 1 | 2>(0);
  // 観察の日時（この画面を開いたとき）。レポートに出す。
  const [observedAt] = useState(() => new Date().toISOString());
  // 解析で選んだ段階（場所 → 項目 → 段階）。
  const [grades, setGrades] = useState<Record<string, SiteGrades>>({});
  const items = kind === "skin" ? skinItems : scalpItems;

  // お客様（選ぶと、レポートにお名前が載り、記録に保存できる。前回の記録とも比べる）。
  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  usePreselectedCustomer(customerId, setCustomer);
  // 同意の記録。AIによる解析に同意があるときだけ、画像を外のAIへ送る。
  const [consent, setConsent] = useState<ConsentState>(UNCONFIRMED_CONSENT);
  const queryClient = useQueryClient();
  const issuer=useQuery({
    queryKey:["reportIssuer",customer?.id??null],
    queryFn:()=>api.getReportIssuer(customer?.id),
    enabled:step===2,
  });
  const history = useQuery({
    queryKey: ["siteExams", customer?.id, kind],
    queryFn: () => api.listSiteExams({ customerId: customer!.id, target: kind }),
    enabled: Boolean(customer),
  });
  // 自動の読み取りの値（画像の previewUrl ごと）。保存するときに記録に添える。
  const measured = useRef<Record<string, SkinMeasures | null>>({});
  // AIの読み取り（画像の previewUrl ごと）。解析の画面・レポート・保存で使う。
  const [aiResults, setAiResults] = useState<Record<string, AnalyzeSiteImageResult>>({});
  // 高機能：前回の画像と見比べた結果（画像の previewUrl ごと）。
  const [compares, setCompares] = useState<Record<string, StoredAiCompare>>({});
  // レポートに載せるコメント（AIの下書きを、スタッフが直せる）。お手入れの提案は1行に1つ。
  const [summaryText, setSummaryText] = useState("");
  const [adviceText, setAdviceText] = useState("");
  const comment = {
    summary: summaryText.trim(),
    advice: adviceText.split("\n").map((x) => x.trim()).filter(Boolean),
  };
  const aiExam = useAiExam(kind);
  const draft = useMutation({
    mutationFn: async () => {
      const proExamId = await aiExam.ensure("report");
      try {
        const res = await draftSite(proExamId);
        await aiExam.release(proExamId, res.configured);
        return res;
      } catch (e) {
        await aiExam.release(proExamId, false);
        throw e;
      }
    },
    onSuccess: (res) => {
      if (!res.configured) return;
      setSummaryText(res.summary);
      setAdviceText(res.advice.join("\n"));
    },
  });
  const draftSite = async (proExamId: string | null) => {
    {
      const prev = previousOf(history.data?.exams, save.data?.id);
      const shown = exam.sites.filter((x) => shots[x.id]);
      const changes = prev
        ? compareSites({ sites: shown, items, before: prev.grades, after: grades }).flatMap((c) =>
            c.changes.map((ch) => `${c.site.name} ${ch.itemLabel}：${ch.before} → ${ch.after}`),
          )
        : [];
      const compareNotes = shown.flatMap((site) => {
        const c = compares[shots[site.id]!.previewUrl];
        if (!c?.comparable) return [];
        return [...c.changes.map((x) => x.text), c.same].filter(Boolean).map((t) => `${site.name}：${t}`);
      });
      return api.draftSiteReport({
        target: kind,
        proExamId,
        changes,
        compareNotes,
        hasPrevious: Boolean(prev),
        basis: (kind === "skin" ? SKIN_GRADE_BASIS : SCALP_GRADE_BASIS)
          .filter((b) =>
            items.some(
              (item) =>
                item.label === b.item &&
                shown.some((site) => gradeScore(item, grades[site.id]?.[item.id]) !== null),
            ),
          )
          .map((b) => `${b.item}：${b.text}`),
        sites: shown.map((site) => {
          const result = aiResults[shots[site.id]!.previewUrl];
          return {
            name: site.name,
            grades: items
              .filter((item) => grades[site.id]?.[item.id] && grades[site.id]![item.id] !== NOT_EVALUABLE)
              .map((item) => `${item.label}＝${gradeLabel(item, grades[site.id]![item.id])}`),
            findings: (result?.findings ?? []).map((f) => f.text),
            tendency: result?.tendency ?? "",
          };
        }),
      });
    }
  };
  const save = useMutation({
    mutationFn: () =>
      api.createSiteExam({
        customerId: customer!.id,
        target: kind,
        observedAt,
        guideVersion: SITE_REPORT_GUIDE_VERSION,
        consent,
        comment: comment.summary ? comment : null,
        sites: order
          .filter((id) => shots[id])
          .map((id) => {
            const img = shots[id]!;
            return {
              siteId: id,
              image: { dataBase64: img.dataBase64, mimeType: img.mimeType },
              grades: grades[id] ?? {},
              measures: {
                local: measured.current[img.previewUrl] ?? null,
                ai: aiResults[img.previewUrl] ?? null,
                compare: compares[img.previewUrl] ?? null,
                // AIの判定から、スタッフがどこを直したか（主観の入り方を後から確かめるため）。
                review: reviewOf(items, grades[id], aiGradesOf(items, aiResults[img.previewUrl]?.items)),
              },
            };
          }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["siteExams"] }),
  });
  // 保存したあとに画像や段階を直したら、もう一度保存できるようにする。
  useEffect(() => {
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shots, grades, customer, summaryText, adviceText]);

  // 画像を入れ替えた場所は、選んだ段階を消す（別の画像の評価を残さない）。
  const lastUrls = useRef<Record<string, string | undefined>>({});
  useEffect(() => {
    const changed = Object.keys({ ...lastUrls.current, ...shots }).filter(
      (id) => lastUrls.current[id] !== undefined && lastUrls.current[id] !== shots[id]?.previewUrl,
    );
    lastUrls.current = Object.fromEntries(Object.entries(shots).map(([id, img]) => [id, img?.previewUrl]));
    if (changed.length === 0) return;
    setGrades((prev) => {
      const next = { ...prev };
      for (const id of changed) delete next[id];
      return next;
    });
  }, [shots]);

  const order = exam.sites.map((s) => s.id);
  const siteById = (id: string) => exam.sites.find((s) => s.id === id)!;
  const current = picked && order.includes(picked) ? picked : nextSite(order, shots);
  const done = order.filter((id) => shots[id]);
  const currentSite = current ? siteById(current) : null;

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

  // 「画像」の画面の「AI解析をする」で進んだとき、解析の画面を開いたらすぐAIを動かす。
  const [autoAi, setAutoAi] = useState(false);
  const aiReady = canUseAi(consent) && aiExam.available;
  const toAnalysis = () => {
    cap.stopStream();
    setStep(1);
    window.scrollTo({ top: 0 });
  };

  const viewedSite = viewing ? siteById(viewing) : null;
  const viewedImage = viewing ? shots[viewing] : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-wide text-[var(--heading)]">{exam.title}</h1>
        <ExamSteps active={step} />
        {step === 0 && <CaptureToolbar cap={cap} />}
        <button
          type="button"
          onClick={() => go({ kind: "list" })}
          className="min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
        >
          検査履歴に戻る
        </button>
      </div>

      {step === 1 && (
        <AnalysisStep
          kind={kind}
          sites={exam.sites}
          shots={shots}
          items={items}
          grades={grades}
          onGrades={setGrades}
          research={research}
          exam={aiExam}
          onBack={() => setStep(0)}
          onNext={() => {
            setStep(2);
            window.scrollTo({ top: 0 });
          }}
          onMeasured={(url, m) => {
            measured.current[url] = m;
          }}
          autoRun={autoAi}
          onAutoRunDone={() => setAutoAi(false)}
          aiAllowed={canUseAi(consent)}
          aiBlockedText="先に「画像に戻る」で、同意をもらってください。"
          ai={aiResults}
          onAi={(url, result) => setAiResults((prev) => ({ ...prev, [url]: result }))}
          previous={previousRef(history.data?.exams, save.data?.id)}
          compares={compares}
          onCompare={(url, result) => setCompares((prev) => ({ ...prev, [url]: result }))}
        />
      )}

      {step === 2 && (
        <ReportStep issuer={issuer.data??null}
          kind={kind}
          sites={exam.sites}
          images={Object.fromEntries(Object.entries(shots).map(([id, img]) => [id, img?.previewUrl]))}
          items={items}
          grades={grades}
          observedAt={observedAt}
          subjectName={customer?.displayName}
          previous={previousOf(history.data?.exams, save.data?.id)}
          ai={Object.fromEntries(Object.entries(shots).map(([id, img]) => [id, img ? aiResults[img.previewUrl] ?? null : null]))}
          compares={Object.fromEntries(Object.entries(shots).map(([id, img]) => [id, img ? compares[img.previewUrl] ?? null : null]))}
          comment={comment}
          actions={
            <>
              <button
                type="button"
                data-testid="site-save"
                disabled={!customer || save.isPending || save.isSuccess}
                onClick={() => save.mutate()}
                className="min-h-14 rounded-[var(--radius)] bg-[var(--heading)] px-5 text-lg font-bold text-white disabled:opacity-40"
                style={{ background: "var(--heading)" }}
              >
                {save.isSuccess ? "保存しました" : save.isPending ? "保存しています…" : "記録に保存する"}
              </button>
              {save.isSuccess && onRestart && (
                <button
                  type="button"
                  data-testid="site-restart"
                  onClick={onRestart}
                  className="min-h-14 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white"
                >
                  次の検査をはじめる
                </button>
              )}
              <button
                type="button"
                onClick={() => setStep(1)}
                className="min-h-14 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 text-lg text-[var(--text)]"
              >
                解析に戻る
              </button>
            </>
          }
          note={
            <>
              <section aria-label="コメント" className="mb-3 flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)]">
                <h2 className="text-xl font-bold text-[var(--heading)]">レポートのコメント</h2>
                <AiTierSelector exam={aiExam} disabled={draft.isPending} />
                <button
                  type="button"
                  data-testid="draft-run"
                  disabled={!canUseAi(consent) || !aiExam.available || draft.isPending}
                  onClick={() => draft.mutate()}
                  className="min-h-14 self-start rounded-[var(--radius)] bg-[var(--accent)] px-5 text-lg font-bold text-white disabled:opacity-40"
                >
                  {draft.isPending
                    ? "AIが書いています…"
                    : aiButtonLabel(aiExam, summaryText ? "AIでコメントを作り直す" : "AIでコメントを作る", "report")}
                </button>
                {!canUseAi(consent) && <p>先に、同意をもらってください。</p>}
                {draft.data && !draft.data.configured && <p>AIはまだ設定されていません。</p>}
                {draft.error && (
                  <p role="alert" className="text-lg font-medium text-[var(--alert)]">
                    {describeFirebaseError(draft.error)}
                  </p>
                )}
                <label className="flex flex-col gap-1 text-base font-medium">
                  今回の所見
                  <textarea
                    aria-label="今回の所見"
                    value={summaryText}
                    onChange={(e) => setSummaryText(e.target.value)}
                    rows={5}
                    className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 text-lg leading-relaxed"
                  />
                </label>
                <label className="flex flex-col gap-1 text-base font-medium">
                  お手入れの提案（1行に1つ）
                  <textarea
                    aria-label="お手入れの提案"
                    value={adviceText}
                    onChange={(e) => setAdviceText(e.target.value)}
                    rows={4}
                    className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 text-lg leading-relaxed"
                  />
                </label>
                <WordingCheck texts={[summaryText, adviceText]} kind="site" />
              </section>
              {!customer && <p>保存するには、「画像」の画面でお客様を選んでください。</p>}
              
              {save.error && (
                <p role="alert" className="text-lg font-medium text-[var(--alert)]">
                  {describeFirebaseError(save.error)}
                </p>
              )}
            </>
          }
        />
      )}

      {/* 画像の画面は、解析のあいだも残しておく（戻ったときに、撮った画像と設定がそのまま）。 */}
      <div
        style={step === 0 ? undefined : { display: "none" }}
        className="flex flex-col gap-5 lg:grid lg:h-[calc(100dvh-9.25rem)] lg:min-h-[400px] lg:grid-cols-[minmax(380px,440px)_minmax(0,1fr)] lg:gap-4"
      >
        <div className="contents lg:order-1 lg:flex lg:min-h-0 lg:flex-col lg:gap-4 lg:overflow-y-auto lg:pr-1">
          <section aria-label="お客様" className="order-1 flex flex-col gap-2">
            <CustomerPicker value={customer} onChange={setCustomer} />
            <ConsentFields
              value={consent}
              onChange={setConsent}
              idPrefix="site-consent"
              className="mt-0"
              compact
              customer={customer}
            />
          </section>

          <section aria-label="撮る場所" className="order-1 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">1. 画像を読み込む</h2>
            {kind === "skin" ? (
              <>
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
                <SkinFaceMap
                  face={face}
                  order={order as SkinSiteId[]}
                  current={current as SkinSiteId | null}
                  done={done as SkinSiteId[]}
                  onPick={setPicked}
                />
              </>
            ) : (
              <SiteList sites={exam.sites} current={current} done={done} onPick={setPicked} />
            )}
            <div
              data-testid="skin-current"
              className="flex flex-col gap-2 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-4 py-3"
            >
              {currentSite ? (
                <>
                  <p className="text-xl font-bold text-[var(--heading)]">
                    {currentSite.number}　{currentSite.name}
                  </p>
                  <p className="text-lg leading-relaxed text-[var(--text)]">{exam.howTo(currentSite)}</p>
                  <p className="text-base text-[var(--dim)]">ここで見るもの：{currentSite.looksAt}</p>
                  {cap.cameraOn ? (
                    <button
                      type="button"
                      disabled={cap.busy}
                      onClick={() => void cap.handleCapture()}
                      className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-xl font-bold text-white disabled:opacity-40"
                    >
                      {currentSite.name}を撮影する
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void cap.startStream(cap.deviceId)}
                      className="min-h-16 rounded-[var(--radius)] bg-[var(--accent)] px-5 text-xl font-bold text-white"
                    >
                      カメラを開始
                    </button>
                  )}
                  {/* カメラを選ぶ欄は、撮影ボタンのすぐ下にも置く（下の「カメラの設定」まで行かなくても選べるように）。 */}
                  {cap.devices.length > 0 && (
                    <label className="flex flex-col gap-1 text-base text-[var(--text)]">
                      使うカメラ
                      <select
                        aria-label="使うカメラを選ぶ"
                        data-testid="site-camera-select"
                        className="min-h-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--text)]"
                        value={cap.deviceId}
                        onChange={(e) => {
                          cap.setDeviceId(e.target.value);
                          saveDeviceId(e.target.value);
                          if (cap.cameraOn) void cap.startStream(e.target.value);
                        }}
                      >
                        <option value="">自動（スコープを優先）</option>
                        {cap.devices.map((d, i) => (
                          <option key={d.deviceId || `cam-${i}`} value={d.deviceId}>
                            {d.label || `カメラ ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={cap.busy}
                    onClick={() => cap.fileInputRef.current?.click()}
                    className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
                  >
                    画像ファイルから読み込む
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xl font-bold text-[var(--heading)]">
                    {order.length}か所の画像がそろいました
                  </p>
                  {aiReady && <AiTierSelector exam={aiExam} />}
                  <button
                    type="button"
                    data-testid="to-analysis"
                    onClick={() => {
                      setAutoAi(aiReady);
                      toAnalysis();
                    }}
                    style={{ minHeight: 72 }}
                    className="rounded-[var(--radius)] bg-[var(--accent)] px-5 text-2xl font-bold text-white"
                  >
                    {aiReady ? aiButtonLabel(aiExam, "AI解析をする", "analysis") : "次へ：解析"}
                  </button>
                  {aiReady ? (
                    <button
                      type="button"
                      onClick={toAnalysis}
                      className="min-h-11 self-start rounded-[var(--radius)] border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-base text-[var(--text)]"
                    >
                      AIを使わずに進む
                    </button>
                  ) : (
                    !canUseAi(consent) && aiExam.available && (
                      <p className="text-base text-[var(--text)]">AI解析を使うには、上の「同意をもらう」を押してください。</p>
                    )
                  )}
                </>
              )}
            </div>
          </section>

          <section aria-label="読み込んだ画像" className="order-3 flex flex-col gap-3">
            <h2 className="text-xl font-bold text-[var(--text)]">
              読み込んだ画像（{done.length}／{order.length}）
            </h2>
            <ul className="flex flex-col gap-2">
              {order.map((id) => {
                const site = siteById(id);
                const img = shots[id];
                return (
                  <li
                    key={id}
                    data-testid="skin-shot-row"
                    className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2"
                  >
                    {img ? (
                      <button
                        type="button"
                        onClick={() => setViewing(id)}
                        aria-label={`${site.name}の画像を大きく見る`}
                        style={{ padding: 0, minHeight: 0, border: "none", background: "none", flexShrink: 0 }}
                      >
                        <img
                          src={img.previewUrl}
                          alt={`${site.name}の画像`}
                          className="h-16 w-24 rounded object-cover"
                        />
                      </button>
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
                          onClick={() => download(exam.filePrefix, site, img)}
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
                  if (img) download(exam.filePrefix, siteById(id), img);
                }
              }}
              className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)] disabled:opacity-40"
            >
              画像を端末に保存する（{done.length}枚）
            </button>
            {done.length > 0 && done.length < order.length && (
              <button
                type="button"
                onClick={() => {
                  setAutoAi(aiReady);
                  toAnalysis();
                }}
                className="min-h-14 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] px-5 text-lg font-bold text-[var(--accent-strong)]"
              >
                {aiReady ? "いまある画像でAI解析をする" : "いまある画像で解析へ進む"}
              </button>
            )}
          </section>

          <CaptureIntro support={cap.support} className="order-4" title="カメラの設定" />
          <CaptureControls
            cap={cap}
            className="order-5"
            stillOnly
            hideMainActions
            captureDisabled={!currentSite}
          />
        </div>
        <div className="contents lg:order-2 lg:block lg:min-h-0">
          <CaptureMediaDisplay
            cap={cap}
            className="order-2 lg:h-full"
            stillOnly
            fullscreenNote={currentSite ? `${currentSite.number}　${currentSite.name}` : `${order.length}か所の画像がそろいました`}
            captureDisabled={!currentSite}
            stageImage={stageOf(order, shots, currentSite?.id)}
          />
        </div>
      </div>

      {viewedSite && viewedImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${viewedSite.name}の画像`}
          onClick={() => setViewing(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            padding: 16,
            background: "rgba(11,37,69,0.92)",
          }}
        >
          <img
            src={viewedImage.previewUrl}
            alt={`${viewedSite.name}の画像（大きい表示）`}
            style={{ maxWidth: "100%", maxHeight: "calc(100dvh - 120px)", objectFit: "contain", borderRadius: 8 }}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <p style={{ color: "#ffffff", fontSize: 20, fontWeight: 700 }}>
              {viewedSite.number}　{viewedSite.name}
            </p>
            <button
              type="button"
              onClick={() => setViewing(null)}
              style={{ ...choiceButton(false), minHeight: 48 }}
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 進み具合：画像 → 解析 → レポート（2026-11-29、ユーザーの方針「画像読み込み、解析、レポートの順に」）。 */
function ExamSteps({ active }: { active: number }) {
  const steps = ["画像", "解析", "レポート"];
  return (
    <ol aria-label="進み具合" className={`flex items-center gap-1 sm:gap-2 ${active === 0 ? "max-sm:order-1 max-sm:mx-auto" : ""}`}>
      {steps.map((label, i) => {
        const isActive = i === active;
        const isDone = i < active;
        return (
          <li
            key={label}
            aria-current={isActive ? "step" : undefined}
            className="flex items-center gap-1 sm:gap-2"
          >
            <span
              className={active === 0 ? "px-3 max-sm:px-1 lg:max-xl:px-1" : "px-3"}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                minHeight: 40,
                borderRadius: 9999,
                whiteSpace: "nowrap",
                fontSize: 16,
                fontWeight: 700,
                background: isActive ? "var(--accent)" : "transparent",
                color: isActive ? "#ffffff" : "var(--dim)",
              }}
            >
              <span
                aria-hidden
                className={active === 0 ? "flex max-sm:hidden lg:max-xl:hidden" : "flex"}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  width: 26,
                  height: 26,
                  borderRadius: 9999,
                  fontSize: 14,
                  background: isActive ? "#ffffff" : isDone ? "var(--accent)" : "transparent",
                  color: isActive ? "var(--accent-strong)" : isDone ? "#ffffff" : "var(--dim)",
                  border: isActive || isDone ? "none" : "2px solid var(--border-strong)",
                }}
              >
                {isDone ? "✓" : i + 1}
              </span>
              {label}
            </span>
            {i < steps.length - 1 && (
              <span aria-hidden className="text-[var(--dim)]">
                ›
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** カメラが止まっているあいだに大きく出す画像：いま撮る場所の画像、無ければ最後に入れた場所の画像。 */
function stageOf(order: string[], shots: Partial<Record<string, CapturedImage>>, current: string | undefined) {
  const id = (current && shots[current] ? current : undefined) ?? [...order].reverse().find((x) => shots[x]);
  const img = id ? shots[id] : undefined;
  return img ? { src: img.previewUrl, alt: "読み込んだ画像" } : null;
}

/** 前回の記録の、場所ごとの画像の保存先（高機能で見比べるため）。 */
function previousRef(
  exams: { id: string; observedAt: string; sites: { siteId: string; storagePath: string }[] }[] | undefined,
  justSavedId: string | undefined,
) {
  const prev = exams?.find((e) => e.id !== justSavedId);
  if (!prev) return null;
  return { id: prev.id, observedAt: prev.observedAt, paths: Object.fromEntries(prev.sites.map((s) => [s.siteId, s.storagePath])) };
}

/** 前回の記録（いま保存したばかりの回は除く）を、レポートに渡す形にする。 */
function previousOf(
  exams: { id: string; observedAt: string; sites: { siteId: string; imageUrl: string; grades: Record<string, string> }[] }[] | undefined,
  justSavedId: string | undefined,
) {
  const prev = exams?.find((e) => e.id !== justSavedId);
  if (!prev) return null;
  return {
    observedAt: prev.observedAt,
    images: Object.fromEntries(prev.sites.map((s) => [s.siteId, s.imageUrl])),
    grades: Object.fromEntries(prev.sites.map((s) => [s.siteId, s.grades])),
  };
}
