import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { primaryImageOf, fingerLabel } from "./compare";
import { cleanLinks, type FieldLink } from "./fieldReview";
import { capillaryFingers } from "./patterns";

export function useFieldGuide(customerId: string | undefined, finger: string, photos: string[], cameraOn: boolean, before?: string) {
  const previous = useQuery({
    queryKey: ["previous-capillary", customerId ?? null, before ?? null],
    enabled: !!customerId,
    queryFn: async () => {
      if (!customerId) return null;
      const { observations } = await api.getCustomer({ id: customerId });
      const last = observations.find(row => !before || Date.parse(row.observedAt) < Date.parse(before));
      if (!last) return null;
      const { observation } = await api.getObservation({ id: last.id });
      if (!observation || observation.patientId !== customerId) return null;
      return { ...observation, imagePath: primaryImageOf(observation)?.id ?? null };
    },
  });
  const visit = previous.data?.patientId === customerId ? previous.data : null;
  const prev = visit?.finger === finger ? visit : null;
  const [selection, setSelection] = useState({scope:"", key:"", opacity:35, show:false, pairs:[] as FieldLink[]});
  const scope = JSON.stringify([customerId, finger, prev?.id]);
  const active = selection.scope === scope;
  const links = active ? cleanLinks(selection.pairs, photos).filter(p => prev?.images.some(i=>i.id === p.before && i.url)) : [];
  const source = prev?.images.find(i=>active && i.id === selection.key && i.url)
    ?? prev?.images.find(i=>i.isPrimary && i.url) ?? prev?.images.find(i=>i.url);
  const show = active && selection.show;
  const update = (patch: Partial<typeof selection>) => setSelection({
    scope, show, opacity: active ? selection.opacity : 35, key: source?.id ?? "", pairs: links, ...patch,
  });
  const overlay = cameraOn && show && source ? { url:source.url, opacity:selection.opacity / 100 } : undefined;
  const panel = prev && source ? (
    <details className="field-guide" data-testid="field-guide">
      <summary>前回の写真と位置を合わせる{links.length ? "（" + links.length + "組）" : ""}</summary>
      <div className="grid gap-2">
        <p>{new Date(prev.observedAt).toLocaleDateString("ja-JP")}　{fingerLabel(prev.finger)}</p>
        <select aria-label="重ねる前回の写真" value={source.id} onChange={e => update({key:e.target.value})}>
          {prev.images.map((im,i) => im.url && <option key={im.id} value={im.id}>前回の画像{i+1}{im.isPrimary && "（代表）"}</option>)}
        </select>
        <img src={source.url} alt="前回の位置合わせ用の写真" className="h-32 w-full object-contain bg-[var(--video-bg)]" />
        <button type="button" aria-pressed={show} onClick={()=>update({show:!show})}>
          {show ? "重ね表示をやめる" : "カメラに重ねる"}
        </button>
        {show && <label>前回の写真の濃さ　{selection.opacity}％
          <input type="range" className="w-full" min="10" max="85" step="5" value={selection.opacity}
            onChange={e=>update({opacity:Number(e.target.value)})}/>
        </label>}
        {!!photos.length && <p>同じ場所だと確認できた写真だけ、組み合わせを選んでください。</p>}
        {photos.map((key,i) => (
          <label className="flex min-w-0 items-center gap-2" key={key}>
            <img src={key} alt="" className="h-16 w-20 object-contain bg-[var(--video-bg)]"/>
            <span className="min-w-0 flex-1">今回の画像{i+1}
              <select aria-label={"今回の画像"+(i+1)+"と同じ場所"} value={links.find(p=>p.after===key)?.before ?? ""}
                onChange={e=>{
                  const id = e.target.value;
                  const pairs = links.filter(p=>p.after !== key);
                  if (id) pairs.push({previousId:prev.id, before:id, after:key});
                  update({pairs, ...(id ? {key:id} : {})});
                }}>
                <option value="">位置は未確認</option>
                {prev.images.map((im,j)=>im.url && <option key={im.id} value={im.id}
                  disabled={links.some(p=>p.before===im.id && p.after!==key)}>前回の画像{j+1}と同じ</option>)}
              </select>
            </span>
          </label>
        ))}
      </div>
    </details>
  ) : visit && visit.finger !== finger ? <p>前回は{fingerLabel(visit.finger)}を撮影しました。今回は別の指です。</p> : null;
  return { panel, prev, links, overlay };
}

export function useConditions() {
  const [finger, setFinger] = useState("left_ring");
  const [temp, setTemp] = useState("");
  const [rest, setRest] = useState("");
  const [restrictionsOk, setRestrictions] = useState(false);
  const fields = {finger, restrictionsOk, roomTempC: temp && Number.isFinite(+temp) ? +temp : undefined,
    restMinutes: rest && Number.isFinite(+rest) && +rest>=0 ? +rest : undefined};
  const panel = <details className="field-guide">
    <summary>撮影条件　{fingerLabel(finger)}</summary>
    <div className="grid gap-2">
      <select aria-label="撮影した指" value={finger} onChange={e=>setFinger(e.target.value)}>
        {capillaryFingers.map(f=><option key={f.code} value={f.code}>{f.label}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <label>室温（℃）<input type="number" step="0.1" value={temp} onChange={e=>setTemp(e.target.value)}/></label>
        <label>安静時間（分）<input type="number" min="0" value={rest} onChange={e=>setRest(e.target.value)}/></label>
      </div>
      <label><input type="checkbox" checked={restrictionsOk} onChange={e=>setRestrictions(e.target.checked)}/> 撮影前の飲食・喫煙・運動などの制限を確認した</label>
    </div>
  </details>;
  return {fields, panel};
}
