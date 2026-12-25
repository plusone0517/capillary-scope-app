// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {ReportReview} from "./ReportReview";
import {sixItems} from "./observationSix";
import {densityBand} from "./capillaryGrades";
import type {ObservationRecord} from "./api";

afterEach(cleanup);
it("本数が増えても評価は下がらず、8本以上はAのまま",()=>{
  expect([3,3.1,5,6,6.9,7,7.9,8,9,20].map(n=>densityBand(n)?.letter))
    .toEqual(["F","E","D","C","C","B","B","A","A","A"]);
  expect(densityBand(null)).toBeNull();
});
it.each([null,7])("未確認の項目があっても番号を固定し写真と動画を区別する %s",densityPerMm=>{
  const obs={images:[],patterns:[],densityPerMm} as unknown as ObservationRecord;
  const retry=vi.fn();
  const {container}=render(<ReportReview obs={obs} rows={sixItems(obs)} onRetry={retry} onSkip={vi.fn()} onExit={vi.fn()}/>);
  fireEvent.click(screen.getByText("6項目の見方を確認する"));
  expect(Array.from(container.querySelectorAll("dt"),d=>d.textContent)).toEqual([
    "① 血管の本数","② 血管の形","③ 折り返しの幅","④ 血管の間隔","⑤ 血流の速さ","⑥ 流れの安定性"]);
  expect(container.querySelector("dd")?.textContent).toContain(densityPerMm?"1mmに7本　評価 B":"未確認");
  expect(container.querySelector("dd")?.textContent).toContain("8本以上はすべてA");
  const entries=container.querySelectorAll("dd");
  expect(entries[2].textContent).toContain("Ｕ字の幅が広くても、減点しません");
  expect(entries[2].textContent).toContain("太さが同じでも");
  expect(entries[3].textContent).toContain("間隔による減点はありません");
  expect(screen.getByRole("status").textContent).toContain(densityPerMm?"1 / 6":"0 / 6");
  fireEvent.click(screen.getByLabelText("動画から確認"));
  fireEvent.click(screen.getByText("動画を追加して評価する"));
  expect(retry).toHaveBeenCalledWith("video");
});
