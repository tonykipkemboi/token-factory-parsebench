import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {mkdir} from "node:fs/promises";

const root = process.env.EXPERIMENT_URL || "http://127.0.0.1:8731/";
const recipe = "https://github.com/nebius/token-factory-cookbook/tree/main/evaluations/benchmark-vision-models";
const end = "https://raw.githubusercontent.com/nebius/token-factory-cookbook/main/evaluations/benchmark-vision-models/AGENTS.md";
await mkdir("../qa", {recursive:true});
const browser = await chromium.launch({channel:"chrome"});
try {
  for (const [page,width] of [["index.html",1060],["nebius.html",390],["index.html",320]]) {
    const tab = await browser.newPage({viewport:{width,height:830}});
    const errors=[];
    tab.on("pageerror",err=>errors.push(err.message));
    await tab.route("**/*",r=>{
      if (r.request().method()==="GET" && r.request().url().startsWith(root)) return r.continue();
      errors.push("Unexpected network request");
      return r.abort();
    });
    await tab.addInitScript(() => {
      Object.defineProperty(navigator,"clipboard",{value:{writeText(s){
        if(window.denyCopy)throw new Error("Blocked");
        window.copied=s;
      }}});
    });
    await tab.goto(root+page+"#method");
    const prompt = tab.locator("#agent-text");
    await prompt.waitFor();
    await tab.evaluate(()=>document.fonts.ready);
    assert.equal(await tab.locator('.agent-box p a[target=_blank]').getAttribute('href'),recipe);
    assert.equal(await tab.locator('.agent-note a').getAttribute('href'),"https://github.com/nebius/token-factory-cookbook/blob/main/evaluations/benchmark-vision-models/AGENTS.md");
    assert.equal(await tab.locator('details a[href$="#requirements-and-setup"]').getAttribute('href'),recipe+"#requirements-and-setup");
    await tab.screenshot({path:"../qa/agent-"+width+".png"});
    for(const plan of ["custom","study"]){
      await tab.click('[data-plan="'+plan+'"]');
      await tab.click("#agent-copy");
      const rendered=await prompt.innerText();
      assert.equal(await tab.evaluate(()=>window.copied),rendered);
      assert(rendered.includes("evaluations/benchmark-vision-models/ in nebius/token-factory-cookbook"));
      assert(rendered.endsWith(end) && rendered.includes(plan==="study"?"65-page":"my task"));
      assert.equal(await tab.locator('#toast').textContent(),"Prompt copied");
      assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await tab.click('nav [href="#leaderboard"]');
    const pick=tab.locator(".lb-pick").first();
    const id=await pick.evaluate(el=>window.study.models[Number(el.value)]);
    await pick.check();
    await tab.click('nav [href="#method"]');
    await tab.evaluate(()=>{window.denyCopy=true});
    await tab.click("#agent-copy");
    assert((await prompt.innerText()).includes(id));
    assert.equal(await tab.evaluate(()=>getSelection().toString()),await prompt.innerText());
    assert.deepEqual(errors,[]);
    await tab.close();
  }
  console.log("Agent prompts, shortlist, guide, clipboard fallback and mobile widths passed.");
}finally{await browser.close()}
