// ログイン不要の確認用画面だけを使う。実データやカメラは不要。
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { execFileSync } from "node:child_process";
execFileSync(process.execPath, ["node_modules/vitest/vitest.mjs","run","src/fieldReview.test.ts","src/CustomerForm.test.tsx","src/flowVideo.test.ts","src/capillaryGrades.test.ts","src/reportGuide.test.ts"], {stdio:"inherit"});

const server = await createServer({
  configFile: "vite.preview.config.ts", logLevel: "error",
  server: { host: "127.0.0.1", hmr: false },
});
await server.listen();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel: "chrome"});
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
  const tools = page.getByRole("group", {name:"撮影の調整"});
  const adjust = name => tools.getByRole("button", {name, exact:true});
  const checkToolbar = async (target, mode) => {
    await tools.waitFor();
    for (const width of [320,390,820,1024,1152,1280,1366]) {
      await page.setViewportSize({width, height:width === 820 ? 1180 : 900});
      const layout = await tools.evaluate(el => {
        const buttons = [...el.querySelectorAll("button")].map(b => b.getBoundingClientRect());
        const history = el.nextElementSibling.getBoundingClientRect();
        const panel = el.getBoundingClientRect();
        const video = document.querySelector("video[aria-label='スコープのライブプレビュー']").getBoundingClientRect();
        return {
          touch: buttons.length === 5 && buttons.every(b => b.width >= 44 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth + 0.5),
          aligned: innerWidth < 1024 || (panel.height <= 48 && panel.right <= history.left &&
            panel.top >= history.top - 1 && panel.bottom <= history.bottom + 1 && panel.bottom <= video.top),
        };
      });
      assert.deepEqual(layout, {touch:true, aligned:true}, target + mode + " toolbar " + width + " " + JSON.stringify(layout));
    }
  };
  // このページ内の人工映像だけで、カメラ本体の調整とソフトウェア補正の両方を確認。
  const installCamera = async hardware => {
    await page.evaluate(hw => {
      navigator.mediaDevices.enumerateDevices = async () => [];
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext("2d");
        const stream = canvas.captureStream(10);
        const track = stream.getVideoTracks()[0];
        const timer = setInterval(() => {
          if (track.readyState === "ended") return clearInterval(timer);
          ctx.fillStyle = "#234567";
          ctx.fillRect(0, 0, 640, 480);
        }, 100);
        track.getCapabilities = () => hw
          ? {zoom:{min:100,max:300,step:25}, brightness:{min:-64,max:64,step:1}}
          : {zoom:{min:1,max:1,step:0}};
        track.getSettings = () => hw ? {width:640,height:480,zoom:100,brightness:0} : {width:640,height:480};
        window.adjustments = [];
        track.applyConstraints = async input => { window.adjustments.push(input.advanced[0]); };
        return stream;
      };
    }, hardware);
  };
  const checkCamera = async hardware => {
    await installCamera(hardware);
    assert.equal(await adjust("拡大").isDisabled(), true);
    await button("カメラを開始").click();
    await button("カメラを止める").waitFor();
    assert.equal(await adjust("縮小").isDisabled(), true);
    const value = name => tools.getByLabel(name + "の現在値").textContent();
    const preview = page.locator("video[aria-label='スコープのライブプレビュー']");
    await adjust("拡大").click();
    await adjust("明るくする").click();
    assert.equal(await value("ズーム"), hardware ? "125" : "1.5倍");
    assert.equal((await page.getByTestId("live-zoom").innerText()).trim(),hardware?"カメラ設定値 125":"デジタル 1.5倍");
    assert.equal(await value("明るさ"), hardware ? "13" : "110%");
    if (hardware) {
      assert.deepEqual(await page.evaluate(() => window.adjustments), [{zoom:125}, {brightness:13}]);
    } else {
      assert.equal(await preview.evaluate(v => v.style.objectFit), "fill");
      assert.equal(await preview.evaluate(v => v.style.filter), "brightness(1.1)");
      for (let i=0; i<3; i++) await adjust("拡大").click();
      assert.equal(await adjust("拡大").isDisabled(), true);
      assert.equal(await value("ズーム"), "3.0倍");
      await adjust("縮小").click();
      assert.equal(await page.locator("#cap-zoom").inputValue(), "2.5");
      await page.locator("#cap-zoom").evaluate(input => {
        input.valueAsNumber = 1.7;
        input.dispatchEvent(new Event("input", {bubbles:true}));
      });
      await tools.getByText("1.7倍", {exact:true}).waitFor();
      // 枠の中に見えている範囲が、そのまま静止画になることも確認する。
      const expected = await preview.evaluate(v => {
        const box = v.parentElement;
        return [Math.round(v.videoWidth * Math.min(1, box.clientWidth / parseFloat(v.style.width))),
          Math.round(v.videoHeight * Math.min(1, box.clientHeight / parseFloat(v.style.height)))];
      });
      await button("撮影する（あと5枚）").click();
      const photo = page.getByAltText("観察画像 1", {exact:true});
      await photo.waitFor();
      const actual = await photo.evaluate(async img => {
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
      });
      assert.deepEqual(actual, expected);
      assert.ok(actual[0] < 640 || actual[1] < 480);
      console.log("toolbar capture passed", actual);
    }
    await adjust("ズームを戻す").click();
    assert.equal(await value("ズーム"), hardware ? "100" : "1.0倍");
    assert.equal(await page.getByTestId("live-zoom").count(),0);
    assert.equal(await value("明るさ"), hardware ? "13" : "110%");
    assert.equal(await preview.evaluate(v => v.style.objectFit), "");
    await adjust("暗くする").click();
    assert.equal(await value("明るさ"), hardware ? "0" : "100%");
    await button("カメラを止める").click();
    assert.equal(await adjust("拡大").isDisabled(), true);
    console.log("camera toolbar passed", hardware ? "hardware steps" : "digital zoom, limits, sync, brightness");
  };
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
        const checked = new Set();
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
          await tools.waitFor();
          if (role === "admin" && !checked.has(target)) {
            await checkToolbar(target, mode);
            checked.add(target);
          }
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
  await button("お客様を登録する").click();
  const form=page.getByLabel("お客様の登録",{exact:true});
  const birthday=form.getByLabel("生年月日",{exact:true});
  assert.equal(await birthday.getAttribute("inputmode"),"numeric");
  await form.getByLabel("お名前",{exact:true}).fill("確認 花子");
  const kana=form.getByLabel("ふりがな",{exact:true});
  await kana.fill("カクニン ハナコ");
  await birthday.fill("19840229");
  assert.equal(await kana.inputValue(),"かくにん はなこ");
  await form.getByText("1984年2月29日",{exact:true}).waitFor();
  await page.setViewportSize({width:360,height:800});
  assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"registration overflow");
  await birthday.fill("19830229");
  await form.getByRole("button",{name:"登録する",exact:true}).click();
  await form.getByRole("alert").waitFor();
  await birthday.fill("１９８４０２２９");
  await form.getByRole("button",{name:"登録する",exact:true}).click();
  const info=page.getByLabel("基本情報",{exact:true});
  await info.getByText("かくにん はなこ",{exact:true}).waitFor();
  await info.getByText(/1984\/02\/29/).waitFor();
  await button("基本情報を編集").click();
  assert.equal(await info.getByLabel("生年月日",{exact:true}).inputValue(),"19840229");
  await info.getByLabel("生年月日",{exact:true}).fill("1984/3/1");
  await info.getByRole("button",{name:"保存する",exact:true}).click();
  await info.getByText(/1984\/03\/01/).waitFor();
  await button("顧客カルテの一覧に戻る").click();
  await page.setViewportSize({width:820,height:1180});
  await page.getByLabel("お客様を探す").fill("カクニン ハナコ");
  await button("検索").click();
  await page.getByRole("button",{name:/確認.*花子.*のカルテを開く/}).first().click();
  await info.getByText(/1984\/03\/01/).waitFor();
  await info.getByText("かくにん はなこ",{exact:true}).waitFor();
  await button("顧客カルテの一覧に戻る").click();
  console.log("birthday and kana registration, search, edit, reopen passed");
  await page.getByLabel("お客様を探す").fill("山田");
  await button("検索").click();
  const customer = page.getByRole("button",{name:/山田.*のカルテを開く/}).first();
  await customer.click();
  await button("顧客カルテの一覧に戻る").click();
  await heading("顧客カルテ");
  await open("検査をはじめる");
  await heading("検査をはじめる");
  await page.setViewportSize({width:1366, height:900});
  const photoModes = page.getByRole("group", {name:"写真の撮り方"});
  const choosePhoto = name => photoModes.getByRole("button", {name, exact:true});
  const guideZoom = () => tools.getByLabel("ズームの現在値").textContent();
  const pic = n => page.getByAltText("観察画像 "+n, {exact:true});
  const checkPhoto = async (n,w,h) => {
    await pic(n).waitFor();
    assert.equal((await page.getByTestId("shot-zoom").nth(n-1).innerText()).trim(), "ズーム "+Math.round(640/w)+"倍");
    assert.deepEqual(await pic(n).evaluate(async img=>{
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }),[w,h]);
  };
  await installCamera(false);
  assert.equal(await choosePhoto("ガイド撮影").getAttribute("aria-pressed"), "true");
  await button("カメラを開始").click();
  const prompt = page.getByTestId("photo-prompt");
  await prompt.waitFor();
  for (const [n,z] of [[1,1],[2,1],[3,2],[4,3],[5,3]]) {
    assert.equal(await guideZoom(),z+".0倍");
    assert.ok((await prompt.innerText()).includes(n+"枚目 / 5"));
    await button("撮影する（あと"+(6-n)+"枚）").click();
    await checkPhoto(n,Math.round(640/z),Math.round(480/z));
  }
  assert.equal(await guideZoom(),"1.0倍");
  assert.match(await prompt.innerText(),/写真5枚完了/);
  await button("画像 3 を削除").click();
  assert.equal(await guideZoom(),"2.0倍");
  // 削除直後は4枚目が仮に3番。JPEGの保存が終わり再び5枚揃ってから順番と倍率を照合。
  await button("撮影する（あと1枚）").click();
  await checkPhoto(5,213,160);
  await checkPhoto(3,320,240);
  await checkPhoto(4,213,160);
  assert.equal(await guideZoom(),"1.0倍");
  for(let i=5;i>=1;i--) await button("画像 "+i+" を削除").click();
  await button("カメラを止める").click();
  console.log("guided capture passed: 1/1/2/3/3, exact field, retake, return to 1");
  await installCamera(true);
  await button("カメラを開始").click();
  await prompt.waitFor();
  await choosePhoto("全自動").click();
  const begin=button("自動撮影を開始");
  const countdown=page.getByTestId("photo-countdown");
  await begin.click();
  assert.match(await countdown.innerText(),/2/);
  await button("撮影を停止").click();
  await countdown.waitFor({state:"detached"});
  await page.waitForTimeout(2100);
  assert.equal(await pic(1).count(),0);
  await begin.click();
  await countdown.filter({hasText:"1"}).waitFor();
  assert.equal(await pic(1).count(),0);
  await checkPhoto(1,640,480);
  await button("自動撮影を停止").click();
  await begin.click();
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await begin.waitFor();
  await begin.click();
  await button("測り方ガイド").click();
  await countdown.waitFor({state:"detached"});
  await page.getByRole("dialog",{name:"測り方ガイド"}).getByRole("button",{name:"閉じる"}).click();
  assert.equal(await pic(2).count(),0);
  await begin.click();
  await checkPhoto(2,640,480);
  await checkPhoto(3,320,240);
  await checkPhoto(4,213,160);
  await checkPhoto(5,213,160);
  assert.equal(await guideZoom(),"1.0倍");
  assert.equal(await countdown.count(),0);
  assert.equal(await page.getByRole("img",{name:/^観察画像 [0-9]$/}).count(),5);
  assert.equal(await page.evaluate(()=>window.adjustments.some(x=>"zoom" in x)),false);
  for(let i=5;i>=1;i--) await button("画像 "+i+" を削除").click();
  await begin.click();
  await button("カメラを止める").click();
  await countdown.waitFor({state:"detached"});
  await choosePhoto("手動").click();
  console.log("auto shutter passed: countdown, pause, resume, blur, five frames, camera stop");
  await checkCamera(false);
  await checkCamera(true);
  await button("検査履歴に戻る").click();
  await heading("検査履歴");
  await page.locator("main").getByRole("button",{name:"検査をはじめる",exact:true}).click();
  await button("研究").click();
  await heading("検査をはじめる");
  for (const target of ["肌", "頭皮"]) {
    await button(target).click();
    await heading(target + "の検査");
    assert.equal(await photoModes.count(),0);
  }
  await open("検査履歴");
  await heading("検査履歴");
  console.log("navigation check passed");

  // 本数を数えないまま保存して編集画面を開いても、撮影した写真ごとの倍率が残る。
  await button("血管").click();
  await button("一般").click();
  await open("検査をはじめる");
  await heading("検査をはじめる");
  await page.getByLabel("お客様を探す").fill("鈴木");
  await page.getByRole("button",{name:/鈴木.*を選ぶ/}).first().click();
  await button("同意をもらう").click();
  await button("同意する").click();
  await page.getByTestId("consent-status").filter({hasText:"同意済み"}).waitFor();
  await installCamera(false);
  await choosePhoto("ガイド撮影").click();
  await button("カメラを開始").click();
  await prompt.waitFor();
  const zooms=[1,1,2,3,3];
  for(const [i,z] of zooms.entries()){
    await button("撮影する（あと"+(5-i)+"枚）").click();
    await checkPhoto(i+1,Math.round(640/z),Math.round(480/z));
  }
  await button("カメラを止める").click();
  await button("下書き保存して確認する").click();
  const choiceScreen=page.getByTestId("report-review");
  const partialButton=button("確認できた項目だけでレポートを作成");
  await choiceScreen.waitFor();
  await page.getByText("下書き保存済み",{exact:true}).waitFor();
  assert.equal(await page.locator("#report-print").count(),0);
  assert.equal(await page.getByTestId("delivery-box").count(),0);
  const meaning=choiceScreen.getByText("6項目の見方を確認する",{exact:true});
  await meaning.click();
  assert.equal(await choiceScreen.locator(".rv-meaning dt").count(),6);
  assert.equal(await choiceScreen.locator(".rv-meaning .six-examples:visible").count(),2);
  await meaning.click();
  await button("写真を再読み込みして評価する").click();
  await page.getByTestId("staff-retry").filter({hasText:"再読み込み完了　5 / 5枚"}).waitFor({timeout:25000});
  const savedZoom=page.getByTestId("registered-zoom");
  await savedZoom.first().waitFor();
  assert.deepEqual((await savedZoom.allTextContents()).map(x=>x.trim()),zooms.map(x=>"ズーム "+x+"倍"));
  await open("検査履歴");
  await heading("検査履歴");
  console.log("saved photo zoom labels passed: all five, no counts");

  // 架空の顧客・解析結果を使い、2回の撮影から保存、照合画像、印刷、前回比較まで確認。
  await page.evaluate(() => sessionStorage.setItem("preview-salon-ai",
    JSON.stringify({"salon-1":{provider:"openai", keys:{openai:true}}})));
  await page.reload();
  await heading("検査履歴");
  await button("血管").click();
  const picture = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width=800;
    c.height=450;
    const ctx = c.getContext("2d");
    ctx.fillStyle="rgb(140,150,165)";
    ctx.fillRect(0,0,800,450);
    ctx.fillStyle="rgb(125,70,130)";
    for(let x=100;x<=700;x+=100) {
      ctx.beginPath();
      ctx.roundRect(x-7,120,15,180,7);
      ctx.fill();
    }
    ctx.fillStyle="black";
    ctx.fillRect(217,50,367,2);
    return c.toDataURL().split(",")[1];
  });
  for (const mode of ["一般","研究"]) {
    await button(mode).click();
    await open("検査をはじめる");
    await heading("検査をはじめる");
    await page.getByLabel("お客様を探す").fill("鈴木");
    await page.getByRole("button",{name:/鈴木.*を選ぶ/}).first().click();
    if (mode === "一般") {
      await button("同意をもらう").click();
      await button("同意する").click();
    }
    await page.getByTestId("consent-status").filter({hasText:"同意済み"}).waitFor();
    await page.locator('input[accept="image/*"]').first().setInputFiles({
      name:"loops.png",mimeType:"image/png",buffer:Buffer.from(picture,"base64"),
    });
    await page.getByTestId("field-row").filter({hasText:"先端候補 3本"}).waitFor();
    if (mode === "研究") {
      const guide=page.getByTestId("field-guide");
      await guide.locator("summary").click();
      await installCamera(false);
      await button("カメラを開始").click();
      await button("カメラを止める").waitFor();
      await button("カメラに重ねる").click();
      const overlay=page.getByTestId("scope-overlay");
      await overlay.waitFor();
      assert.equal(await overlay.evaluate(img=>img.style.opacity),"0.35");
      await guide.locator('input[type="range"]').fill("55");
      assert.equal(await overlay.evaluate(img=>img.style.opacity),"0.55");
      await button("カメラを止める").click();
      await overlay.waitFor({state:"detached"});
      await guide.getByLabel("今回の画像1と同じ場所").selectOption({index:1});
      await guide.locator("summary").filter({hasText:"1組"}).click();
      await page.getByRole("button",{name:/画像1.*の本数を数える/}).click();
      await button("この結果を記録する").click();
      await page.getByTestId("field-summary").filter({hasText:"3 本/mm"}).waitFor();
    }
    await page.getByRole("button",{name:mode === "一般" ? /^AI解析をする/ : /^AIに判定させる/}).click();
    await page.getByText(/まっすぐなヘアピン型がそろって並んでいます/).first().waitFor();
    await button("下書き保存して確認する").click();
    const report = page.locator("#report-print");
    await choiceScreen.waitFor();
    assert.equal(await report.count(),0);
    assert.equal(await page.getByTestId("delivery-box").count(),0);
    assert.match(await choiceScreen.innerText(),/血流の速さ・流れの安定性/);
    if(mode==="一般"){
      await page.setViewportSize({width:360,height:800});
      assert.ok(await choiceScreen.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.setViewportSize({width:1366,height:900});
      await button("写真を再読み込みして評価する").click();
      const photoReview=page.getByTestId("staff-retry");
      await photoReview.filter({hasText:"再読み込み完了　1 / 1枚"}).waitFor();
      await button("もう一度読み込む").click();
      await button("本数・幅・間隔を確認").click();
      await page.getByTestId("field-row").filter({hasText:"先端候補 3本"}).waitFor();
      await button("保存して6項目を再確認").click();
      await choiceScreen.waitFor();
      assert.match(await choiceScreen.innerText(),/血管の本数/);
      assert.equal(await report.count(),0);
      console.log("saved photos reloaded, candidates not counted until confirmed");
    }
    await partialButton.click();
    const reader=page.locator("#scope-reader");
    await reader.locator(".tp-before tbody").waitFor();
    assert.equal(await reader.locator(".tp-sheet").count(),3);
    await button("研究データ").click();
    const library=page.getByRole("dialog",{name:"研究データ"});
    await library.getByRole("button",{name:"文献を探す"}).click();
    assert.equal(await library.locator(".ns-studies li").count(),8);
    await library.locator("select").selectOption("");
    assert.equal(await library.locator(".ns-studies li").count(),50);
    await library.getByRole("searchbox").fill("暗算");
    assert.ok(await library.locator(".ns-studies li").count()>=2);
    await library.getByRole("button",{name:"写真で見る15タイプ"}).click();
    assert.equal(await library.locator(".ns-gallery button").count(),15);
    for(const width of [360,1100]){
      await page.setViewportSize({width,height:820});
      await library.locator(".ns-gallery button").nth(1).click();
      await library.locator(".ns-detail img").evaluate(img=>img.decode());
      assert.equal(await library.locator("dt").count(),4);
      assert.ok(await library.locator(".ns-body").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      await library.getByRole("button",{name:"一覧に戻る"}).click();
    }
    await page.keyboard.press("Escape");
    await library.waitFor({state:"detached"});
    console.log("50 literature records and 15 photographs passed",mode);
    assert.equal(await reader.locator(".tp-before tbody tr").count(),6);
    assert.equal(await report.count(),0);
    for (const width of [360,820,1366]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await reader.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"three-page reader overflow "+width);
    }
    for(const [label,sheet] of [["1 結果","tp-top"],["2 理由と対策","tp-detail"],["3 比較","tp-before"]]){
      await button(label).click();
      assert.ok(await reader.locator("."+sheet+" h1").evaluate(el=>el===document.activeElement),label);
    }
    await button("全文を見る").click();
    await report.waitFor();
    await button("3ページ版に戻る").click();
    await reader.waitFor();
    await button("全文を見る").click();
    console.log("default three-page view, table, responsive widths and full report toggle passed",mode);
    const matches = report.getByTestId("pattern-evidence");
    const results=report.getByTestId("six-results");
    await results.waitFor();
    const observations=await results.locator("[data-item]").evaluateAll(rows=>rows.map(row=>row.dataset.item));
    assert.ok(observations.includes("shape"));
    assert.equal(await report.getByTestId("density-outlook").count(),Number(observations.includes("count")));
    assert.equal(await results.locator(".six-note").count(),observations.length);
    assert.equal(await results.locator("[data-item] .six-why").count(),observations.length);
    assert.equal(await results.locator("[data-item] .six-impact").count(),observations.length);
    assert.equal(await results.locator("[data-item] .six-next").count(),observations.length);
    assert.equal(await report.locator(".rv-meaning").count(),0);
    assert.equal(observations.includes("count"),mode==="研究");
    assert.equal(observations.includes("speed"),false);
    assert.equal(observations.includes("stability"),false);
    assert.doesNotMatch(await results.innerText(),/未測定|測定不能|評価でき|総合評価|スタッフ用|撮り直し/);
    await page.getByTestId("staff-report-check").filter({hasText:"未確認の項目を見直す"}).waitFor();
    await page.getByText("下書き保存済み",{exact:true}).waitFor();
    if(mode==="一般"){
      const review=page.getByRole("dialog",{name:"未記録の項目を確認"});
      const delivery=page.getByTestId("delivery-box");
      await button("レポートのお渡し").click();
      assert.equal(await delivery.getByText(/LINE/).count(),0);
      assert.equal(await delivery.getByTestId("report-qr").count(),0);
      await button("メールで送る").click();
      const address=delivery.getByLabel("送信先メールアドレス");
      await address.fill("preview@example.org,other@example.org");
      assert.equal(await button("確定して閲覧リンクを発行").isDisabled(),true);
      await address.fill("preview@example.org");
      await button("確定して閲覧リンクを発行").click();
      await review.locator("strong").filter({hasText:"本数"}).waitFor();
      assert.match(await review.innerText(),/血流の速さ・流れの安定性/);
      await review.getByRole("button",{name:"戻って確認する"}).click();
      await button("QRコードで渡す").click();
      await button("レポートを確定してQRを表示").click();
      await review.locator("strong").filter({hasText:"本数"}).waitFor();
      assert.match(await review.innerText(),/血流の速さ・流れの安定性/);
      await review.getByRole("button",{name:"戻って確認する"}).click();
      await button("印刷して渡す").click();
      await button("印刷・PDF保存").click();
      assert.equal(await review.isVisible(),false);
      await page.getByRole("dialog",{name:"印刷するレポートを選択"}).getByRole("button",{name:"閉じる"}).click();
      await page.getByText("下書き保存済み",{exact:true}).waitFor();
    }
    assert.equal(await report.getByTestId("ingredient-sheet").locator("article").count(),4);
    assert.equal(await report.getByTestId("shape-symptom").count(),28);
    assert.match(await report.locator('[data-code="tissue_proliferation"].rp-entry').innerText(),/階段/);
    assert.match(await report.locator('[data-code="capillary_loss"].rp-entry').innerText(),/傷が治りにくい/);
    await button("測り方ガイド").click();
    const guideDialog=page.getByRole("dialog",{name:"測り方ガイド"});
    await guideDialog.waitFor();
    assert.equal(await guideDialog.locator("li").count(),6);
    await page.emulateMedia({media:"print"});
    assert.equal(await report.isVisible(),false);
    assert.ok(await guideDialog.isVisible());
    assert.ok(await guideDialog.locator(".measure-sheet li").last().isVisible());
    const guidePdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal((guidePdf.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length,1,"staff sheet only");
    await page.emulateMedia({media:"screen"});
    await guideDialog.getByRole("button",{name:"閉じる"}).click();
    await guideDialog.waitFor({state:"detached"});
    assert.equal(await report.getByTestId("measurement-row").count(),mode==="研究"?4:0);
    assert.equal((await report.locator("h2").first().innerText()).trim(),"今回の結果");
    assert.ok(await report.getByTestId("grade-basis").evaluate(el=>!!(document.querySelector("#report-print [data-testid='six-results']").compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)));
    for(const width of [360,820,1280]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await report.getByTestId("visit-overview").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"patient summary overflow "+width);
      assert.ok(await results.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"results overflow "+width);
    }
    await matches.nth(1).waitFor();
    assert.equal(await matches.count(), 2);
    const topNumbers=await report.getByTestId("pattern-numbers").locator("li b").allTextContents();
    const diagramNumbers=await matches.locator(".rp-pattern-caption b").allTextContents();
    assert.equal(topNumbers.length,2);
    assert.deepEqual([...diagramNumbers].sort(),[...topNumbers].sort());
    assert.ok(topNumbers.includes("No.1"));
    const checkPatternNumbers=async()=>{
      const print=page.locator("#scope-digest");
      assert.deepEqual(await print.locator(".rp-one .rp-numbers li b").allTextContents(),topNumbers);
      assert.deepEqual(await print.locator(".rp-three .rp-numbered-diagram figcaption").allTextContents(),topNumbers.map(n=>"模式図　"+n));
      assert.deepEqual((await print.locator(".rp-entry[data-seen=true] .rp-shape b span").allTextContents()).sort(),[...topNumbers].sort());
    };
    assert.equal(await report.getByTestId("pattern-location").count(), 2);
    if(mode==="一般") {
      assert.doesNotMatch(await report.innerText(),/先端候補 3本|AIの確信度/);
      assert.match(await report.innerText(),/次にすること|受診のときに/);
    } else assert.match(await report.innerText(), /数えた本数 3本/);
    if(mode === "研究") await report.getByRole("heading",{name:/前回との比較/}).waitFor();
    for (const media of ["screen","print"]) {
      await page.emulateMedia({media});
      // 代表の順番は形の優先度で変わる。照合元の番号ごとに両方の座標を検証する。
      for (const [number,x,y] of [["No.1",0.35,0.45],["No.15",0.62,0.50]]) {
        const match = matches.filter({has:page.locator(".rp-pattern-caption").getByText(number,{exact:true})});
        assert.equal(await match.count(),1,mode+" "+media+" "+number);
        const image = match.locator("img");
        await image.evaluate(img=>img.decode());
        const box = await image.boundingBox();
        const ring = await match.getByTestId("pattern-location").boundingBox();
        assert.ok(box.width>60 && Math.abs((ring.x+ring.width/2-box.x)/box.width-x)<0.01, mode+" "+media+" "+number+" x");
        assert.ok(box.height>40 && Math.abs((ring.y+ring.height/2-box.y)/box.height-y)<0.01, mode+" "+media+" "+number+" y");
      }
    }
    await page.emulateMedia({media:"screen"});
    if (mode === "研究") {
      const view = report.getByTestId("scope-viewer");
      await view.waitFor();
      await report.getByTestId("three-visits").waitFor();
      await report.getByText("撮影位置を確認済み",{exact:false}).first().waitFor();
      console.log("previous overlay, confirmation and three visits passed");
      await button("スライダーで比較").click();
      await page.getByLabel("前回と今回の境目").fill("62");
      await button("比較画像を拡大").click();
      await view.getByText("1.5倍",{exact:true}).waitFor();
      assert.equal((await view.getByTestId("display-zoom").innerText()).trim(),"表示 1.5倍");
      await page.emulateMedia({media:"print"});
      assert.ok(await view.getByTestId("display-zoom").isVisible());
      assert.ok(await view.locator(".sv-move").first().evaluate(el=>getComputedStyle(el).transform!=="none"));
      await page.emulateMedia({media:"screen"});
      await button("左右に並べる").click();
      const panes = view.getByTestId("scope-pane");
      assert.equal(await panes.count(),2);
      const rect = await panes.first().boundingBox();
      await panes.first().scrollIntoViewIfNeeded();
      const box = await panes.first().boundingBox();
      await page.mouse.move(box.x+box.width/2, box.y+box.height/2);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width/2+24, box.y+box.height/2+12,{steps:5});
      await page.mouse.up();
      const positions = await view.locator(".sv-move").evaluateAll(nodes=>nodes.map(el=>el.style.transform));
      assert.equal(positions[0],positions[1]);
      assert.ok(!positions[0].startsWith("translate(0%, 0%)") && rect.width>0);
      await report.getByRole("button",{name:/^No.1 正常$/}).click();
      assert.equal(await view.getByTestId("matched-point").count(),2);
      for(const width of [360,820,1366]){
        await page.setViewportSize({width,height:900});
        assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"comparison overflow "+width);
        const marker = await view.getByTestId("matched-point").last().boundingBox();
        const photo = await panes.last().locator("img").boundingBox();
        assert.ok(Math.abs((marker.x+marker.width/2-photo.x)/photo.width-.35)<.015);
        assert.ok(Math.abs((marker.y+marker.height/2-photo.y)/photo.height-.45)<.015);
      }
      await page.evaluate(()=>{window.print=()=>{window.printed=true}});
      await button("レポートのお渡し").click();
      await button("印刷して渡す").click();
      const choosePrint=async()=>{
        await page.evaluate(()=>{window.printed=false});
        await button("印刷・PDF保存").click();
      const pending=page.getByRole("dialog",{name:"未記録の項目を確認"});
      if(await pending.isVisible())await pending.getByRole("button",{name:"この内容で印刷・PDF保存に進む"}).click();
        const box=page.getByRole("dialog",{name:"印刷するレポートを選択"});
        await box.waitFor();
        assert.equal(await box.locator("button").count(),5);
        assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        return box;
      };
      const chooser=await choosePrint();
      await chooser.getByRole("button",{name:"閉じる"}).click();
      assert.equal(await page.evaluate(()=>window.printed),false);
      await choosePrint();
      await button("比較版を印刷（A4・3ページ）").click();
      await page.waitForFunction(()=>window.printed);
      await page.emulateMedia({media:"print"});
      const shortReport=page.locator("#scope-digest");
      await shortReport.waitFor();
      assert.equal(await shortReport.locator(".digest-page").count(),3);
      assert.deepEqual(await shortReport.locator(".tp-before tbody th").allTextContents(),
        ["血管の本数","血管の形","折り返しの幅","血管の分布バランス","血流の速さ","流れの安定性"]);
      assert.ok(await shortReport.locator(".tp-before").getByRole("columnheader",{name:"前回の結果"}).isVisible());
      assert.equal(await shortReport.locator(".tp-pair img").count(),2);
      assert.match(await page.title(),/_3P$/);
      const shortPdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
      assert.equal((shortPdf.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length,3,"three-page PDF");
      await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
      await shortReport.waitFor({state:"detached"});
      await page.emulateMedia({media:"screen"});
      await choosePrint();
      // 写真が1枚だけ読み込めない場合、白紙で印刷せず、選び直せる。
      await page.evaluate(()=>{
        const decode=HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode=function(){
          if(this.closest("#scope-digest")){
            HTMLImageElement.prototype.decode=decode;
            Object.defineProperty(this,"naturalWidth",{value:0});
            return Promise.reject(new Error("test image"));
          }
          return decode.call(this);
        };
      });
      await button("要約版を印刷（A4・5ページ）").click();
      await chooser.getByRole("alert").waitFor();
      assert.equal(await page.evaluate(()=>window.printed),false);
      await page.locator("#scope-digest").waitFor({state:"detached"});
      await button("要約版を印刷（A4・5ページ）").click();
      await page.waitForFunction(()=>window.printed);
      await page.emulateMedia({media:"print"});
      await page.locator("#scope-digest").waitFor();
      assert.equal(await page.locator("#scope-digest .digest-page").count(),5);
      await checkPatternNumbers();
      assert.equal(await page.locator("#scope-digest .rp-one .advice-end").count(),0);
      assert.equal(await page.locator("#scope-digest .rp-three .advice-end").count(),await report.locator(".advice-end").count());
      assert.equal(await page.locator("#scope-digest .ingredient-note").count(),1);
      const ingredientNote = await page.locator("#scope-digest .ingredient-note").textContent();
      assert.doesNotMatch(ingredientNote,/ゼアキサンチン|黄斑|AREDS|サプリ/);
      assert.ok(ingredientNote.includes("身近な食品と含まれる成分"));
      for(const [food,component] of [["さば","オメガ3"],["オートミール","オーツ麦β-グルカン"],["純ココア","カカオフラバノール"]]) {
        assert.ok(ingredientNote.includes(food) && ingredientNote.indexOf(food)<ingredientNote.indexOf(component));
      }
      for (const name of ["オメガ3","カカオフラバノール","オーツ麦β-グルカン","セイロンシナモン"]) assert.ok(ingredientNote.includes(name));
      assert.equal(await page.locator("#scope-digest .measure-sheet").count(),0);
      assert.deepEqual(await page.locator("#scope-digest .six-compact [data-item]").evaluateAll(rows=>rows.map(row=>row.dataset.item)),observations);
      assert.doesNotMatch(await page.locator("#scope-digest").innerText(),/150人|68人|詳細確認/);
      assert.equal(await page.locator("#scope-digest .rp-three .rp-blank").count(),0);
    assert.equal(await page.locator("#scope-digest .rp-three article").count(),await report.locator(".rp-focus li").count());
      for(const root of ["#scope-digest","#report-print"]){
        assert.equal(await page.locator(root+" .rp-sheet").count(),2);
        assert.equal(await page.locator(root+" .rp-entry svg.rp-drawing").count(),28);
        assert.equal(await page.locator(root+" .rp-entry .rp-key-icon svg").count(),69);
        assert.equal(await page.locator(root+" .rp-sheet .rp-legend .rp-key-icon").count(),6);
        assert.ok(await page.locator(root+" .rp-entry").evaluateAll(entries=>entries.every(entry=>{
          const labels=Array.from(entry.querySelectorAll(".rp-point [data-kind]"),el=>el.dataset.kind);
          return labels.includes("general") && labels.length>=2 && labels.length<=3 && new Set(labels).size===labels.length;
        })),"each diagram has two or three separate explanations");
        assert.equal(await page.locator(root+" .rp-sheet .digest-head :is(img,svg)").count(),0);
        for(const body of await page.locator(root+" .rp-sheet").allTextContents()){
          assert.match(body,/参考資料　毛細血管の28型/);
          assert.doesNotMatch(body,/メディプロ|MEDIPRO|Ｎ血流スコープ/i);
        }
      }
      assert.deepEqual(await page.locator("#scope-digest .rp-entry").evaluateAll(rows=>rows.filter(row=>row.scrollHeight>row.clientHeight+1).map(row=>[row.dataset.code,row.scrollHeight,row.clientHeight])),[],"appendix rows fit");
      assert.equal(await page.locator("#scope-digest .six-compact dt").count(),observations.length);
      assert.equal(await page.locator("#scope-digest [data-testid=digest-count-meaning]").count(),Number(observations.includes("count")));
      assert.equal(await page.locator("#scope-digest .six-compact .six-note").count(),observations.length);
      assert.equal(await page.locator("#scope-digest .six-compact .six-why").count(),observations.length);
      assert.equal(await page.locator("#scope-digest .six-compact .six-impact").count(),observations.length);
      assert.equal(await page.locator("#scope-digest .six-compact .six-next").count(),observations.length);
      assert.doesNotMatch(await page.locator("#scope-digest .six-compact").innerText(),/スタッフ用|レベル|未測定|未記録|測定不能|総合評価/);
      console.log("digest layout",await page.locator(".digest-page").evaluateAll(pages=>pages.map(s=>s.clientHeight)));
      assert.equal(await report.isVisible(),false);
            assert.match(await page.title(),/^毛細血管観察レポート_\d{8}_\d{4}_5P$/);
    const pdf = await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length;
      assert.equal(pages,5,"digest PDF page count");
      await page.evaluate(()=>{window.dispatchEvent(new Event("afterprint"));});
      await page.locator("#scope-digest").waitFor({state:"detached"});
      await page.emulateMedia({media:"screen"});
      await choosePrint();
      await button("解説版を印刷（A4・7ページ）").click();
      await page.waitForFunction(()=>window.printed);
      await page.emulateMedia({media:"print"});
      const extended=page.locator("#scope-digest");
      await extended.waitFor();
      assert.equal(await extended.locator(".digest-page").count(),7);
      await checkPatternNumbers();
      const heads=await extended.locator(".digest-head span").allTextContents();
      assert.deepEqual(heads.map(x=>x.trim().slice(-5)),["1 / 7","2 / 7","3 / 7","4 / 7","5 / 7","6 / 7","7 / 7"]);
      assert.deepEqual(await extended.locator(".rp-measurements [data-item]").evaluateAll(rows=>rows.map(row=>row.dataset.item)),observations);
      assert.equal(await extended.locator(".rp-measurements .six-note").count(),observations.length);
      assert.equal(await extended.locator(".rp-measurements .six-why").count(),observations.length);
      assert.equal(await extended.locator(".rp-measurements .six-impact").count(),observations.length);
      assert.equal(await extended.locator(".rp-measurements .six-next").count(),observations.length);
      assert.equal(await extended.locator(".rp-food .ingredient-sheet article").count(),4);
      assert.equal(await extended.locator(".ingredient-note,.measure-sheet").count(),0);
      assert.equal(await extended.locator(".rp-sheet .rp-entry svg.rp-drawing").count(),28);
      assert.equal(await extended.locator(".rp-entry .rp-key-icon svg").count(),69);
      assert.equal(await extended.locator(".rp-legend .rp-key-icon").count(),6);
      assert.equal(await extended.locator(".rp-sheet .digest-head :is(svg,img)").count(),0);
      for(const body of await extended.locator(".rp-sheet").allTextContents())assert.doesNotMatch(body,/メディプロ|MEDIPRO|Ｎ血流スコープ/i);
      assert.ok(await extended.locator(".rp-entry").evaluateAll(rows=>rows.every(row=>row.scrollHeight<=row.clientHeight+1)),"seven-page appendix fits");
      assert.equal(await extended.locator(".advice-end").count(),await report.locator(".advice-end").count());
      assert.equal(await report.isVisible(),false);
      const pdf7=await page.pdf({preferCSSPageSize:true,printBackground:true});
      assert.equal((pdf7.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length,7,"seven-page print");
      await page.evaluate(()=>{window.dispatchEvent(new Event("afterprint"));});
      await extended.waitFor({state:"detached"});
      await page.emulateMedia({media:"screen"});
      await choosePrint();
      await button("全文を印刷").click();
      await page.waitForFunction(()=>window.printed);
      await page.emulateMedia({media:"print"});
      assert.equal(await page.locator("html").getAttribute("data-print"),"large");
      assert.equal(await report.isVisible(),true);
      assert.equal(await extended.count(),0);
      assert.equal(await report.locator(".rp-entry").count(),28);
      assert.equal(await report.locator(".six-items .six-why").count(),observations.length);
      assert.equal(await report.locator(".six-items .six-impact").count(),observations.length);
      assert.equal(await report.locator(".six-items .six-next").count(),observations.length);
      assert.ok(await report.locator(".six-items").evaluate(list=>Array.from(list.children).every(row=>row.clientWidth>=list.clientWidth-2)),"full report keeps one item per row");
      await page.evaluate(()=>{window.dispatchEvent(new Event("afterprint"));});
      await page.emulateMedia({media:"screen"});
      console.log("comparison drag, zoom, wipe, cancel, 28-pattern positions, matching numbers at top/diagram/appendix and 5 / 7 / full print passed");
      await button("編集する").click();
      await page.evaluate(() => {
        const answer = {configured:true,quality:"partial",candidates:[
          {code:"normal",confidence:"medium",reason:"再解析で中央の折り返しを確認",location:{x:52,y:64}},
        ]};
        window.__AI_FIXTURE__ = {analyzeImagePatterns:{standard:answer,pro:answer}};
      });
      await page.getByRole("button",{name:/^AIに判定させる/}).click();
      await page.getByText(/再解析で中央の折り返しを確認/).first().waitFor();
      await button("変更を保存する").click();
      await partialButton.click();
      await button("全文を見る").click();
      await matches.filter({hasText:"再解析で中央の折り返しを確認"}).waitFor();
      assert.equal(await matches.count(),1);
      assert.equal(await matches.getByTestId("pattern-location").evaluate(el => el.style.left), "52%");
      assert.match(await report.innerText(), /数えた本数 3本/);
      console.log("pattern flow passed re-analysis");
      // 192x96 WebM, 30 fps. Only the 16-pixel central band moves, +2 px per frame.
      await page.setViewportSize({width:1100,height:950});
      await button("編集する").click();
      await page.getByLabel("動画ファイルを設定する").setInputFiles({
        name:"moving-stripes.webm",mimeType:"video/webm",
        buffer:Buffer.from(readFileSync("scripts/flow-sample.webm.b64","utf8"),"base64"),
      });
      await button("動画ファイルで差し替える").waitFor();
      await button("変更を保存する").click();
      await page.evaluate(()=>sessionStorage.setItem("preview-flow-failure","both"));
      await choiceScreen.waitFor();
      const videoChoice=choiceScreen.getByRole("radio",{name:"動画から確認"});
      if(await videoChoice.count())await videoChoice.check();
      await button("動画を再読み込みして評価する").click();
      await page.getByText(/動画の通信が途中で止まりました/).waitFor();
      assert.ok(!(await page.getByText(/始まり側をタップ/).isVisible()));
      await page.evaluate(()=>sessionStorage.setItem("preview-flow-failure","storage"));
      await button("動画をもう一度読み込む").click();
      const frame=page.locator("canvas[aria-label^='動画の1フレーム']");
      await page.getByText(/始まり側をタップ/).waitFor();
      await frame.waitFor({state:"visible"});
      const pos=async(x,y)=>frame.evaluate((el,[x,y])=>({x:Math.floor(el.clientWidth*x),y:Math.floor(el.clientHeight*y)}),[x,y]);
      const line=async(y)=>{
        await frame.click({position:await pos(.08,y)});
        await frame.click({position:await pos(.92,y)});
        await button("血流速度と安定性を解析する").click();
        await page.locator(".ml-parts").waitFor({timeout:30000});
        console.log("flow check",await page.locator(".ml-report").last().innerText());
      };
      await page.evaluate(()=>sessionStorage.removeItem("preview-flow-failure"));
      console.log("flow retry and authenticated chunk simulation passed");
      await line(.17);
      await button("同じ動画で測る位置を選び直す").click();
      await page.getByText(/始まり側をタップ/).waitFor();
      assert.equal(await button("血流速度と安定性を解析する").isDisabled(),true);
      await line(.17);
      await button("スタッフ用に撮影の確認事項を保存する").click();
      await button("6項目を再確認する").click();
      await choiceScreen.waitFor();
      assert.match(await choiceScreen.innerText(),/血流の速さ・流れの安定性/);
      await partialButton.click();
      await button("全文を見る").click();
      await report.getByTestId("measurement-row").nth(2).filter({hasText:"レベル1"}).waitFor();
      assert.equal(await results.locator('[data-item="speed"],[data-item="stability"]').count(),0);
      await button("血流速度を測る").click();
      await page.getByText(/始まり側をタップ/).waitFor();
      await frame.waitFor({state:"visible"});
      await line(.50);
      const calibration=page.getByLabel("校正値（μm/px）");
      await calibration.fill("2");
      await button("この結果を所見に保存する").click();
      await button("6項目を再確認する").click();
      await choiceScreen.or(reader).first().waitFor();
      if(await choiceScreen.isVisible()){
        assert.doesNotMatch(await choiceScreen.locator("fieldset").innerText(),/血流の速さ|流れの安定性/);
        await partialButton.click();
      }
      await reader.getByTestId("six-results").locator('[data-item="speed"]').waitFor();
      await button("全文を見る").click();
      const levels=report.getByTestId("measurement-row");
      await levels.nth(2).filter({hasText:"レベル3"}).waitFor();
      assert.match(await levels.nth(2).innerText(),/0\.1[12] mm\/秒/);
      assert.match(await levels.nth(3).innerText(),/ばらつき/);
      assert.match(await results.locator('[data-item="speed"]').innerText(),/0\.1[12] mm\/秒/);
      assert.match(await results.locator('[data-item="stability"]').innerText(),/ばらつき/);
      console.log("flow check passed from video upload to level-only and calibrated results");
      await button("血流速度を測る").click();
      for(let pass=0;pass<3;pass++){
        await button("保存した線を呼び出す").click();
        await button("血流速度と安定性を解析する").click();
        const analysis=page.locator(".ns-replay");
        await analysis.waitFor({timeout:30000});
        assert.match(await analysis.innerText(),/同じ線で3区間とも保存値と一致しました。/);
        assert.equal((await analysis.innerText()).match(/72コマ/g)?.length,2);
        assert.equal(await page.getByText(/互換モードで再生位置/).count(),0);
      }
      await calibration.fill("3");
      assert.ok(await button("この結果を所見に保存する").isDisabled());
      await button("作成前の確認に戻る").click();
      await choiceScreen.or(reader).first().waitFor();
      if(await choiceScreen.isVisible())await partialButton.click();
      await button("全文を見る").click();
      console.log("saved line and all three interval estimates matched",mode);

    }
    if(mode==="一般"){
      const box=page.getByTestId("delivery-box");
      await box.getByRole("button",{name:"メールで送る"}).click();
      await box.getByLabel("送信先メールアドレス").fill("clinic+demo@example.org");
      await button("確定して閲覧リンクを発行").click();
      await button("この内容で確定して閲覧リンクを発行する").click();
      const mail=box.getByRole("link",{name:"メールアプリを開く"});
      const href=new URL(await mail.getAttribute("href"));
      assert.equal(href.protocol,"mailto:");
      assert.equal(decodeURIComponent(href.pathname),"clinic+demo@example.org");
      assert.match(href.searchParams.get("body"),/\/r\/rep-.*#t=preview-token-for-ui-check/);
      assert.doesNotMatch(href.searchParams.get("body"),/鈴木|美咲/);
      assert.equal(await box.getByTestId("delivery-row").count(),0);
      await page.setViewportSize({width:360,height:800});
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"delivery overflows on mobile");
      await page.setViewportSize({width:1366,height:900});
      // 架空のリンクを検査するだけ。端末のメールアプリも実際の送信も使わない。
      await mail.evaluate(el=>el.addEventListener("click",event=>event.preventDefault(),{once:true}));
      await mail.click();
      await button("送信済みとして記録する").waitFor();
      assert.equal(await box.getByTestId("delivery-row").count(),0);
      await button("送信済みとして記録する").click();
      await box.getByText("1回お渡し済み").waitFor();
      assert.doesNotMatch(await box.innerText(),/clinic\+demo/);
      console.log("email handoff passed: draft, recipient, report URL, no auto send or record, explicit history, mobile");
    }
    await open("検査履歴");
    console.log("pattern flow passed", mode);
  }
} finally {
  await browser.close();
  await server.close();
}
