// ログイン不要の確認用画面だけを使う。実データやカメラは不要。
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const server = await createServer({
  configFile: "vite.preview.config.ts", logLevel: "error",
  server: { host: "127.0.0.1", hmr: false },
});
await server.listen();
const browser = await chromium.launch({channel: "chrome"});
try {
  const page = await browser.newPage({locale: "ja-JP"});
  page.setDefaultTimeout(10000);
  const origin = "http://127.0.0.1:5199";
  await page.route("**/*", route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const menu = page.getByRole("navigation", {name: "主要メニュー"});
  const button = name => page.getByRole("button", {name, exact:true});
  const open = async name => {
    await menu.getByRole("button", {name, exact:true}).click();
    await menu.locator('button[aria-current="page"]').filter({hasText:name}).waitFor();
  };
  const heading = name => page.getByRole("heading", {name, level:1, exact:true}).waitFor();
  for (const role of ["manager","admin","staff"]) {
    await page.goto(origin + "/preview.html?role=" + role);
    await heading("検査履歴");
    await page.addStyleTag({url: origin + "/node_modules/@fontsource/noto-sans-jp/700.css"});
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await menu.getByRole("button").allTextContents(), [
      "検査履歴", "顧客カルテ", "検査をはじめる",
      ...(role === "admin" ? ["管理"] : role === "manager" ? ["自店設定"] : []),
    ]);
    const widths = [320,360,361,375,390,401,430,480,481,640,641,768,820,1023,1024,1152,1280,1320,1366,1440,1600];
    for (const width of widths) {
      await page.setViewportSize({width, height:width===820 ? 1180 : 850});
      const check = await page.locator(".app-bar").evaluate(bar => {
        const buttons = [...bar.querySelectorAll("button")];
        const boxes = buttons.map(b => b.getBoundingClientRect());
        return {
          rows: new Set(boxes.map(box=>Math.round(box.top))).size,
          overflow: buttons.filter((b,i) => boxes[i].left < 0 || boxes[i].right > innerWidth + 0.5 ||
            boxes[i].height < 44 || b.scrollWidth > b.clientWidth + 1).map(b => b.textContent),
        };
      });
      assert.deepEqual(check, { rows:width < 1024 ? 2 : 1, overflow:[] }, role + " width " + width + " " + JSON.stringify(check));
    }
    console.log("layout check passed", role, widths.length, "widths");
    if (role !== "staff") {
      const settings = role === "admin" ? "管理" : "自店設定";
      const targets = page.getByRole("group", {name:"観察の対象"});
      await page.setViewportSize(role === "admin" ? {width:1366,height:900} : {width:820,height:1180});
      for (const mode of ["一般", "研究"]) {
        await button(mode).click();
        // 先頭の血管は選択済み。各対象で別のボタンへの切替と再選択を確かめる。
        for (const target of ["血管", "肌", "肌", "頭皮", "頭皮", "血管"]) {
          await open(settings);
          await page.getByRole("heading", {level:1, name:settings}).waitFor();
          if (mode === "研究") {
            await page.getByRole("tab", {name:role === "admin" ? "サロン" : "自店スタッフ", exact:true}).click();
          }
          const pick = targets.getByRole("button", {name:target, exact:true});
          await pick.click();
          await heading(target === "血管" ? "検査をはじめる" : target + "の検査");
          assert.equal(await pick.getAttribute("aria-pressed"), "true");
          assert.equal(await button(mode).getAttribute("aria-pressed"), "true");
          assert.equal(await menu.locator('button[aria-current="page"]').textContent(), "検査をはじめる");
        }
      }
      await button("一般").click();
      console.log("settings navigation check passed", role, "3 targets, both modes, including reselection");
    }
  }
  await page.setViewportSize({width:820,height:1180});
  await open("顧客カルテ");
  await heading("顧客カルテ");
  await page.getByLabel("お客様を探す").fill("山田");
  await button("検索").click();
  const customer = page.getByRole("button",{name:/山田.*のカルテを開く/}).first();
  await customer.click();
  await button("顧客カルテの一覧に戻る").click();
  await heading("顧客カルテ");
  await open("検査をはじめる");
  await heading("検査をはじめる");
  await button("検査履歴に戻る").click();
  await heading("検査履歴");
  await page.locator("main").getByRole("button",{name:"検査をはじめる",exact:true}).click();
  await button("研究").click();
  await heading("検査をはじめる");
  for (const target of ["肌", "頭皮"]) {
    await button(target).click();
    await heading(target + "の検査");
  }
  await open("検査履歴");
  await heading("検査履歴");
  console.log("navigation check passed");
} finally {
  await browser.close();
  await server.close();
}
