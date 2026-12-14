import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import fs from "node:fs";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chrome" });
try {
  for (const url of [
    "file://" + resolve("../public/index.html"),
    (process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/"),
  ]) {
    const t = await b.newPage();
    const errs = [];
    t.setDefaultTimeout(6000);
    t.on("pageerror", (e) => {
      console.log(e.message);
      errs.push(e.message);
    });
    t.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("404"))
        errs.push(m.text().slice(0, 120));
    });
    let calls = 0;
    await t.route("https://api.tokenfactory.nebius.com/**", async (r) => {
      let req = r.request(),
        data = req.postDataJSON();
      calls++;
      assert.equal(req.headers().authorization, "Bearer dummy-only");
      assert.equal(data.max_tokens, 12288);
      assert.equal(
        createHash("sha256")
          .update(
            Buffer.from(
              data.messages[1].content[0].image_url.url.split(",")[1],
              "base64",
            ),
          )
          .digest("hex"),
        JSON.parse(fs.readFileSync("./fixtures.json")).pages.find(
          (p) => p.id === "charts-02",
        ).sha256_image,
      );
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
    await t.waitForFunction(
      () => document.querySelector(".sheet img")?.naturalWidth > 0,
    );
    assert((await t.locator("th[rowspan]").count()) > 0);
    await t.click("#run");
    await t.fill("#key", "dummy-only");
    await t.click("#submit");
    await t.waitForSelector("#back");
    assert.equal(calls, 1);
    assert.equal(await t.locator("nav a.on").innerText(),"Explorer");
    assert.equal(await t.locator(".markdown img, .markdown script").count(), 0);
    assert.equal(await t.locator("td").count(), 2);
    await t.click("#back");
    await t.click("#switch");
    await t.waitForSelector("#modela");
    await t.click('[data-case="1"]');
    await t.waitForSelector("td mark");
    await t.click(".details p button");
    await t.selectOption("#subset", "layout");
    await t.waitForSelector(".sheet div");
    await t.click("[data-tool=regions]");
    assert.equal(await t.locator(".sheet div").count(), 0);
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
    await t.waitForSelector(".sheet img");
    assert.equal(await t.evaluate(() => window.bad), undefined);
    console.log(url, errs);
    await t.close();
  }
} finally {
  await b.close();
}
