// Check the native selects without submitting PDFs or calling a model.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const base = new URL(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
const sample = fileURLToPath(new URL("../public/examples/benefits-inquiries.pdf", import.meta.url));

async function check(tab, selector) {
  const field = tab.locator(selector);
  await field.waitFor();
  const failures = await field.evaluate(async el => {
    await document.fonts.ready;
    const issues = [], s = getComputedStyle(el), r = el.getBoundingClientRect();
    const right = parseFloat(s.paddingRight);
    if (document.documentElement.scrollWidth > innerWidth + 1 || r.left < 0 || r.right > innerWidth + 1)
      issues.push("horizontal overflow");
    if (s.appearance !== "none" || right < 28) issues.push("insufficient space for chevron");
    if (s.backgroundImage !== "none") {
      const inset = parseFloat(s.backgroundPositionX.match(/[\d.]+(?=px)/)?.[0]);
      if (!(inset >= 6 && inset < right - 8) || s.backgroundPositionY !== "50%")
        issues.push("chevron too close to edge or off center");
    } else {
      const icon = el.parentElement.querySelector("svg")?.getBoundingClientRect();
      if (!icon || r.right - icon.right < 6 || r.right - icon.left > right ||
          Math.abs(icon.top + icon.height / 2 - r.top - r.height / 2) > 1)
        issues.push("missing or misaligned chevron");
    }
    if (el.id === "batch-pages") {
      const heading = el.closest(".batch-row").querySelector("h2").getBoundingClientRect();
      if (heading.right + 6 > r.left && heading.bottom > r.top) issues.push("heading overlap");
    }
    if (el.id === "batch-pages" || el.id === "lb-kind") {
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = [s.fontWeight, s.fontSize, s.fontFamily].join(" ");
      for (const opt of el.options)
        if (ctx.measureText(opt.text).width > el.clientWidth - parseFloat(s.paddingLeft) - right + 1)
          issues.push("clipped option " + opt.text);
    }
    return issues;
  });
  assert.deepEqual(failures, [], selector + " at " + tab.viewportSize().width + "px: " + failures.join(", "));
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [file, width, height = 860, stacked = false] of [
    ["index.html", 1920, 1080], ["nebius.html", 2545, 2770, true], ["index.html", 1280],
    ["nebius.html", 820], ["nebius.html", 390], ["index.html", 320]
  ]) {
    const tab = await browser.newPage({ viewport: { width, height }, serviceWorkers: "block" });
    tab.setDefaultTimeout(10000);
    await tab.route("**/*", route => {
      const req = route.request();
      return req.method() === "GET" && new URL(req.url()).origin === base.origin
        ? route.continue() : route.abort();
    });
    await tab.goto(new URL(file + "#benchmark", base).href);
    await check(tab, "#batch-pages");
    await tab.hover("#batch-pages");
    await check(tab, "#batch-pages");
    await tab.click("#batch-sample");
    await tab.waitForSelector("#batch-download:enabled");
    const prompt = tab.locator("#live-prompt");
    assert(await prompt.evaluate(el => el.scrollHeight <= el.clientHeight + 1), "Sample prompt should fit");
    if (width > 740) {
      const [drop, models, task, key] = await Promise.all(
        ["#batch-drop", ".batch-sets", "#live-prompt", "#live-key"].map(sel => tab.locator(sel).boundingBox())
      );
      for (const [above, below] of [[drop, task], [models, key]]) {
        assert(Math.abs(above.x - below.x) <= 1 && Math.abs(above.width - below.width) <= 1,
          "The run form should align with the setup columns");
      }
      if (stacked) {
        assert(models.y >= drop.y + drop.height && key.y >= task.y + task.height,
          "Tall portrait setup and run controls should stack in reading order");
      } else {
        assert(Math.abs(task.y - key.y) <= 1, "The prompt and key should start on the same row");
      }
    }
    const planned = async () => parseInt(await tab.innerText("#batch-count"), 10);
    const all = await planned();
    await tab.locator("#batch-pages").press("f");
    assert.equal(await tab.inputValue("#batch-pages"), "first");
    assert.equal(await planned(), all / 2);
    await check(tab, "#batch-pages");
    await tab.goto(new URL(file + "#leaderboard/all", base).href);
    await check(tab, "#lb-kind");
    await tab.click('[data-scope="tf"]');
    for (const n of [0, 1, 2]) await tab.locator(".lb-pick").nth(n).check();
    await check(tab, "#pair-0");
    await check(tab, "#pair-1");
    await tab.goto(new URL(file + "#upload", base).href);
    await tab.setInputFiles("#pdf-file", sample);
    await check(tab, "#own-first");
    await check(tab, "#own-second");
    await tab.close();
    console.log(file, width, "dropdown checks passed");
  }
} finally {
  await browser.close();
}
