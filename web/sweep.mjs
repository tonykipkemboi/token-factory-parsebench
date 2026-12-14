import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: "chrome" });
try {
  const t = await b.newPage();
  let errors = [];
  t.on("pageerror", (e) => errors.push(e.message));
  await t.goto((process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/"));
  console.log(
    await t.evaluate(async () => {
      let checked = 0,
        tables = 0;
      for (const p of window.study.pages) {
        for (let i = 0; i < p.runs.length; i++) {
          await new Promise((done) => {
            window.addEventListener("hashchange", done, { once: true });
            location.hash = `#explore/${p.id}/${i+2}/-1`;
          });
          if (Number(document.querySelector("#modelb").value)!==i || !document.querySelector("#b .details")) throw Error(p.id + i);
          tables += document.querySelectorAll("#b table").length;
          checked++;
        }
        // Page data loads asynchronously. Wait for src before requesting a decode.
        const img = document.querySelector(".sheet img");
        for (let wait=0; !img.src && wait<200; wait++)
          await new Promise(done => setTimeout(done, 25));
        if (!img.src) throw Error("Missing page image "+p.id);
        await img.decode();
      }
      return { checked, tables };
    }),
  );
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
