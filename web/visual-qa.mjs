/**
 * Local visual regression checks. Serve ../public on 127.0.0.1:8731 first.
 * node web/visual-qa.mjs [360x800 768x1024 1280x800 ...]
 * Only preview assets and pinned public PDFs are allowed. No key is entered.
 * review.json lists deliberate scrollers separately from page overflow.
 */
import { routeSources, waitForSource } from "./test-sources.mjs";
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";

const origin = new URL(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/").origin;
assert.equal(new URL(origin).hostname, "127.0.0.1");
const output = fileURLToPath(new URL("../qa/", import.meta.url));
await mkdir(output, {recursive:true});
const defaults = ["360x800", "390x844", "768x1024", "1024x768", "1280x800", "1440x900"];
const sizes = process.argv.length > 2 ? process.argv.slice(2) : defaults;
const browser = await chromium.launch({channel:"chrome"});
const results = [];

function audit() {
  const issues = [], scrollAreas = [], labels = [];
  const root = document.documentElement;
  if (root.scrollWidth > innerWidth+1)
    issues.push({kind:"page overflow", width:root.scrollWidth, excess:root.scrollWidth-innerWidth});
  const $ = sel => [...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length);
  const ident = e => e.id ? "#"+e.id : e.classList.length ? "."+[...e.classList].join(".")
    : e.tagName.toLowerCase()+" "+(e.getAttribute("aria-label") || e.innerText || "").trim().slice(0,30);
  const docAreas = ".scroll,.ex-scroll,.view,.ex-view,.stories";
  for (const e of $(docAreas)) {
    const dx = e.scrollWidth-e.clientWidth, dy = e.scrollHeight-e.clientHeight;
    if(dx>1 || dy>1) scrollAreas.push({el:ident(e),width:e.clientWidth,dx,dy});
  }
  const sel = "header .wrap,header nav,header nav a,.intro,.intro h1,.toolbar,.toolbar>.pager,.bar,.details>div,.details>div>*,.tabs,.ex-stat,.ex-stat>div,.ex-stat b,.ex-over,.ex-tabs,.ex-controls,.ex-controls label,#ex-compare,.ex-label,.ex-meta,footer,article h1,article h2,article p,dialog[open],dialog form,button,.btn,select,input";
  const ctx = document.createElement("canvas").getContext("2d");
  for(const el of $(sel)){
    if (el.closest(docAreas) && !el.closest(".details")) continue;
    const box=el.getBoundingClientRect(), css=getComputedStyle(el);
    if(box.width<1 || box.height<1)continue;
    const name=ident(el);
    if(box.left < -1 || box.right>innerWidth+1)
      issues.push({kind:"offscreen",el:name,left:Math.round(box.left),right:Math.round(box.right)});
    if(el.tagName==="SELECT"){
      const arrow=el.parentElement.querySelector(":scope > svg")?.getBoundingClientRect();
      if(arrow?.width && (arrow.right>box.right+1 || arrow.left<box.left-1))
        issues.push({kind:"detached chevron",el:name,dx:Math.round(arrow.right-box.right)});
      const option=el.selectedOptions[0]?.label;
      if (!option) continue;
      ctx.font=css.fontWeight+" "+css.fontSize+" "+css.fontFamily;
      const available=el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
      const want=ctx.measureText(option).width;
      labels.push({el:name,value:option,available,required:Math.ceil(want),ellipsized:want-available>2});
      continue;
    }
    if (el.scrollWidth>el.clientWidth+2 && el.clientWidth>1 && el.tagName!=="INPUT")
      issues.push({kind:"content wider than control",el:name,dx:el.scrollWidth-el.clientWidth});
    if (el.scrollHeight>el.clientHeight+2 && ["clip","hidden"].includes(css.overflowY))
      issues.push({kind:"height clipped",el:name,dy:el.scrollHeight-el.clientHeight});
    if (el.matches("dialog") && (box.top < -1 || box.bottom>innerHeight+1))
      issues.push({kind:"dialog partly offscreen",el:name});
    for(let p=el.parentElement;p && p!==document.body;p=p.parentElement){
      const b=p.getBoundingClientRect(), style=getComputedStyle(p);
      if ((["clip","hidden"].includes(style.overflowX) && (box.left<b.left-2 || box.right>b.right+2)) ||
          (["clip","hidden"].includes(style.overflowY) && (box.top<b.top-2 || box.bottom>b.bottom+2))){
        issues.push({kind:"ancestor clips",el:name,ancestor:ident(p)});
        break;
      }
    }
  }
  // An absolute icon might sit within the whitespace next to a line of text.
  // Compare against the actual glyph rows instead of the containing block.
  function bounds(el) {
    if (!el.matches(".stories button > div")) return [el.getBoundingClientRect()];
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const range=document.createRange(), boxes=[];
    while(walker.nextNode()){
      range.selectNodeContents(walker.currentNode);
      boxes.push(...range.getClientRects());
    }
    return boxes;
  }
  const overlaps=(x,y)=>Math.min(x.right,y.right)-Math.max(x.left,y.left)>2 && Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>2;
  for(const parent of $("nav,.bar,.toolbar,.ex-over,.ex-tabs,.ex-controls,.ex-stat,.intro,.details>div,.ex-download,.stories button")){
    const items=[...parent.children].filter(e=>e.getClientRects().length && !e.matches(".grow"));
    for(const [i,a] of items.entries())for(const b of items.slice(i+1)){
      if(bounds(a).some(x=>bounds(b).some(y=>overlaps(x,y))))
        issues.push({kind:"overlapping siblings",parent:ident(parent),el:ident(a),other:ident(b)});
      if(parent.matches(".ex-stat")) {
        const x=a.getBoundingClientRect(), y=b.getBoundingClientRect();
        if(Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>2 && Math.abs(x.top-y.top)>2)
          issues.push({kind:"stat borders misaligned",el:ident(parent),dy:Math.round(Math.abs(x.top-y.top))});
      }
    }
  }
  const scroller=document.querySelector(".ex-scroll");
  const last=scroller?.querySelector("tbody tr .ex-action");
  const score=scroller?.querySelector("tbody tr .ex-value");
  const initiallyVisible=e=>e ? e.getBoundingClientRect().right<=scroller.getBoundingClientRect().right : null;
  const stickyWidth=scroller?.querySelector("th")?.getBoundingClientRect().width;
  const affordances=[$("#ex-raw"), $("#close"), $("#run"),$(".ex-action"),$(".tabs button"),$(".bar [data-tool]")].flatMap(xs=>xs.slice(0,1)).map(e=>{
    const b=e.getBoundingClientRect();return {el:ident(e),size:[Math.round(b.width),Math.round(b.height)]};
  });
  return {hash:location.hash,width:innerWidth,height:innerHeight,docHeight:root.scrollHeight,issues,labels,scrollAreas,affordances,
    ...(scroller ? {table:{visible:scroller.clientWidth,whole:scroller.scrollWidth,firstColumn:Math.round(stickyWidth),actionInitiallyVisible:initiallyVisible(last),scoreInitiallyVisible:initiallyVisible(score)}}:{})};
}

async function check(size) {
  assert.match(size,/^\d{3,4}x\d{3,4}$/);
  const [width,height]=size.split("x").map(Number);
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:width<820,hasTouch:width<=1024,serviceWorkers:"block",reducedMotion:"reduce"});
  const report={size,views:{},errors:[],blocked:[]};
  results.push(report);
  page.on("pageerror",e=>report.errors.push(e.message));
  page.on("response",r=>{if(r.status()>=400)report.errors.push(r.status()+" "+r.url().slice(0,180))});
  page.setDefaultTimeout(12000);
  await routeSources(page, origin, report.blocked);
  async function shot(name,fullPage=true){
    await page.evaluate(async()=>{
      window.scrollTo(0,0);
      await document.fonts.ready;
      await Promise.all([...document.images].filter(i=>i.src).map(i=>i.decode()));
      await new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(res)));
    });
    const frame=await page.evaluate(audit);
    frame.file=size+"-"+name+".png";
    report.views[name]=frame;
    await page.screenshot({path:join(output,frame.file),fullPage,animations:"disabled",caret:"hide"});
  }
  try {
    await page.goto(origin+"/#explore");
    await waitForSource(page);
    await page.waitForSelector("#b .markdown");
    await shot("explorer");
    await page.click("#run");
    await page.waitForSelector("dialog[open] #key");
    await shot("dialog",false);
    await page.click("#close");
    await page.waitForSelector("dialog[open]",{state:"hidden"});
    await page.click("#switch");
    await page.waitForSelector("#modela");
    await page.click('[data-case="1"]');
    await page.waitForSelector("td mark");
    await waitForSource(page);
    await shot("compare");
    await page.selectOption("#subset","layout");
    await page.waitForSelector("#modelb");
    await waitForSource(page);
    await shot("layout");
    await page.click('nav a[href="#method"]');
    await page.waitForSelector("article h1");
    await shot("method");
    await page.click('nav a[href="#results"]');
    await page.waitForSelector("#overview img",{state:"attached"});
    await shot("results");
    await page.selectOption("#sub","charts");
    await page.waitForSelector("#plot a",{state:"attached"});
    await shot("subset");
    await page.click('nav a[href="#results"]');
    await page.click(".trial-link[href='#results/settings']");
    await page.waitForSelector("#experiments tbody tr");
    await shot("recovery");
    await page.click("[data-xtab=levels]");
    await page.selectOption("#ex-select","all");
    await page.waitForSelector("#ex-metric");
    await shot("levels");
    await page.selectOption("#ex-select","Qwen/Qwen3.8-27B");
    await page.selectOption("#ex-metric","s/charts");
    await shot("filtered");
    await page.click("[data-xtab=recovery]");
    await page.locator(".ex-action").first().click();
    await waitForSource(page, "#ex-img");
    await page.waitForSelector("#ex-out > *");
    await shot("inspector");
    await page.click("#ex-raw");
    await page.waitForSelector("#ex-out pre");
    await waitForSource(page, "#ex-img");
    await shot("raw");
  } catch(e) {
    report.errors.push(e.message.slice(0,600));
    await page.screenshot({path:join(output,size+"-error.png")}).catch(()=>{});
  } finally {
    await page.close();
    const views=Object.values(report.views), problems=views.flatMap(v=>v.issues);
    console.log(size,views.length+" views",problems.length+" layout flags",report.errors,report.blocked);
  }
}

try {
  for(let i=0;i<sizes.length;i+=2) await Promise.all(sizes.slice(i,i+2).map(check));
  await writeFile(join(output,"review.json"),JSON.stringify(results,null,2)+"\n");
  if(results.some(r=>r.errors.length||r.blocked.length||Object.values(r.views).some(v=>v.issues.length)))process.exitCode=1;
} finally {
  await browser.close();
}
