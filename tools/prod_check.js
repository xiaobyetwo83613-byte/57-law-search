// 對正式網址實跑：手機與電腦寬度，條號直跳、關鍵字、卡片、人工法規頁、離線重開。用法：BASE=https://... node tools/prod_check.js
const { chromium } = require("playwright");
const BASE = process.env.BASE || "https://57-law-search.pages.dev";
const results = [];
const ok = (name, pass, extra = "") => { results.push(pass); console.log((pass ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const text = (p) => p.evaluate(() => document.body.innerText);
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[390, 800], [900, 800], [1280, 800]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    const tag = `[${w}] `;
    await p.goto(BASE + "/"); await p.waitForTimeout(2500);
    const home = await text(p);
    ok(tag + "首頁有搜尋框與卡片", (await p.locator("input").count()) > 0 && home.includes("買方簽約後反悔不買了"));
    ok(tag + "首頁無橫向捲動", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    for (const [q, expect] of [["民法354", "第 354 條"], ["土地法34-1", "第 34-1 條"], ["經紀條例24-2", "第 24-2 條"], ["民法第249條", "第 249 條"], ["土增稅", "土地稅法"]]) {
      await p.goto(BASE + "/?q=" + encodeURIComponent(q)); await p.waitForTimeout(1500);
      ok(tag + "查詢 " + q, (await text(p)).includes(expect) || p.url().includes("/law/"), p.url().replace(BASE, ""));
    }
    for (const [q, expect] of [["定金", "民法"], ["斡旋金", ""], ["管委會", "公寓大廈"], ["非自然死亡", "不動產說明書"], ["訂金", "民法"]]) {
      await p.goto(BASE + "/?q=" + encodeURIComponent(q)); await p.waitForTimeout(1500);
      const t = await text(p);
      ok(tag + "關鍵字 " + q, t.includes(expect) && !t.includes("讀取失敗"), "");
    }
    await p.goto(BASE + "/law/" + encodeURIComponent("成屋買賣定型化契約應記載及不得記載事項") + "#" + encodeURIComponent("應12")); await p.waitForTimeout(2000);
    const top = await p.evaluate(() => { const t = document.getElementById("a-應12"); return t ? t.getBoundingClientRect().top : null; });
    ok(tag + "人工法規 應12 捲到位", top !== null && top > 0 && top < 300, String(top));
    ok(tag + "無 JS 錯誤", errs.length === 0, errs.join("|"));
    await ctx.close();
  }
  // 卡片連結全部可開
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  const p = await ctx.newPage();
  await p.goto(BASE + "/"); await p.waitForTimeout(2000);
  const n = await p.locator(".card, .sc-card, [data-card]").count();
  console.log("卡片元素數 " + n);
  const hrefs = await p.evaluate(() => [...new Set([...document.querySelectorAll("a[data-nav]")].map((a) => a.getAttribute("href")).filter((h) => h && h.startsWith("/law/")))]);
  let bad = 0;
  for (const h of hrefs) {
    await p.goto(BASE + h); await p.waitForTimeout(700);
    const t = await text(p);
    if (t.includes("找不到")) { bad++; console.log("連結找不到內容 " + decodeURIComponent(h)); }
  }
  ok("首頁法規連結皆可開（共 " + hrefs.length + "）", bad === 0);
  // 離線重開
  await p.goto(BASE + "/"); await p.waitForTimeout(2500);
  await p.goto(BASE + "/law/B0000001#354"); await p.waitForTimeout(2500);
  await ctx.setOffline(true);
  await p.reload(); await p.waitForTimeout(2500);
  ok("離線重開民法可讀", (await text(p)).includes("第 354 條"));
  await b.close();
  const fail = results.filter((x) => !x).length;
  console.log(`共 ${results.length} 項，失敗 ${fail}`);
  process.exit(fail ? 1 : 0);
})();
