import {previousVisit} from "../reportFetch";
import {officeFor} from "../consentText";
// 確認用プレビュー専用のデータ層スタブ（メモリ上のサンプルデータ）。
// 本番ビルドには含まれない。ログインや Firebase なしで全画面を開き、
// 見た目と流れを確かめるために使う（npm run preview:ui）。
// サンプルの対象者・画像はすべて架空のもの。
import type { AiProvider, OwnAi, SalonAiView } from "../api";
import { cleanLinks } from "../fieldReview";
import { cleanMatches } from "../reportMatches";
import { STEP_LABEL, STEP_PRICE_YEN } from "../credit";
import type { AuditLogRecord } from "../auditLog";
import { getAccess, ownSalonIds } from "../access";
import { summarizeVisits, type VisitEvent } from "../visits";
import { patternReviewOf, type PatternReview } from "../patternReview";
import type { api as RealApi, ObservationRecord, ObservationListItem, ImageInput, SalonRecord, SiteExamRecord, StaffRecord } from "../api";
import { CONSENT_FORM_VERSION, normalizeConsent, UNCONFIRMED_CONSENT } from "../consent";
import type { DensityMeasurement } from "../densityCount";
import {
  countsByKey,
  fieldsOfObservation,
  fromStoredFields,
  representativeMeasurement,
  summarizeFields,
  toStoredFields,
} from "../densityFields";
import {
  findDuplicate,
  matchesCustomer,
  normalizeMemberNumber,
  normalizePhone,
  normalizePostalCode,
  validateCustomerInput,
  type CustomerInput,
  type CustomerRecord,
} from "../customer";

export type * from "../api";

const salons: SalonRecord[] = [
  { id: "salon-1", name: "サンプルサロン 日本橋店", active: true },
  { id: "salon-2", name: "サンプルサロン 郡山店", active: true },
];
const staffList: StaffRecord[] = [
  { uid: "preview-staff", email: "staff@example.com", displayName: "確認用スタッフ", role: "admin", salonId: null, active: true },
  { uid: "staff-m1", email: "manager@example.com", displayName: "責任者 一郎", role: "manager", salonId: "salon-1", active: true },
  { uid: "staff-s1", email: "sato@example.com", displayName: "佐藤 美咲", role: "staff", salonId: "salon-1", active: true },
  { uid: "staff-s2", email: "suzuki@example.com", displayName: "鈴木 健", role: "staff", salonId: "salon-2", active: false },
];
let unassigned = { customers: 3, records: 7 };
export function describeFirebaseError(e: unknown): string {
  return e instanceof Error ? e.message : "処理に失敗しました。";
}

/** 架空の毛細血管画像（SVG）。variant で本数と形を変える。 */
function sampleImage(variant: number): string {
  const loops = 9 + (variant % 4);
  const wavy = variant % 2 === 1;
  let paths = "";
  for (let i = 0; i < loops; i++) {
    const x = 60 + (i * 680) / loops + ((i * 37 + variant * 13) % 17);
    const h = 150 + ((i * 53 + variant * 29) % 90);
    const w = 16 + ((i * 7 + variant) % 8);
    const top = 330 - h;
    const bend = wavy && i % 3 === 0 ? 14 : 0;
    paths += `<path d="M${x} 360 C ${x + bend} ${top + h * 0.6}, ${x - bend} ${top + h * 0.3}, ${x} ${top + 12} Q ${x + w / 2} ${top - 8} ${x + w} ${top + 12} C ${x + w + bend} ${top + h * 0.3}, ${x + w - bend} ${top + h * 0.6}, ${x + w} 360" fill="none" stroke="#b0405a" stroke-width="5" stroke-linecap="round" opacity="0.8"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9c6d6"/><stop offset="1" stop-color="#b9a9c9"/></linearGradient></defs><rect width="800" height="450" fill="url(#g)"/>${paths}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** sampleImage と同じ計算で、ループの先端の位置（800×450 の中のピクセル）を出す。 */
function sampleTips(variant: number): { x: number; y: number }[] {
  const loops = 9 + (variant % 4);
  const tips: { x: number; y: number }[] = [];
  for (let i = 0; i < loops; i++) {
    const x = 60 + (i * 680) / loops + ((i * 37 + variant * 13) % 17);
    const h = 150 + ((i * 53 + variant * 29) % 90);
    const w = 16 + ((i * 7 + variant) % 8);
    tips.push({ x: x + w / 2, y: 330 - h + 2 });
  }
  return tips;
}

/** 架空の画像に合わせた「数えた記録」（レポートの重ね表示を確かめるため）。 */
function sampleMeasurement(variant: number): DensityMeasurement {
  const W = 800;
  const H = 450;
  const umPerPx = 1000 / 367; // 1mm = 367ピクセル
  const tips = sampleTips(variant);
  const y = Math.min(...tips.map((t) => t.y)) - 16;
  const line = { start: { x: W / 2 - 183.5, y }, end: { x: W / 2 + 183.5, y } };
  const points = tips.filter((t) => t.x >= line.start.x && t.x <= line.end.x);
  const rel = (q: { x: number; y: number }) => ({ x: q.x / W, y: q.y / H });
  return {
    method: "manual_tap",
    points: points.map(rel),
    line: { start: rel(line.start), end: rel(line.end) },
    umPerPx,
    calibrationSource: "auto_scale",
    imageWidthPx: W,
    imageHeightPx: H,
    lengthMm: 1,
    count: points.length,
    densityPerMm: points.length,
    proposal: { version: "tips-sample", points: tips.map(rel) },
  };
}

let seq = 100;
const nextId = () => `obs-${++seq}`;
const daysAgo = (d: number, h = 10) => {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(h, 30, 0, 0);
  return t.toISOString();
};

/** 架空の顧客。山田 花子さんは同姓同名が2人いる（区別の確認用）。 */
const customers: CustomerRecord[] = [
  { id: "p-1", displayName: "山田 花子", nameKana: "やまだ はなこ", birthDate: "1975-04-12", sex: "female", memberNumber: "RM-10000001", localCode: null, note: null, phone: "09012345678", email: "hanako@example.com", postalCode: "1030014", address: "東京都中央区日本橋蛎殻町1-2-3", memos: [{ id: "m-1", at: "2026-11-20T05:00:00.000Z", text: "首まわりのこりが気になるとのこと。次回は頭皮も見る。", byUid: "staff-s1", byName: "佐藤 美咲", salonId: "salon-1" }], deliveries: [] },
  { id: "p-2", displayName: "佐藤 一郎", nameKana: "さとう いちろう", birthDate: "1968-09-03", sex: "male", memberNumber: null, localCode: "A-0012", note: null, phone: null, email: null, postalCode: null, address: null, memos: [], deliveries: [] },
  { id: "p-3", displayName: "鈴木 美咲", nameKana: "すずき みさき", birthDate: "1982-01-25", sex: "female", memberNumber: "RM-10000003", localCode: null, note: null, phone: null, email: null, postalCode: null, address: null, memos: [], deliveries: [] },
  { id: "p-4", displayName: "山田 花子", nameKana: "やまだ はなこ", birthDate: "1990-07-30", sex: "female", memberNumber: "RM-10000004", localCode: null, note: null, phone: null, email: null, postalCode: null, address: null, memos: [], deliveries: [] },
];

const mockExams: Record<
  string,
  { price: number; kind: import("../credit").ProKind; tier: import("../credit").AiTier; step: import("../credit").AiStep }
> = {};
// サロンのAIの設定（確認用）。sessionStorage に持つ。キーは末尾4文字だけ覚える。
type MockSalonAi = Omit<SalonAiView, "salonId" | "ready" | "defaults" | "scope" | "systemDefault">;
const MOCK_AI_DEFAULTS: SalonAiView["defaults"] = {
  openai: { standard: "gpt-6-luna", pro: "gpt-6.2-sol" },
  gemini: { standard: "gemini-2.5-flash", pro: "gemini-2.5-pro" },
  anthropic: { standard: "claude-sonnet-5-5", pro: "claude-opus-5-5" },
};
const MOCK_AI_MODELS: Record<AiProvider, string[]> = {
  openai: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-5"],
  gemini: ["gemini-3.5-flash", "gemini-3.1-pro-preview", "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"],
  anthropic: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
};
function mockSalonAiAll(): Record<string, MockSalonAi> {
  try {
    return JSON.parse(sessionStorage.getItem("preview-salon-ai") ?? "{}") as Record<string, MockSalonAi>;
  } catch {
    return {};
  }
}
function mockSalonAiView(salonId: string): SalonAiView {
  const d = mockSalonAiAll()[salonId] ?? { provider: null, standardModel: null, proModel: null, geminiPaid: false, keys: {} };
  const ready = Boolean(d.provider && d.keys[d.provider] && (d.provider !== "gemini" || d.geminiPaid));
  return { salonId: salonId === "company/demo" ? null : salonId, scope: salonId === "company/demo" ? "company" : "salon", systemDefault: false, ...d, ready, defaults: MOCK_AI_DEFAULTS };
}
function mockOwnAi(salonId: string | null): OwnAi | null {
  if (getAccess().role === "admin") salonId = "company/demo";
  if (salonId) {
    const v = mockSalonAiView(salonId);
    if (v.ready && v.provider)
      return {
        provider: v.provider,
        standardModel: v.standardModel ?? MOCK_AI_DEFAULTS[v.provider].standard,
        proModel: v.proModel ?? MOCK_AI_DEFAULTS[v.provider].pro,
      };
  }
  return null;
}
function mockAiSalon(requested?: string): string {
  const access = getAccess();
  if (access.role === "admin" && !requested) return "company/demo";
  if (access.role !== "manager" || !requested || requested !== access.salonId)
    throw new Error("設定権限がありません。");
  return requested;
}

function mockTrialSalons(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem("preview-trial-salons") ?? "[]") as string[];
  } catch {
    return [];
  }
}
type MockCredit = { balances: Record<string, number>; entries: import("../credit").CreditEntry[] };
const MOCK_CREDIT_KEY = "preview-credit";
function mockCredit(): MockCredit {
  try {
    const raw = sessionStorage.getItem(MOCK_CREDIT_KEY);
    if (raw) return JSON.parse(raw) as MockCredit;
  } catch {
    // 読めないときは最初から。
  }
  return { balances: {}, entries: [] };
}
function mockCreditApply(
  salonId: string,
  type: import("../credit").CreditEntryType,
  amount: number,
  kind: import("../credit").ProKind | null,
  note = "",
  tier: import("../credit").AiTier | null = null,
  step: import("../credit").AiStep | null = null,
): number {
  const c = mockCredit();
  const after = (c.balances[salonId] ?? 0) + amount;
  c.balances[salonId] = after;
  c.entries.unshift({
    id: `c-${Date.now()}-${c.entries.length}`,
    salonId,
    type,
    amount,
    balanceAfter: after,
    at: new Date().toISOString(),
    byName: "確認用スタッフ",
    kind,
    tier,
    step,
    note,
  });
  try {
    sessionStorage.setItem(MOCK_CREDIT_KEY, JSON.stringify(c));
  } catch {
    // 保存できなくても、この画面の中では動く。
  }
  return after;
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const auditLogs: AuditLogRecord[] = [
  { id: "log-a", at: hoursAgo(0.5), actorUid: "staff-s1", actorName: "佐藤 美咲", action: "customer.view", targetType: "patient", targetId: "p-1", patientId: "p-1", detail: null },
  { id: "log-b", at: hoursAgo(0.6), actorUid: "staff-s1", actorName: "佐藤 美咲", action: "observation.create", targetType: "observation", targetId: "o-1", patientId: "p-1", detail: null },
  { id: "log-c", at: hoursAgo(1), actorUid: "staff-s1", actorName: "佐藤 美咲", action: "auth.login", targetType: "session", targetId: "staff-s1", patientId: null, detail: null },
  { id: "log-d", at: hoursAgo(26), actorUid: "staff-m1", actorName: "責任者 一郎", action: "customer.memoAdd", targetType: "patient", targetId: "p-1", patientId: "p-1", detail: null },
  { id: "log-e", at: hoursAgo(28), actorUid: "staff-m1", actorName: "責任者 一郎", action: "staff.create", targetType: "staff", targetId: "staff-s1", patientId: null, detail: null },
  { id: "log-f", at: hoursAgo(50), actorUid: "preview-staff", actorName: "確認用スタッフ", action: "observation.delete", targetType: "observation", targetId: "o-x", patientId: "p-2", detail: null },
  { id: "log-g", at: hoursAgo(24 * 12), actorUid: "staff-s1", actorName: "佐藤 美咲", action: "customer.create", targetType: "patient", targetId: "p-3", patientId: "p-3", detail: null },
];

const customerOf = (patientId: string) => customers.find((c) => c.id === patientId) ?? null;

function record(over: Partial<ObservationRecord> & { id: string }): ObservationRecord {
  const base = recordBase(over);
  const c = customerOf(base.patientId);
  // 本番のデータ層と同じく、1枚だけ数えた記録は、代表画像の視野として扱う。
  if (base.densityFields.length === 0) {
    const primary = base.images.find((i) => i.isPrimary) ?? base.images[0];
    base.densityFields = fieldsOfObservation({
      storedFields: [],
      legacyMeasurement: base.densityMeasurement,
      primaryImageKey: primary?.id ?? null,
    });
  }
  return {
    ...base,
    subjectName: c?.displayName ?? base.subjectName,
    subjectId: c?.localCode ?? base.subjectId,
    customer: c,
  };
}

function recordBase(over: Partial<ObservationRecord> & { id: string }): ObservationRecord {
  return {
    patientId: "p-1",
    reportId: null,
    receiveToken: null,
    subjectName: "山田 花子",
    subjectId: null,
    aiCompare: null,
    observedAt: daysAgo(0),
    finger: "left_ring",
    roomTempC: null,
    restMinutes: null,
    restrictionsOk: false,
    densityPerMm: null,
    flow: null,
    color: null,
    flagGiant: false,
    flagHemorrhage: false,
    flagLoss: false,
    flagRamified: false,
    patterns: [],
    changeVsPrev: null,
    adviceMemo: null,
    referralGiven: false,
    summary: "今回の観察では、左手・薬指の毛細血管を確認しました。",
    summaryNote: null,
    nextNote: "次回は3か月後を目安に、同じ指・同じ条件で観察し、変化を比べます。",
    status: "draft",
    finalizedAt: null,
    images: [{ id: `${over.id}/img-1`, url: sampleImage(seq), isPrimary: true }],
    video: null,
    calibrationUmPerPx: null,
    flowSpeedPxPerSec: null,
    flowSpeedMmPerSec: null,
    flowSpeedMethod: null,
    trialName: null,
    trialGroup: null,
    interventions: [],
    consent: { ...UNCONFIRMED_CONSENT },
    consentRecord: { formVersion: null, recordedAt: null },
    densityMeasurement: null,
    densityFields: [],
    customer: null,
    ...over,
  };
}

const store: ObservationRecord[] = [
  record({
    id: "obs-4",
    observedAt: daysAgo(0),
    roomTempC: 23,
    restMinutes: 15,
    restrictionsOk: true,
    // 2視野で数えた例：代表画像と2枚目の平均。
    densityPerMm:
      Math.round(((sampleMeasurement(3).densityPerMm + sampleMeasurement(4).densityPerMm) / 2) * 10) /
      10,
    densityMeasurement: sampleMeasurement(3),
    densityFields: [
      { imageKey: "obs-4/img-1", status: "counted", measurement: sampleMeasurement(3) },
      { imageKey: "obs-4/img-2", status: "counted", measurement: sampleMeasurement(4) },
    ],
    flow: "good",
    color: "bright_red",
    patterns: ["normal", "tortuous"],
    status: "finalized",
    reportId: "rep-4",
    finalizedAt: daysAgo(0),
    images: [
      { id: "obs-4/img-1", url: sampleImage(3), isPrimary: true },
      { id: "obs-4/img-2", url: sampleImage(4), isPrimary: false },
    ],
    consent: normalizeConsent({
      aiAnalysis: "granted",
      method: "screen",
      caseUse: "granted",
      caseScope: "anonymous",
      futureResearch: "granted",
    }),
    consentRecord: { formVersion: CONSENT_FORM_VERSION, recordedAt: daysAgo(0) },
  }),
  record({
    id: "obs-3",
    observedAt: daysAgo(92),
    roomTempC: 23,
    restMinutes: 15,
    restrictionsOk: true,
    densityPerMm: 7.5,
    flow: "slow",
    color: "dark_red",
    patterns: ["tortuous", "dilated_loop"],
    status: "finalized",
    reportId: "rep-3",
    finalizedAt: daysAgo(92),
    images: [{ id: "obs-3/img-1", url: sampleImage(1), isPrimary: true }],
    consent: normalizeConsent({ caseUse: "granted", caseScope: "internal", futureResearch: "unconfirmed" }),
    consentRecord: { formVersion: "draft-2026-11-28", recordedAt: daysAgo(40) },
  }),
  record({
    id: "obs-6",
    observedAt: daysAgo(185),
    roomTempC: 23,
    restMinutes: 15,
    restrictionsOk: true,
    densityPerMm: 7,
    patterns: ["tortuous"],
    status: "finalized",
    reportId: "rep-6",
    finalizedAt: daysAgo(185),
    images: [{ id: "obs-6/img-1", url: sampleImage(6), isPrimary: true }],
  }),
  record({
    id: "obs-5",
    observedAt: daysAgo(280),
    densityPerMm: 6.5,
    patterns: ["tortuous", "dilated_loop"],
    status: "finalized",
    reportId: "rep-5",
    finalizedAt: daysAgo(280),
    images: [{ id: "obs-5/img-1", url: sampleImage(7), isPrimary: true }],
  }),
  // 形だけを記録した回（本数は数えていない）。レポートの「継続して観察」の確認用。
  record({
    id: "obs-7",
    patientId: "p-4",
    observedAt: daysAgo(1),
    patterns: ["tortuous", "elongated", "disarray"],
    images: [{ id: "obs-7/img-1", url: sampleImage(8), isPrimary: true }],
  }),
  record({
    id: "obs-2",
    patientId: "p-2",
    subjectName: "佐藤 一郎",
    subjectId: "A-0012",
    observedAt: daysAgo(3),
    patterns: ["normal"],
    images: [{ id: "obs-2/img-1", url: sampleImage(2), isPrimary: true }],
  }),
  record({
    id: "obs-1",
    patientId: "p-3",
    subjectName: "鈴木 美咲",
    observedAt: daysAgo(10),
    densityPerMm: 6,
    patterns: ["capillary_loss", "hemorrhage"],
    flagLoss: true,
    flagHemorrhage: true,
    status: "finalized",
    reportId: "rep-1",
    finalizedAt: daysAgo(10),
    images: [{ id: "obs-1/img-1", url: sampleImage(5), isPrimary: true }],
  }),
];

const previewClips=new Map<string,Blob>();
const find = (id: string) => {
  const o = store.find((x) => x.id === id);
  if (!o) throw new Error("観察が見つかりません");
  return o;
};
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const hasFlag = (o: ObservationRecord) =>
  o.flagGiant || o.flagHemorrhage || o.flagLoss || o.flagRamified;
const toItem = (o: ObservationRecord): ObservationListItem => ({
  id: o.id,
  patientId: o.patientId,
  memberNumber: customerOf(o.patientId)?.memberNumber ?? null,
  subjectName: o.subjectName,
  subjectId: o.subjectId,
  observedAt: o.observedAt,
  finger: o.finger,
  status: o.status,
  hasClinicalFlag: hasFlag(o),
  patternCount: o.patterns.length,
  densityPerMm: o.densityPerMm,
  patternCodes: o.patterns,
  primaryImageUrl: (o.images.find((i) => i.isPrimary) ?? o.images[0])?.url ?? null,
  hasVideo: Boolean(o.video),
  flowSpeedMmPerSec: o.flowSpeedMmPerSec,
  trialName: o.trialName,
});
/** 肌・頭皮の観察のサンプル（前回との比較を確かめるため、1人に前回ぶんを入れてある）。 */
const samplePatch = (fill: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${fill}"/><g fill="#8a5a6a">${Array.from({ length: 24 }, (_, i) => `<circle cx="${30 + (i % 6) * 65}" cy="${40 + Math.floor(i / 6) * 70}" r="5"/>`).join("")}</g></svg>`,
  )}`;
const siteExams: SiteExamRecord[] = [
  {
    id: "site-0",
    customerId: customers[0]!.id,
    target: "skin",
    observedAt: "2026-10-20T10:00:00.000Z",
    guideVersion: "site-guide-2026-11-29",
    sites: [
      { siteId: "t_zone", imageUrl: samplePatch("#d9b8b0"), storagePath: samplePatch("#d9b8b0"), grades: { texture: "c", pores: "e", redness: "b", dryness: "b" }, ai: null, compare: null },
      { siteId: "u_zone", imageUrl: samplePatch("#e0c2b8"), storagePath: samplePatch("#e0c2b8"), grades: { texture: "e", pores: "b", redness: "d", dryness: "e" }, ai: null, compare: null },
      { siteId: "nose", imageUrl: samplePatch("#d4b0a8"), storagePath: samplePatch("#d4b0a8"), grades: { texture: "c", pores: "f", redness: "b", dryness: "b" }, ai: null, compare: null },
    ],
    comment: null,
  },
  {
    // 経過の確認用：同じお客様の、前の回の肌の記録。
    id: "site-pre",
    customerId: customers[0]!.id,
    target: "skin",
    observedAt: "2026-09-15T10:00:00.000Z",
    guideVersion: "site-guide-2026-11-29",
    sites: [
      { siteId: "t_zone", imageUrl: samplePatch("#d2aca4"), storagePath: samplePatch("#d2aca4"), grades: { texture: "d", pores: "e", redness: "c", dryness: "d" }, ai: null, compare: null },
    ],
    comment: null,
  },
];
function assertSavable(input: CustomerInput, ignoreId?: string) {
  const invalid = validateCustomerInput(input);
  if (invalid) throw new Error(invalid);
  const dup = findDuplicate(input, customers, ignoreId);
  if (dup?.kind === "memberNumber")
    throw new Error(`この会員番号は「${dup.customer.displayName}」さんで登録済みです。一覧から選んでください。`);
  if (dup?.kind === "nameAndBirth")
    throw new Error(`同じお名前・生年月日の方（${dup.customer.displayName}さん）が登録済みです。一覧から選んでください。`);
}
const fromInput = (id: string, input: CustomerInput): CustomerRecord => ({
  id,
  displayName: input.displayName.trim(),
  nameKana: input.nameKana?.trim() || null,
  birthDate: input.birthDate || null,
  sex: input.sex ?? null,
  memberNumber: normalizeMemberNumber(input.memberNumber),
  localCode: input.localCode?.trim() || null,
  note: input.note?.trim() || null,
  phone: normalizePhone(input.phone),
  email: input.email?.trim().toLowerCase() || null,
  postalCode: normalizePostalCode(input.postalCode),
  address: input.address?.trim() || null,
  memos: customers.find((c) => c.id === id)?.memos ?? [],
  deliveries: customers.find((c) => c.id === id)?.deliveries ?? [],
});


// 見本づくり用：window.__AI_FIXTURE__ に本物のAIの答えを入れておくと、それを返す（推奨／高機能ごと）。呼ばれた引数は window.__AI_CALLS__ に残す。
type FixtureWindow = { __AI_FIXTURE__?: Record<string, unknown>; __AI_CALLS__?: { name: string; tier: string; args: unknown }[] };
function aiFixture<T>(name: string, args: unknown, key?: string): T | undefined {
  const w = window as unknown as FixtureWindow;
  const ticket = (args as { proExamId?: string | null } | undefined)?.proExamId ?? "";
  const tier = ticket === "own:pro" ? "pro" : "standard";
  const { image: _image, previous: _prev, current: _cur, ...rest } = (args ?? {}) as { image?: unknown; previous?: unknown; current?: unknown };
  void _image;
  void _prev;
  void _cur;
  (w.__AI_CALLS__ ??= []).push({ name, tier, args: rest });
  const byTier = w.__AI_FIXTURE__?.[name] as Record<string, unknown> | undefined;
  const hit = byTier?.[tier] as Record<string, T> | T | undefined;
  if (hit === undefined) return undefined;
  return key !== undefined ? (hit as Record<string, T>)[key] : (hit as T);
}
type R<K extends keyof typeof RealApi> = Awaited<ReturnType<(typeof RealApi)[K]>>;

export const api: typeof RealApi = {
  async listObservations(args) {
    await wait();
    const search = args.search?.trim() ?? "";
    const rows = [...store]
      .sort((a, b) => b.observedAt.localeCompare(a.observedAt))
      .filter((o) => {
        const c = customerOf(o.patientId);
        return !search || (c ? matchesCustomer(c, search) : o.subjectName.includes(search));
      });
    return { observations: rows.slice(0, args.limit ?? 100).map(toItem) };
  },
  async listCustomers(args) {
    await wait();
    return {
      customers: customers
        .filter((c) => matchesCustomer(c, args.search ?? ""))
        .sort((x, y) => (x.nameKana ?? x.displayName).localeCompare(y.nameKana ?? y.displayName, "ja")),
    };
  },
  async getCustomer(args) {
    await wait();
    return {
      customer: customerOf(args.id),
      observations: store
        .filter((o) => o.patientId === args.id)
        .sort((a, b) => b.observedAt.localeCompare(a.observedAt))
        .map(toItem),
    };
  },
  // クレジット：確認用。チャージの画面を開き直しても残るよう、この画面の間だけ sessionStorage に持つ。
  // チャージは、カード決済の画面へ行かず、その場で足して ?credit=success に戻す。
  async getCredit() {
    await wait(100);
    const access = getAccess();
    if (!access.salonId) return { salonId: null, balance: null };
    return { salonId: access.salonId, balance: mockCredit().balances[access.salonId] ?? 0 };
  },
  async listCreditAccounts() {
    await wait(100);
    return { accounts: Object.entries(mockCredit().balances).map(([salonId, balance]) => ({ salonId, balance })) };
  },
  async listCreditLedger() {
    await wait(150);
    const access = getAccess();
    const all = mockCredit().entries;
    return { entries: access.role === "admin" ? all : all.filter((e) => e.salonId === access.salonId) };
  },
  async startCreditCheckout(args) {
    await wait(300);
    const salonId = getAccess().salonId;
    if (!salonId) throw new Error("サロンに入っていないアカウントでは、クレジットを使えません。");
    if (mockTrialSalons().includes(salonId)) mockCreditApply(salonId, "adjust", args.amountYen, null, "ダミーのチャージ（お金は動いていません）");
    else mockCreditApply(salonId, "charge", args.amountYen, null);
    return { configured: true, url: `${window.location.pathname}${window.location.search ? window.location.search + "&" : "?"}credit=success` };
  },
  // 確認用：本番と同じく、ふだんは決済の準備前（標準は無料）。sessionStorage に preview-credit-on を入れると運用中のふるまいになる。
  async getCreditConfig() {
    await wait(50);
    const salonId = getAccess().salonId;
    const trial = Boolean(salonId && mockTrialSalons().includes(salonId));
    return {
      live: Boolean(sessionStorage.getItem("preview-credit-on")) || trial,
      trial,
      stepPrices: STEP_PRICE_YEN,
      ownAi: mockOwnAi(salonId),
      separateAiKeys: true,
    };
  },
  async getSalonAi(args) {
    await wait(150);
    return mockSalonAiView(mockAiSalon(args.salonId));
  },
  async saveSalonAi(args) {
    await wait(500);
    const salonId = mockAiSalon(args.salonId);
    if (getAccess().role === "staff") throw new Error("AIの設定は、サロンの責任者か管理者が変えられます。");
    const all = mockSalonAiAll();
    const before = all[salonId] ?? { provider: null, standardModel: null, proModel: null, geminiPaid: false, keys: {} };
    const key = args.apiKey?.trim() ?? "";
    if (key && (key.length < 20 || key.includes("bad"))) throw new Error("このキーを受け付けませんでした。キーを確かめてください。");
    if (!key && !before.keys[args.provider]) throw new Error("キーを貼ってください。");
    const geminiPaid = args.geminiPaid ?? before.geminiPaid;
    if (args.provider === "gemini" && !geminiPaid) throw new Error("Gemini は、支払いを登録したキーだけ使えます。確かめてチェックを入れてください。");
    const changed = before.provider !== args.provider;
    const next: MockSalonAi = {
      provider: args.provider,
      standardModel: args.standardModel ?? (changed ? MOCK_AI_DEFAULTS[args.provider].standard : before.standardModel),
      proModel: args.proModel ?? (changed ? MOCK_AI_DEFAULTS[args.provider].pro : before.proModel),
      geminiPaid,
      keys: key ? { ...before.keys, [args.provider]: { last4: key.slice(-4), at: Date.now(), byName: "確認用スタッフ" } } : before.keys,
    };
    all[salonId] = next;
    sessionStorage.setItem("preview-salon-ai", JSON.stringify(all));
    return { settings: mockSalonAiView(salonId), models: MOCK_AI_MODELS[args.provider] };
  },
  async removeSalonAiKey(args) {
    await wait(200);
    const salonId = mockAiSalon(args.salonId);
    const all = mockSalonAiAll();
    const d = all[salonId];
    if (d) {
      const keys = { ...d.keys };
      delete keys[args.provider];
      all[salonId] = { ...d, keys };
      sessionStorage.setItem("preview-salon-ai", JSON.stringify(all));
    }
    return mockSalonAiView(salonId);
  },
  async listSalonAiModels(args) {
    await wait(300);
    const v = mockSalonAiView(mockAiSalon(args.salonId));
    return { models: v.keys[args.provider] ? MOCK_AI_MODELS[args.provider] : [] };
  },
  async grantSalonCredit(args) {
    if (getAccess().role !== "admin" || mockTrialSalons().includes(args.salonId)) throw new Error("付与できません。");
    const balance = mockCreditApply(args.salonId, "grant", args.amountYen, null, args.note);
    return {balance,duplicate:false};
  },
  async setSalonCreditTrial(args) {
    await wait(300);
    const list = mockTrialSalons().filter((x) => x !== args.salonId);
    if (args.on) list.push(args.salonId);
    sessionStorage.setItem("preview-trial-salons", JSON.stringify(list));
    const now = mockCredit().balances[args.salonId] ?? 0;
    let balance = now;
    if (args.on && now < 1000) balance = mockCreditApply(args.salonId, "adjust", 1000 - now, null, "試しのはじめのクレジット（ダミー）");
    if (!args.on && now !== 0) balance = mockCreditApply(args.salonId, "adjust", -now, null, "試しを終えたので0に戻しました（ダミー）");
    return { trial: args.on, balance };
  },
  async startProExam(args) {
    await wait(200);
    const salonId = getAccess().salonId;
    if (!salonId) throw new Error("サロンに入っていないアカウントでは、クレジットを使えません。");
    const price = STEP_PRICE_YEN[args.tier][args.step];
    const now = mockCredit().balances[salonId] ?? 0;
    if (now < price) {
      throw new Error(`クレジットが足りません（残り${now.toLocaleString()}円、${args.tier === "pro" ? "高精度" : "標準"}の${STEP_LABEL[args.step]}は${price}円）。チャージしてください。`);
    }
    const balance = mockCreditApply(salonId, "use", -price, args.kind, "", args.tier, args.step);
    const id = `pro-${Date.now()}`;
    mockExams[id] = { price, kind: args.kind, tier: args.tier, step: args.step };
    return { proExamId: id, balance };
  },
  async refundProExam(args) {
    await wait(150);
    const salonId = getAccess().salonId;
    const ex = mockExams[args.proExamId];
    if (!salonId || !ex) return { refunded: false };
    delete mockExams[args.proExamId];
    mockCreditApply(salonId, "refund", ex.price, ex.kind, "AIが動かなかったため戻しました", ex.tier, ex.step);
    return { refunded: true };
  },
  async getMyAccess() {
    const access = getAccess();
    return { ...access, salonName: salons.find((x) => x.id === access.salonId)?.name ?? null };
  },
  async saveReportIssuer() {},
  async getConsentOffice() {
    const id=ownSalonIds()[0];
    return id ? officeFor([id],salons.find(s=>s.id===id)) : officeFor([]);
  },
  async getReportIssuer() {return {name:"メディプロ医薬",company:true};},
  async listSalons() {
    await wait(200);
    const access = getAccess();
    const trial = mockTrialSalons();
    return {
      salons: salons
        .filter((x) => access.role === "admin" || x.id === access.salonId)
        .map((x) => ({ ...x, creditTrial: trial.includes(x.id) })),
    };
  },
  async saveSalon(args) {
    await wait(300);
    if (!args.name.trim()) throw new Error("サロンの名前を入力してください。");
    if (args.id) {
      const found = salons.find((x) => x.id === args.id);
      if (found) Object.assign(found, { name: args.name.trim(), active: args.active !== false });
      return { id: args.id };
    }
    const id = `salon-${salons.length + 1}`;
    salons.push({ id, name: args.name.trim(), active: true });
    return { id };
  },
  async listStaff() {
    await wait(200);
    const access = getAccess();
    return { staff: staffList.filter((x) => access.role === "admin" || x.salonId === access.salonId) };
  },
  async saveStaff(args) {
    await wait(400);
    if (!args.displayName.trim()) throw new Error("お名前を入力してください。");
    if (args.role !== "admin" && !args.salonId) throw new Error("サロンを選んでください。");
    if (args.uid) {
      const found = staffList.find((x) => x.uid === args.uid);
      if (found) Object.assign(found, { displayName: args.displayName, role: args.role, salonId: args.salonId, active: args.active });
      return { uid: args.uid, created: false, mailSent: false };
    }
    if (!args.email || !args.email.includes("@")) throw new Error("メールアドレスを確かめてください。");
    if (staffList.some((x) => x.email === args.email))
      throw new Error("このメールアドレスは、すでにスタッフとして登録されています。");
    const uid = `staff-${staffList.length + 1}`;
    staffList.push({ uid, email: args.email, displayName: args.displayName, role: args.role, salonId: args.salonId, active: args.active });
    return { uid, created: true, mailSent: true };
  },
  async sendStaffSetupMail() {
    await wait(300);
    return { mailSent: true };
  },
  async countUnassigned() {
    await wait(300);
    return unassigned;
  },
  async assignUnassigned() {
    await wait(600);
    const done = unassigned;
    unassigned = { customers: 0, records: 0 };
    return done;
  },
  async createCustomer(args) {
    await wait(300);
    assertSavable(args);
    const id = `p-${Date.now()}`;
    customers.push(fromInput(id, args));
    return { id };
  },
  async addCustomerMemo(args) {
    await wait(200);
    const text = args.text.trim();
    if (!text) throw new Error("メモを入力してください。");
    const c = customers.find((x) => x.id === args.id);
    const memo = { id: `m-${Date.now()}`, at: new Date().toISOString(), text, byUid: "preview-staff", byName: "確認用スタッフ", salonId: getAccess().salonId };
    if (c) customers[customers.indexOf(c)] = { ...c, memos: [memo, ...c.memos] };
    return { memo };
  },
  async saveCustomerConsent(args) {
    await wait(150);
    const consent = { state: args.consent, at: new Date().toISOString(), version: CONSENT_FORM_VERSION, office:args.office, byName: "確認用スタッフ" };
    const c = customers.find((x) => x.id === args.customerId);
    if (c) c.consent = consent;
    return { consent };
  },
  async addReportDelivery(args) {
    await wait(200);
    const c = customers.find((x) => x.id === args.customerId);
    const delivery = {
      id: `d-${Date.now()}`,
      at: new Date().toISOString(),
      reportKind: args.reportKind,
      reportId: args.reportId,
      observedAt: args.observedAt,
      method: args.method,
      note: (args.note ?? "").trim(),
      byUid: "preview-staff",
      byName: "確認用スタッフ",
      salonId: getAccess().salonId,
    };
    if (c) customers[customers.indexOf(c)] = { ...c, deliveries: [delivery, ...c.deliveries] };
    return { delivery };
  },
  async deleteReportDelivery(args) {
    await wait(200);
    const c = customers.find((x) => x.id === args.customerId);
    if (c) customers[customers.indexOf(c)] = { ...c, deliveries: c.deliveries.filter((d) => d.id !== args.deliveryId) };
    return { ok: true };
  },
  async deleteCustomerMemo(args) {
    await wait(200);
    const c = customers.find((x) => x.id === args.id);
    if (c) customers[customers.indexOf(c)] = { ...c, memos: c.memos.filter((m) => m.id !== args.memoId) };
    return { ok: true };
  },
  async logAccess(args) {
    auditLogs.unshift({
      id: `log-${auditLogs.length + 1}`,
      at: new Date().toISOString(),
      actorUid: "preview-staff",
      actorName: "確認用スタッフ",
      action: args.action,
      targetType: args.targetType,
      targetId: args.targetId,
      patientId: args.patientId ?? (args.targetType === "patient" ? args.targetId : null),
      detail: args.detail ?? null,
    });
  },
  async listAuditLogs(args) {
    await wait(200);
    const since = Date.now() - args.sinceDays * 86400000;
    return { logs: auditLogs.filter((l) => Date.parse(l.at) >= since).slice(0, args.max) };
  },
  async listCustomerVisits() {
    await wait(300);
    const events: VisitEvent[] = store.map((o) => ({ patientId: o.patientId, at: o.observedAt, target: "capillary" as const }));
    for (const x of siteExams) events.push({ patientId: x.customerId, at: x.observedAt, target: x.target });
    return { visits: summarizeVisits(events) };
  },
  async listAiAgreementData() {
    await wait(300);
    const reviews = store
      .map((o) => (o as { patternReview?: PatternReview | null }).patternReview)
      .filter((r): r is PatternReview => Boolean(r?.aiApplied));
    // 確認用：前の版と今の版の記録を少し足す。
    reviews.push(
      patternReviewOf(["tortuous", "giant", "hemorrhage"], ["tortuous", "crossing"])!,
      patternReviewOf(["normal", "crossing"], ["normal"])!,
      patternReviewOf(["normal"], ["normal"], { promptVersion: "capillary-2026-12-12a" })!,
      patternReviewOf(["dilated_loop"], ["dilated_loop", "congestion"], { promptVersion: "capillary-2026-12-12a" })!,
    );
    const sites = siteExams.flatMap((x) =>
      x.sites.map((s) => ({ target: x.target, ai: s.ai, grades: s.grades })),
    );
    sites.push({
      target: "skin",
      ai: { promptVersion: "site-2026-12-01b", items: [{ item: "texture", grade: "c" }, { item: "pores", grade: "d" }, { item: "redness", grade: "b" }, { item: "dryness", grade: "c" }] } as never,
      grades: { texture: "c", pores: "e", redness: "b", dryness: "c" },
    });
    return { reviews, sites };
  },
  async updateCustomer(args) {
    await wait(300);
    assertSavable(args, args.id);
    const i = customers.findIndex((c) => c.id === args.id);
    if (i >= 0) customers[i] = fromInput(args.id, args);
    for (const o of store.filter((x) => x.patientId === args.id)) {
      o.customer = customers[i];
      o.subjectName = customers[i].displayName;
      o.subjectId = customers[i].localCode;
    }
    return { ok: true };
  },
  async getObservation(args) {
    await wait();
    const data=store.find(o=>o.id===args.id);
    return { observation:data ? {...data} : null };
  },
  async getSubjectHistory(args) {
    await wait();
    const me = store.find((o) => o.id === args.id);
    if (!me) return { observations: [] };
    const visits=store.filter(o=>o.patientId===me.patientId);
    return {
      previous:args.comparison ? previousVisit(visits,me) : null,
      observations: visits
        // 本番のデータ層と同じく、古い順に返す（直前の観察を探す処理がこの順を前提にしている）。
        .sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id))
        .map((o) => ({
          id: o.id,
          observedAt: o.observedAt,
          status: o.status,
          densityPerMm: o.densityPerMm,
        })),
    };
  },
  async createObservation(args) {
    await wait(400);
    const id = nextId();
    store.push(
      record({
        id,
        patientId: args.customerId ?? `p-${id}`,
        subjectName: args.subjectName,
        subjectId: args.subjectId ?? null,
        observedAt: args.observedAt,
        finger: args.finger,
        roomTempC: args.roomTempC ?? null,
        restMinutes: args.restMinutes ?? null,
        restrictionsOk: args.restrictionsOk,
        densityPerMm: args.densityPerMm ?? null,
        densityMeasurement: args.densityMeasurement ?? null,
        densityFields: toStoredFields(
          args.images.map((_, i) => `${id}/img-${i}`),
          countsByKey(
            args.images.map((_, i) => `${id}/img-${i}`),
            args.imageCounts,
          ),
        ),
        flow: args.flow ?? null,
        color: args.color ?? null,
        flagGiant: args.flagGiant,
        flagHemorrhage: args.flagHemorrhage,
        flagLoss: args.flagLoss,
        flagRamified: args.flagRamified,
        patterns: args.patterns,
        adviceMemo: args.adviceMemo ?? null,
        summaryNote: args.summaryNote ?? null,
        summary: args.summaryNote ?? "今回の観察では、左手・薬指の毛細血管を確認しました。",
        referralGiven: args.referralGiven,
        aiCompare: args.aiCompare ?? null,
        fieldLinks: cleanLinks(args.fieldLinks, args.images.map(i=>i.sourceKey ?? ""), args.images.map((_,i)=>id+"/img-"+i)),
        patternMatches: cleanMatches(args.patternMatches, args.patterns, args.images.map(i => i.sourceKey ?? ""),
          args.images.map((_, i) => `${id}/img-${i}`)),
        patternFrames: args.images.flatMap((img, i) => img.patternFrame ? [{
          id: `${id}/img-${i}`, url: `data:${img.mimeType};base64,${img.dataBase64}`, number: img.patternFrame,
        }] : []),
        images:
          args.images.length > 0
            ? args.images.filter(img => !img.patternFrame).map((img, i) => ({
                tipReading: img.tipReading,
                frame: img.frame ?? undefined,
                id: `${id}/img-${i}`,
                url: `data:${img.mimeType};base64,${img.dataBase64}`,
                isPrimary: i === (args.primaryIndex ?? 0),
              }))
            : [],
        consent: normalizeConsent(args.consent),
        consentRecord: args.consent
          ? { formVersion: CONSENT_FORM_VERSION, recordedAt: new Date().toISOString() }
          : { formVersion: null, recordedAt: null },
      }),
    );
    return { id };
  },
  async updateObservation(args) {
    await wait(300);
    const o = find(args.id);
    Object.assign(o, {
      subjectName: args.subjectName,
      subjectId: args.subjectId ?? null,
      observedAt: args.observedAt,
      finger: args.finger,
      roomTempC: args.roomTempC ?? null,
      restMinutes: args.restMinutes ?? null,
      restrictionsOk: args.restrictionsOk,
      densityPerMm: args.densityPerMm ?? null,
      flow: args.flow ?? null,
      color: args.color ?? null,
      flagGiant: args.flagGiant,
      flagHemorrhage: args.flagHemorrhage,
      flagLoss: args.flagLoss,
      flagRamified: args.flagRamified,
      patterns: args.patterns,
      adviceMemo: args.adviceMemo ?? null,
      summaryNote: args.summaryNote ?? null,
      referralGiven: args.referralGiven,
    });
    if (args.consent) {
      o.consent = normalizeConsent(args.consent);
      o.consentRecord = { formVersion: CONSENT_FORM_VERSION, recordedAt: new Date().toISOString() };
    }
    o.patternMatches = cleanMatches(args.patternMatches ?? o.patternMatches, args.patterns,
      [...o.images, ...(o.patternFrames ?? [])].map(img => img.id));
    if (args.densityMeasurement !== undefined) o.densityMeasurement = args.densityMeasurement;
    if (args.densityFields !== undefined) o.densityFields = args.densityFields ?? [];
    return { ok: true };
  },
  async addImage(args) {
    const o = find(args.observationId);
    const imageId = `${o.id}/img-${Date.now()}`;
    o.images.push({
      id: imageId,
      url: `data:${args.image.mimeType};base64,${args.image.dataBase64}`,
      isPrimary: Boolean(args.makePrimary) || o.images.length === 0,
    });
    return { imageId };
  },
  async removeImage(args) {
    for (const o of store) {
      if (!o.images.some((i) => i.id === args.imageId)) continue;
      const beforeKeys = o.images.map((i) => i.id);
      const before = summarizeFields(beforeKeys, fromStoredFields(o.densityFields));
      const wasPrimary = o.images.find((i) => i.id === args.imageId)?.isPrimary ?? false;
      o.images = o.images.filter((i) => i.id !== args.imageId);
      if (wasPrimary && o.images.length > 0) {
        o.images = o.images.map((i, n) => ({ ...i, isPrimary: n === 0 }));
      }
      // 本番のデータ層と同じ：消した画像の視野を外して、平均を出し直す。
      if (o.densityFields.some((f) => f.imageKey === args.imageId)) {
        const keys = o.images.map((i) => i.id);
        const counts = fromStoredFields(o.densityFields.filter((f) => f.imageKey !== args.imageId));
        o.densityFields = toStoredFields(keys, counts);
        if (before.meanDensity != null && before.meanDensity === o.densityPerMm) {
          o.densityPerMm = summarizeFields(keys, counts).meanDensity;
          o.densityMeasurement = representativeMeasurement(
            keys,
            o.images.find((i) => i.isPrimary)?.id ?? null,
            counts,
          );
        }
      }
    }
    return { ok: true };
  },
  async setPrimaryImage(args) {
    const o = find(args.observationId);
    o.images = o.images.map((i) => ({ ...i, isPrimary: i.id === args.imageId }));
    return { ok: true };
  },
  async setVideo(args) {
    const o=find(args.observationId);
    const blob=args.video.blob;
    if(!blob)throw new Error("動画を選んでください。");
    if(o.video)await api.removeVideo({observationId:o.id});
    const url=URL.createObjectURL(blob);
    previewClips.set(url,blob);
    o.video={storagePath:url,url,mimeType:args.video.mimeType,durationSec:args.video.durationSec??null};
    return {ok:true};
  },
  async removeVideo(args) {
    const o=find(args.observationId);
    if(o.video){
      const videoPath=o.video.storagePath;
      await api.clearFlowMeasurement({id:o.id,videoPath});
      if(previewClips.delete(videoPath)) URL.revokeObjectURL(videoPath);
    }
    o.video=null;
    return {ok:true};
  },
  async saveFlowMeasurement(args) {
    const o = find(args.id);
    o.flowSpeedPxPerSec = args.speedPxPerSec;
    o.flowSpeedMmPerSec = args.speedPxPerSec && args.calibrationUmPerPx ?
      args.speedPxPerSec*args.calibrationUmPerPx/1000 : null;
    o.calibrationUmPerPx = args.calibrationUmPerPx;
    o.flowSpeedMethod = args.speedPxPerSec ? args.method : null;
    o.flowCheck=args.method==="auto" ? args.check : undefined;
    o.segmentsPx=o.flowCheck?.issue==="ok" ? o.flowCheck.parts as number[] : undefined;
    return { ok: true };
  },
  async clearFlowMeasurement(args) {
    const o = find(args.id);
    o.flowSpeedPxPerSec = null;
    o.segmentsPx = undefined;
    o.flowCheck=undefined;
    o.flowSpeedMethod=null;
    o.calibrationUmPerPx=null;
    o.flowSpeedMmPerSec = null;
    return { ok: true };
  },
  async openSharedReport(args) {
    await wait(300);
    if (args.token !== "preview-token-for-ui-check") throw new Error("このQRコードではレポートを開けません。");
    const expiresAt = new Date(Date.now() + 90 * 86400000).toISOString();
    const site = siteExams.find((e) => e.id === args.reportId);
    if (site) {
      const previous =
        siteExams
          .filter((e) => e.customerId === site.customerId && e.target === site.target && e.observedAt < site.observedAt)
          .sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0] ?? null;
      return {
        kind: "siteExam",
        reportId: site.id,
        expiresAt,
        importedAt: null,
        subjectName: customerOf(site.customerId)?.displayName ?? "",
        exam: site,
        previous,
      };
    }
    const o = store.find((x) => x.reportId === args.reportId);
    if (!o) throw new Error("このQRコードではレポートを開けません。");
    const mine = store
      .filter((x) => x.patientId === o.patientId && x.observedAt <= o.observedAt)
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    const previous = mine.filter((x) => x.id !== o.id).slice(-1)[0] ?? null;
    return {
      kind: "capillary",
      reportId: args.reportId,
      expiresAt,
      importedAt: null,
      observation: {...o,video:null},
      previous:previous ? {...previous,video:null} : null,
      history: mine.map((x) => ({ id: x.id, observedAt: x.observedAt, value: x.densityPerMm })),
    };
  },
  cachedVideoFlag(){return false;},
  async loadReportVideo(){ throw new Error("確認用の動画がありません。"); },
  async issueReportQr() {
    await wait(200);
    return { token: "preview-token-for-ui-check", expiresAt: new Date(Date.now() + 90 * 86400000).toISOString() };
  },
  cachedReportQr() {
    return null;
  },
  async finalizeObservation(args) {
    await wait(300);
    const o = find(args.id);
    o.status = "finalized";
    o.reportId = `rep-${o.id}`;
    o.finalizedAt = new Date().toISOString();
    o.receiveToken = "preview-token-for-ui-check";
    return { reportId: o.reportId, receiveToken: o.receiveToken, claimError: null };
  },
  async deleteObservation(args) {
    const i = store.findIndex((o) => o.id === args.id);
    if (i >= 0) store.splice(i, 1);
    return { ok: true };
  },
  async listTrialNames() {
    return { trialNames: [] };
  },
  async exportTrialData() {
    return { observations: [] };
  },
  async analyzeImagePatterns(args) {
    await wait(900);
    const fx = aiFixture<R<"analyzeImagePatterns">>("analyzeImagePatterns", args);
    if (fx) return fx;
    // 確認用：sessionStorage に preview-ai-fail を入れると、解析が失敗する（クレジットが戻るかを見るため）。
    if (sessionStorage.getItem("preview-ai-fail")) throw new Error("確認用：解析に失敗しました。");
    return {
      configured: true,
      candidates: [
        { code: "normal", confidence: "high", reason: "まっすぐなヘアピン型がそろって並んでいます。", location: { x: 35, y: 45 } },
        { code: "tortuous", confidence: "medium", reason: "中央付近にゆるやかにうねるループがあります。", location: { x: 62, y: 50 } },
      ],
    };
  },
  async draftReportText(args) {
    await wait(700);
    const fx = aiFixture<R<"draftReportText">>("draftReportText", args);
    if (fx) return { ...fx, flagged: fx.flagged ?? [] };
    return {
      configured: true,
      // sessionStorage に preview-ai-flagged を入れると、使わない言い方が残った形で返す（画面の確かめ用）。
      flagged: sessionStorage.getItem("preview-ai-flagged") ? ["改善"] : [],
      summary: "今回の観察では、左手・薬指の毛細血管を確認しました。まっすぐなヘアピン型がそろって並んでいます。",
      advice: "体を冷やさないようにし、同じ条件で次回も観察していきましょう。",
    };
  },
  async analyzeSiteImage(args) {
    await wait(700);
    const fx = aiFixture<R<"analyzeSiteImage">>("analyzeSiteImage", args, `${args.target}:${args.siteName}`);
    if (fx) return fx;
    if (sessionStorage.getItem("preview-ai-fail")) throw new Error("確認用：解析に失敗しました。");
    return {
      configured: true,
      findings:
        args.target === "skin"
          ? [
              { text: "右上に、黒っぽい毛穴が5〜6個かたまっています。", location: { x: 72, y: 24 } },
              { text: "中央は溝が浅く、三角形の模様がはっきりしません。", location: { x: 48, y: 52 } },
              { text: "左下に、白く浮いた細かい皮むけがあります。", location: { x: 22, y: 78 } },
            ]
          : [
              { text: "1つの毛穴から1本だけの毛が多く見えます。", location: { x: 40, y: 40 } },
              { text: "太い毛の間に、細く短い毛が混ざっています。", location: { x: 65, y: 60 } },
            ],
      tendency: args.target === "skin" ? "皮脂が多めで毛穴が開きぎみですが、表面は乾燥に傾いています。" : "細い毛が混ざり、毛の太さにばらつきが出ています。",
      items:
        args.target === "skin"
          ? [
              { item: "texture", grade: "c", reason: "溝の間隔がところどころ広く、三角形の模様がやや不ぞろいに見えます。" },
              { item: "pores", grade: "d", reason: "暗い点が全体に散らばって見えます。" },
              { item: "redness", grade: "a", reason: "まわりより赤い部分は見当たりません。" },
              { item: "dryness", grade: "na", reason: "反射があり、細かい皮むけは判断できません。" },
            ]
          : [
              { item: "hair_count", grade: "c", reason: "1つの毛穴から1〜2本出ています。" },
              { item: "hair_width", grade: "e", reason: "細い毛が多く見えます。" },
              { item: "hair_variation", grade: "d", reason: "太い毛と細い毛が混ざっています。" },
              { item: "scalp_color", grade: "pale", reason: "頭皮は白っぽく見えます。" },
            ],
    };
  },
  async draftSiteReport(args) {
    await wait(700);
    const fx = aiFixture<R<"draftSiteReport">>("draftSiteReport", args, args.target);
    if (fx) return { ...fx, flagged: fx.flagged ?? [] };
    return {
      configured: true,
      flagged: sessionStorage.getItem("preview-ai-flagged") ? ["老化"] : [],
      summary: `今回は${args.sites.map((s) => s.name).join("・")}を見ました。額と鼻は毛穴が開きぎみで、皮脂が多めの傾向です。ほおは溝が浅く、表面に細かい皮むけがあり、乾燥に傾いています。場所によって様子が違うので、お手入れも場所ごとに変えるのがよさそうです。`,
      advice: [
        "額と鼻は、朝と夜にぬるま湯でやさしく洗い、こすらないようにしてみましょう。",
        "ほおは、洗顔のあとすぐに保湿し、乾きやすい日は重ねづけがおすすめです。",
      ],
    };
  },
  async createSiteExam(args) {
    await wait();
    const id = `site-${siteExams.length + 1}`;
    siteExams.push({
      id,
      customerId: args.customerId,
      target: args.target,
      observedAt: args.observedAt,
      guideVersion: args.guideVersion,
      sites: args.sites.map((site) => ({
        siteId: site.siteId,
        imageUrl: `data:${site.image.mimeType};base64,${site.image.dataBase64}`,
        storagePath: `data:${site.image.mimeType};base64,${site.image.dataBase64}`,
        compare: ((site.measures as { compare?: SiteExamRecord["sites"][number]["compare"] } | null | undefined)?.compare ?? null),
        grades: site.grades,
        ai: ((site.measures as { ai?: unknown } | null | undefined)?.ai ?? null) as SiteExamRecord["sites"][number]["ai"],
      })),
      comment: args.comment ?? null,
    });
    return { id };
  },
  async listSiteExams(args) {
    await wait();
    return {
      exams: siteExams
        .filter((e) => e.customerId === args.customerId && (!args.target || e.target === args.target))
        .sort((a, b) => b.observedAt.localeCompare(a.observedAt)),
    };
  },
  async readStoredPhoto(_id: string,path: string) { return api.fetchStoredImageInput(path); },
  async fetchStoredImageInput(path: string): Promise<ImageInput> {
    // 確認用：保存先のパスが data URL ならそのまま、観察の画像のIDなら、その画像の data URL を読む。
    const url = path.startsWith("data:") ? path : (store.flatMap((o) => o.images).find((i) => i.id === path)?.url ?? "");
    const m = /^data:(image\/(?:png|jpeg|svg\+xml));base64,(.*)$/.exec(url);
    if (!m) return { dataBase64: "", mimeType: "image/png" };
    return { dataBase64: m[2]!, mimeType: m[1] === "image/png" ? "image/png" : "image/jpeg" };
  },
  async compareImages(args) {
    await wait(800);
    if (sessionStorage.getItem("preview-ai-fail")) throw new Error("確認用：見比べに失敗しました。");
    const key = args.target === "capillary" ? "capillary" : `${args.target}:${args.siteName ?? ""}`;
    const fx = aiFixture<R<"compareImages">>("compareImages", args, key);
    if (fx) return fx;
    return {
      configured: true,
      comparable: true,
      summary: "前回と比べて、右側の様子に違いが見られます。",
      changes: [
        { text: "前回は右上の点がまばらでしたが、今回は数が増えて見えます。", location: { x: 70, y: 25 } },
        { text: "前回は中央の線がはっきりしていましたが、今回はやや浅く見えます。", location: { x: 48, y: 55 } },
      ],
      same: "左側の様子は、前回とほぼ同じです。",
      model: "確認用",
    };
  },
  async fetchFlowPart({path,offset}) {
    if (sessionStorage.getItem("preview-flow-failure")==="both") throw {code:"functions/unavailable"};
    const file=previewClips.get(path);
    if(!file) throw new Error("確認用の動画が見つかりません。");
    const part=new Uint8Array(await file.slice(offset,offset+2*1024*1024).arrayBuffer());
    let raw="";
    for(let i=0;i<part.length;i+=8192) raw+=String.fromCharCode(...part.subarray(i,i+8192));
    return {offset,total:file.size,mime:file.type,generation:"1",data:btoa(raw)};
  },
  async fetchStoredBlob(path) {
    if(previewClips.has(path) && sessionStorage.getItem("preview-flow-failure"))throw {code:"storage/retry-limit-exceeded"};
    return previewClips.get(path)??new Blob();
  },
};
