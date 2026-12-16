import "./leaderboard.css";
import { strokeBar, crown, workflow } from "./sketch";
const tasks={overall:"Overall",text:"Text",formatting:"Formatting",tables:"Tables",charts:"Charts",layout:"Layout",forms:"Forms"};
const fields={overall:"Key field",text:"Name",formatting:"Deleted clause",tables:"Total due",charts:"Data point",layout:"Bounding box",forms:"Checkbox state"};
const firstPage={overall:"charts-02",text:"text-01",formatting:"strikeout-01",tables:"financial-tables-01",charts:"charts-02",layout:"layout-01",forms:"forms-01"};
const money=x=>x==null?"—":x.toFixed(3)+"¢";
const metrics=Object.keys(tasks);
function download(file,rows){
 const csv=rows.map(row=>row.map(x=>'"'+String(x??"").replaceAll('"','""')+'"').join(",")).join("\r\n")+"\r\n";
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),8000);
}
function scores(rows){
 download("token-factory-65.csv",[
 ["model_id","sample_pages","scored",...metrics,"estimated_usd_65","estimated_us_cents_per_input_page","unpriced_attempts"],
 ...rows.map(r=>[r.model,r.pages,r.scored,...metrics.map(k=>r[k].toFixed(6)),r.usd.toFixed(9),r.cents.toFixed(6),r.unpriced])]);
}
function sheet(rows,metric){
 // Same case IDs and expected fields for every shortlisted model. No documents leave the browser.
 download("pdf-evaluation.csv",[
 ["case","pdf","page","field","expected","model_id","actual","pass","latency_ms","cost_usd","notes"],
 ...Array.from({length:10},(_,i)=>rows.map(r=>[i+1,"","",fields[metric],"",r.model,"","","","",""])).flat()]);
}
const chosen=new Set();
export const shortlist = models => [...chosen].map(index => models[index]);
export function leaderboard({main,models,esc,icon,icons,name}){
 const rows=window.localScores.study.map(r=>({...r,index:models.indexOf(r.model),label:name(models.indexOf(r.model))}));
 const get=s=>main.querySelector(s);
 const [hash,params]=location.hash.split("?");
 let search=new URLSearchParams(params).get("q")||"",metric=hash.split("/").find(s=>metrics.includes(s))||"overall";
 let order="score", reverse=false;
 main.innerHTML=`<div id="leader">
   <div class="intro"><h1>PDF parsing on Token Factory</h1><div class="own-actions"><a href="#upload" class="btn black">${icon("file-text")} Try your PDF</a><button id="lb-download" aria-label="Download scores CSV">${icon("download")}<span>Scores CSV</span></button></div></div>
   <p class="lb-intro">10 open-weight models · 11 endpoints · 65 pages from <a href="https://www.parsebench.ai/" target="_blank" rel="noreferrer">LlamaIndex’s ParseBench 2 ${icon("external-link")}</a></p>
   ${workflow()}
   <div class="lb-tools">
     <div class="lb-metric" role="group" aria-label="Rank by task">${metrics.map(k=>`<button data-metric="${k}">${tasks[k]}</button>`).join("")}</div>
     <label class="lb-search"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input type="search" id="lb-query" placeholder="Find a model" aria-label="Find a model" autocomplete="off" spellcheck="false"></label>
   </div>
   <div class="lb-grid">
    <div class="lb-head lb-line"><span aria-label="Shortlist models"></span><span>Model</span>
      <button data-sort="score" id="lb-score"></button>
      <span class="lb-done" title="Usable outputs across all 65 pages">Pages scored</span>
      <button data-sort="cost" id="lb-cost" title="Estimated US cents per input page across the entire run"></button><span></span></div>
    <div id="lb-rows"></div>
   </div>
   <p class="lb-caption">Scores out of 100. Unfinished pages count as zero. Costs cover all 65 inputs<span id="lb-missing">, excluding unreported usage (*)</span>. <a href="#method">Method ${icon("arrow-right")}</a></p>
   <div class="lb-foot">
    <a href="#results">View poster ${icon("arrow-right")}</a>
    <a href="#results/settings">Retries &amp; reasoning ${icon("arrow-right")}</a>
    <a href="https://www.parsebench.ai/" target="_blank" rel="noreferrer">Full LlamaIndex leaderboard ${icon("external-link")}</a>
   </div>
   <div id="pick-tray" hidden></div>
 </div>`;
 const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
 const inspect=(r,other)=>`#explore/${firstPage[metric]}/${r.index+2}/${other?other.index+2:-1}`;
 function details(r){
  return `<div class="lb-extra"><div class="lb-metrics">${metrics.slice(1).map(k=>`<div><span>${tasks[k]}</span><b>${r[k].toFixed(2)}</b></div>`).join("")}</div>
   <p>${r.scored} of 65 pages scored · $${r.usd.toFixed(4)} estimated for 65 inputs · ${money(r.cents)} per page.${r.unpriced?' Excludes '+r.unpriced+' attempt'+(r.unpriced>1?'s':'')+' with missing usage.':''}
   ${r.retirement?'Serverless retirement scheduled for Dec 21, 2026.':''}</p>
   <div class="lb-links"><a href="${inspect(r)}">Inspect output ${icon('arrow-right')}</a><a href="#results/settings">Retries &amp; reasoning ${icon('arrow-right')}</a></div></div>`;
 }
 function tray(){
   const node=get("#pick-tray");
   const picks=[...chosen].map(id=>rows.find(r=>r.index===id));
   node.hidden=!picks.length;
   for(const el of main.querySelectorAll(".lb-pick")) el.checked=chosen.has(+el.value);
   if(!picks.length){node.replaceChildren();return;}
   // A shortlist may contain every endpoint. The comparison viewer has two panes.
   const many=picks.length>2;
   const dropdown=side=>`<select id="pair-${side}" aria-label="${side===0?"Left":"Right"} comparison model">${picks.map((r,i)=>`<option value="${r.index}" ${i===side?'selected':''}>${esc(r.label)}</option>`).join("")}</select>`;
   const tags=picks.map(r=>`<button data-remove="${r.index}" aria-label="Remove ${esc(r.label)}">${esc(r.label)} ${icon('x')}</button>`).join("");
   const names=many?`<span>${picks.length} selected</span><button id="lb-clear-picks">Clear</button>`:tags;
   node.innerHTML=`<div class="pick-names" aria-live="polite">${names}</div>
     ${many?`<div class="pair-choices">${dropdown(0)}<span>vs</span>${dropdown(1)}</div>`:""}
     <div class="pick-actions"><button id="lb-template" title="Download a CSV for testing your shortlist on your own PDFs">${icon('download')} Test sheet${many?` (${picks.length})`:""}</button>
     ${picks.length>1?`<a class="btn black" id="lb-compare" href="${inspect(picks[1],picks[0])}">Compare outputs ${icon("arrow-right")}</a>`:`<a class="btn black" href="${inspect(picks[0])}">Inspect output ${icon("arrow-right")}</a>`}</div>`;
   for(const el of node.querySelectorAll("[data-remove]"))el.onclick=()=>{chosen.delete(+el.dataset.remove);tray()};
   if(many){
     get("#lb-clear-picks").onclick=()=>{chosen.clear();tray()};
     const a=get("#pair-0"),b=get("#pair-1");
     function updatePair(){
       for(const x of a.options)x.disabled=x.value===b.value;
       for(const x of b.options)x.disabled=x.value===a.value;
       get("#lb-compare").href=inspect(rows.find(r=>r.index===+b.value),rows.find(r=>r.index===+a.value));
     }
     a.onchange=b.onchange=updatePair;
     updatePair();
   }
   get("#lb-template").onclick=()=>sheet(picks,metric);
   icons();
 }
 function display(){
   const best=Math.max(...rows.map(r=>r[metric]));
   const sorted=rows.filter(r=>norm(r.label+r.model).includes(norm(search))).sort((a,b)=>{
     const n=order==="cost"?a.cents-b.cents:b[metric]-a[metric];
     return (reverse?-n:n)||a.label.localeCompare(b.label);
   });
   for(const b of main.querySelectorAll("[data-metric]")) b.setAttribute("aria-pressed",String(b.dataset.metric===metric));
   for(const b of main.querySelectorAll("[data-sort]")) b.setAttribute("aria-pressed",String(order===b.dataset.sort));
   get("#lb-score").textContent=(metric==="overall"?"Score":tasks[metric])+(order==="score"?(reverse?" ↑":" ↓"):"");
   get("#lb-score").dataset.short="Score"+(order==="score"?(reverse?" ↑":" ↓"):"");
   get("#lb-cost").textContent="Est. / page"+(order==="cost"?(reverse?" ↓":" ↑"):"");
   get("#lb-cost").dataset.short="¢ / pg"+(order==="cost"?(reverse?" ↓":" ↑"):"");
   get("#lb-missing").hidden=!sorted.some(r=>r.unpriced);
   get("#lb-rows").innerHTML=sorted.map(r=>{
    const leader=r[metric]===best;
    return `<div class="lb-row"><input type="checkbox" class="lb-pick" aria-label="Shortlist ${esc(r.label)}" value="${r.index}">
    <details class="lb-item ${leader?'lead':''}"><summary class="lb-line" data-id="${r.index}">
     <span aria-hidden="true"></span><span class="lb-name">${esc(r.label)}${leader?crown:""}</span>
     <span class="lb-score"><span class="bar-art">${strokeBar(r[metric],leader,27+r.index)}</span><b>${r[metric].toFixed(2)}</b></span>
     <span class="lb-done">${r.scored} / 65</span>
     <span class="lb-cost">${money(r.cents)}${r.unpriced?"*":""}</span>${icon("chevron-down")}</summary>
     ${details(r)}</details></div>`;
   }).join("")||'<div class="lb-nothing">No matches. <button id="lb-clear">Clear search</button></div>';
   get("#lb-download").disabled=!sorted.length;
   get("#lb-download").onclick=()=>scores(sorted);
   if(get("#lb-clear"))get("#lb-clear").onclick=()=>{get("#lb-query").value="";search="";update();get("#lb-query").focus()};
   for(const el of main.querySelectorAll(".lb-pick"))el.onchange=()=>{el.checked?chosen.add(+el.value):chosen.delete(+el.value);tray()};
   tray();icons();
 }
 function update(){
   history.replaceState(null,"","#leaderboard"+(metric==="overall"?"":"/"+metric)+(search?"?q="+encodeURIComponent(search):""));
   display();
 }
 get("#lb-query").value=search;
 get("#lb-query").oninput=e=>{search=e.target.value;update()};
 for(const b of main.querySelectorAll("[data-metric]"))b.onclick=()=>{metric=b.dataset.metric;order="score";reverse=false;update()};
 for(const b of main.querySelectorAll("[data-sort]"))b.onclick=()=>{reverse=(order===b.dataset.sort)&&!reverse;order=b.dataset.sort;display()};
 display();
}
