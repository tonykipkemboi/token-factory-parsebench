// Compare the two static entry points, offline and on the loopback preview.
// Public source PDFs use the verified local cache when available. No inference.
import { routeSources, waitForSource } from "./test-sources.mjs";
import { chromium } from "playwright-core";
import { mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";

const build = new URL("../public/", import.meta.url);
const qa = new URL("../qa/", import.meta.url);
const http = (process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
const themes = { original: "index.html", nebius: "nebius.html" };
const views = {
  leaderboard: ".lb-row .lb-score b",
  explore: "#b .markdown",
  results: "#overview img",
  "results/settings": "#experiments tbody tr",
  method: "article.methods h1",
  "method/formatting": ".audit tbody tr",
};
const errors = [];
const previewWidths = [390, 1280];
const sizes = [320, 348, 360, 390, 550, 690, 768, 820, 821, 921, 960, 1024, 1031, 1271, 1280, 1440];
await mkdir(qa, { recursive: true });
await Promise.all(Object.values(themes).map(f => access(new URL(f,build))));
const browser = await chromium.launch({ channel: "chrome" });

async function inspect() {
  await document.fonts.ready;
  await Promise.all(Array.from(document.images, img => img.decode()));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  const visible = n => !!(n.offsetWidth || n.offsetHeight) && getComputedStyle(n).visibility !== "hidden";
  const id = e => e.tagName + (e.id ? "#" + e.id : e.className ? "." + e.className : "");
  const children = Array.from(document.body.querySelectorAll("*")).filter(e => e instanceof HTMLElement && visible(e));
  const dimensions = [];
  const colors = new Set(), issues = [];
  for (const link of document.querySelectorAll("a, button")) {
    if (link.closest(".markdown") || !visible(link)) continue;
    if (link.textContent.includes("\u2197") || link.querySelector(".lucide-arrow-up-right, .lucide-external-link"))
      issues.push("Diagonal link arrow on " + link.textContent.trim().slice(0, 50));
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) issues.push("page wider than viewport");
  for (const e of children) {
    const css = getComputedStyle(e);
    const {x,y,width,height} = e.getBoundingClientRect();
    dimensions.push([id(e), x,y,width,height, css.fontFamily,css.fontSize,css.fontWeight,
      css.fontStyle,css.lineHeight,css.letterSpacing, css.textTransform,css.whiteSpace,css.textAlign]);
    colors.add(css.color);
    colors.add(css.backgroundColor);
  }
  const overlap = (a,b) =>
    Math.min(a.right,b.right) - Math.max(a.left,b.left) > 1 &&
    Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 1;
  const branding = [];
  for (const credit of document.querySelectorAll(".served-by")) {
    if (!visible(credit)) continue;
    const box = credit.getBoundingClientRect();
    if (box.left < -1 || box.right > innerWidth+1 || credit.scrollWidth > credit.clientWidth+1)
      issues.push("credit clipped horizontally");
    if (credit.scrollHeight > credit.clientHeight+1) issues.push("credit clipped vertically");
    const image = credit.querySelector("img");
    const link = image?.closest("a");
    if (link?.href !== "https://nebius.com/services/token-factory" || link.target !== "_blank" || !link.relList.contains("noopener"))
      issues.push("service logo must link to Token Factory in a new tab");
    if (!image || !image.complete || !image.naturalWidth || !visible(image))
      issues.push("missing or hidden service logo");
    else {
      const logo = image.getBoundingClientRect();
      branding.push([image.alt, image.naturalWidth, image.naturalHeight, logo.width, logo.height]);
      if (Math.abs((logo.width/ logo.height) / (image.naturalWidth / image.naturalHeight) - 1) > .02)
        issues.push("logo aspect ratio changed");
      const nodes = document.createTreeWalker(credit, NodeFilter.SHOW_TEXT);
      for(let t=nodes.nextNode();t;t=nodes.nextNode()){
        if(!t.textContent.trim())continue;
        const r=document.createRange();r.selectNodeContents(t);
        if([...r.getClientRects()].some(b=>overlap(b,logo))) issues.push("credit text overlaps logo");
      }
    }
    for (const other of children) {
      if (!credit.contains(other) && !other.contains(credit) && overlap(box, other.getBoundingClientRect()))
        issues.push("service credit overlaps "+id(other));
    }
  }
  const plotted = Array.from(document.querySelectorAll(".handbar path"));
  const barColors = [...new Set(plotted.flatMap(n => [getComputedStyle(n).stroke,getComputedStyle(n).fill]))];
  const fonts = [...document.fonts].filter(f=>f.status==="loaded").map(f=>f.family).sort();
  const paths = plotted.map(n=>n.getAttribute("d"));
  const body = getComputedStyle(document.body);
  return { text: document.body.innerText, dimensions, colors:[...colors].sort(), branding, issues,
    barColors, paths, fonts, bodyInk:body.color, bodyFont:body.fontFamily };
}

async function pair(base, width) {
  const mode = base === http ? "http" : "file";
  const viewport = {width, height:width < 700 ? 844 : 900};
  const ctx=await browser.newContext({viewport, serviceWorkers:"block", reducedMotion:"reduce"});
  await routeSources(ctx, base, errors);
  const tabs = await Promise.all(Object.keys(themes).map(async key=>{
    const p=await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on("pageerror",e=>errors.push([mode,width,key,e.message]));
    p.on("response",r=>{if(r.status()>=400)errors.push([mode,width,key,r.status(),r.url()])});
    return {p,key};
  }));
  try {
    for (const [view, selector] of Object.entries(views)) {
      const flags = [];
      const [a,b]=await Promise.all(tabs.map(async ({p,key})=>{
        await p.goto(base + themes[key] + "#" + view);
        await p.waitForSelector(selector,{state:"attached"});
        if (view==="explore") await waitForSource(p);
        const data=await p.evaluate(inspect);
        if (data.issues.length) flags.push(key+": "+data.issues.slice(0,4).join(", "));
        if (mode==="http" && previewWidths.includes(width) && view==="leaderboard")
          await p.screenshot({path:fileURLToPath(new URL(key+"-"+width+".png",qa)),animations:"disabled"});
        return data;
      }));
      if (a.text!==b.text) flags.push("visible text differs");
      if (a.dimensions.length!==b.dimensions.length) flags.push("element count differs");
      const mismatch = a.dimensions.findIndex((row,i)=>!isDeepStrictEqual(row,b.dimensions[i]));
      if (mismatch>=0) flags.push(["geometry or typography",a.dimensions[mismatch],b.dimensions[mismatch]]);
      if (isDeepStrictEqual(a.colors,b.colors)) flags.push("no palette change");
      if (!isDeepStrictEqual(a.branding,b.branding)) flags.push("credit geometry differs");
      if (a.bodyFont!==b.bodyFont || !isDeepStrictEqual(a.fonts,b.fonts)) flags.push("loaded fonts differ");
      if (a.bodyInk===b.bodyInk || b.bodyInk!=="rgb(5, 43, 66)") flags.push("incorrect body palette");
      if (view==="leaderboard") {
        if (!a.branding.length || !b.branding.length) flags.push("no visible Token Factory logo");
        if (!a.fonts.includes("Geist") || !a.fonts.includes("Caveat")) flags.push("missing leaderboard fonts");
        if (!a.paths.length || !isDeepStrictEqual(a.paths,b.paths)) flags.push("hand-drawn geometry differs");
        if (isDeepStrictEqual(a.barColors,b.barColors) || !b.barColors.includes("rgb(50, 119, 255)") ||
            !b.barColors.includes("rgb(205, 240, 253)")) flags.push("incorrect chart palette");
      }
      if (flags.length) errors.push([mode,width,view,...flags]);
    }
  } finally {
    await ctx.close();
  }
}
try {
  for(const base of [http,build.href]){
    const widths = base===http?sizes:previewWidths;
    for(let i=0;i<widths.length;i+=2)
      await Promise.all(widths.slice(i,i+2).map(w=>pair(base,w)));
    console.log(base===http?"HTTP":"file",widths.length+" widths",Object.keys(views).length+" views","× both palettes");
  }
} finally {
  await browser.close();
}
if(errors.length)console.error(JSON.stringify(errors.slice(0,12)));
assert.equal(errors.length,0,"Theme comparison failed");
console.log("PASS. Same text, dimensions and fonts. Separate color palettes, logo and collision checks passed.");
