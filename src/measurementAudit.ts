import type {ObservationRecord as Visit} from "./api";
import {buildMeasurement,type DensityMeasurement,type Point} from "./densityCount";
import {measurements} from "./fieldReview";
import {checkedSpeed,readCheck} from "./flowSegments";

export function verifyField(m:DensityMeasurement){
  const {imageWidthPx:w,imageHeightPx:h,umPerPx,line,points}=m;
  if(![line.start,line.end,...points].every(p=>[p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return false;
  const px=(p:Point)=>({x:p.x*w,y:p.y*h});
  const fresh=buildMeasurement({imageWidthPx:w,imageHeightPx:h,umPerPx,
    line:{start:px(line.start),end:px(line.end)},points:points.map(px)});
  return !!fresh && fresh.count===m.count && fresh.lengthMm===m.lengthMm && fresh.densityPerMm===m.densityPerMm;
}
export function audit(obs:Visit) {
  const fields=measurements(obs);
  const verified=[...fields.values()].filter(verifyField).length;
  const expected=obs.densityFields?.filter(f=>f.status==="counted").length??0;
  const photo=expected===0?null:verified===expected&&fields.size===expected;
  const check=readCheck(obs.flowCheck);
  const px=check?checkedSpeed(check):null;
  const scale=obs.calibrationUmPerPx;
  const video=obs.flowSpeedMethod!=="auto"||px==null?null:obs.flowSpeedPxPerSec===px &&
    (scale==null ? obs.flowSpeedMmPerSec==null : Number.isFinite(scale)&&scale>0&&obs.flowSpeedMmPerSec===px*scale/1000);
  return {verified,expected,photo,video,check};
}
