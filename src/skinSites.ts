// 肌モード（試作）の、撮る場所の一覧と、顔の図の上の位置。
//
// 顔の図はユーザーが用意したイラスト（public/skin/face-female.webp・face-male.webp、
// 2026-11-29）。お客様の顔写真は使わない（個人情報の扱いが重くなるため）。
// 位置は、図の左上を (0,0)、右下を (1,1) とした比。図を差し替えたら位置も見直す。
// 「右ほお」は本人の右（図では向かって左）。

export type SkinSiteId = "forehead" | "cheek_right" | "cheek_left" | "nose_side" | "chin";

export type SkinSite = {
  id: SkinSiteId;
  /** 表示の番号（くわしくコースの順）。 */
  number: number;
  name: string;
  /** スコープを当てる場所の言い方。 */
  where: string;
  /** その場所で主に見るもの。 */
  looksAt: string;
};

export const skinSites: SkinSite[] = [
  { id: "forehead", number: 1, name: "額", where: "眉の間の少し上", looksAt: "毛穴、キメ" },
  { id: "cheek_right", number: 2, name: "右ほお", where: "ほお骨のいちばん高いところ", looksAt: "キメ、乾燥のサイン、赤み" },
  { id: "cheek_left", number: 3, name: "左ほお", where: "ほお骨のいちばん高いところ", looksAt: "キメ、乾燥のサイン、赤み" },
  { id: "nose_side", number: 4, name: "鼻の横", where: "小鼻のすぐ外側", looksAt: "毛穴の目立ち" },
  { id: "chin", number: 5, name: "あご", where: "あごの中央", looksAt: "キメ、赤み" },
];

export const skinSiteById: Record<SkinSiteId, SkinSite> = Object.fromEntries(
  skinSites.map((s) => [s.id, s]),
) as Record<SkinSiteId, SkinSite>;

export type SkinCourse = "quick" | "full";

export const skinCourseLabels: Record<SkinCourse, string> = {
  quick: "かんたん（右ほお1か所）",
  full: "くわしく（5か所）",
};

/** コースごとの、撮る場所の順。 */
export function sitesOfCourse(course: SkinCourse): SkinSiteId[] {
  return course === "quick" ? ["cheek_right"] : skinSites.map((s) => s.id);
}

export type SkinFace = "female" | "male";

export const skinFaceLabels: Record<SkinFace, string> = { female: "女性", male: "男性" };

export const skinFaceImage: Record<SkinFace, string> = {
  female: "/skin/face-female.webp",
  male: "/skin/face-male.webp",
};

/** 顔の図の上の位置（0〜1の比）。 */
export const skinMarkerPosition: Record<SkinFace, Record<SkinSiteId, { x: number; y: number }>> = {
  female: {
    forehead: { x: 0.5, y: 0.295 },
    cheek_right: { x: 0.395, y: 0.49 },
    cheek_left: { x: 0.605, y: 0.49 },
    nose_side: { x: 0.54, y: 0.537 },
    chin: { x: 0.5, y: 0.65 },
  },
  male: {
    forehead: { x: 0.5, y: 0.335 },
    cheek_right: { x: 0.39, y: 0.505 },
    cheek_left: { x: 0.61, y: 0.505 },
    nose_side: { x: 0.545, y: 0.552 },
    chin: { x: 0.5, y: 0.69 },
  },
};

/** まだ撮っていない、次の場所。全部撮り終えていれば null。 */
export function nextSite(order: SkinSiteId[], shot: Partial<Record<SkinSiteId, unknown>>): SkinSiteId | null {
  return order.find((id) => !shot[id]) ?? null;
}
