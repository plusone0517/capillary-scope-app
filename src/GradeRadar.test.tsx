// @vitest-environment jsdom
import {afterEach,expect,it} from "vitest";
import {cleanup,render,screen} from "@testing-library/react";
import {GradeRadar} from "./GradeRadar";
afterEach(cleanup);
it("測定値のみ、記録なし、AとFの区別を保つ",()=>{
 const {container}=render(<GradeRadar rows={[
  {id:"count",result:{grade:"A"}},{id:"shape",result:{grade:"F"}},
  {id:"width",result:{}},{id:"speed",result:{}},{id:"spacing",result:null}
 ]}/>);
 expect(screen.getByText(/今回の記録.*4 \/ 6/)).toBeTruthy();
 expect(screen.getByRole("img").getAttribute("aria-label")).toContain("本数 A、形 F、折り返し幅 数値のみ、間隔 記録なし");
 expect(container.querySelectorAll("circle")).toHaveLength(2);
 expect(container.querySelectorAll("polygon")).toHaveLength(6);
});
it("数値のみと記録ゼロでは空のグラフを描かない",()=>{
 const {container,rerender}=render(<GradeRadar rows={[{id:"speed",result:{}}]}/>);
 expect(container.querySelector("svg")).toBeNull();
 expect(container.textContent).toContain("数値のみ 1項目");
 rerender(<GradeRadar rows={[]}/>);
 expect(container.textContent).toContain("記録がない");
 expect(container.querySelector("svg")).toBeNull();
});
