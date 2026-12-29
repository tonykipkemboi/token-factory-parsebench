// Serve ../public locally. Never forward a completion request or use a real API key.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {setTimeout as wait} from "node:timers/promises";
import {chromium} from "playwright-core";

const root = new URL(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
assert(["localhost","127.0.0.1","[::1]"].includes(root.hostname), "Local preview required");
const json = async name => JSON.parse(await readFile(new URL(name, import.meta.url)));
const answers = await json("benefits-expected.json");
const catalog = await json("vision-catalog.json");
const archive = await json("arena-replay.json");
const endpoint = "https://api.tokenfactory.nebius.com/v1/chat/completions";
const calls = [], errors = [];
let allowMocks = false;

const browser = await chromium.launch({channel:"chrome"});
try {
  const tab = await browser.newPage({serviceWorkers:"block", viewport:{width:1440,height:900}});
  tab.setDefaultTimeout(10000);
  tab.on("pageerror", e => errors.push(e.message));
  await tab.context().route("**/*", route => {
    const req = route.request();
    if (allowMocks && req.url() === endpoint && req.method() === "POST") {
      calls.push({route, model:req.postDataJSON().model});
      return; // Hold the entire cohort until the test releases responses out of order.
    }
    const url = new URL(req.url());
    if (url.origin === root.origin && !url.search && req.method() === "GET" &&
        !req.headers().authorization) return route.continue();
    errors.push("Blocked unexpected " + req.method() + " " + url.origin);
    return route.abort();
  });

  const visible = selector => tab.locator(selector).first().waitFor({state:"visible"});
  const lanes = tab.locator(".ar-lane");
  const names = () => tab.locator(".ar-model b").allTextContents();
  const scores = () => tab.locator(".ar-stat.primary b").allTextContents();

  // A replay from the homepage should not lose the visitor's comparison.
  await tab.goto(new URL("nebius.html#leaderboard", root).href);
  await tab.click('[data-metric="tables"]');
  await tab.fill("#lb-query","Kimi");
  await tab.click("#lb-cost");
  const filtered = tab.url(), first = await tab.locator(".lb-name").first().innerText();
  await tab.click("#lb-replay");
  await visible(".ar-lane");
  assert.equal(await lanes.count(), 4);
  assert.equal(await tab.getAttribute(".ar-close","aria-label"), "Back to leaderboard");
  assert.ok(!await tab.isVisible("#batch-choose"));
  await tab.click(".ar-close");
  await visible("#lb-replay");
  assert.equal(tab.url(), filtered);
  assert.equal(await tab.inputValue("#lb-query"),"Kimi");
  assert.equal(await tab.getAttribute("#lb-cost","aria-pressed"), "true");
  assert.equal(await tab.locator(".lb-name").first().innerText(), first);
  assert.ok(await tab.locator("#lb-replay").evaluate(el=>document.activeElement===el));
  await tab.keyboard.press("Enter");
  await tab.click(".ar-skip");
  await tab.click("#arena-summary .ar-close");
  await visible("#lb-replay");
  assert.equal(tab.url(), filtered);

  await tab.setViewportSize({width:2545,height:2770});
  await tab.click('nav a[href="#benchmark"]');
  await visible("#batch-choose");
  await tab.evaluate(()=>document.fonts.ready);
  assert.ok(await tab.evaluate(()=>{
    const box=s=>document.querySelector(s).getBoundingClientRect();
    const top=box(".batch-heading").top, bottom=box(".batch-privacy").bottom;
    return Math.abs(box(".dataset-credit").bottom-innerHeight)<2 &&
      top>innerHeight*.06 && bottom>innerHeight*.7 && box("#batch").width>innerWidth*.55 &&
      document.documentElement.scrollWidth<=innerWidth;
  }), "Tall form is balanced with credits at the bottom");
  await tab.click("#batch-replay");
  await visible(".ar-lane");
  assert.ok((await tab.locator(".ar-shell").boundingBox()).height>2000);
  await tab.setViewportSize({width:1440,height:900});
  await tab.goto(new URL("index.html#benchmark/replay", root).href);
  await visible(".ar-close");
  assert.equal(await tab.getAttribute(".ar-close","aria-label"), "Back to setup");
  await tab.click(".ar-pause");
  await visible('.ar-pause[aria-label="Resume"]');
  assert.deepEqual(await names(), archive.models.map(m => m.label));
  await tab.click(".ar-rate");
  assert.equal(await tab.innerText(".ar-rate"), "40×");
  await tab.click(".ar-next");
  const current = parseInt(await tab.innerText(".ar-progress"), 10);
  assert(current > 0);
  await tab.keyboard.press("n");
  assert.equal(parseInt(await tab.innerText(".ar-progress"), 10), current + 1);
  await tab.keyboard.press("3");
  assert.deepEqual(await names(), [archive.models[2].label]);
  await tab.keyboard.press("z");
  assert.equal(await lanes.count(), 4);
  await tab.click(".ar-full");
  await tab.waitForFunction(() => document.fullscreenElement?.id === "arena" ||
    document.querySelector("#arena").classList.contains("theater"));
  await tab.click(".ar-full");
  await tab.waitForFunction(() => !document.fullscreenElement &&
    !document.querySelector("#arena").classList.contains("theater"));

  // Step through the remaining pages, then let the terminal hand off automatically.
  await tab.evaluate(count => {
    const step = document.querySelector(".ar-next");
    for (let i = 0; i < count; i++) step.click();
  }, archive.pages.length - current - 1);
  await visible("#ar-again");
  assert.deepEqual(await tab.locator("#arena-summary tbody td:first-of-type").allTextContents(),
    archive.overall.map(n => (n*100).toFixed(2) + "%"));
  await tab.click("#ar-again");
  await tab.click(".ar-skip");
  await tab.click("#ar-setup");
  await tab.click("#batch-replay");
  await tab.click(".ar-close");
  assert.deepEqual(errors, []);
  assert.equal(calls.length, 0);

  await tab.click("#batch-sample");
  await visible("#live-key");
  await tab.click("#batch-four");
  assert.equal(await tab.locator("#batch-choices input:checked").count(),4);
  assert.equal(await tab.getAttribute("#batch-four","aria-pressed"),"true");
  assert.equal(parseInt(await tab.innerText("#batch-count"),10),8);
  assert.equal(calls.length,0);
  await tab.click("#batch-none");
  for (let i = 0; i < 4; i++) await tab.locator("#batch-choices input").nth(i).check();
  const ids = await tab.locator("#batch-choices input:checked").evaluateAll(bs => bs.map(b => b.value));
  assert.equal(ids.length, 4);
  await tab.fill("#live-key", "mock-never-forward");
  await tab.check("#live-consent");
  allowMocks = true;
  await tab.click("#live-run");
  await visible("#arena #live-stop");
  const order = await names();
  assert.equal(order.length, 4);
  const cost = id => {
    const rate = catalog.find(m => m.id === id);
    return (3000 * rate.input + 50 * rate.output) / 1e6;
  };
  for (const page of [1, 2]) {
    const deadline = Date.now() + 6000;
    while (calls.length < page*4 && Date.now() < deadline) await wait(20);
    const group = calls.slice((page-1)*4);
    assert.deepEqual(group.map(c => c.model).sort(), [...ids].sort(), "Expected four simultaneous requests");
    assert.equal(await tab.locator(".ar-clock").count(), 4);
    if (page === 1) await tab.click(".ar-pause");
    for (const i of [3, 2, 1, 0]) {
      const obj = {...answers[page]};
      if (i === 3 && page === 1) obj.group_id = Number(obj.group_id);
      const {route} = group.find(c => c.model === ids[i]);
      await route.fulfill({headers:{"access-control-allow-origin":"*"}, json:{
        choices:[{finish_reason:"stop",message:{content:JSON.stringify(obj)}}],
        usage:{prompt_tokens:3000,completion_tokens:50},
      }});
      if (page === 1 || i > 0) await tab.waitForFunction(n =>
        document.querySelectorAll(".ar-clock").length === n, i);
    }
    if (page === 1) {
      assert.deepEqual(await scores(), ["100.00%","100.00%","100.00%","75.00%"]);
      assert.match(await lanes.nth(3).innerText(), /3\s*\/\s*4/);
      assert((await lanes.nth(3).innerText()).includes("$" + (cost(ids[3])/3).toFixed(6)));
      assert.equal(calls.length, 4);
      await tab.click(".ar-pause");
    }
  }
  allowMocks = false;
  await visible("#live-results");
  assert(await tab.isHidden("#arena"));
  assert.equal(calls.length, 8);
  assert.deepEqual(await tab.locator("#live-results tbody th").allTextContents(), order);
  const rows = await tab.locator("#live-results tbody tr").evaluateAll(rs =>
    rs.map(r => Array.from(r.querySelectorAll("td"), cell => cell.textContent)));
  for (const [i, cells] of rows.entries()) {
    const fields = i === 3 ? 7 : 8, perfect = i === 3 ? 1 : 2;
    assert.deepEqual(cells.slice(0, 4), [fields + " / 8", perfect + " / 2", "2 / 2", "0"]);
    assert.match(cells[4], /^\d+\.\d+ s$/);
    const total = 2 * cost(ids[i]);
    assert.deepEqual(cells.slice(5), ["$" + total.toFixed(5), "$" + (total/fields).toFixed(6),
      "$" + (total/perfect).toFixed(5)]);
  }
  const result = await tab.innerText("#live-results");
  await tab.click("#live-replay");
  await visible("#arena .ar-skip");
  assert.deepEqual(await names(), order);
  await visible("#live-results");
  assert.equal(await tab.innerText("#live-results"), result);
  assert.equal(calls.length, 8);
  assert.deepEqual(errors, []);
  console.log("Arena verified: archive controls, fullscreen, weighted results, two four-way mock rounds, ordered results and no-call replay.");
} finally {
  await browser.close();
}
