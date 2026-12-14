import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
const browser=await chromium.launch({channel:"chrome"});
try {
  for (const width of [320,390,550,768,960,981,1024,1070,1100,1200,1280,1440,1680]){
    const tab=await browser.newPage({viewport:{width,height:900}});
    tab.setDefaultTimeout(5000);
    const base=width===390||width===1280?new URL('../public/nebius.html',import.meta.url).href:(process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/");
    await tab.goto(base+'#method/formatting');
    await tab.evaluate(()=>document.fonts.ready);
    if([320,1280].includes(width))await tab.screenshot({path:fileURLToPath(new URL('../qa/audit-'+width+'.png',import.meta.url)),fullPage:width===320});
    assert.equal(await tab.locator('#audit-rows tr').count(),11);
    assert.equal(await tab.locator('.audit table[aria-label^="Overall scores"] tbody tr').count(),8);
    for(const [metric,expected] of [['overall',['67.41','78.95','7 → 4']],['layout',['19.25','88.53','8 → 2']]]){
      await tab.locator('[data-key='+metric+']').click();
      assert.deepEqual(await tab.locator('#audit-rows .changed td').allTextContents(),expected);
      assert(await tab.evaluate(()=>[...document.querySelectorAll('.audit-frame')].every(e=>e.scrollWidth<=e.clientWidth+1)));
    }
    await tab.locator('.backlink').click();
    await tab.locator('a[href="#method/formatting"]').waitFor();
    await tab.locator('nav [href="#leaderboard"]').click();
    await tab.locator('.lb-row').first().waitFor();
    const guide=await tab.evaluate(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('.field-guide span')].map(x=>x.getBoundingClientRect().y.toFixed(1));
    });
    console.log(width,guide);
    if([1280,320].includes(width)){
      await tab.locator("[data-metric=charts]").click();
      for(const el of await tab.locator('.lb-pick').all())await el.evaluate(node=>node.click());
      const [download]=await Promise.all([tab.waitForEvent("download"),tab.locator("#lb-template").click()]);
      let txt=""; for await(const chunk of await download.createReadStream())txt+=chunk;
      const rows=txt.trim().split("\r\n").slice(1);
      assert.equal(rows.length,110);
      assert.equal(new Set(rows.map(r=>r.split('","')[5])).size,11);
      assert(rows.every(x=>x.includes('"Data point"')));
      await tab.locator('#lb-clear-picks').click();
      assert.equal(await tab.locator('.lb-pick:checked').count(),0);
    }
    await tab.close();
  }
}finally{await browser.close()}
