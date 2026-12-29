import "./formatting.css";

export function formattingView({main, models, name, esc, icon}) {
  const data=window.formattingAudit;
  const baseline=data.filter(r=>r.plan==="baseline");
  const levels=data.filter(r=>r.plan==="levels" && +r.changed_pages>0);
  const label=r=>esc(name(models.indexOf(r.model)));
  const score=x=>Number(x).toFixed(2);
  const metricCells=(r,key)=>`<td>${score(r[key+"_before"])}</td><td>${score(r[key+"_after"])}</td>`;
  main.innerHTML=`<article class="methods audit">
    <a class="backlink" href="#method">← Method</a>
    <h1>What did formatting cost the models?</h1>
    <p>Qwen3.8 27B moved from <strong>7th to 4th</strong> when we let the parser read 60 more bounding boxes from the same responses. The other ten endpoints kept their scores.</p>
    <div class="audit-column">
      <div class="audit-tools" role="group" aria-label="Score to compare">
        <button data-key="overall" aria-pressed="true">Overall</button>
        <button data-key="layout" aria-pressed="false">Layout</button>
      </div>
      <div class="audit-frame">
        <table aria-label="Original and flexible coordinate parsing at default reasoning">
          <thead><tr><th scope="col">Model</th><th scope="col">Original</th><th scope="col">Recheck</th><th scope="col">Rank</th></tr></thead>
          <tbody id="audit-rows"></tbody>
        </table>
      </div>
      <p class="audit-note" aria-live="polite" id="audit-note"></p>
      <h2>Same coordinates, different punctuation</h2>
      <div class="example-coords"><div><small>Qwen returned</small><code>235 15 760 42</code></div>${icon("arrow-right")}<div><small>Our parser expected</small><code>[235,15,760,42]</code></div></div>
      <p>Qwen left out the requested brackets on four of five layout pages. When we accepted its format, its layout score rose from 19.25 to 88.53. Layout accounts for one sixth of the overall score.</p>
      <p>We accepted four integers separated by spaces or commas, with or without brackets, and allowed leading zeros. We kept every value and label intact. Incomplete responses still scored zero.</p>
      <p><a href="#explore/layout-01/${models.indexOf('Qwen/Qwen3.8-27B')+2}/-1">Inspect the original response →</a></p>
    </div>
    <div class="audit-column">
      <h2>Did reasoning settings matter?</h2>
      <p>Eight of 39 settings showed a change. With reasoning off, Nemotron lost credit on all five layout pages. These runs stay separate from the default ranking.</p>
      <div class="audit-frame">
        <table aria-label="Overall scores for affected reasoning settings">
          <thead><tr><th scope="col">Model</th><th scope="col">Setting</th><th scope="col">Original</th><th scope="col">Recheck</th></tr></thead>
          <tbody>${levels.sort((a,b)=>Number(b.delta)-Number(a.delta)).map(r=>`<tr><th scope="row">${label(r)}</th><td>${esc(r.arm)}</td>${metricCells(r,"overall")}</tr>`).join("")}</tbody>
        </table>
      </div>
      <h2>What about the other pages?</h2>
      <p>Across 586 completed responses, removing outer Markdown fences and swapping equivalent HTML tags left scores unchanged. Converting Markdown tables to HTML added one point on a single Qwen form, about 0.03 overall. It still missed the same three values.</p>
      <p>We tested these cases separately. The <a href="#leaderboard">leaderboard</a> keeps the original scores, including the cost of missing the requested format.</p>
      <div class="method-links">${[["summary","All settings"],["layout-pages","Layout pages"],["other-pages","Other pages"]].map(([key,text])=>`<a download class="btn" href="formatting-${key}.csv">${icon("download")} ${text}</a>`).join("")}</div>
    </div>
  </article>`;

  function show(metric){
    const rank=metric==="overall"?"rank":"layout_rank";
    const before=rank+"_before",after=rank+"_after";
    main.querySelector("#audit-rows").innerHTML=[...baseline].sort((a,b)=>a[before]-b[before]).map(r=>{
      const pos=r[before]===r[after]?r[before]:`${r[before]} → ${r[after]}`;
      return `<tr class="${+r.changed_pages?"changed":""}"><th scope="row">${label(r)}</th>${metricCells(r,metric)}<td>${pos}</td></tr>`;
    }).join("");
    main.querySelector("#audit-note").textContent=(metric==="overall"?"Overall · 65 pages":"Layout · 5 pages")+" · Default settings · Scores out of 100. Rows follow the original ranking.";
    for(const b of main.querySelectorAll(".audit-tools button")) b.setAttribute("aria-pressed",String(b.dataset.key===metric));
  }
  for(const b of main.querySelectorAll(".audit-tools button")) b.onclick=()=>show(b.dataset.key);
  show("overall");
}
