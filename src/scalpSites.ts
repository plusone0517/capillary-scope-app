// 頭皮モード（試作）の、撮る場所の一覧。
//
// 生えぎわ・頭頂部・後頭部の3か所。頭皮の観察（トリコスコピー）では、
// 前と頭頂を、変化の出にくい後頭部と比べる見方が一般的なので、この3か所にした。
// **この3か所はまだユーザーの確認を取っていない**（2026-11-29）。図は無く、一覧で案内する。

import type { GuideSite } from "./skinSites";

export const scalpSites: GuideSite[] = [
  { id: "front", number: 1, name: "生えぎわ", where: "額の生えぎわの中央", looksAt: "毛の太さ、毛の本数" },
  { id: "top", number: 2, name: "頭頂部", where: "頭のてっぺん", looksAt: "毛の太さのばらつき、毛の本数、頭皮の色" },
  { id: "back", number: 3, name: "後頭部", where: "後ろ頭の中央", looksAt: "毛の太さ、毛の本数（比べる基準）" },
];
