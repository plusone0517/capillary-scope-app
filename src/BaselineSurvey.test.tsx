// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {BaselineSurvey} from "./BaselineSurvey";
const send=vi.hoisted(()=>vi.fn());
vi.mock("./firebase",()=>({functions:{}}));
vi.mock("firebase/functions",()=>({httpsCallable:()=>send}));
const done=vi.fn();
const click=(s:string)=>fireEvent.click(screen.getByText(s));
function start(eligible=true){
 render(<BaselineSurvey id="obs" patientId="p" metrics={{width:40}} eligible={eligible} done={done}/>);
 click("お客様の回答画面へ");
}
beforeEach(()=>{
 HTMLDialogElement.prototype.showModal=function(){this.open=true};
 HTMLDialogElement.prototype.close=function(){this.open=false};
 send.mockReset().mockResolvedValue({ok:true});done.mockReset();
});
afterEach(cleanup);
it("skips without saving or exposing results during handoff",()=>{
 start();click("良い");click("回答せずに進む");
 expect(send).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
 click("スタッフ用 結果を確認する");expect(done).toHaveBeenCalledOnce();
});
it("leaves study opt-in clear, accepts partial answers and exclusive refusal",async()=>{
 start();click("良い");click("次へ");click("高血圧");click("糖尿病");fireEvent.click(screen.getAllByText("回答しない")[0]);click("次へ");click("次へ");
 expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
 click("研究に提供せず保存");await screen.findByText("スタッフに端末をお返しください。");
 expect(send.mock.calls[0][0]).toMatchObject({research:false,answers:{condition:[1],treatment:[7]}});
});
it("does not offer research without prior consent",()=>{
 start(false);click("良い");click("次へ");click("次へ");click("次へ");
 expect(screen.queryByRole("checkbox")).toBeNull();
});
it("sends explicit consent and retries the identical submission",async()=>{
 send.mockRejectedValueOnce(new Error());start();click("良い");click("次へ");click("次へ");click("次へ");
 fireEvent.click(screen.getByRole("checkbox"));click("研究に同意して保存");
 await screen.findByRole("alert");click("同じ回答で再試行");
 await waitFor(()=>expect(send).toHaveBeenCalledTimes(2));
 expect(send.mock.calls[0][0].research).toBe(true);
 expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
});
