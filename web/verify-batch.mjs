// Synthetic inputs only. Reject all outbound traffic except intercepted mock completions.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const root = new URL(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
assert(["localhost", "127.0.0.1", "[::1]"].includes(root.hostname), "Use a local preview");
const endpoint = "https://api.tokenfactory.nebius.com/v1/chat/completions";
const answers = JSON.parse(await readFile(new URL("benefits-expected.json", import.meta.url)));
const catalog = JSON.parse(await readFile(new URL("vision-catalog.json", import.meta.url)));
const key = "mock-batch-key-never-store";
const filename = "synthetic-local-00042.pdf";
const prompt = "Return group_id as printed, including leading zeros.";
const models = tab => tab.locator("#batch-choices input:checked").evaluateAll(boxes => boxes.map(b => b.value));

async function download(tab, selector) {
  const pending = tab.waitForEvent("download");
  await tab.click(selector);
  const text = await readFile(await (await pending).path(), "utf8");
  for (const value of [key, filename, "data:image/"]) assert(!text.includes(value), "Private data in export");
  return JSON.parse(text);
}

async function checkWidth(tab) {
  await tab.evaluate(() => document.fonts.ready);
  assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "Page wider than viewport at " + tab.viewportSize().width);
}

async function checkStorage(tab) {
  const state = await tab.context().storageState({ indexedDB: true });
  const session = await tab.evaluate(() => JSON.stringify(sessionStorage));
  for (const value of [key, filename, prompt, answers[1].request_id]) {
    assert(!JSON.stringify(state).includes(value) && !session.includes(value), "Unexpected retained data");
  }
  assert.deepEqual(await tab.evaluate(() => caches.keys()), []);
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
    let respond;
    tab.on("pageerror", error => failures.push(error.message));
    await ctx.route("**/*", route => {
      const req = route.request(), target = new URL(req.url());
      if (req.url() === endpoint && req.method() === "POST" && respond) {
        calls.push(req);
        return respond(route, req.postDataJSON().model);
      }
      if (target.origin === root.origin && req.method() === "GET" && !target.search &&
          !target.pathname.includes(filename) && !req.headers().authorization &&
          (/\.(html|css|js|svg|ico|woff2?)$/.test(target.pathname) || target.pathname.includes("/pdfjs/") ||
           target.pathname.endsWith("/examples/benefits-inquiries.pdf"))) return route.continue();
      failures.push("Unexpected request: " + req.method() + " " + target.origin);
      return route.abort();
    });

    await tab.goto(new URL(file + "#benchmark", root).href);
    await tab.locator("#batch-sample").waitFor();
    assert(await tab.isDisabled("#batch-download"));
    await checkWidth(tab);
    await tab.click("#batch-models");
    const unique = await models(tab);
    await tab.click("#batch-routes");
    const routes = await models(tab);
    assert.deepEqual([...routes].sort(), catalog.map(row => row.id).sort());
    assert.deepEqual(routes.filter(id => !id.endsWith("-fast")), unique);
    await tab.click("#batch-sample");
    await tab.locator("#batch-download:enabled").waitFor();
    const planned = async n => assert.equal(parseInt(await tab.innerText("#batch-count"), 10), n);
    await planned(routes.length * 2);
    await tab.selectOption("#batch-pages", "first");
    await planned(routes.length);
    await tab.click("#batch-none");
    assert.deepEqual(await models(tab), []);
    assert(await tab.isDisabled("#batch-download"));
    await tab.selectOption("#batch-pages", "all");
    const box = id => tab.locator("#batch-choices input").nth(routes.indexOf(id));
    await box(unique[0]).check();
    await box(unique[1]).check();
    const pair = await models(tab);
    assert.equal(pair.length, 2);
    const plan = await download(tab, "#batch-download");
    assert.equal(plan.mode, "plan-only");
    assert.equal(plan.planned_requests, 4);
    assert.equal(plan.selected_pages, 2);
    assert.equal(plan.retries, 0);
    assert.deepEqual(plan.endpoints, pair);
    await checkWidth(tab);

    const start = async () => {
      assert.equal(await tab.inputValue("#live-key"), "");
      assert.equal(await tab.isChecked("#live-consent"), false);
      await tab.fill("#live-key", key);
      assert(await tab.isDisabled("#live-run"));
      await tab.check("#live-consent");
      assert.equal(calls.length, 0, "Only pressing Run may send a request");
      await tab.click("#live-run");
    };
    const finish = async count => {
      await tab.locator("#live-export:enabled").waitFor();
      assert.equal(calls.length, count);
      assert.equal(await tab.inputValue("#live-key"), "");
      assert.equal(await tab.isChecked("#live-consent"), false);
      await checkStorage(tab);
      return download(tab, "#live-export");
    };
    const headers = { "access-control-allow-origin": "*" };
    const reply = (route, obj) => route.fulfill({ headers, json: {
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(obj) } }],
      usage: { prompt_tokens: 3000, completion_tokens: 50 },
    } });
    // One model loses a leading zero and copies a tracking ID into a blank field.
    respond = (route, id) => {
      const page = calls.length <= 2 ? 1 : 2;
      const wrong = page === 1 ? { group_id: Number(answers[1].group_id) } : { reference_id: "TRK-0741" };
      return reply(route, id === pair[0] ? answers[page] : { ...answers[page], ...wrong });
    };
    const samplePrompt = await tab.inputValue("#live-prompt");
    await start();
    const run = await finish(4);
    assert.equal(run.incomplete, false);
    assert.deepEqual(run.summary.map(s => [s.id, s.matched, s.fields, s.perfect_pages]),
      [[pair[0], 8, 8, 2], [pair[1], 6, 8, 0]]);
    for (const result of run.summary) {
      const rate = catalog.find(r => r.id === result.id);
      assert.equal(result.estimated_usd, 2 * (3000 * rate.input + 50 * rate.output) / 1e6);
    }
    assert.deepEqual(calls.map(req => req.postDataJSON().model), [...pair, ...pair]);
    const images = calls.map(req => {
      assert.equal(req.headers().authorization, "Bearer " + key);
      const body = req.postDataJSON();
      assert.equal(body.temperature, 0);
      assert.equal(body.max_tokens, plan.output_token_cap_per_request);
      const parts = body.messages.find(m => m.role === "user").content;
      assert.equal(parts.find(p => p.type === "text").text, samplePrompt);
      assert.equal(parts.filter(p => p.type === "image_url").length, 1);
      const image = parts.find(p => p.type === "image_url").image_url.url;
      assert.match(image, /^data:image\/png;base64,/);
      for (const value of [key, answers[1].request_id, answers[2].request_id])
        assert(!req.postData().includes(value), "Unexpected value in request");
      return image;
    });
    assert(images[0] === images[1] && images[2] === images[3] && images[0] !== images[2],
      "Each model must receive the same two distinct page images");
    assert.match(await tab.innerText("#live-cards"), /group_id.*Wrong type/);
    await tab.click("#live-next");
    assert.match(await tab.innerText("#live-cards"), /reference_id.*Wrong type/);
    await checkWidth(tab);

    // Swap out the example for two synthetic PDFs and grade only their first pages.
    calls.length = 0;
    await tab.click('[data-remove-doc="0"]');
    const upload = name => ({ name, mimeType: "application/pdf", buffer: pdf });
    await tab.setInputFiles("#batch-files", [upload(filename), upload("second.pdf")]);
    await tab.locator("#batch-download:enabled").waitFor();
    await planned(8);
    assert(await tab.isHidden("#live-results"));
    await tab.selectOption("#batch-pages", "first");
    await box(pair[1]).uncheck();
    const selected = await download(tab, "#batch-download");
    assert.equal(selected.documents.length, 2);
    assert.equal(selected.planned_requests, 2);
    await tab.click("#live-check summary");
    await tab.fill("#live-answers", '[{"group_id":"00042"}]');
    assert(await tab.innerText("#live-validation"));
    await tab.fill("#live-answers", '[{"group_id":"00042"},{"group_id":"known-local-only"}]');
    await tab.fill("#live-prompt", prompt);
    respond = route => reply(route, { group_id: "00042" });
    await start();
    const local = await finish(2);
    assert.deepEqual(local.pages.map(p => [p.document, p.page]), [[1, 1], [2, 1]]);
    assert.equal(local.summary[0].matched, 1);
    assert.equal(local.summary[0].fields, 2);
    assert(!JSON.stringify(local).includes("known-local-only"));
    for (const req of calls) {
      const task = req.postDataJSON().messages.find(m => m.role === "user").content.find(p => p.type === "text").text;
      assert(task.startsWith(prompt) && task.includes('"group_id"'));
      for (const value of [filename, key, "known-local-only"]) assert(!req.postData().includes(value));
    }
    await checkWidth(tab);

    // Authorization failures must stop the queue. No retries or raw error bodies.
    calls.length = 0;
    respond = route => route.fulfill({ status: 401, headers, body: "untrusted-error-body" });
    await start();
    const rejected = await finish(1);
    assert.equal(rejected.incomplete, true);
    assert.equal(rejected.summary[0].failed, 1);
    assert.equal(rejected.summary[0].matched, 0);
    assert.equal(rejected.summary[0].estimated_usd, null);
    assert.match(await tab.innerText("#live-status"), /Key rejected/);
    assert(!JSON.stringify(rejected).includes("untrusted-error-body"));

    // Hold the first request while the user cancels. No second page should start.
    calls.length = 0;
    const pending = new Promise(resolve => { respond = route => resolve(route); });
    const sent = tab.waitForRequest(endpoint);
    await start();
    await sent;
    await tab.click("#live-stop");
    await tab.locator("#live-status").filter({ hasText: "Stopped." }).waitFor();
    await (await pending).abort();
    const stopped = await finish(1);
    assert.equal(stopped.incomplete, true);
    await tab.fill("#live-key", key);
    await tab.click('nav a[href="#leaderboard"]');
    await tab.locator("#batch-sample").waitFor({ state: "detached" });
    await checkStorage(tab);
    assert.deepEqual(failures, []);
    await ctx.close();
  }
  console.log("Batch plans, sample and custom scoring, mocked requests, errors, stop, privacy and widths passed.");
} finally {
  await browser.close();
}
