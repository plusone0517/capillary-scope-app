import type { DensityMeasurement } from "./densityCount";
import { isValidFrame } from "./scopeField";

// 撮影時のデジタルズームは、元の映像に対する切り出し比から復元する。
// 枠と映像の縦横比が違うと、横は全幅のまま縦だけを切り出す場合もある。
// カメラ固有の値（例 125）は倍率に変換しない。スコープの光学倍率とも別。
export function zoomLabel(m?:DensityMeasurement|null) {
  const frame=m?.frame;
  if(!m || !isValidFrame(frame))return "";
  const {frameWidth:w,frameHeight:h,fraction:f,cameraZoom:hw}=frame;
  const cropHeight=f*w*m.imageHeightPx/m.imageWidthPx;
  const scale=Math.max(1/f,h/cropHeight);
  const digital=Number.isFinite(scale) && scale>=1.05 && scale<=3.05 && cropHeight<=h*1.01 &&
    m.imageHeightPx>0 && m.imageWidthPx>0 ? "撮影時のズーム 約"+scale.toFixed(1)+"倍" : "";
  const device=hw!=null && Number.isFinite(hw) && hw>0 ? "カメラ設定値 "+hw : "";
  return [digital,device].filter(Boolean).join("　");
}
