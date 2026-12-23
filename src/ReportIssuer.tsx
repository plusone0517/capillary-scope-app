import { LogoMark } from "./Logo";
import type { Issuer } from "./api";

export function IssuerMark({issuer,size=46}:{issuer?:Issuer|null;size?:number}){
  if(issuer===undefined || issuer?.company)return <LogoMark size={size} className="mt-1 shrink-0"/>;
  return issuer?.logo && /^data:image\/jpeg;base64,\/9j\//.test(issuer.logo) && issuer.logo.length<=55000 ?
    <img alt="" src={issuer.logo} style={{height:size,maxWidth:size*1.8,objectFit:"contain"}}/> : null;
}

export function IssuerText({issuer,compact=false}:{issuer?:Issuer|null;compact?:boolean}){
  if(issuer===null)return null;
  return <div data-testid="report-issuer" className={compact?"digest-issuer":"r-src r-issuer pt-2 text-right"} style={{overflowWrap:"anywhere"}}>
    <b>{issuer?.name??"メディプロ医薬"}</b>
    {!compact && issuer?.address && <div>{issuer.address}</div>}
    {!compact && issuer?.phone && <div>電話　{issuer.phone}</div>}
  </div>;
}
