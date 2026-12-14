import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { hashes, routeSources, waitForSource } from "./test-sources.mjs";

const b = await chromium.launch({ channel: "chrome" });
try {
  const t = await b.newPage();
  const errors = [];
  t.on("pageerror", (e) => errors.push(e.message));
  const base = process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/";
  const sources = await routeSources(t, base, errors);
  await t.goto(base);
  assert.deepEqual(sources, []);
  let checked = 0, tables = 0;
  for (const id of Object.keys(hashes)) {
    const counts = await t.evaluate(async id => {
      const p = window.study.pages.find(p => p.id === id);
      let tables = 0;
      for (let i = 0; i < p.runs.length; i++) {
        await new Promise((done) => {
          window.addEventListener("hashchange", done, { once: true });
          location.hash = `#explore/${id}/${i+2}/-1`;
        });
        if (Number(document.querySelector("#modelb").value)!==i || !document.querySelector("#b .details")) throw Error(id + i);
        tables += document.querySelectorAll("#b table").length;
      }
      return { checked: p.runs.length, tables };
    }, id);
    await waitForSource(t);
    checked += counts.checked;
    tables += counts.tables;
  }
  assert.equal(checked, 715);
  assert.deepEqual([...new Set(sources)], Object.keys(hashes));
  assert.deepEqual(errors, []);
  console.log({ checked, tables, sources: sources.length });
} finally {
  await b.close();
}
