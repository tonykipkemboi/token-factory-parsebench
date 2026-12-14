import { routeSources, waitForSource } from "./test-sources.mjs";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const local = pathToFileURL(
  resolve(process.env.EXPERIMENT_ROOT || "../public", "index.html"),
).href;
const server = process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/";
assert.equal(new URL(server).hostname, "127.0.0.1");
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [base, width] of [
    [server, 1332],
    [local, 360],
    [server, 768],
    [local, 390],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const issues = [];
    const screen = async (name) => {
      if (process.env.EXPERIMENT_SCREENSHOTS)
        await page.screenshot({
          path: resolve(
            process.env.EXPERIMENT_SCREENSHOTS,
            name + "-" + width + ".png",
          ),
        });
    };
    page.on("pageerror", (e) => issues.push(e.message));
    const sources = await routeSources(page, base, issues);
    page.setDefaultTimeout(6000);
    await page.goto(base + "#results/overview");
    await page.locator("a[href='#results/settings']").first().click();
    await page.waitForSelector("#experiments");
    const fit = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    const tableFit = async () => {
      await fit();
      const geometry = await page.evaluate(() => {
        const el = document.querySelector(".ex-scroll");
        const width = el.getBoundingClientRect().width;
        const aligned = [...document.querySelectorAll(".ex-stat>div")].map(
          (el) => el.offsetHeight,
        );
        const row = el.querySelector("tbody tr");
        const score = row.querySelector(".ex-value").getBoundingClientRect();
        const action = row.querySelector(".ex-open").getBoundingClientRect();
        return [
          width,
          el.scrollWidth,
          aligned[0] === aligned[1],
          score.left >= 0 && action.right <= innerWidth,
        ];
      });
      assert.ok(
        geometry[0] + 1 >= geometry[1] && geometry[2] && geometry[3],
        JSON.stringify(geometry),
      );
    };
    await tableFit();
    assert.equal(await page.locator(".ex-scroll tbody tr").count(), 11);
    assert.equal(await page.locator("#ex-retries").innerText(), "78 / 78");
    assert.equal(await page.locator(".ex-value").first().innerText(), "88.21");
    const downloaded = page.waitForEvent("download");
    await page.click("#ex-cost");
    const csv = await downloaded;
    assert.equal(csv.suggestedFilename(), "experiments-cost.csv");
    assert.match(
      await readFile(await csv.path(), "utf8"),
      /observed_usd,cache_neutral_usd/,
    );
    await screen("recovery");
    await page.locator("[data-xtab=levels]").click();
    await page.selectOption("#ex-select", "all");
    assert.equal(await page.locator(".ex-scroll tbody tr").count(), 50);
    await tableFit();
    await page.selectOption("#ex-select", "Qwen/Qwen3.8-27B");
    const medium = page
      .locator("tbody tr")
      .filter({ has: page.locator("[data-a=medium]") });
    assert.equal(await medium.locator(".ex-value").innerText(), "67.84");
    await page.selectOption("#ex-metric", "charts");
    assert.equal(await medium.locator(".ex-value").innerText(), "56.30");
    await page.selectOption("#ex-metric", "s/charts");
    assert.equal(await medium.locator(".ex-value").innerText(), "56.30");
    await screen("reasoning");
    if (await page.locator("#ex-refresh").isVisible()) {
      await page.click("#ex-refresh");
      await page.waitForSelector("#ex-refresh:not(:disabled)");
      assert.equal(await page.inputValue("#ex-metric"), "s/charts");
      assert.equal(await page.inputValue("#ex-select"), "Qwen/Qwen3.8-27B");
    }
    await tableFit();
    assert.deepEqual(sources, [], "Settings tables should not prefetch source PDFs");
    await medium.locator(".ex-action").click();
    await waitForSource(page, "#ex-img");
    assert.deepEqual(sources, base === local ? [] : [await page.inputValue("#ex-page")]);
    await page.waitForSelector("#ex-out > *");
    await fit();
    assert.match(await page.inputValue("#ex-page"), /^charts-/);
    await page.selectOption("#ex-which", "zai-org/GLM-5.3-Flash");
    await page.waitForSelector("#ex-out > .markdown");
    await waitForSource(page, "#ex-img");
    await screen("compare");
    await page.locator("#ex-raw").click();
    await page.waitForSelector("#ex-out > pre");
    assert.ok((await page.locator("#ex-out > pre").textContent()).length > 0);
    await fit();
    const deep = page.url();
    await page.reload();
    await page.waitForSelector("#ex-out > .markdown");
    await waitForSource(page, "#ex-img");
    assert.equal(page.url(), deep);
    await page.selectOption(
      "#ex-which",
      "deepseek-ai/DeepSeek-V4.1-Flash-1017",
    );
    await page.selectOption("#ex-arm", "recovery");
    const blank = await page.evaluate(() => {
      const i = window.study.models.indexOf(
        document.querySelector("#ex-which").value,
      );
      return window.study.pages.find((p) => p.runs[i].state === "empty")?.id;
    });
    assert.ok(blank);
    await page.selectOption("#ex-page", blank);
    await page.waitForSelector("#ex-base.ex-empty");
    if (width <= 900)
      assert.ok((await page.locator("#ex-base").boundingBox()).height < 100);
    await fit();
    await page.locator("nav a[href='#explore']").click();
    await page.waitForSelector("#run:visible");
    assert.equal(await page.isDisabled("#run"), base === local);
    assert.deepEqual(issues, []);
    console.log(base, "PASS", width);
    await page.close();
  }
} finally {
  await browser.close();
}
