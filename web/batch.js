import "./batch.css";
import {setupArena} from "./arena";
import {archive} from "./arena-data";
import {openLocalPdf} from "./source.js";

import {setupLiveBatch} from "./live-batch";
import {picture} from "./sketch";
import catalog from "./vision-catalog.json";

// The study stays frozen. This separate snapshot includes only active vision endpoints.
export const liveCatalog = (models,name) => catalog.map(row=>{
  const i=models.indexOf(row.id);
  return {...row,label:i>=0 ? name(i) : row.id.split("/").pop()};
});
const cap = 4096;
const countText = n => n.toLocaleString("en-US");
const plural = (n, unit) => countText(n) + " " + unit + (n === 1 ? "" : "s");

export function renderBatch({root, rows, selected, esc, icon, icons, formatted}) {
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  const documents = [];
  const routes = [...rows];
  const replayModels=archive.models.map(m=>rows.find(r=>r.id===m.id)).filter(Boolean);
  // The standard and fast DeepSeek routes serve the same model. Prefer the
  // standard route for a one-per-model plan, irrespective of leaderboard order.
  const unique = routes.filter(r => !r.id.endsWith("-fast") ||
    !routes.some(other => other.id === r.id.slice(0,-5)));
  const choices = new Set(routes.filter(row => selected.has(row.id)).map(r => r.id));
  if (!choices.size && !selected.size) {
    for (const r of unique) if (/Kimi-K3\.1-Pro$|Nemotron-3\.5-Super-VL$/i.test(r.id)) choices.add(r.id);
  }
  let loading = false;
  const $ = sel => root.querySelector(sel);

  root.innerHTML = `<div id="batch">
    <div role="region" id="arena" aria-label="Benchmark monitor" hidden></div>
    <div role="region" id="arena-summary" aria-label="Recorded results" class="live-batch" hidden></div>
    <div class="batch-heading"><h1>Benchmark your PDFs</h1><div class="batch-ar-actions">
    <button id="batch-replay">${icon("play")} Replay benchmark</button><a class="btn" href="#upload">${icon("scan")} Compare one page</a></div></div>
    <p class="batch-sub">Run the same pages through multiple models. Check the fields you care about against known answers.</p>
    <p class="batch-skipped" role="status"></p>
    <div class="batch-grid">
      <div class="batch-inputs">
        <div class="batch-row"><h2>Documents</h2>
          <select id="batch-pages" aria-label="Pages per PDF">
            <option value="all">All pages</option><option value="first">First page only</option>
          </select>
        </div>
        <input id="batch-files" hidden type="file" accept="application/pdf,.pdf" multiple>
        <div id="batch-drop">
          ${picture(1)}
          <div><b>Drop PDFs here</b><p>Public or synthetic files · 20 MB each</p></div>
          <button id="batch-choose" class="black">Choose PDFs</button>
        </div>
        <div id="batch-error" role="alert"></div>
        <div id="batch-docs"></div>
        <button id="batch-sample">${icon("file-text")} Try the sample forms with an answer key →</button>
        <details id="batch-exercise" hidden>
          <summary>Which reference ID belongs in the second record?</summary>
          <div id="batch-examples"><img alt="Synthetic example, page 2"></div>
          <div class="batch-row">
            <button data-answer="tracking">TRK-0741</button>
            <button data-answer="none">null</button>
          </div>
          <p id="batch-answer" role="status"></p>
        </details>
      </div>
      <div class="batch-models">
        <div class="batch-row"><h2>Models</h2><button id="batch-none">Clear</button></div>
        <div class="batch-sets">
          ${replayModels.length === archive.models.length ? '<button id="batch-four">4 from replay</button>' : ""}
          <button id="batch-models">All ${unique.length} models</button>
          <button id="batch-routes">All ${routes.length} endpoints</button>
        </div>
        <div id="batch-choices"></div>
        <p class="batch-note">“All models” uses the standard DeepSeek endpoint.</p>
        <details class="extra-endpoint"><summary>Add a Token Factory endpoint</summary>
        <form id="batch-custom" autocomplete="off">
          <input id="batch-custom-label" placeholder="organization/model-id" aria-label="Token Factory model ID" maxlength="70" required spellcheck="false">
          <button id="batch-add" type="submit">+ Add model</button>
        </form>
        <p class="batch-note">Use an image-capable model ID. Requests always go to Token Factory.</p></details>
      </div>
    </div>
    <div class="batch-preview">
      <div aria-live="polite"><div id="batch-math"></div><div id="batch-count"></div>
        <p id="batch-budget"></p>
      </div>
      <button id="batch-download" disabled>${icon("download")} Download plan</button>
    </div>
    <div id="live-area"></div>
    <p class="batch-privacy">The plan excludes filenames, page content and keys. Live results stay separate from the published study. <a href="#method">Method →</a></p>
  </div>`;

  const list = $("#batch-choices"), picker = $("#batch-files"), drop = $("#batch-drop");
  const sample = $("#batch-sample"), exercise = $("#batch-exercise"), error = $("#batch-error");
  const custom = $("#batch-custom-label");
  const sampleName = "Synthetic benefits forms";

  const arena=setupArena({batch:$("#batch"),esc});
  const live=setupLiveBatch({arena,root:$("#live-area"),esc,formatted,icon,icons});
  const skipped=[...selected].filter(id => !rows.some(r=>r.id===id));
  if (skipped.length) $(".batch-skipped").textContent="Outside the current vision catalog, skipped: " + skipped.join(", ");
  const sameLineup=()=>replayModels.length===archive.models.length &&
    replayModels.length===choices.size && replayModels.every(r=>choices.has(r.id));
  const picked=()=>sameLineup()?replayModels:routes.filter(r=>choices.has(r.id));
  function plan() {
    const first = $("#batch-pages").value === "first";
    const docs = documents.map((doc,i) => ({document: i+1, from: 1, to: first ? 1 : doc.count}));
    const pages = docs.reduce((n,d)=>n+d.to,0);
    const endpoints = picked().map(row=>row.custom ? "custom-"+(routes.indexOf(row)-rows.length+1) : row.id);
    const calls = pages * endpoints.length;
    return {
      mode: "plan-only", documents: docs, endpoints, selected_pages: pages,
      planned_requests: calls, output_token_cap_per_request: cap,
      maximum_output_tokens: calls*cap, retries: 0,
      note: "One page image per endpoint per request. Verify endpoint access and prices before running. Input tokens are additional. Custom endpoint names are placeholders."
    };
  }
  function update() {
    const {selected_pages: pages, endpoints, planned_requests: calls} = plan();
    live.update({documents:[...documents],models:picked(),first:$("#batch-pages").value==="first",loading});
    $("#batch-math").textContent = plural(documents.length,"PDF") + " · " + plural(pages,"page") + " × " + plural(endpoints.length,"endpoint");
    $("#batch-count").textContent = plural(calls,"planned request");
    const known = picked().every(r=>Number.isFinite(r.output));
    const usd = pages * cap * picked().reduce((n,r)=>n+r.output, 0) / 1e6;
    $("#batch-budget").textContent = calls ?
      "Up to " + countText(calls*cap) + " output tokens" + (known ? " (~$"+usd.toFixed(3)+" at the cap)" : "") + " · Input billed separately" :
      "Choose pages and models to estimate the run.";
    $("#batch-download").disabled = !calls || loading;
    $("#batch-none").disabled = !choices.size;
    $("#batch-four")?.setAttribute("aria-pressed", String(sameLineup()));
    $("#batch-models").setAttribute("aria-pressed", String(unique.length === choices.size && unique.every(r=>choices.has(r.id))));
    const hosted = routes.filter(r=>!r.custom);
    $("#batch-routes").setAttribute("aria-pressed", String(hosted.length === choices.size && hosted.every(r=>choices.has(r.id))));
    for (const box of list.querySelectorAll("input")) box.checked = choices.has(box.value);
  }
  function drawModels() {
    list.innerHTML = routes.map(({id,label,custom})=>
      `<label title="${esc(label)}"><input type="checkbox" value="${esc(id)}"><span>${esc(label)}${custom ? " · Custom" : ""}</span></label>`
    ).join("");
    update();
  }
  list.onchange = event => {
    const input = event.target;
    if (input.checked) choices.add(input.value);
    else choices.delete(input.value);
    update();
  };
  function select(group) {
    choices.clear();
    for (const r of group) choices.add(r.id);
    update();
  }
  $("#batch-models").onclick = () => select(unique);
  if ($("#batch-four")) $("#batch-four").onclick = () => select(replayModels);
  $("#batch-routes").onclick = () => select(routes.filter(r=>!r.custom));
  $("#batch-none").onclick = () => select([]);
  $("#batch-pages").onchange = update;
  custom.oninput = () => custom.setCustomValidity("");
  $("#batch-custom").onsubmit = event => {
    event.preventDefault();
    const label = custom.value.trim();
    if (!/^[\w-]+\/[\w.-]+$/u.test(label) || /^(sk-|Bearer)/i.test(label)) {
      custom.setCustomValidity("Enter a Token Factory ID such as zai-org/GLM-5.4.");
      custom.reportValidity();
      return;
    }
    const existing = routes.find(r => [r.label, r.id].some(s => s.toLowerCase()===label.toLowerCase()));
    const model = existing || {label, id:label, custom:true};
    if (!existing) routes.push(model);
    choices.add(model.id);
    custom.value = "";
    custom.closest("details").open=false;
    drawModels();
  };
  function drawDocuments() {
    $("#batch-docs").innerHTML = documents.map((d,i) =>
      `<div class="batch-doc"><span title="${esc(d.name)}">${esc(d.name)}</span><small>${plural(d.count,"page")}</small>
      <button data-remove-doc="${i}" aria-label="Remove ${esc(d.name)}">×</button></div>`).join("");
    const hasSample = documents.some(d=>d.sample);
    exercise.hidden = !hasSample;
    sample.hidden = hasSample;
    if (!hasSample) {
      exercise.open = false;
      exercise.querySelector("img").removeAttribute("src");
      $("#batch-answer").textContent = "";
    }
    update();
  }
  $("#batch-docs").onclick = e => {
    const btn = e.target.closest("[data-remove-doc]");
    if (!btn) return;
    documents.splice(Number(btn.dataset.removeDoc),1);
    error.textContent = "";
    drawDocuments();
  };
  async function read(files, demo = false) {
    if (loading || signal.aborted) return;
    loading = true;
    sample.disabled = $("#batch-choose").disabled = true;
    error.textContent = "";
    $("#batch-choose").textContent = "Reading…";
    update();
    const problems = [];
    try {
      if (demo) {
        const r = await fetch("./examples/benefits-inquiries.pdf", {signal, credentials:"omit", cache:"no-store", redirect:"error"});
        if (!r.ok) throw Error();
        files = [new File([await r.blob()], sampleName, {type:"application/pdf"})];
      }
      for (const file of files) {
        if (signal.aborted) return;
        let doc;
        try {
          const key = demo ? "sample" : JSON.stringify([file.name,file.size,file.lastModified]);
          if (documents.some(d => d.key === key)) {
            problems.push("Skipped a duplicate PDF.");
            continue;
          }
          doc = await openLocalPdf(file, signal);
          const src = demo ? await doc.render(2,signal) : null;
          if (signal.aborted) return;
          if (src) exercise.querySelector("img").src = src;
          documents.push({file, name:file.name, count:doc.count, sample:demo, key});
          drawDocuments();
        } catch(e) {
          if (!signal.aborted) problems.push(file.name + " — " + e.message);
        } finally {
          await doc?.destroy().catch(()=>{});
        }
      }
    } catch {
      problems.push("Sample unavailable. Choose another PDF.");
    } finally {
      if (!signal.aborted) {
        loading = false;
        $("#batch-choose").textContent = "Choose PDFs";
        sample.disabled = $("#batch-choose").disabled = false;
        error.textContent = problems.join(" ");
        update();
      }
    }
  }
  $("#batch-choose").onclick = () => picker.click();
  picker.onchange = () => { const files=Array.from(picker.files); picker.value=""; read(files); };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => {
    e.preventDefault();
    drop.classList.remove("over");
    read(Array.from(e.dataTransfer.files));
  };
  sample.onclick = () => read([],true);
  if(location.hash==="#benchmark/sample")queueMicrotask(()=>read([],true));
  for (const button of exercise.querySelectorAll("[data-answer]")) {
    button.onclick = () => {
      $("#batch-answer").textContent = button.dataset.answer==="none" ?
        "Correct. The reference ID is blank. Keep it null." :
        "TRK-0741 belongs to Tracking ID. Look at the next row.";
    };
  }
  $("#batch-download").onclick = () => {
    const data = plan();
    if (!data.planned_requests || loading) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:"application/json"}));
    link.download = "pdf-comparison-plan.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  };
  drawModels();
  icons();
  const clear=()=>{arena.dispose();live.dispose();lifetime.abort();documents.length=0;choices.clear();root.querySelector("#batch")?.remove();};
  const restore = event => {if (event.persisted) location.reload();};
  window.addEventListener("pagehide",clear);
  window.addEventListener("pageshow",restore);
  return () => {
    window.removeEventListener("pageshow",restore);
    window.removeEventListener("pagehide",clear);
    clear();
  };
}
