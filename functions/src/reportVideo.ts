import { isRecordId, sameStore, validReportOwner } from "./reportScope";

type Doc = Record<string, unknown>;
export type VideoGrant = {
  path: string; generation: string; bytes: number; mime: "video/webm" | "video/mp4";
  salons: string[];
};

export const VIDEO_BLOCK = 2 * 1024 * 1024;

// Only the current, finalized examination can be opted in. Never take the
// download path from a viewer, a previous report or a generic list of files.
export function currentClip(report: Doc, patient: Doc|undefined, obs: Doc|undefined) {
  if (!obs || report.kind === "siteExam" || !isRecordId(report.observationId) ||
      !validReportOwner(report, patient, obs) || obs.status !== "finalized" ||
      !Array.isArray(obs.videos) || obs.videos.length !== 1) return null;
  const path = obs.videos[0]?.storagePath;
  const mime = obs.videos[0]?.contentType;
  const prefix = "capillary/"+report.patientId+"/"+report.observationId+"/videos/";
  if (typeof path !== "string" || !path.startsWith(prefix) ||
      !/^video-[A-Za-z0-9_-]+\.(webm|mp4)$/.test(path.slice(prefix.length)) ||
      mime !== (path.endsWith(".mp4") ? "video/mp4" : "video/webm")) return null;
  return {path, mime: mime as VideoGrant["mime"]};
}

export function canPlay(grant:VideoGrant|undefined, claimId:string, report:Doc, patient:Doc|undefined, obs:Doc|undefined) {
  const clip = currentClip(report,patient,obs);
  return !!grant && !!clip && report.claimId === claimId && Array.isArray(grant.salons) &&
    sameStore(grant.salons,report.salonIds) && grant.path === clip.path && grant.mime === clip.mime &&
    typeof grant.generation === "string" && /^\d+$/.test(grant.generation) &&
    Number.isSafeInteger(grant.bytes) && grant.bytes>0;
}

export function byteRange(offset:unknown, size:number) {
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 ||
      offset % VIDEO_BLOCK !== 0 || offset >= size) return null;
  return { start:offset, end:Math.min(size, offset+VIDEO_BLOCK)-1 };
}
