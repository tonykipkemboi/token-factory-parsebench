import { routeSources, waitForSource } from "./test-sources.mjs";
import { chromium } from 'playwright-core';
import { readFileSync,mkdirSync } from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome'});
const out=resolve('../qa');
mkdirSync(out,{recursive:true});
const issues=[];
try{
 for(const width of [1440,1280,1024,820,768,690,550,390,360,320]){
    const p=await browser.newPage({viewport:{width,height:width>980?920:865}});
    p.setDefaultTimeout(4000);
    const base=width===390||width===1280?pathToFileURL(resolve('../public/index.html')).href:(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
    const sources = await routeSources(p, base, issues);
    p.on('pageerror',e=>{issues.push([width,e.message])});
    p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes("ABORTED"))issues.push([width,r.url()])});
    const snap=async name=>{
      await p.evaluate(async()=>{await document.fonts.ready});
      const glitches=await p.evaluate(()=>{
        const g=[];
        if(document.documentElement.scrollWidth>innerWidth)g.push("page width");
        for(const node of document.querySelectorAll(".lb-line>*,.lb-metrics>*,.field-guide li,.lb-head,.lb-tools,.lb-metric button,nav,header .wrap,.lb-extra,#pick-tray")){
          if(!node.clientWidth || node instanceof SVGElement)continue;
          if(node.scrollWidth-node.clientWidth>1)g.push([node.className,node.textContent.slice(0,40),node.scrollWidth-node.clientWidth])
        }
        for(const node of document.querySelectorAll('.lb-line,.lb-nav,nav,.lb-tools,.lb-heading .own-actions,.lb-heading .intro')){
          const items=[...node.children].map(el=>el.getBoundingClientRect()).filter(r=>r.width>1);
          if(items.some((a,i)=>items.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)))g.push(node.className+" collision");
        }
        const head=document.querySelector('.lb-head');
        if(head)for(const sel of ['.lb-score b','.lb-done','.lb-cost']){
          const h=head.querySelector(sel==='.lb-score b'?'#lb-score':sel==='.lb-cost'?'#lb-cost':sel);
          if(!h || !h.getClientRects().length)continue;
          for(const c of document.querySelectorAll('.lb-item .lb-line '+sel)){
            if(!c.getClientRects().length)continue;
            const diff=Math.abs(h.getBoundingClientRect().right-c.getBoundingClientRect().right);
            if(diff>1)g.push(['column alignment',sel,diff]);
          }
        }
        return g;
      });
      if(glitches.length)issues.push([width,name,glitches.slice(0,4)]);
      if([320,1280,360,390,768,1440].includes(width))await p.screenshot({path:out+"/lb-"+width+"-"+name+".png"});
    };
    await p.goto(base);
    await p.waitForSelector(".lb-item");
    const n=await p.locator("#lb-rows details").count();
    assert.equal(n,11);
    assert.equal(await p.locator('.field-guide .guide-pic').count(),3);
    assert.equal(await p.locator('.lb-grid svg.handbar').count(),11);
    assert.equal(await p.locator('.lb-item.lead .lb-score b').innerText(),"84.46");
    assert.equal(await p.locator('.lb-foot a[href="https://www.parsebench.ai/"]').count(),1);
    assert.ok(!/Claude|Gemini|GPT-|OCRia|GLM-5\.4/.test(await p.locator('body').innerText()));
    assert.ok(!/replay/i.test(await p.locator('#lb-rows').innerText()));
    assert.ok(await p.isVisible('#lb-replay'));
    assert.equal(await p.getAttribute('#lb-replay','href'),'#benchmark/replay');
    await snap("home");
    for(const [metric,score] of [['text','98.31'],['charts','90.21'],['formatting','93.73'],['forms','79.85'],['tables','92.72'],['layout','88.66']]){
      await p.locator(`[data-metric="${metric}"]`).click();
      assert.equal(await p.locator(".lb-score b").first().innerText(),score);
      if(metric==='formatting')await snap("formatting");
    }
    await p.fill("#lb-query","Qwen");
    assert.equal(await p.locator("#lb-rows details").count(),1);
    await p.locator(".lb-item summary").click();
    assert.equal(await p.locator(".lb-score b").innerText(),"19.25");
    assert.equal(await p.locator(".sketch-crown").count(),0);
    await snap("qwen");
    await p.fill("#lb-query","");
    await p.locator("#lb-cost").click();
    assert.equal(await p.locator(".lb-cost").first().innerText(),"0.031¢*");
    await snap("cost");
    await p.locator("[data-metric=tables]").click();
    await p.locator('.lb-pick').first().check();
    await p.locator('.lb-pick').nth(1).check();
    assert.equal(await p.locator(".lb-pick:disabled").count(),0);
    await p.locator('.lb-pick').nth(2).check();
    assert.equal(await p.locator('#pair-0 option').count(),3);
    await p.selectOption('#pair-1','6');
    assert.equal(await p.locator('#lb-compare').getAttribute('href'),'#explore/financial-tables-01/8/5');
    const [sheet]=await Promise.all([p.waitForEvent('download'),p.click("#lb-template")]);
    assert.equal(readFileSync(await sheet.path(),"utf8").trim().split("\n").length,31);
    await snap('shortlist');
    await p.locator('.lb-pick').nth(2).uncheck();
    const target=await p.locator('#lb-compare').getAttribute('href');
    assert.equal(target,'#explore/financial-tables-01/11/5');
    await snap('pair');
    if(width===390||width===1440){
      for(const [btn,len] of [["#lb-template",21],["#lb-download",12]]){
        const [d]=await Promise.all([p.waitForEvent('download'),p.click(btn)]);
        const data=readFileSync(await d.path(),"utf-8");
        assert.equal(data.trim().split("\n").length,len);
        assert.ok(data.includes('Inkling-2-Small')&&data.includes('muse-spark-open'));
      }
    }
    await p.click("#lb-compare");
    await p.waitForSelector("#modela");
    assert.equal(await p.inputValue('#modela'),'3');
    assert.equal(await p.inputValue('#modelb'),'9');
    assert.deepEqual(sources, [], "The leaderboard and model comparison should not request source PDFs");
    await p.click("#switch");
    await waitForSource(p);
    assert.deepEqual(sources, base.startsWith("file:") ? [] : ["financial-tables-01"]);
    await p.click("#switch");
    await p.waitForSelector("#modela");
    assert.equal(await p.inputValue("#modela"),"3");
    await p.click('nav a[href="#leaderboard"]');
    await p.waitForSelector("#pick-tray");
    await p.locator("[data-remove]").first().click();
    await p.locator("[data-remove]").first().click();
    assert.equal(await p.locator(".lb-pick:checked").count(),0);
    await p.close();
    console.log(width,n,"endpoints",issues.length,"issues");
 }
}finally{await browser.close()}
console.log(JSON.stringify(issues.slice(0,15)));assert.equal(issues.length,0);
