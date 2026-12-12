// 血管の28種：AIの判定を初めの選択として入れ、スタッフは違うところだけ直す
// （2026-11-29、ユーザーの指示「同じようにしたい」＝肌・頭皮と同じ「初見はAI、人は差分だけ。主観が入らないように」）。
// ここでは、AIが選んだ形と、保存するときの形を比べて、スタッフがどこを直したかをまとめる。

export type PatternReview = {
  /** AIの判定を初めの選択に入れたか。 */
  aiApplied: boolean;
  /** AIが選んだ形（初めの選択）。 */
  aiCodes: string[];
  /** AIが選び、スタッフもそのまま残した形。 */
  kept: string[];
  /** スタッフが足した形（AIは選んでいない）。 */
  added: string[];
  /** AIが選んだが、スタッフが外した形。 */
  removed: string[];
  /** 解析の指示の版（2026-12-12 の版から。版ごとに当たり具合を比べるため）。 */
  promptVersion?: string;
  /** 解析に使ったモデル。 */
  model?: string;
};

/** AIの解析の版とモデル。 */
export type AiAnalysisMeta = { promptVersion?: string; model?: string };

/** AIの初めの選択と、保存するときの選択を比べる。AIを使っていなければ null。 */
export function patternReviewOf(
  aiCodes: string[] | null | undefined,
  finalCodes: string[],
  meta?: AiAnalysisMeta | null,
): PatternReview | null {
  if (!aiCodes) return null;
  const ai = new Set(aiCodes);
  const fin = new Set(finalCodes);
  return {
    aiApplied: true,
    aiCodes: [...aiCodes],
    kept: finalCodes.filter((c) => ai.has(c)),
    added: finalCodes.filter((c) => !ai.has(c)),
    removed: aiCodes.filter((c) => !fin.has(c)),
    ...(meta?.promptVersion ? { promptVersion: meta.promptVersion } : {}),
    ...(meta?.model ? { model: meta.model } : {}),
  };
}

/** 選択中の形に付ける印。AI＝AIが選んだまま／追加＝スタッフが足した。AIを使っていなければ null。 */
export function patternSource(code: string, aiCodes: string[] | null | undefined): "ai" | "added" | null {
  if (!aiCodes) return null;
  return aiCodes.includes(code) ? "ai" : "added";
}
