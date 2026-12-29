// Synthetic pages only. All inference is intercepted before it leaves Chrome.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";

const root = new URL(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
assert(["localhost", "127.0.0.1", "[::1]"].includes(root.hostname), "Use a local preview");
const endpoint = "https://api.tokenfactory.nebius.com/v1/chat/completions";
const key = "test-key-never-persist";
const prompt = "Extract the group_id as a string. Keep leading zeros.";
const filename = "synthetic-private-00042.pdf";

async function previewHash(tab, previous) {
  await tab.locator(".own-preview img").waitFor({state:"visible"});
  const handle = await tab.waitForFunction(async old => {
    const img = document.querySelector(".own-preview img");
    if (!img?.complete || !img.naturalWidth) return false;
    const bytes = Uint8Array.from(atob(img.src.split(",")[1]), c => c.charCodeAt(0));
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].join();
    return hash === old ? false : hash;
  }, previous);
  const hash = await handle.jsonValue();
  await handle.dispose();
  return hash;
}

async function checkWidth(tab) {
  await tab.evaluate(() => document.fonts.ready);
  assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "Page wider than viewport at " + tab.viewportSize().width);
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  const source = await browser.newPage();
  await source.setContent('<p>Group ID 00042</p><p style="break-before:page">Group ID 00073</p>');
  const pdf = await source.pdf({ format: "Letter" });
  await source.close();

  for (const [file, width] of [["index.html", 1280], ["nebius.html", 360]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 830 }, serviceWorkers: "block" });
    const tab = await ctx.newPage();
    tab.setDefaultTimeout(10000);
    const failures = [], calls = [];
    tab.on("pageerror", error => failures.push(error.message));
    await ctx.route("**/*", route => {
      const req = route.request(), target = new URL(req.url());
      if (req.url() === endpoint && req.method() === "POST") {
        calls.push(req);
        if (calls.length === 3) return route.fulfill({
          status:401, headers:{"access-control-allow-origin":"*"}, body:"unauthorized",
        });
        return route.fulfill({
          headers: { "access-control-allow-origin": "*" },
          json: { choices: [{ finish_reason: "stop", message: { content: '{"group_id":"00073"}' } }] },
        });
      }
      if (target.origin === root.origin && req.method() === "GET" &&
          !target.search && !target.pathname.includes(filename) && !req.headers().authorization &&
          (/\.(html|css|js|svg|ico|woff2?)$/.test(target.pathname) || target.pathname.startsWith("/pdfjs/")))
        return route.continue();
      failures.push("Unexpected request: " + req.method() + " " + target.origin);
      return route.abort();
    });

    await tab.goto(new URL(file + "#upload", root).href);
    await checkWidth(tab);
    const choose = buffer => tab.setInputFiles("#pdf-file", { name: filename, mimeType: "application/pdf", buffer });
    await choose(Buffer.from("not a PDF"));
    await tab.locator(".own-error").filter({ hasText: /PDF/i }).first().waitFor();
    assert.equal(await tab.locator(".own-preview img:visible").count(), 0);

    await choose(pdf);
    const first = await previewHash(tab);
    assert(await tab.isDisabled("#own-prev"));
    await tab.click("#own-next");
    const second = await previewHash(tab, first);
    assert(await tab.isDisabled("#own-next"));
    await checkWidth(tab);
    const models = await tab.evaluate(() => ["#own-first", "#own-second"].map(id =>
      document.querySelector(id).selectedOptions[0].dataset.model));
    assert(models.every(Boolean) && models[0] !== models[1]);
    await tab.fill("#own-prompt", prompt);
    await tab.fill("#own-key", key);
    assert.equal(await tab.isChecked("#own-consent"), false);
    await tab.check("#own-consent");
    assert.equal(calls.length, 0, "Preview and consent must never initiate inference");
    await tab.click("#own-run");
    await tab.waitForFunction(() =>
      [...document.querySelectorAll(".own-reply pre")].filter(el => el.textContent.includes("00073")).length === 2);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map(req => req.postDataJSON().model).sort(), models.sort());
    for (const req of calls) {
      assert.equal(req.headers().authorization, "Bearer " + key);
      assert(!req.postData().includes(filename) && !req.postData().includes(key));
      const parts = req.postDataJSON().messages.find(m => m.role === "user").content;
      assert.equal(parts.find(p => p.type === "text").text, prompt);
      const images = parts.filter(p => p.type === "image_url");
      assert.equal(images.length, 1);
      const uri = images[0].image_url.url;
      assert.match(uri, /^data:image\/png;base64,/);
      const hash = createHash("sha256").update(Buffer.from(uri.split(",")[1], "base64")).digest();
      assert.equal([...hash].join(), second, "Only the selected page should be sent");
    }
    await checkWidth(tab);
    await tab.click("#own-prev");
    assert.equal(await previewHash(tab, second), first);
    assert.equal(await tab.locator(".own-reply pre").filter({ hasText: "00073" }).count(), 0);
    await tab.click("#own-clear");
    await tab.locator(".own-preview img").waitFor({ state: "hidden" });
    assert.equal(await tab.locator("#pdf-file").inputValue(), "");
    const state = await ctx.storageState({ indexedDB: true });
    const session = await tab.evaluate(() => JSON.stringify(sessionStorage));
    for (const value of [key, filename, prompt, "00073"]) {
      assert(!JSON.stringify(state).includes(value) && !session.includes(value), "Unexpected retained data");
    }
    assert.deepEqual(await tab.evaluate(() => caches.keys()), []);
    assert.equal(calls.length, 2);
    // One endpoint and a rejected key must leave no credential or stale output.
    await choose(pdf);
    await previewHash(tab);
    await tab.selectOption("#own-second", {value:""});
    await tab.fill("#own-key", key);
    await tab.check("#own-consent");
    await tab.click("#own-run");
    await tab.locator(".own-reply").filter({hasText:"Key rejected."}).waitFor();
    assert.equal(calls.length, 3, "One request, no retries");
    assert.equal(await tab.inputValue("#own-key"), "");
    await tab.click('nav a[href="#leaderboard"]');
    await tab.click('.field-guide a[href="#benchmark"]');
    await tab.click('.batch-heading a[href="#upload"]');
    await tab.locator("#own-choose").waitFor();
    assert.equal(await tab.locator(".own-reply, .own-preview img").count(), 0);
    assert.equal(await tab.inputValue("#own-key"), "");
    assert.deepEqual(failures, []);
    await ctx.close();
  }
  console.log("Local PDF, page selection, paired mock requests, cleanup and mobile widths passed.");
} finally {
  await browser.close();
}
