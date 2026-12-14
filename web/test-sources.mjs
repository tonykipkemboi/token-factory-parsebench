import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
export const hashes = JSON.parse(await read("../benchmark/parsebench/hashes.json"));
const snapshot = await read("../public/snapshot.js");
const { pages } = JSON.parse(snapshot.split(";window.chartFonts=")[0].slice("window.study=".length));
const dataset = "https://huggingface.co/datasets/llamaindex/ParseBench-2/resolve/66b3830444683607d68ac247b4b0295e101dcc4c/";
const sources = new Map();
for (const { id, subset, source_id, source_url } of pages) {
  assert.ok(Object.hasOwn(hashes, id));
  assert.equal(source_url, dataset + subset + "/" + source_id + ".pdf");
  sources.set(source_url, id);
}
assert.equal(sources.size, 65);

// Never forward browser headers, cookies or credentials on a cache miss.
async function download(url, id) {
  const signal = AbortSignal.timeout(18000);
  for (let redirects = 0; redirects <= 5; redirects++) {
    const response = await fetch(url, { signal, redirect: "manual" });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    const location = response.headers.get("location");
    assert.ok(location && response.status >= 300 && response.status < 400,
      id + " download returned " + response.status);
    const next = new URL(location, url);
    assert.ok(next.protocol === "https:" && !next.port &&
      (next.hostname === "huggingface.co" || /\.(cdn|xethub)\.hf\.co$/.test(next.hostname)),
      "Unexpected PDF redirect");
    url = next.href;
  }
  throw Error("Too many redirects fetching " + id);
}

const cache = new Map();
async function reference(url, id) {
  let bytes;
  try {
    bytes = await readFile(new URL("../runs/parsebench/_reference/" + id + ".pdf", import.meta.url));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    bytes = await download(url, id);
  }
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hashes[id].pdf, id + " source mismatch");
  return bytes;
}

// All tests using the viewer allow only their own static files and pinned PDFs.
// Register any mock completion route afterwards so it takes precedence.
export async function routeSources(target, base, errors, { corruptFirstPDF = false } = {}) {
  const requests = [];
  const local = new URL(".", base).href;
  const offline = local.startsWith("file:");
  await target.route("**/*", async route => {
    const req = route.request(), url = req.url();
    if (req.method() === "GET" && !req.headers().authorization) {
      if (url.startsWith(local) || /^(data|blob):/.test(url)) return route.continue();
      const id = sources.get(url);
      if (id && !offline) {
        requests.push(id);
        const corrupt = corruptFirstPDF && requests.length === 1;
        if (!cache.has(url)) cache.set(url, reference(url, id));
        try {
          const bytes = await cache.get(url);
          // Trailing whitespace keeps the PDF readable but changes its digest.
          const body = corrupt ? Buffer.concat([bytes, Buffer.from("\n")]) : bytes;
          return route.fulfill({ body, contentType: "application/pdf", headers: { "access-control-allow-origin": "*" } });
        } catch (err) {
          errors.push(err.message);
          return route.abort();
        }
      }
    }
    errors.push("Blocked " + req.method() + " " + url.split("?")[0].slice(0, 120));
    return route.abort();
  });
  return requests;
}

export async function waitForSource(page, panel = "#a") {
  if (page.url().startsWith("file:")) {
    const notice = page.locator(panel + " .pdf-unavailable");
    await notice.waitFor();
    assert.ok((await notice.innerText()).trim());
    assert.equal(await page.locator(panel + " img[src]").count(), 0);
    return;
  }
  const image = page.locator(panel + " img[src]");
  await image.waitFor({ timeout: 40000 });
  const size = await image.evaluate(async img => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  const id = await page.inputValue(panel === "#a" ? "#page" : "#ex-page");
  assert.deepEqual(size, hashes[id].image_px, id + " rendered size");
}
