import { isRecordId, sameStore } from "./reportScope";
import { byteRange } from "./reportVideo";

type Doc = Record<string, unknown>;

// 計測は確定前にも行う。QR の発行状態には依存せず、毎回スタッフと両方の所属を確認する。
export function measurementClip(id: unknown, staff?: Doc, patient?: Doc, obs?: Doc) {
  if (!isRecordId(id) || !staff || staff.active !== true || !patient || !obs ||
      !isRecordId(obs.patientId) || !sameStore(patient.salonIds, obs.salonIds)) return null;
  if (staff.role !== "admin" && (
      (staff.role !== "staff" && staff.role !== "manager") ||
      !isRecordId(staff.salonId) || !sameStore([staff.salonId], patient.salonIds)
  )) return null;
  if (!Array.isArray(obs.videos) || obs.videos.length !== 1) return null;
  const path:unknown = obs.videos[0]?.storagePath;
  const prefix = "capillary/" + obs.patientId + "/" + id + "/videos/";
  if (typeof path !== "string" || !path.startsWith(prefix) ||
      !/^video(?:-[A-Za-z0-9_-]+)?\.(webm|mp4)$/.test(path.slice(prefix.length))) return null;
  const mime = obs.videos[0]?.contentType?.split?.(";")[0];
  if (mime !== "video/webm" && mime !== "video/mp4" && mime !== "video/quicktime") return null;
  return {path, mime: String(mime)};
}

export function measurementPart(offset: unknown, expected: unknown, bytes: number, generation: string) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^\d+$/.test(generation) ||
      (offset === 0 ? expected !== undefined : expected !== generation)) return null;
  return byteRange(offset, bytes);
}
