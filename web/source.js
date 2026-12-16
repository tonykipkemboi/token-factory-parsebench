// Only the 65 public study pages may enter the PDF caches. Local documents
// always use their own short-lived worker and never go through readPdf.
const sources = PDF_HASHES;
const assets = new URL(PDF_ASSETS, document.baseURI).href;
const revision = "66b3830444683607d68ac247b4b0295e101dcc4c";
const root = "https://huggingface.co/datasets/llamaindex/ParseBench-2/resolve/" + revision + "/";
const cacheName = "parsebench-pdf-" + revision;
const recent = new Map();
const pending = new Map();
export const canRender = ["http:", "https:"].includes(location.protocol) && !!crypto.subtle;
let ready;

const pdfOptions = {
  cMapUrl: assets+"cmaps/", cMapPacked: true, standardFontDataUrl: assets+"standard_fonts/",
  wasmUrl: assets+"wasm/", iccUrl: assets+"iccs/", isEvalSupported: false,
  useWasm: false, isOffscreenCanvasSupported: false,
};

async function pdfLibrary() {
  const lib = await import(assets + "pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
  return lib;
}

function renderer() {
  if (!ready) ready = pdfLibrary().then(async lib => {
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

async function pagePng(page, width, height, signal) {
  signal?.throwIfAborted();
  const canvas = document.createElement("canvas");
  const viewport = page.getViewport({scale: width / page.getViewport({scale: 1}).width});
  canvas.width = width;
  canvas.height = height;
  const canvasContext = canvas.getContext("2d", {alpha:false});
  const painting = page.render({canvasContext, viewport, transform:[1,0,0,height/viewport.height,0,0]});
  const cancel = () => painting.cancel();
  signal?.addEventListener("abort", cancel, {once:true});
  try {
    await painting.promise;
    signal?.throwIfAborted();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw Error("Missing image");
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } finally {
    signal?.removeEventListener("abort", cancel);
    canvas.width = canvas.height = 0;
  }
}

// Keep all 3 consumers on the same PNG. The archived study used PyMuPDF;
// a browser uses PDF.js at the same dimensions, so live pixels can differ.
async function renderPage(page) {
  const {pdf, image_px: [width, height]} = sources[page.id];
  const [bytes, {lib, worker}] = await Promise.all([readPdf(page, pdf), renderer()]);
  const task = lib.getDocument({...pdfOptions, data: new Uint8Array(bytes), worker});
  try {
    const doc = await task.promise;
    return await pagePng(await doc.getPage(1), width, height);
  } finally {
    await task.destroy();
  }
}

// A destroyed PDF.js loading task may leave a pending document/page promise.
// Stop waiting immediately when the user replaces a file or switches pages.
async function abortable(promise, signal) {
  if (!signal) return promise;
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, {once:true});
    if (signal.aborted) abort();
  });
  try {
    return await Promise.race([promise, cancelled]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function openLocalPdf(file, signal) {
  signal?.throwIfAborted();
  if (!canRender) throw Error("Open the site on HTTPS or localhost to preview a PDF.");
  if (!file?.size) throw Error("Choose a nonempty PDF.");
  if (file.size > 20 * 1024 * 1024) throw Error("Choose a PDF of 20 MB or less.");

  let task, doc;
  try {
    const bytes = new Uint8Array(await abortable(file.arrayBuffer(), signal));
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw Error();
    const lib = await abortable(pdfLibrary(), signal);
    // With no shared worker or source URL, PDF.js owns this worker and
    // task.destroy() releases it along with the input bytes.
    task = lib.getDocument({
      ...pdfOptions, data: bytes, stopAtErrors: true, maxImageSize: 32_000_000,
      enableXfa: false, verbosity: lib.VerbosityLevel.ERRORS,
    });
    doc = await abortable(task.promise, signal);
    signal?.throwIfAborted();
    if (!Number.isSafeInteger(doc.numPages) || doc.numPages < 1) throw Error();
  } catch (error) {
    await task?.destroy().catch(() => {});
    signal?.throwIfAborted();
    if (error?.name === "PasswordException") throw Error("Choose a PDF without password protection.");
    throw Error("Couldn’t open this file. Choose a valid PDF or export a fresh copy.");
  }

  const lifetime = new AbortController();
  async function render(pageNumber, pageSignal) {
    const active = pageSignal ? AbortSignal.any([lifetime.signal, pageSignal]) : lifetime.signal;
    active.throwIfAborted();
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages)
      throw Error("Choose a page in this PDF.");
    let page;
    try {
      page = await abortable(doc.getPage(pageNumber), active);
      const {width, height} = page.getViewport({scale: 1});
      const longest = Math.max(width, height);
      if (!Number.isFinite(longest) || longest <= 0 || Math.min(width, height) < longest / 20)
        throw Error();
      const scale = 2200 / longest;
      const png = await pagePng(page, Math.round(width * scale), Math.round(height * scale), active);
      active.throwIfAborted();
      return png;
    } catch {
      active.throwIfAborted();
      throw Error("Couldn’t render this page. Try a different page or export a smaller copy.");
    } finally {
      if (!task.destroyed) page?.cleanup();
    }
  }
  let closing;
  function destroy() {
    lifetime.abort();
    return closing ??= task.destroy();
  }
  return {count: doc.numPages, render, destroy};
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
