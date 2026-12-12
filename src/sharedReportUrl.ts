// QRで開くレポートのアドレスまわり（2026-12-12）。ReportView と公開ページの両方から使う。

/** ルーツマイルの取り込みの画面。ルーツマイル側ができたら入れる（空のあいだはボタンを出さない）。 */
export const ROOTS_IMPORT_URL = "";

export function parseSharedReportLocation(pathname: string, hash: string): { reportId: string; token: string } | null {
  const m = /^\/r\/([A-Za-z0-9_-]{1,64})\/?$/.exec(pathname);
  const t = /(?:^#|&)t=([A-Za-z0-9_-]{20,128})(?:&|$)/.exec(hash);
  if (!m || !t) return null;
  return { reportId: m[1], token: t[1] };
}

/** QR に入れるアドレス。 */
export function sharedReportUrl(origin: string, reportId: string, token: string): string {
  return `${origin}/r/${reportId}#t=${token}`;
}

export function rootsImportUrl(reportId: string, token: string): string | null {
  if (!ROOTS_IMPORT_URL) return null;
  return `${ROOTS_IMPORT_URL}#r=${encodeURIComponent(reportId)}&t=${encodeURIComponent(token)}`;
}
