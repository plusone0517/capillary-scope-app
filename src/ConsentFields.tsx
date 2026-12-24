import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, describeFirebaseError } from "./api";
import { ConsentDialog } from "./ConsentDialog";
import type { CustomerRecord } from "./customer";
import {
  UNCONFIRMED_CONSENT,
  caseScopeLabels,
  consentAnswerLabels,
  isConsentComplete,
  normalizeConsent,
  type CaseScope,
  type ConsentAnswer,
  type ConsentState,
} from "./consent";

// styles.css の `input { width: 100%; min-height: 48px; padding: … }` は
// レイヤー外の指定で Tailwind のクラスより強いため、ラジオの大きさは
// インラインスタイルで固定する（指定しないと丸が横に広がる）。
const radioStyle = {
  width: "1.5rem",
  height: "1.5rem",
  minHeight: 0,
  padding: 0,
  flexShrink: 0,
} as const;

const optionClass = (selected: boolean) =>
  `flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[var(--radius)] border px-4 text-base text-[var(--text)] ${
    selected
      ? "border-2 border-[var(--accent)] bg-[var(--paper)] font-bold"
      : "border-[var(--border)] bg-[var(--surface)]"
  }`;

const ANSWERS: ConsentAnswer[] = ["granted", "declined", "unconfirmed"];
const SCOPES: CaseScope[] = ["internal", "anonymous"];

function AnswerGroup({
  legend,
  name,
  value,
  onChange,
  compact = false,
}: {
  legend: string;
  name: string;
  value: ConsentAnswer;
  onChange: (next: ConsentAnswer) => void;
  compact?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend
        className={`text-base font-medium text-[var(--text)] ${compact ? "mb-1" : "mb-2"}`}
      >
        {legend}
      </legend>
      <div className="flex flex-wrap gap-2">
        {ANSWERS.map((answer) => (
          <label
            key={answer}
            className={optionClass(value === answer)}
          >
            <input
              type="radio"
              style={radioStyle}
              name={name}
              checked={value === answer}
              onChange={() => onChange(answer)}
            />
            {consentAnswerLabels[answer]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}


// The form lives in a native modal, independent of the scrolling inspection sidebar.
export function CustomerConsentModal({customer,initial,onFinish}:{
  customer:CustomerRecord;
  initial?:ConsentState;
  onFinish:(customer:CustomerRecord)=>void;
}){
  const query=useQueryClient();
  const officeQuery=useQuery({queryKey:["consentOffice",customer.id],
    queryFn:()=>api.getConsentOffice(customer.id),retry:false,gcTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false});
  const office=officeQuery.isFetching||officeQuery.isError?null:officeQuery.data??null;
  const [value,change]=useState(()=>normalizeConsent(initial??customer.consent?.state));
  const [individual,setIndividual]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[]);
  const saving=useRef(false);
  const idPrefix="customer-consent";
  const set=(patch:Partial<ConsentState>)=>change(normalizeConsent({...value,...patch,method:"staff"}));
  async function save(next:ConsentState){
    if(!office||saving.current||!isConsentComplete(next))return;
    saving.current=true;setBusy(true);setError("");
    try{
      const {consent}=await api.saveCustomerConsent({customerId:customer.id,consent:next,office});
      const fresh={...customer,consent};
      query.setQueryData<Awaited<ReturnType<typeof api.getCustomer>>>(["customer",customer.id],
        prior=>prior?.customer?.id===customer.id?{...prior,customer:{...prior.customer,consent}}:prior);
      void query.invalidateQueries({queryKey:["customers"]});
      if(mounted.current)onFinish(fresh);
    }catch(e){
      if(mounted.current)setError("同意を保存できませんでした。"+describeFirebaseError(e));
    }finally{
      saving.current=false;
      if(mounted.current)setBusy(false);
    }
  }
  return createPortal(<ConsentDialog customerName={customer.displayName}
    office={office} retry={()=>{setError("");void officeQuery.refetch()}}
    busy={busy} error={error||(!office&&!officeQuery.isFetching?"所属先と登録名を確認できません。登録情報をご確認ください。":"")} onClose={()=>{if(!saving.current)onFinish(customer)}}
    onRecord={save} individual={individual?value:null} options={
      <details onToggle={e=>{if(e.currentTarget.open)setIndividual(true)}}>
        <summary className="cursor-pointer text-base text-[var(--dim)]">
          項目ごとに選ぶ（スタッフ記入）
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <AnswerGroup
            legend="A. AIによる解析のために、画像と所見を送ることへの同意"
            name={`${idPrefix}-ai`}
            value={value.aiAnalysis}
            onChange={(aiAnalysis) => set({ aiAnalysis })}
            compact
          />
          <AnswerGroup
            legend="B. 事例として紹介することへの同意"
            name={`${idPrefix}-case`}
            value={value.caseUse}
            onChange={(caseUse) => set({ caseUse })}
            compact
          />
          {value.caseUse === "granted" && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-base font-medium text-[var(--text)]">紹介してよい範囲</legend>
              <div className="flex flex-wrap gap-2">
                {SCOPES.map((scope) => (
                  <label key={scope} className={optionClass(value.caseScope === scope)}>
                    <input
                      type="radio"
                      style={radioStyle}
                      name={`${idPrefix}-scope`}
                      checked={value.caseScope === scope}
                      onChange={() => set({ caseScope: scope })}
                    />
                    {caseScopeLabels[scope]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <AnswerGroup
            legend="C. 将来、研究に利用することへの同意"
            name={`${idPrefix}-research`}
            value={value.futureResearch}
            onChange={(futureResearch) => set({ futureResearch })}
            compact
          />
        </div>
      </details>
  }/>,document.body);
}

// Apply a saved decision only to its owner. Preserve the initial state of a historical visit.
export function ConsentFields({customer,value,onChange}:{
  customer?:CustomerRecord|null;value:ConsentState;onChange:(v:ConsentState)=>void;
  compact?:boolean;className?:string;idPrefix?:string;
}){
  const previous=useRef<string|null|undefined>(undefined);
  const [open,setOpen]=useState(false);
  const id=customer?.id??null;
  useEffect(()=>{
    if(previous.current===id)return;
    const initial=previous.current===undefined;
    previous.current=id;
    setOpen(false);
    if(initial&&isConsentComplete(value))return;
    onChange(normalizeConsent(customer?.consent?.state));
  },[id]);
  if(!customer||isConsentComplete(value))return null;
  const host=document.getElementById("scope-consent-action");
  return <>
    {host&&createPortal(<button type="button" className="min-h-12 px-4 font-bold underline" onClick={()=>setOpen(true)}>同意書を開く</button>,host)}
    {open&&previous.current===id&&<CustomerConsentModal key={id} customer={customer} initial={value}
      onFinish={c=>{if(c.consent)onChange(c.consent.state);setOpen(false)}}/>}
  </>;
}
