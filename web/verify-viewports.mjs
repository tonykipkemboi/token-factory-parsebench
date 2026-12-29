// Serve public/ locally. Exercise the real hash router and resize the same tab.
// Only local assets and the pinned source PDF are allowed. No model calls.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { routeSources, waitForSource } from "./test-sources.mjs";

const base = new URL(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
assert(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname), "Local preview required");
const sizes = [[320, 720], [390, 844], [820, 1180], [1024, 1366], [1440, 900],
  [1920, 1080], [2545, 2770], [2560, 1440]];
// Method copy and input forms can be narrower than the surrounding workspace.
const views = [
  ["leaderboard", "#lb-replay", "#leader"],
  ["explore", "#b .markdown", ".panes"],
  ["results", "#overview img", "#overview"],
  ["results/forms", "#plot", ".plot"],
  ["results/settings", "#experiments tbody tr", "#experiments"],
  ["method", "#agent-copy", "article.methods"],
  ["method/formatting", ".audit tbody tr", "article.audit"],
  ["benchmark", "#batch-choose"],
  ["upload", "#own-choose"]
];

async function inspect({ route, panel, baseline }) {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const issues = [];
  const rect = sel => document.querySelector(sel).getBoundingClientRect();
  const header = rect("header .wrap");
  const title = document.querySelector("main h1");
  const font = parseFloat(getComputedStyle(title).fontSize);
  const reference = baseline || { left: header.left, right: header.right, height: header.height, nav: rect("nav").left, title: rect("main h1").top, font };
  const close = (a, b) => Math.abs(a - b) <= 1;
  const active = [...document.querySelectorAll("nav a[aria-current=page]")];
  const tab = route === "upload" ? "benchmark" : route.split("/")[0];
  if (active.length !== 1 || active[0].hash !== "#" + tab) issues.push("wrong active navigation");
  if (document.documentElement.scrollWidth > innerWidth + 1) issues.push("page scrolls sideways");
  if (rect(".dataset-credit").bottom + scrollY < innerHeight - 1) issues.push("footer above viewport bottom");
  if (!close(header.height, reference.height)) issues.push("header changed height");
  for (const sel of ["header .wrap", "main", ".dataset-credit", panel].filter(Boolean)) {
    const { left, right, width } = rect(sel);
    if (!width && sel === panel) continue; // compact charts replace desktop posters
    if (!close(left, reference.left) || !close(right, reference.right))
      issues.push(sel + " width " + Math.round(width) + " vs " + Math.round(reference.right - reference.left));
  }
  if (!close(rect("nav").left, reference.nav)) issues.push("navigation shifted");
  if (!route.includes("/") && route !== "upload") {
    const heading = rect("main h1");
    if (!close(header.left, heading.left) || Math.abs(heading.top - reference.title) > 8)
      issues.push("inconsistent title position " + [heading.left, heading.top]);
    if (!close(font, reference.font)) issues.push("main heading scale");
  }
  if (route === "explore" && innerWidth >= 960 && innerHeight >= 900 &&
      Math.abs(rect(".dataset-credit").bottom - innerHeight) > 2)
    issues.push("viewer length tied to response content");
  if (innerWidth >= 1024 && !close(font, reference.font))
    issues.push("title " + font + "px vs " + reference.font + "px");
  const controls = "header .wrap, header nav, nav a, #run, .toolbar, .toolbar :is(button, a, select), " +
    ".stories button, .bar, .ex-head, .audit-tools, .audit-frame, .agent-actions, .batch-heading, .own-controls";
  for (const el of document.querySelectorAll(controls)) {
    if (!el.clientWidth) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1 ||
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      issues.push("clipped " + (el.id || el.className || el.textContent.trim().slice(0, 24)));
  }
  return { reference, issues };
}

const errors = [];
const browser = await chromium.launch({ channel: "chrome" });
try {
  await Promise.all(["index.html", "nebius.html"].map(async file => {
    const page = await browser.newPage({ serviceWorkers: "block", reducedMotion: "reduce" });
    page.setDefaultTimeout(8000);
    page.on("pageerror", e => errors.push(file + " " + e.message));
    await routeSources(page, base, errors);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      let baseline;
      for (const [route, ready, panel] of views) {
        await page.goto(new URL(file + "#" + route, base).href);
        await page.locator(ready).first().waitFor({ state: "attached" });
        if (route === "explore") await waitForSource(page);
        const { reference, issues } = await page.evaluate(inspect, { route, panel, baseline });
        baseline = reference;
        if (issues.length) errors.push(file + "#" + route + " " + width + "×" + height + " " + issues.join(", "));
      }
    }
  }));
} finally {
  await browser.close();
}
assert.equal(errors.length, 0, errors.join("\n"));
console.log("Cross-tab layouts passed on both themes at", sizes.length, "sizes across", views.length, "views.");
