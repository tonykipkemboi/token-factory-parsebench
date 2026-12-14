// The only inputs here are the 65 public study pages. No prompts, hosted
// responses, access keys or signed download redirects go in the PDF cache.
const sources = PDF_HASHES;
const assets = new URL(PDF_ASSETS, document.baseURI).href;
const revision = "66b3830444683607d68ac247b4b0295e101dcc4c";
const root = "https://huggingface.co/datasets/llamaindex/ParseBench-2/resolve/" + revision + "/";
const cacheName = "parsebench-pdf-" + revision;
const recent = new Map();
const pending = new Map();
export const canRender = ["http:", "https:"].includes(location.protocol) && !!crypto.subtle;
let ready;

function renderer() {
  if (!ready) ready = import(assets + "pdf.min.mjs").then(async lib => {
    lib.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
    const worker = new lib.PDFWorker();
    await worker.promise;
    return {lib, worker};
  }).catch(error => { ready = null; throw error; });
  return ready;
}

// Start preparing the local renderer on intent, without contacting Hugging Face.
export function warmRenderer() {
  if (canRender && !navigator.connection?.saveData) renderer().catch(() => {});
}

async function valid(bytes, sha) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map(n => n.toString(16).padStart(2, "0")).join("") === sha;
}

async function readPdf(page, sha) {
  const url = page.source_url;
  if (!url.startsWith(root) || !url.endsWith(".pdf")) throw Error("Unexpected dataset URL");
  let cache;
  try {
    cache = await caches.open(cacheName);
    const hit = await cache.match(url);
    if (hit) {
      const bytes = await hit.arrayBuffer();
      if (await valid(bytes, sha)) return bytes;
      await cache.delete(url);
    }
  } catch { /* Storage may be disabled. A direct fetch still works. */ }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const response = await fetch(url, {
      credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw Error("PDF unavailable");
    const bytes = await response.arrayBuffer();
    if (!await valid(bytes, sha)) throw Error("Unexpected PDF revision");
    if (cache) {
      // Cache verified bytes only, never the short-lived CDN URL or headers.
      const copy = new Response(bytes, {headers: {"Content-Type": "application/pdf"}});
      cache.put(url, copy).catch(() => {});
    }
    return bytes;
  } finally {
    clearTimeout(timeout);
  }
}

// Keep all 3 consumers on the same PNG. The archived study used PyMuPDF;
// a browser uses PDF.js at the same dimensions, so live pixels can differ.
async function renderPage(page) {
  const {pdf, image_px: [width, height]} = sources[page.id];
  const [bytes, {lib, worker}] = await Promise.all([readPdf(page, pdf), renderer()]);
  const task = lib.getDocument({
    data: new Uint8Array(bytes), worker, cMapUrl: assets+"cmaps/", cMapPacked: true,
    standardFontDataUrl: assets+"standard_fonts/", wasmUrl: assets+"wasm/",
    iccUrl: assets+"iccs/", isEvalSupported: false, useWasm: false,
    isOffscreenCanvasSupported: false,
  });
  const canvas = document.createElement("canvas");
  try {
    const doc = await task.promise;
    const first = await doc.getPage(1);
    const viewport = first.getViewport({scale: width / first.getViewport({scale: 1}).width});
    canvas.width = width;
    canvas.height = height;
    const canvasContext = canvas.getContext("2d", {alpha:false});
    await first.render({canvasContext, viewport, transform:[1,0,0,height/viewport.height,0,0]}).promise;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw Error("Missing image");
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } finally {
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}

function touch(id) {
  const src = recent.get(id);
  recent.delete(id);
  recent.set(id, src);
  return src;
}

export function loadPage(page) {
  if (!canRender) return Promise.reject(Error("An HTTPS or localhost connection is required."));
  const id = page.id;
  if (recent.has(id)) return Promise.resolve(touch(id));
  if (!pending.has(id)) {
    const work = renderPage(page).then(url => {
      recent.set(id,url);
      if (recent.size > 8) recent.delete(recent.keys().next().value);
      return url;
    }).finally(() => pending.delete(id));
    pending.set(id, work);
  }
  return pending.get(id);
}

export function showSource(view, page, paint) {
  if (recent.has(page.id)) {
    // Keep zoom, region toggles and returning to a recent page synchronous.
    paint(touch(page.id));
    return;
  }
  const current = document.createElement("div");
  current.className = "pdf-pending";
  current.setAttribute("role","status");
  current.textContent = "Loading PDF from Hugging Face…";
  view.replaceChildren(current);
  const fail = () => {
    if (!current.isConnected) return;
    current.className = "pdf-unavailable";
    const link = document.createElement("a");
    link.href = page.source_url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open PDF on Hugging Face ↗";
    current.textContent = canRender ? "Couldn’t load the PDF." : "Open the hosted site to preview this PDF.";
    if (canRender) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry";
      retry.onclick = () => showSource(view,page,paint);
      current.append(retry);
    }
    current.append(link);
  };
  loadPage(page).then(url => {
    if (current.isConnected) paint(url);
  }).catch(fail);
}
