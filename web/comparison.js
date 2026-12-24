import data from "./comparison-data.json";
import "./comparison.css";

// Only aggregate and per-page scores from the other pipelines are bundled.
// The 11 Token Factory rows use the explorer's existing frozen data.
export const comparisons = data;
export const kinds = {
  any:"All types", open:"Open weights", closed:"Closed models",
  docs:"Document specialists", replay:"Published outputs", local:"Local pipeline",
};
export function matchesKind(row, kind) {
  return kind==="any" || row.kind===kind || (kind==="docs" && row.specialist) ||
    (kind==="replay" && row.source==="Replay") || (kind==="local" && row.source==="Local");
}

export function exportComparison(rows, metrics, download) {
  download("parsebench-configurations.csv", [
    ["configuration","model_or_pipeline","source","sample_pages","pages_scored",...metrics,
      "estimated_cents_per_input_page","attempts_missing_prices","source_link"],
    ...rows.map(r=>[r.label,r.model,r.source,65,r.scored,...metrics.map(k=>r[k]),
      r.cents,r.unpriced,r.link || "#method"]),
  ]);
}

export function provenance(row, esc, icon) {
  const local=row.source==="Local";
  const text=local ? "LiteParse ran locally on the same page images and used its own layout blocks."
    : "We rescored published outputs for these page IDs. The original prompts, page preparation and output limits may differ.";
  return `<p>${row.scored} of 65 pages scored. ${text} No comparable cost data.</p>
    <div class="lb-links"><a href="${esc(row.link)}" target="_blank" rel="noreferrer">${local?"LiteParse project":"Published outputs"} ${icon("external-link")}</a></div>`;
}

export function pageScores(main, rows, tasks, metric, esc) {
  const dialog=main.querySelector("#lb-matrix");
  const fixed=n=>n==null?"—":n.toFixed(2);
  const line=(key, values, active=false)=>`<tr${active?' class="lb-current"':''}><th scope="row">${esc(key)}</th>${values.map(n=>`<td>${fixed(n)}</td>`).join("")}</tr>`;
  const pages=window.study.pages;
  dialog.innerHTML=`<div class="line"><h2 id="lb-matrix-title">Compare scores</h2><button aria-label="Close comparison">×</button></div>
    <p>${rows.some(r=>r.link)?"All configurations use the same 65 page IDs. Prompts, page preparation and generation settings can differ.":"Token Factory endpoints received the same images, prompts and output limits."}
    Each page shows its primary test. A dash marks a missing or unusable result, which counts as zero overall.</p>
    <div class="lb-scroll" tabindex="0" role="region" aria-label="Scores by task and page">
    <table><thead><tr><th scope="col">Task / page</th>${rows.map(r=>`<th scope="col">${esc(r.label)}<small>${esc(r.source)}</small></th>`).join("")}</tr></thead>
    <tbody>${Object.entries(tasks).map(([k,label])=>line(label,rows.map(r=>r[k]),k===metric)).join("")}
    ${pages.map(p=>line(p.id, rows.map(r=>r.checks ? r.checks[p.id] : p.runs[r.index].score))).join("")}</tbody></table></div>`;
  dialog.querySelector("button").onclick=()=>dialog.close();
  dialog.showModal();
}
