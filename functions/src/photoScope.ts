import { isRecordId, sameStore, scopedImages } from "./reportScope";
type Data = Record<string, unknown>;

export function canReadPhoto(id: string, path: string, staff?: Data, patient?: Data, obs?: Data) {
  if (!staff || staff.active !== true || !patient || !obs || !isRecordId(obs.patientId)
      || !Array.isArray(patient.salonIds) || !Array.isArray(obs.salonIds)
      || !sameStore(patient.salonIds,obs.salonIds)) return false;
  if (staff.role !== "admin" && (!(staff.role === "manager" || staff.role === "staff")
      || !isRecordId(staff.salonId) || !sameStore([staff.salonId],patient.salonIds))) return false;
  return scopedImages([path],obs.patientId,id).length === 1 && Array.isArray(obs.images)
    && obs.images.some(img=>img?.storagePath===path && !img.patternFrame);
}
