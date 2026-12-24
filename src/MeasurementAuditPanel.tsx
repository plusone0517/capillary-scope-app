import type {ObservationRecord as Visit} from "./api";
import {audit} from "./measurementAudit";
export function MeasurementAudit({obs}:{obs:Visit}){
  const {verified,expected,photo,video,check}=audit(obs);
  const trace=check?.trace;
  const issue=photo===false||video===false;
  return <details className="no-print ns-audit" open={issue||undefined}>
    <summary>保存した測定値の確認{issue?"　再確認が必要です":""}</summary>
    <p><b>写真の本数　</b>{photo==null?"再計算に必要な位置の記録がありません。":
      expected+"枚中"+verified+"枚で、保存した点・範囲・目盛りから再計算した本数が一致しました。"}</p>
    <p><b>動画の速さ　</b>{video==null?"自動計測で２区間以上の記録があると照合できます。":
      video?"区間ごとの速さから計算した平均と保存値が一致しました。":"平均と保存値が異なります。校正値と測定位置を確認してください。"}</p>
    {trace&&<p>解析方式　{trace.algorithm==="ncc-2"?"コマの記録時刻":"互換モード"}（{trace.algorithm}）　{trace.frames}コマ　{trace.durationMs/1000}秒。
      「血流速度を測る」で保存した線を呼び出せます。</p>}
    <p>撮影条件　室温 {obs.roomTempC!=null?obs.roomTempC+"℃":"記録なし"}　安静 {obs.restMinutes!=null?obs.restMinutes+"分":"記録なし"}</p>
    <p>ここで確認するのは計算の一致です。撮り直すときは同じ指・位置・倍率で、室温や安静時間もそろえます。</p>
  </details>;
}
