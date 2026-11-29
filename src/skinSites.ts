// 肌モード（試作）の、撮る場所の一覧と、顔の図の上の位置。
//
// 撮る場所は、Tゾーン・Uゾーン・鼻の3か所（2026-11-29、ユーザー決定）。
// 顔の図はユーザーが用意したイラスト（public/skin/face-female.webp・face-male.webp、
// 2026-11-29）。お客様の顔写真は使わない（個人情報の扱いが重くなるため）。
// 位置は、図の左上を (0,0)、右下を (1,1) とした比。図を差し替えたら位置も見直す。

export type SkinSiteId = "t_zone" | "u_zone" | "nose";

/** 撮る場所の案内（肌・頭皮で共通の形）。 */
export type GuideSite<Id extends string = string> = {
  id: Id;
  /** 表示の番号（撮る順）。 */
  number: number;
  name: string;
  /** スコープを当てる場所の言い方。 */
  where: string;
  /** その場所で主に見るもの。 */
  looksAt: string;
};

export type SkinSite = GuideSite<SkinSiteId>;

export const skinSites: SkinSite[] = [
  { id: "t_zone", number: 1, name: "Tゾーン", where: "額の中央", looksAt: "毛穴、キメ" },
  { id: "u_zone", number: 2, name: "Uゾーン", where: "ほおの中央", looksAt: "キメ、乾燥のサイン、赤み" },
  { id: "nose", number: 3, name: "鼻", where: "小鼻", looksAt: "毛穴の目立ち" },
];

export const skinSiteById: Record<SkinSiteId, SkinSite> = Object.fromEntries(
  skinSites.map((s) => [s.id, s]),
) as Record<SkinSiteId, SkinSite>;

/** 撮る順。 */
export const skinSiteOrder: SkinSiteId[] = skinSites.map((s) => s.id);

export type SkinFace = "female" | "male";

export const skinFaceLabels: Record<SkinFace, string> = { female: "女性", male: "男性" };

export const skinFaceImage: Record<SkinFace, string> = {
  female: "/skin/face-female.webp",
  male: "/skin/face-male.webp",
};

/** 顔の図の上の、スコープを当てる位置（0〜1の比）。 */
export const skinMarkerPosition: Record<SkinFace, Record<SkinSiteId, { x: number; y: number }>> = {
  female: {
    t_zone: { x: 0.5, y: 0.29 },
    u_zone: { x: 0.385, y: 0.515 },
    nose: { x: 0.5, y: 0.515 },
  },
  male: {
    t_zone: { x: 0.5, y: 0.33 },
    u_zone: { x: 0.38, y: 0.53 },
    nose: { x: 0.5, y: 0.535 },
  },
};

/**
 * 顔の図の上の、ゾーンの範囲（SVG のパス。図全体を 100×100 とした座標）。
 * Tゾーン＝額から眉の間、Uゾーン＝ほおからあご、鼻＝鼻のまわり。
 */
export const skinZonePath: Record<SkinFace, Record<SkinSiteId, string>> = {
  female: {
    t_zone: "M39,24.5 H61 V35 H54 V44 H46 V35 H39 Z",
    u_zone: "M33,47 C33,58 40,68 50,69 C60,68 67,58 67,47 L57.5,47 C57.5,56 56,62 50,63 C44,62 42.5,56 42.5,47 Z",
    nose: "M50,45.5 C53.5,45.5 55,49 55,52 C55,55 53,56.5 50,56.5 C47,56.5 45,55 45,52 C45,49 46.5,45.5 50,45.5 Z",
  },
  male: {
    t_zone: "M38,29.5 H62 V37 H54 V46 H46 V37 H38 Z",
    u_zone: "M32,48 C32,62 40,73 50,74 C60,73 68,62 68,48 L58,48 C58,58 56,66 50,67 C44,66 42,58 42,48 Z",
    nose: "M50,47.5 C53.5,47.5 55.5,51 55.5,54 C55.5,57 53,58.5 50,58.5 C47,58.5 44.5,57 44.5,54 C44.5,51 46.5,47.5 50,47.5 Z",
  },
};

/** まだ撮っていない、次の場所。全部撮り終えていれば null。 */
export function nextSite<Id extends string>(order: Id[], shot: Partial<Record<Id, unknown>>): Id | null {
  return order.find((id) => !shot[id]) ?? null;
}
