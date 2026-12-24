// @vitest-environment jsdom
import {useState} from "react";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,it,expect,vi} from "vitest";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {ConsentFields} from "./ConsentFields";
import {CustomerPicker} from "./CustomerPicker";
import {ALL_GRANTED_CONSENT,UNCONFIRMED_CONSENT} from "./consent";
import type {CustomerRecord} from "./customer";
const api=vi.hoisted(()=>({createCustomer:vi.fn(),getCustomer:vi.fn(),saveCustomerConsent:vi.fn(),listCustomers:vi.fn(),listSiteExams:async()=>({exams:[]})}));
vi.mock("./api",()=>({api,describeFirebaseError:()=>"再試行してください"}));
const customer={id:"new1",displayName:"テスト花子",consent:null,memos:[],deliveries:[]} as unknown as CustomerRecord;
const saved={state:ALL_GRANTED_CONSENT,at:"2026-12-24",version:"test",byName:"staff"};
function Visit({initial=null}:{initial?:CustomerRecord|null}){
 const [person,select]=useState(initial);
 const [decision,record]=useState(UNCONFIRMED_CONSENT);
 return <><div id="scope-consent-action"/><aside><CustomerPicker value={person} onChange={select}/>
 <ConsentFields value={decision} onChange={record} customer={person}/></aside>
 <output>{decision.aiAnalysis}</output></>;
}
function mount(initial?:CustomerRecord){
 render(<QueryClientProvider client={new QueryClient()}><Visit initial={initial}/></QueryClientProvider>);
}
beforeEach(()=>{
 vi.clearAllMocks();
 HTMLDialogElement.prototype.showModal=function(){this.open=true};
 HTMLDialogElement.prototype.close=function(){this.open=false};
 api.createCustomer.mockResolvedValue({id:customer.id});
 api.getCustomer.mockResolvedValue({customer});
 api.saveCustomerConsent.mockResolvedValue({consent:saved});
});
afterEach(cleanup);
const click=(s:string)=>fireEvent.click(screen.getByText(s));
async function register(){
 mount();click("新しいお客様を登録する");
 fireEvent.change(screen.getByLabelText("お名前"),{target:{value:customer.displayName}});
 fireEvent.change(screen.getByLabelText("生年月日"),{target:{value:"19850701"}});
 click("登録して選ぶ");
 await screen.findByRole("dialog");
}
it("opens on registration and saves once before returning to the visit",async()=>{
 await register();expect(screen.getByRole("dialog").textContent).toContain(customer.displayName);
 click("同意する");
 await screen.findByText("granted");
 expect(api.saveCustomerConsent).toHaveBeenCalledTimes(1);expect(api.saveCustomerConsent).toHaveBeenCalledWith({customerId:"new1",consent:ALL_GRANTED_CONSENT});
 expect(screen.queryByRole("dialog")).toBeNull();
 expect(screen.getByRole("complementary").textContent).not.toContain("同意");
});
it("close is not consent and the popup can reopen outside the sidebar",async()=>{
 await register();click("閉じる");expect(api.saveCustomerConsent).not.toHaveBeenCalled();
 expect(screen.getByRole("complementary").textContent).not.toContain("同意");
 click("同意書を開く");expect(screen.getByRole("dialog")).toBeTruthy();
});
it("does not re-prompt returning customers and clears the decision on change",async()=>{
 mount({...customer,consent:saved});await screen.findByText("granted");
 expect(screen.queryByRole("dialog")).toBeNull();click("変更");
 expect(screen.getByText("unconfirmed")).toBeTruthy();
});
it("keeps the popup open on failure and retries without registering twice",async()=>{
 api.saveCustomerConsent.mockRejectedValueOnce(new Error());
 await register();click("同意する");await screen.findByRole("alert");
 expect(screen.getByText("unconfirmed")).toBeTruthy();click("同意する");
 await waitFor(()=>expect(screen.getByText("granted")).toBeTruthy());
 expect(api.createCustomer).toHaveBeenCalledTimes(1);
});

import {CustomerListScreen,CustomerDetailScreen} from "./CustomerScreens";
vi.mock("./SiteExamHistory",()=>({SiteExamHistory:()=>null}));
vi.mock("./ReportDelivery",()=>({DeliveryHistory:()=>null}));
vi.mock("./useAccessLog",()=>({useAccessLog:()=>{}}));
vi.mock("./ProgressView",()=>({ProgressView:()=>null}));
vi.mock("./ReportView",()=>({formatDateTime:()=>""}));
it("opens only on fresh chart registration and updates the chart after save",async()=>{
 const client=new QueryClient(),go=vi.fn();
 const view=render(<QueryClientProvider client={client}><CustomerListScreen register go={go}/></QueryClientProvider>);
 fireEvent.change(screen.getByLabelText("お名前"),{target:{value:customer.displayName}});
 fireEvent.change(screen.getByLabelText("生年月日"),{target:{value:"19850701"}});
 click("登録する");
 await waitFor(()=>expect(go).toHaveBeenCalledWith({kind:"customer",id:customer.id,justCreated:true}));
 view.rerender(<QueryClientProvider client={client}><CustomerDetailScreen id={customer.id} go={go} justCreated/></QueryClientProvider>);
 await screen.findByRole("dialog");click("同意する");await screen.findByText("同意内容を確認・変更");
 expect(screen.queryByRole("dialog")).toBeNull();
 click("同意内容を確認・変更");expect(screen.getByRole("dialog")).toBeTruthy();
});
