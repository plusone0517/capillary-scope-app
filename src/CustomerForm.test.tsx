// @vitest-environment jsdom
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { expect,it,vi,afterEach } from "vitest";
import { CustomerForm } from "./CustomerForm";
afterEach(cleanup);
it("全角8桁、日付の確認、ふりがな、存在しない日付を会員番号で通さない",()=>{
  const submit=vi.fn();
  render(<CustomerForm busy={false} error={null} submitLabel="登録" onSubmit={submit}/>);
  const type=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
  type("お名前","田中 梢");
  type("ふりがな","ﾀﾅｶ ｺｽﾞｴ");
  type("ルーツマイル会員番号","ABC123");
  type("生年月日","19830229");
  fireEvent.click(screen.getByText("登録"));
  expect(submit).not.toHaveBeenCalled();
  type("生年月日","１９８４０２２９");
  expect(screen.getByText("1984年2月29日")).toBeTruthy();
  fireEvent.click(screen.getByText("登録"));
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({nameKana:"たなか こずえ",birthDate:"1984-02-29"}));
  type("生年月日","");
  fireEvent.click(screen.getByText("登録"));
  expect(submit.mock.calls[1][0].birthDate).toBeUndefined();
});
