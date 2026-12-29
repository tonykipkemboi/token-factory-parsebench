import { renderBatch, liveCatalog } from "./batch";
import { uploadView } from "./upload";
import { infer } from "./inference";
import {loadPage, showSource, canRender, warmRenderer} from "./source.js";
import "./style.css";
import { strokeBar } from "./sketch";
import { leaderboard, shortlist } from "./leaderboard";
import { agentBox, connectAgentBox, recipe } from "./agent";
import { experimentView, leaveExperiments } from "./experiments";
import "./polish.css";
import { formattingView } from "./formatting";
import "./viewport.css";
import { marked } from "marked";
import clean from "dompurify";
import rough from "roughjs";
import {
  createIcons,
  FlaskConical,
  Play,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Copy,
  Minus,
  Plus,
  Download,
  FileText,
  Check,
  ArrowRight,
  Scan,
  Layers,
  Info,
  X,
  Columns2,
  KeyRound,
  RotateCcw,
  MoveRight,
} from "lucide";
const icons = () =>
  createIcons({
    icons: {
      FlaskConical,
      Play,
      ChevronDown,
      ChevronLeft,
      ChevronRight,
      Maximize2,
      Minimize2,
      Copy,
      Minus,
      Plus,
      Download,
      FileText,
      Check,
      ArrowRight,
      Scan,
      Layers,
      Info,
      X,
      Columns2,
      KeyRound,
      RotateCcw,
      MoveRight,
    },
  });
const branded=document.documentElement.dataset.palette==="nebius";
const { pages, models, prompts } = window.study,
  $ = (s) => document.querySelector(s),
  main = $("main"),
  dialog = $("dialog"),
  sets = [...new Set(pages.map((p) => p.subset))],
  title = (s) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll("_", " "),
  shortTitle = s=>({complex_table_headers:"Table headers",insurance_filing_tables:"Insurance tables"}[s]||title(s)),
  icon = (s) => `<i data-lucide="${s}"></i>`,
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  name = (j) => ({
    "google/gemma-3-27b-it":"Gemma 3 27B IT", "meta-models/muse-spark-open":"Muse Spark Open",
    "nvidia/Nemotron-3.5-Super-VL":"Nemotron 3.5 Super VL","MiniMaxAI/MiniMax-M3":"MiniMax M3",
    "moonshotai/Kimi-K3":"Kimi K3","moonshotai/Kimi-K3.1-Pro":"Kimi K3.1 Pro",
    "thinkingmachines/Inkling-2-Small":"Inkling 2 Small","Qwen/Qwen3.8-27B":"Qwen3.8 27B",
    "deepseek-ai/DeepSeek-V4.1-Flash-1017-fast":"DeepSeek V4.1 Flash · Fast",
    "deepseek-ai/DeepSeek-V4.1-Flash-1017":"DeepSeek V4.1 Flash",
    "zai-org/GLM-5.3-Flash":"GLM-5.3 Flash",
  }[models[j]]||models[j].split("/").at(-1)),
  number = (x) => (x == null ? "—" : String(+x.toFixed(2))),
  opts = (arr, v, fn = (x) => x) =>
    arr
      .map(
        (x) =>
          `<option value="${x}" ${x == v ? "selected" : ""}>${esc(fn(x))}</option>`,
      )
      .join(""),
  ids = models.map((_, i) => i),
  by = (s) => pages.filter((p) => p.subset === s),
  find = (id) => pages.find((p) => p.id === id),
  qwen = models.findIndex((m) => m.includes("Qwen"));
let p = find("charts-02"),
  m = qwen,
  left = -1,
  lastPair = null,
  zoom = 1,
  regions = true,
  live = null,
  sub = "charts",
  timer;
const stories = [
  [
    "charts-02",
    qwen,
    "Right table, wrong figure",
    "Qwen got all 60 values in Figure 7. The test checks 34 points in Figure 6.",
  ],
  [
    "financial-tables-01",
    models.indexOf("moonshotai/Kimi-K3.1-Pro"),
    "A drop of 83.5%",
    "Kimi kept the parentheses around 83.5. That’s how AT&T marks a decrease in expenses.",
  ],
  [
    "strikeout-01",
    models.indexOf("MiniMaxAI/MiniMax-M3"),
    "Deleted words return",
    "MiniMax captured 99.5% of the text but missed both deletions. The amendment now reads “do shall not apply.”",
  ],
  [
    "insurance-filing-tables-04",
    models.indexOf("deepseek-ai/DeepSeek-V4.1-Flash-1017"),
    "One digit adds 200",
    "DeepSeek read 4,349 as 4,549 in the 0.2 to 0.25 row. That one digit adds 200 to the total.",
  ],
];
function toast(t) {
  $("#toast").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 3200);
}
function go(page, j = m, l = left) {
  live = null;
  zoom = 1;
  // Keep published links stable. Endpoint indices previously started at 2.
  const hash = `#explore/${page.id}/${j+2}/${l<0?-1:l+2}`;
  if (location.hash === hash) render();
  else location.hash = hash;
}
function select(id, value, options, label) {
  return `<label class="sel">${icon("chevron-down")}<select aria-label="${label}" id="${id}">${options}</select></label>`;
}
function draw(el, k) {
  const c = rough.svg(el),
    line = (a, b, d, e, col = branded?"#052B42":"#151515", w = 1.65) =>
      el.append(
        c.line(a, b, d, e, {
          seed: a + 27,
          stroke: col,
          strokeWidth: w,
          roughness: 0.75,
        }),
      ),
    blue = branded?"#3277FF":"#195ff5";
  if (k === 0) {
    for (let i = 0; i < 4; i++)
      line(9 + 13 * i, 49, 9 + 13 * i, [39, 31, 34, 14][i], blue, 5);
    line(3, 52, 61, 52);
    line(5, 28, 23, 16);
    line(23, 16, 35, 21);
    line(35, 21, 57, 4);
  }
  if (k === 1) {
    el.append(
      c.circle(31, 30, 46, { seed: 22, roughness: 1.2, strokeWidth: 1.6 }),
    );
    line(18, 30, 44, 30, blue, 4);
  }
  if (k === 2) {
    for (let i = 0; i < 4; i++)
      line(5, 12 + i * 12, 52 - (i % 2) * 12, 12 + i * 12);
    line(1, 26, 57, 20, blue, 3);
  }
  if (k === 3) {
    for (let i = 0; i < 2; i++)
      el.append(
        c.rectangle(5 + 13 * i, 6 + 12 * i, 35, 35, {
          seed: 24 + i,
          fill: i ? (branded?"#CDF0FD":"#e1ecff") : "#fff",
          fillStyle: "solid",
          stroke: i ? blue : (branded?"#052B42":"#161616"),
          strokeWidth: 1.6,
        }),
      );
    for (let i = 0; i < 3; i++) line(25, 28 + 7 * i, 46, 28 + 7 * i, blue);
  }
}
let disposeUpload;
function render() {
  const returningToBoard = main.querySelector("#batch[data-arena]");
  disposeUpload?.();
  disposeUpload = null;
  let [tab, id, j, l] = location.hash.slice(1).split("/");
  leaveExperiments();
  const trials = tab === "results" && id === "settings";
  if (dialog.open) dialog.close();
  if (!["method", "results", "explore","leaderboard","upload","benchmark"].includes(tab)) tab = "leaderboard";
  const audit = tab === "method" && id === "formatting";
  const subview = trials ? "settings" : audit ? "formatting" : "default";
  if(main.dataset.tab!==tab || main.dataset.subview!==subview) window.scrollTo(0,0);
  main.dataset.tab=tab;
  main.dataset.subview=subview;
  document
    .querySelectorAll("nav a")
    .forEach((a) => {
      const current=a.hash==="#"+(tab==="upload" ? "benchmark" : tab);
      a.classList.toggle("on",current);
      if(current)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
    });
  if (tab === "benchmark" || tab === "upload") {
    const rows = liveCatalog(models, name);
    const picks = shortlist(models);
    if (tab === "benchmark") {
      disposeUpload = renderBatch({root:main, rows, selected:new Set(picks), esc, formatted, icon, icons});
    } else {
      disposeUpload = uploadView({main, models: rows.map(r=>r.id), name:i=>rows[i].label, icon, icons, esc, formatted, picks});
    }
  } else if(tab==="leaderboard"){
    leaderboard({main,models,esc,icon,icons,name});
    const watch = $("#lb-replay");
    watch.onclick = event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // Only this entry can safely use Back to restore the exact filtered board.
      history.pushState({fromLeaderboard:true}, "", watch.hash);
      render();
    };
    if (returningToBoard) watch.focus({preventScroll:true});
  } else if (trials) {
    experimentView({main, models, pages, esc, name, icon, icons, formatted, showSource});
  } else if (tab === "results") {
    sub = sets.includes(id) ? id : p.subset;
    if (p.subset !== sub) p = by(sub)[0];
    results(!sets.includes(id));
  } else if (audit) formattingView({main,models,name,esc,icon});
  else if (tab === "method") method();
  else {
    if (find(id)) {
      p = find(id);
      m = ids.includes(+j-2) ? +j-2 : qwen;
      left = ids.includes(+l-2) ? +l-2 : -1;
    }
    live = null;
    zoom = 1;
    explore();
  }
  icons();
}
function explore() {
  const group = by(p.subset),
    idx = group.indexOf(p),
    story = stories.find((x) => x[0] === p.id);
  main.innerHTML = `<div class="intro"><h1>Document explorer</h1>
    <div class="explore-actions">
      <a class="btn" href="#upload">${icon("file-text")} Try your PDF</a>
      <button id="run" class="black">${icon("play")} Run page</button>
    </div></div><div class="stories">${stories.map(([id, j, t], i) => `<button data-case="${i}" class="${id === p.id ? "focus" : ""}"><svg viewBox="0 0 64 60"></svg><div><small>${title(find(id).subset)}</small>${t}</div></button>`).join("")}</div><div class="toolbar">${select("subset", 0, opts(sets, p.subset, shortTitle), "Subset")}<div class="pager"><button id="prev" aria-label="Previous page">${icon("chevron-left")}</button> ${select(
    "page",
    0,
    opts(
      group.map((x) => x.id),
      p.id,
      (v) => (group.indexOf(find(v)) + 1) + " of 5",
    ),
    "Page",
  )}<button id="next" aria-label="Next page">${icon("chevron-right")}</button></div><span class="grow"></span><button id="switch">${icon(left < 0 ? "columns-2" : "file-text")}${left < 0 ? "Compare models" : "Show original"}</button><a class="btn" href="#results/${p.subset}">${icon("layers")} Scores</a></div><div class="panes"><section id="a"></section><section id="b"></section></div><footer><a target="_blank" rel="noreferrer" href="${esc(p.source_url)}">${esc(p.source_id)}</a><a href="#method">Scoring details ${icon("arrow-right")}</a></footer>`;
  $("#run").disabled = !canRender;
  $("#run").onclick = runPage;
  document.querySelectorAll("[data-case]").forEach((e, i) => {
    draw(e.querySelector("svg"), i);
    e.setAttribute("aria-pressed",String(stories[i][0]===p.id && stories[i][1]===m));
    e.classList.toggle("focus",e.getAttribute("aria-pressed")==="true");
    e.onclick = () => go(find(stories[i][0]), stories[i][1], -1);
  });
  $("#subset").onchange = (e) => go(by(e.target.value)[0]);
  $("#page").onchange = (e) => go(find(e.target.value));
  $("#next").onclick = () => go(group[(idx + 1) % 5]);
  $("#prev").onclick = () => go(group[(idx + 4) % 5]);
  if (left >= 0) lastPair = [left, m];
  $("#switch").onclick = () => {
    const partner = lastPair?.includes(m) ? lastPair.find(i => i !== m) : undefined;
    go(p, m, left >= 0 ? -1 : partner ?? (m === 0 ? 1 : 0));
  };
  panel("a", left);
  panel("b", m);
  icons();
}
function formatted(text) {
  let t = text
    .trim()
    .replace(/<div\s+[^>]*data-(?:label|bbox)[^>]*>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n\n")
    .replace(/^```(?:markdown|md|html)?\s*\n([\s\S]*?)\n```$/i, "$1")
    .replace(
      /<table\b[^>]*>[\s\S]*?<\/table>/gi,
      (s) => "\n\n" + s.replace(/\n\s*\n/g, "\n") + "\n\n",
    );
  const holder = document.createElement("div");
  holder.className = "markdown";
  const inert = document.createElement("template");
  inert.innerHTML = marked.parse(t, { gfm: true });
  inert.content
    .querySelectorAll("img,script,iframe,object,embed,svg,style,template")
    .forEach((node) => node.remove());
  holder.append(
    clean.sanitize(inert.content, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS:
        "table thead tbody tfoot tr th td caption h1 h2 h3 h4 h5 h6 strong b u s del strike em i ins mark br p hr span div sup sub pre code blockquote ul ol li dl dt dd details summary".split(
          " ",
        ),
      ALLOWED_ATTR: ["colspan", "rowspan", "start"],
      ALLOW_DATA_ATTR: false,
    }),
  );
  holder.querySelectorAll("table").forEach((el) => {
    const wrap = document.createElement("div");
    wrap.className = "scroll";
    el.replaceWith(wrap);
    wrap.append(el);
  });
  return holder;
}
const tool = (id, ic, label) =>
  `<button data-tool="${id}" title="${label}" aria-label="${label}">${icon(ic)}</button>`;
function boxes(r) {
  return (
    r.boxes ||
    [...r.text.matchAll(/data-bbox=["']\[?([\d. ,]+)\]?["']/g)]
      .map((v) => {
        const [x, y, e, f] = v[1].trim().split(/[, ]+/).map(Number);
        return [x / 1000, y / 1000, (e - x) / 1000, (f - y) / 1000, ""];
      })
      .filter((b) => b.slice(0, 4).every(Number.isFinite))
  );
}
function panel(key, j) {
  const el = $("#" + key),
    get = (q) => el.querySelector(q),
    r = key === "b" && live ? live : p.runs[j],
    story = stories.find((x) => x[0] === p.id && x[1] === j),
    layout = p.subset === "layout",
    source = j < 0,
    full = el.classList.contains("full");
  el.innerHTML = `<div class="bar">${
    source
      ? `<strong>${icon("file-text")} Original</strong><span class="grow"></span>${layout ? tool("regions", "scan", "Toggle predicted regions") : ""}${tool("minus", "minus", "Zoom out")}<button data-tool="fit" aria-label="Reset zoom">${Math.round(zoom * 100)}%</button>${tool("plus", "plus", "Zoom in")}`
      : `${select(
          "model" + key,
          0,
          opts(
            ids,
            j,
            (i) =>
              name(i),
          ),
          "Model " + key,
        )}<span class="grow"></span><div class="tabs"><button class="active">Preview</button><button>Raw</button></div>${tool("copy", "copy", "Copy raw response")}`
  }${tool("expand", full ? "minimize-2" : "maximize-2", full ? "Close full screen" : "Expand panel")}</div><div class="view ${source ? "paper" : ""}"></div>`;
  const on = (s, fn) => (get(`[data-tool="${s}"]`).onclick = fn),
    view = get(".view");
  on("expand", () => {
    el.classList.toggle("full");
    panel(key, j);
    icons();
  });
  if (source) {
    const page = p;
    const paint = () => {
      showSource(view, page, (url) => {
        view.innerHTML = `<div style="width:${zoom * 100}%" class="sheet"><img alt="${esc(page.source_id)}">${
          layout && regions
            ? boxes(live || page.runs[m])
                .map(
                  ([x, y, w, h]) =>
                    `<div style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"></div>`,
                )
                .join("")
            : ""
        }</div>`;
        view.querySelector("img").src = url;
      });
      get("[data-tool=fit]").textContent = Math.round(zoom * 100) + "%";
    };
    paint();
    on("minus", () => {
      zoom = Math.max(0.5, zoom - 0.25);
      paint();
    });
    on("plus", () => {
      zoom = Math.min(4, zoom + 0.25);
      paint();
    });
    on("fit", () => {
      zoom = 1;
      paint();
    });
    if (layout)
      on("regions", () => {
        regions = !regions;
        paint();
      });
    return;
  }
  get("select").onchange = (e) =>
    key === "a" ? go(p, m, +e.target.value) : go(p, +e.target.value);
  const paint = (raw) => {
    view.replaceChildren();
    const info = document.createElement("div");
    info.className = "details";
    info.innerHTML = `<div><strong>${r === live ? "Live · unscored" : r.score == null ? esc(r.state) : number(r.score) + " <span>/ 100</span>"}</strong><span>${r.cost != null ? "≈ $" + r.cost.toFixed(4) : "Token Factory"}</span>${r.finish === "length" ? "<b>Output limit</b>" : ""}<a href="#method" aria-label="Scoring method">${icon("info")}</a></div>${r.finish === "length" && r.tokens ? `<p>${r.tokens.toLocaleString("en-US")} completion tokens${r.reasoning != null ? ", including " + r.reasoning.toLocaleString("en-US") + " reasoning tokens" : ""}. Incomplete output counts as zero overall.</p>` : ""}${story && r !== live ? `<p>${story[3]}</p>` : ""}`;
    if(layout && r!==live && j===qwen && r.score===0 && boxes(r).length && !r.text.includes('data-bbox="[')){
      const warning=document.createElement('p');
      warning.textContent="The viewer can draw these boxes. The scorer skipped them because the coordinates lacked square brackets. Select Raw to see the original.";
      info.append(warning);
    }
    view.append(info);
    if (raw || !r.text) {
      let pre = document.createElement("pre");
      pre.textContent = r.text || "No output returned for this page.";
      view.append(pre);
    } else {
      const preview = formatted(r.text);
      view.append(preview);
      if (story && r !== live) {
        const hit = {
          "financial-tables-01": "83.5",
          "strikeout-01": "in that program",
          "charts-02": "Figure 6.",
          "insurance-filing-tables-04": "4,549",
        }[p.id];
        const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const pos = node.data.indexOf(hit);
          if (pos < 0) continue;
          const after = node.splitText(pos);
          after.splitText(hit.length);
          const mark = document.createElement("mark");
          after.replaceWith(mark);
          mark.append(after);
          const button = document.createElement("button");
          button.textContent = "Locate ↓";
          button.onclick = () =>
            mark.scrollIntoView({ block: "center", inline: "center" });
          info.querySelector("p").append(button);
          break;
        }
      }
    }
    view.scrollTop = 0;
    icons();
  };
  paint(false);
  el.querySelectorAll(".tabs button").forEach(
    (b, i) =>
      (b.onclick = () => {
        el.querySelectorAll(".tabs button").forEach((v) =>
          v.classList.toggle("active", v === b),
        );
        paint(i === 1);
      }),
  );
  on("copy", async () => {
    try {
      await navigator.clipboard.writeText(r.text);
      toast("Copied output");
    } catch {
      toast("Use Raw to select the text.");
    }
  });
}
function compactOverview(){
  const saved=window.localScores.study;
  const row=r=>{
    const j=models.indexOf(r.model);
    return `<a class="mini-bar" href="#explore/charts-01/${j+2}/-1"><span>${esc(name(j))}</span><span>${strokeBar(r.overall,r===saved[0],19+j)}</span><b>${r.overall.toFixed(2)}</b></a>`;
  };
  return `<div class="compact-chart mobile-summary">
    <div class="mini-head">Token Factory <span>Score / 100</span></div>
    ${saved.map(row).join("")}
    </div>`;
}
function compactSubset(list, group){
  return `<div class="compact-chart mobile-subset">${list.map(({j,vals,avg})=>
    `<div class="mini-group"><div class="mini-head">${esc(name(j))}<span>${avg==null?"":"Mean "+avg.toFixed(2)}</span></div>
    <div class="mini-cells">${vals.map((value,k)=>`<a href="#explore/${group[k].id}/${j+2}/-1" style="--tint:${value==null?'#f7f7f8':'rgba(39,109,255,'+(.032+.0016*value)+')'}" aria-label="${esc(name(j))} page ${k+1}, ${value==null?'unscored':value.toFixed(2)}"><span>P${k+1}</span><b>${value==null?'—':number(value)}</b></a>`).join('')}</div></div>`).join("")}</div>`;
}
function results(overview) {
  const selector = select("sub", 0, opts(["overview", ...sets], overview ? "overview" : sub,
    x=>x==="overview"?"All capabilities":shortTitle(x)), "Subset");
  const changeSubset=()=>location.hash="#results/"+$("#sub").value;
  if (overview) {
    const poster = document.documentElement.dataset.palette==="nebius"?"parsebench-65-nebius":"parsebench-65";
    main.innerHTML = `<div class="intro"><h1>Benchmark results</h1><a class="btn" href="overview.csv" download>${icon("download")} Scores</a></div>
    <div class="toolbar">${selector}<span class="grow"></span>
      <a class="btn" href="${poster}.svg" download>${icon("download")} SVG</a>
      <a class="btn black" href="${poster}.png" download>${icon("download")} PNG</a>
    </div>
    <div class="result-links"><a href="#results/settings" class="trial-link">Retries &amp; reasoning ${icon("arrow-right")}</a><a href="#leaderboard" class="trial-link">Shortlist models ${icon("arrow-right")}</a></div>
    ${compactOverview()}<div class="scroll plot" id="overview"><a href="${poster}.png" title="Open poster at full resolution" target="_blank" rel="noopener"><img src="${poster}.svg" width="1600" height="1260" alt="65-page sample: Kimi K3.1 Pro led hosted endpoints at 84.5. Muse Spark Open led on text, tables and charts. Download Scores for every value."></a></div>
    <p><span class="wide-only">Select the poster to enlarge it.</span><span class="narrow-only"> <a href="${poster}.png" target="_blank" rel="noopener">Open poster</a> · </span> <a href="#method">Scoring rules →</a></p>`;
    if(location.protocol==="file:"){
      for(const a of main.querySelectorAll("a[download]")){
        const file=a.getAttribute("href");
        a.download=file;
        a.onclick=async e=>{
          e.preventDefault();
          if(!window.posterAssets){
            const script=document.createElement("script");
            script.src="poster-downloads.js";
            await new Promise(done=>{script.onload=script.onerror=done;document.head.append(script)});
          }
          if(!window.posterAssets?.[file])return toast("Open the complete explorer folder.");
          const link=document.createElement("a");
          link.href=window.posterAssets[file];link.download=file;link.click();
        };
      }
    }
    $("#sub").onchange=changeSubset;
    return;
  }
  const group = by(sub),
    rows = ids
      .map((j) => {
        const vals = group.map((v) => v.runs[j].score),
          n = vals.filter((v) => v != null).length;
        return {
          j,
          vals,
          n,
          avg: n === 5 ? vals.reduce((a, b) => a + b, 0) / 5 : null,
        };
      })
      .sort((a, b) => b.n - a.n || b.avg - a.avg);
  main.innerHTML = `<div class="intro"><h1>Results by subset</h1><a class="btn" href="page-scores.csv" download>${icon("download")} All scores</a></div><div class="toolbar">${selector}<span>Five pages</span><span class="grow"></span><button id="save">${icon("download")} Chart</button></div>${compactSubset(rows,group)}<div class="scroll plot"><svg viewBox="0 0 1070 586" id="plot" role="img" aria-label="Scores by model and page. Select a score to inspect its output."></svg></div><p>Select a score to see the output. A dash marks an unscored page.</p><div class="figures">${[
    ["education", "charts-02", qwen],
    ["redline", "strikeout-01", stories[2][1]],
    ["budget", "dense-tables-01", models.indexOf("deepseek-ai/DeepSeek-V4.1-Flash-1017")],
  ]
    .map(
      ([file, id, j]) =>
        `<div><a href="#explore/${id}/${j+2}/-1"><img src="${file}.png" alt="${file} case study"></a><a href="${file}.png" class="btn" download>${icon("download")} Save figure</a></div>`,
    )
    .join("")}</div>`;
  $("#sub").onchange = changeSubset;
  const svg = $("#plot"),
    r = rough.svg(svg),
    ink = branded?"#052B42":"#171717",
    blue = branded?"#3277FF":"#205fee",
    muted = branded?"rgba(5,43,66,.69)":"#656565";
  function tag(
    t,
    x,
    y,
    size = 14,
    color = ink,
    w = 450,
    face = "Geist",
    align = "start",
  ) {
    let el = document.createElementNS(svg.namespaceURI, "text");
    for (let [k, v] of Object.entries({
      x,
      y,
      "text-anchor": align,
      "font-size": size,
      "font-family": face,
      "font-weight": w,
      fill: color,
    }))
      el.setAttribute(k, v);
    el.textContent = t;
    svg.append(el);
    return el;
  }
  function line(x, y, u, v, col = ink) {
    svg.append(
      r.line(x, y, u, v, {
        seed: 32,
        roughness: 0.55,
        stroke: col,
        strokeWidth: 1.2,
      }),
    );
  }
  tag(title(sub), 35, 52, title(sub).length > 19 ? 23 : 30, ink, 630);
  tag("ParseBench 2   /   14 Dec 2026", 35, 79, 14, muted);
  tag("each column is one page", 357, 63, 25, blue, 600, "Caveat");
  svg.append(
    r.path("M 575 53 Q 623 45 648 82 L 635 78 M648 82 L648 70", {
      seed: 3,
      stroke: blue,
      strokeWidth: 1.7,
    }),
  );
  tag("Token Factory model", 35, 116, 14, muted);
  group.forEach((x, i) =>
    tag("0" + (i + 1), 345 + 78 * i, 116, 14, muted, 500, "Mono", "middle"),
  );
  tag("Mean score  /  100", 764, 116, 14, muted);
  line(32, 128, 1034, 128);
  rows.forEach(({ j, n, vals, avg }, i) => {
    let y = 155 + i * 35;
    tag(name(j), 35, y, 15, ink, 520);
    vals.forEach((v, k) => {
      let x = 345 + 78 * k;
      let a = document.createElementNS(svg.namespaceURI, "a");
      a.setAttribute("href", `#explore/${group[k].id}/${j+2}/-1`);
      let rect = document.createElementNS(svg.namespaceURI, "rect");
      for (let [attr, z] of Object.entries({
        x: x - 36,
        y: y - 21,
        width: 72,
        height: 30,
        rx: 3,
        fill: v == null ? "#f5f5f5" : `rgba(${branded?"50,119,255":"43,108,252"},${v * 0.0023})`,
      }))
        rect.setAttribute(attr, z);
      a.append(
        rect,
        tag(
          number(v),
          x,
          y,
          13,
          v == null ? muted : ink,
          400,
          "Mono",
          "middle",
        ),
      );
      svg.append(a);
    });
    if (avg != null) {
      if (avg > 0)
        svg.append(
          r.rectangle(764, y - 14, avg * 1.9, 14, {
            fill: blue,
            fillWeight: 2.5,
            hachureGap: 3,
            stroke: blue,
            roughness: 0.65,
            seed: i + 4,
          }),
        );
      tag(avg.toFixed(1), 1020, y, 15, ink, 500, "Mono", "end");
    } else tag(`${n} / 5 scored`, 764, y, 14, muted);
  });
  line(32, 536, 1034, 536);
  tag(
    "Five pages from LlamaIndex’s ParseBench 2. A dash marks an unscored page.",
    35,
    565,
    14,
    muted,
  );
  $("#save").onclick = async () => {
    await document.fonts.ready;
    let doc = svg.cloneNode(true);
    doc.setAttribute("width", "2140");
    doc.setAttribute("height", "1172");
    let style = document.createElementNS(svg.namespaceURI, "style");
    style.textContent = window.chartFonts;
    doc.prepend(style);
    let image = new Image();
    image.src =
      "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(new XMLSerializer().serializeToString(doc));
    await image.decode();
    let canvas = document.createElement("canvas");
    canvas.width = 2140;
    canvas.height = 1172;
    let ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 2140, 1380);
    ctx.drawImage(image, 0, 0);
    let a = document.createElement("a");
    a.download = sub + ".png";
    a.href = canvas.toDataURL();
    a.click();
  };
}
function method() {
  const upstream="https://github.com/run-llama/ParseBench/blob/c343c2e2cddd4226c9093053a9070a44cdc213ca";
  main.innerHTML = `<article class="methods">
    <div class="method-start">
      ${agentBox(icon)}
      <h2>How to use these results</h2>
      <p>Shortlist models for your task and run them on the same PDFs from your workflow. Start with pages where you already know the correct output. For invoices, verify totals, currency and signs. Rank by accuracy on those fields, including failed pages, then compare cost and latency.</p>
      <p>Deploy the best fit if it meets your requirements. If you fine-tune, train on a separate set and retest on unseen PDFs.</p><p><a href="#benchmark/sample">Try two sample forms</a> or <a href="#benchmark">run your own PDFs</a>. For field checks, give one flat JSON object per page in order. We compare values and types exactly. A wrong value, a missing field or a failed reply gets no credit. Without an answer key you can inspect the output, latency and estimated cost.</p>
      <details><summary>How live benchmarks differ from the leaderboard</summary>
        <p>The live runner uses one page image per request, temperature 0 and a 4,096-token output limit. It sends each page to up to four endpoints at once, then moves to the next page. There are no retries. It sends field names to Token Factory when you supply an answer key. The expected values stay in your browser. Use only public or synthetic files.</p>
        <p>Live field matches measure your task. The historical study uses ParseBench metrics. Incomplete runs report only attempted pages and include errors. Latency measures time spent waiting for a request. Estimates use reported input and output token counts at standard rates from the <a href="https://tokenfactory.nebius.com/api/public/models_info" target="_blank" rel="noreferrer">December 24 catalog</a>. Actual charges can differ.</p>
      </details>
      <details><summary>What’s included in All configurations?</summary>
        <p>The <a href="#leaderboard/all">wider comparison</a> uses the same 65 page IDs. We rescored published replies from <a href="https://huggingface.co/datasets/llamaindex/ParseBench-2-results" target="_blank" rel="noreferrer">LlamaIndex</a> and ran LiteParse with OCRia-nano locally. Prompts, preprocessing, output budgets and stop information can differ. Compare these as complete parsing setups. Only the Token Factory study used the same prompts and serving settings across all its endpoints.</p>
      </details>
    </div>
    <div class="method-study">
      <h2>How we scored the pages</h2>
      <p>We measured how well each model turned PDF pages into usable data on Token Factory. The score depends on the prompt, the token limit and how our code reads the answer.</p>
      <div class="method-example">
        <h2>When the model sees it and the parser misses it</h2>
        <p>Qwen found a box on the page. Our parser reads the model’s reply and turns it into coordinates. It expected brackets and commas.</p>
        <div class="example-coords"><div><small>Model returned</small><code>235 15 760 42</code></div>${icon("arrow-right")}<div><small>Parser expected</small><code>[235,15,760,42]</code></div></div>
        <p>The parser missed boxes on four of five pages. In a separate check, we changed only the punctuation. The layout score went from <b>19.25</b> to <b>88.53</b>. We kept 19.25 on the leaderboard.</p>
        <a href="#explore/layout-01/${qwen+2}/-1">See Qwen’s output ${icon("arrow-right")}</a> <a href="#method/formatting">Compare all 11 endpoints ${icon("arrow-right")}</a>
      </div>
      <div class="method-list">
        <div><h2>Sample</h2><p>We sampled 65 of 4,317 cases, five per subset, from <a target="_blank" rel="noreferrer" href="https://www.parsebench.ai/">LlamaIndex’s ParseBench 2</a>. Each endpoint saw the same images. One chart page can move the overall score by 3.33 points.</p></div>
        <div><h2>Score</h2><p>We averaged six equally weighted scores for text, formatting, tables, charts, layout and forms.</p></div>
        <div><h2>Missing output</h2><p>Truncated, blank and failed responses count as zero overall. They appear as dashes on individual pages.</p></div>
        <div><h2>Cost</h2><p>We divided estimated Token Factory spend by 65 inputs, including incomplete responses with usage data. Each run used the December 14 catalog prices and reported cache hits.</p></div>
      </div>
      <details><summary>Page selection</summary>
        <p>We excluded six pilot pages and 21 image-only layout cases from <a href="https://huggingface.co/datasets/llamaindex/ParseBench-2/tree/66b3830444683607d68ac247b4b0295e101dcc4c">ParseBench 2 v2.12</a>. We sorted PDF paths in each subset by SHA-256 of <code>20261214:subset/filename.pdf</code> and took the first five. Some pages share a source document.</p></details>
      <details><summary>Models and settings</summary><p>We compared 11 Token Factory endpoints for 10 models with published weights. Both DeepSeek endpoints serve the same model. Gemma 3 27B IT and MiniMax M3 are scheduled to leave serverless on December 21, 2026.</p>
        <p>We rendered pages at 300 DPI, capped near 4.1 megapixels. The hosted baseline used temperature zero, default reasoning, a 12,288-token completion limit including reasoning, and a 290-second read timeout.</p>
        <p>We kept the <a href="#results/settings">longer retries and reasoning tests</a> separate from the original scores.</p>
      </details>
      <details><summary>Scoring rules</summary>
        <p>The <a href="${upstream}/README.md#L44-L55">ParseBench 2 weights</a> combine 13 subsets. Text pages also contribute to formatting. Layout corresponds to visual grounding.</p>
        <p>A measured zero counts as a scored page. We recorded hosted page scores to two decimals. Subset charts show a mean only if all five pages have scores. The overall comparison includes all 65.</p>
        <p>For example, Kimi K3.1 Pro earned 99, 100 and 100 on three charts and hit the cap twice. Its chart score was 299 ÷ 5 = 59.8.</p>
        <p>We chose the examples after scoring. The Figure 7 download covers completed responses only. Its 60-cell check is separate from the chart score.</p>
      </details>
      <details><summary>Dataset and credit</summary>
        <p>LlamaIndex created ParseBench. Our 65-page sample uses its data and scoring code (parse-bench 2.2.4). The <a href="https://www.parsebench.ai/" target="_blank" rel="noreferrer">official leaderboard</a> reports full benchmark results. We saved sample outputs separately and used the published scoring weights.</p><p>Previews load the original PDF from Hugging Face on demand. Your browser verifies and caches it locally. Live requests use the PDF.js preview at the study dimensions. For exact PyMuPDF rendering, follow the <a href="${recipe}#requirements-and-setup">local setup instructions</a>.</p>
        <p><a href="https://huggingface.co/datasets/llamaindex/ParseBench-2#copyright-statement">Dataset terms</a> · <a href="parsebench-LICENSE">Apache 2.0 license</a> · <a href="${upstream}/README.md">ParseBench repository</a></p>
      </details>
      ${prompts.map((v, i) => `<details><summary>${i ? "Layout prompt" : "Markdown prompt"}</summary><pre>${esc(v.SYSTEM_PROMPT + "\n\n" + v.USER_PROMPT)}</pre></details>`).join("")}
      <div class="method-links"><a class="btn" download href="page-scores.csv">${icon("download")} Pages</a><a class="btn" download href="subset-scores.csv">${icon("download")} Subsets</a><a class="btn" download href="charts-02-table-check.csv">${icon("download")} Figure 7</a></div>
    </div>
  </article>`;
  connectAgentBox(main, shortlist(models), toast);
}
let aborter;
dialog.onclose = () => {
  aborter?.abort();
  dialog.replaceChildren();
};
function runPage() {
  const active = new Set(liveCatalog(models, name).map(r=>r.id));
  const available = ids.filter(i=>active.has(models[i]));
  const unavailable = !available.includes(m);
  dialog.innerHTML = `<form autocomplete="off"><div class="line"><h2>Run this page</h2><span class="grow"></span><button type="button" id="close" aria-label="Close">${icon("x")}</button></div><p>${title(p.subset)} · Page ${by(p.subset).indexOf(p) + 1} of 5</p><label for="endpoint">Token Factory endpoint</label>${select(
    "endpoint",
    0,
    (unavailable ? '<option selected disabled value="">Choose an active study endpoint</option>' : "") + opts(available, m, (j) => name(j)),
    "Endpoint",
  )}<label for="key">Nebius API key</label><input id="key" type="password" required autocomplete="off" spellcheck="false" placeholder="Paste your key"><p>One billable request, up to 12,288 completion tokens. Your browser sends the preview and key directly to api.tokenfactory.nebius.com. Browser rendering may differ slightly from the benchmark. Previews are temporary and unscored.</p><div role="alert"></div><button class="black" id="submit">${icon("play")} Run once</button></form>`;
  icons();
  dialog.showModal();
  $("#endpoint").required = true;
  $("#close").onclick = () => dialog.close();
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    const id = +$("#endpoint").value,
      key = $("#key").value.trim(),
      page = p;
    if (!key) return;
    $("#key").value = "";
    $("#submit").disabled = true;
    $("#submit").textContent = "Parsing…";
    $("#endpoint").disabled = true;
    const ctrl = (aborter = new AbortController()),
      timeout = setTimeout(() => ctrl.abort(), 300000);
    let err = "Couldn’t load the PDF. No inference request was sent. Retry the preview first.";
    try {
      const url = await loadPage(page);
      if (!dialog.open || ctrl.signal.aborted || ctrl !== aborter) return;
      const prompt = prompts[+(page.subset === "layout")];
      const result = await infer({
        model: models[id], key, url, system: prompt.SYSTEM_PROMPT, prompt: prompt.USER_PROMPT,
        limit: 12288, signal: ctrl.signal,
      }).catch(error => { err = error.message; throw error; });
      if (!dialog.open || ctrl.signal.aborted || ctrl !== aborter) return;
      dialog.close();
      history.replaceState(null, "", `#explore/${page.id}/${id+2}/-1`);
      p = page;
      m = id;
      left = -1;
      live = result;
      zoom = 1;
      explore();
      $(".toolbar").insertAdjacentHTML(
        "afterbegin",
        '<button id="back">Restore saved output</button>',
      );
      $("#back").onclick = () => go(p);
      window.scrollTo(0, 0);
    } catch {
      if (dialog.open && ctrl === aborter) {
        $("[role=alert]").textContent = ctrl.signal.aborted
          ? "Request timed out."
          : err;
        $("#submit").disabled = false;
        $("#submit").textContent = "Run once";
        $("#endpoint").disabled = false;
      }
    } finally {
      clearTimeout(timeout);
    }
  };
}
for (const event of ["pointerover", "focusin"]) {
  document.addEventListener(event, e => {
    if (e.target.closest?.('a[href^="#explore"]')) warmRenderer();
  }, {passive: true});
}
window.onhashchange = render;
window.onkeydown = (e) => {
  if (e.key === "Escape") $(".full [data-tool=expand]")?.click();
};
render();
