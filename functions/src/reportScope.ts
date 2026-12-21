// 発行・閲覧・取り込みの全経路で同じ店とお客様に限定する。
// 無所属同士は自社用。旧共有・不正な所属は判定不能なのでQRでは渡さない。
export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function singleStore(ids: unknown): string | null | undefined {
  if (ids === undefined || (Array.isArray(ids) && ids.length === 0)) return null;
  if (Array.isArray(ids) && ids.length === 1 && isRecordId(ids[0])) return ids[0];
  return undefined;
}

export function sameStore(left: unknown, right: unknown): boolean {
  const store = singleStore(left);
  return store !== undefined && store === singleStore(right);
}

type Data = Record<string, unknown>;
export function validReportOwner(report: Data, patient: Data | undefined, observation?: Data): boolean {
  if (!patient || !isRecordId(report.patientId) || !sameStore(report.salonIds, patient.salonIds)) return false;
  if (report.kind === "siteExam") return report.observationId === undefined;
  return isRecordId(report.observationId) && !!observation
    && observation.patientId === report.patientId && sameStore(observation.salonIds, report.salonIds);
}

// お客様に渡す画像は同じ顧客・同じ検査の直下のものに限る。
export function scopedImages(paths: string[], patientId: string, examId: string): string[] {
  if (!isRecordId(patientId) || !isRecordId(examId)) return [];
  const prefix = `capillary/${patientId}/${examId}/images/`;
  return paths.filter(path => path.startsWith(prefix) && /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(path.slice(prefix.length)));
}
