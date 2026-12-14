import { chromium } from "playwright-core";
import { hashes, routeSources, waitForSource } from "./test-sources.mjs";
import { createHash } from "node:crypto";
import fs from "node:fs";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chrome" });
try {
  for (const url of [
    new URL("../public/index.html", import.meta.url).href,
    (process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/"),
  ]) {
    const t = await b.newPage();
    const errs = [], calls = [];
    let testingUnsafeOutput = false;
    t.setDefaultTimeout(6000);
    t.on("pageerror", (e) => {
      console.log(e.message);
      errs.push(e.message);
    });
    t.on("console", (m) => {
      // The mock deliberately includes a blocked inline error handler.
      if (testingUnsafeOutput && m.text().startsWith("Executing inline event handler violates")) return;
      if (m.type() === "error" && !m.text().includes("404"))
        errs.push(m.text().slice(0, 120));
    });
    const offline = url.startsWith("file:");
    const sources = await routeSources(t, url, errs, { corruptFirstPDF: true });
    await t.route("https://api.tokenfactory.nebius.com/v1/chat/completions", async (r) => {
      calls.push(r.request());
      testingUnsafeOutput = true;
      await r.fulfill({
        json: {
          choices: [
            {
              message: {
                content:
                  '**Hello**\n\n|A|B|\n|-|-|\n|1|2|\n\n<img src="https://bad.invalid/x" onerror="window.bad=1"><script>bad()</script>',
              },
            },
          ],
        },
        headers: { "access-control-allow-origin": "*" },
      });
    });
    await t.goto(url+"#explore");
    if (!offline) {
      // The viewer must reject the altered document before rendering or caching it.
      await t.waitForSelector(".pdf-unavailable");
      assert.equal(await t.locator(".sheet img").count(), 0);
      await t.getByRole("button", { name: "Retry" }).click();
      await waitForSource(t);
      await t.reload();
    }
    await waitForSource(t);
    assert.deepEqual(sources, offline ? [] : ["charts-02", "charts-02"], "Reload should reuse the verified PDF");
    assert((await t.locator("th[rowspan]").count()) > 0);
    assert.equal(await t.isDisabled("#run"), offline);
    if (!offline) {
      const displayed = await t.locator(".sheet img").evaluate(async img => {
        const bytes = img.src.startsWith("data:")
          ? Uint8Array.from(atob(img.src.split(",")[1]), c => c.charCodeAt(0))
          : await (await fetch(img.src)).arrayBuffer();
        return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
      });
      await t.click("#run");
      await t.fill("#key", "dummy-only");
      await t.click("#submit");
      await t.waitForSelector("#back");
      testingUnsafeOutput = false;
      assert.equal(calls.length, 1);
      const req = calls[0], data = req.postDataJSON();
      assert.equal(req.method(), "POST");
      assert.equal(req.headers().authorization, "Bearer dummy-only");
      assert.equal(data.max_tokens, 12288);
      const uri = data.messages[1].content[0].image_url.url;
      assert.match(uri, /^data:image\/png;base64,/);
      const png = Buffer.from(uri.split(",")[1], "base64");
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], hashes["charts-02"].image_px);
      assert.deepEqual(createHash("sha256").update(png).digest(), Buffer.from(displayed));
      assert.equal(await t.locator("nav a.on").innerText(),"Explorer");
      assert.equal(await t.locator(".markdown img, .markdown script").count(), 0);
      assert.equal(await t.locator("td").count(), 2);
      await t.click("#back");
    }
    await t.click("#switch");
    await t.waitForSelector("#modela");
    await t.click('[data-case="1"]');
    await t.waitForSelector("td mark");
    await t.click(".details p button");
    await t.selectOption("#subset", "layout");
    await t.waitForSelector("[data-tool=regions]", { state: "attached" });
    await waitForSource(t);
    if (!offline) {
      await t.waitForSelector(".sheet div");
      await t.click("[data-tool=regions]");
      assert.equal(await t.locator(".sheet div").count(), 0);
    }
    await t.click('nav a[href="#results"]');
    await t.waitForSelector("#overview img");
    await t.locator("#overview img").evaluate(el=>el.decode());
    assert.equal(await t.locator('#sub option').count(),14);
    const [poster]=await Promise.all([t.waitForEvent("download"),t.click('a[download][href="parsebench-65.png"]')]);
    assert.equal(createHash('sha256').update(fs.readFileSync(await poster.path())).digest('hex'),
                 createHash('sha256').update(fs.readFileSync('../public/parsebench-65.png')).digest('hex'));
    await t.selectOption("#sub", "charts");
    await t.waitForFunction(() => location.hash === "#results/charts");
    let [d] = await Promise.all([t.waitForEvent("download"), t.click("#save")]);
    await d.saveAs("/tmp/test-result.png");
    assert.equal(await t.locator("#plot a").count(), 55);
    await t.click("#plot a");
    await waitForSource(t);
    assert.equal(calls.length, offline ? 0 : 1);
    assert.equal(await t.evaluate(() => window.bad), undefined);
    assert.deepEqual(errs, []);
    console.log(url, "PASS");
    await t.close();
  }
} finally {
  await b.close();
}
