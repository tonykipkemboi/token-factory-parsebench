import "./experiments.css";

let seq = 0,
  timer;
const state = {
  tab: "recovery",
  model: "Qwen/Qwen3.8-27B",
  metric: "overall",
  arm: "recovery",
  page: null,
  raw: false,
};
window.trialPages = Object.create(null);
const decimal = (x) => (x == null ? "—" : x.toFixed(2));
const thousands = (x) => (x == null ? "—" : x.toLocaleString("en-US"));
const usd = (x) =>
  x == null ? "—" : x > 0 && x < 0.005 ? "<$0.01" : "$" + x.toFixed(2);
const delta = (x) => (x == null ? "—" : (x > 0 ? "+" : "") + decimal(x));
const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] || 0), 0);
const script = (path) =>
  new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = path + (location.protocol === "file:" ? "" : "?v=" + Date.now());
    s.onload = () => {
      s.remove();
      resolve();
    };
    s.onerror = () => {
      s.remove();
      reject(new Error("Snapshot unavailable"));
    };
    document.head.appendChild(s);
  });

export function leaveExperiments() {
  clearTimeout(timer);
  seq++;
}

export async function experimentView({
  main,
  models,
  pages,
  esc,
  name,
  icon,
  icons,
  formatted,
  loadPage,
}) {
  const id = seq;
  const [, , slug, level, pageId] = location.hash.slice(1).split("/");
  const deepModel = models.find((m) => m.split("/")[1] === slug);
  const title = (m) => esc(name(models.indexOf(m)));
  const q = (s) => main.querySelector(s);
  const tab = (i, s) =>
    `<button data-xtab="${i}" aria-pressed="${state.tab === i}">${s}</button>`;
  const back = `<a href="#results/overview" class="ex-back">${icon("chevron-left")} Original results</a>`;
  const count = (t) => thousands(t.done) + " / " + thousands(t.total);
  const options = (vs, v, fn = (x) => x) =>
    vs
      .map(
        (t) =>
          `<option value="${esc(t)}"${t === v ? " selected" : ""}>${fn(t)}</option>`,
      )
      .join("");
  const select = (text, key, opts) =>
    `<label>${text}<span>${icon("chevron-down")}<select id="${key}">${opts}</select></span></label>`;
  const stats = (t, s, key) =>
    `<div><span>${s}</span><b id="${key}">${t}</b></div>`;
  const table = (
    cols,
    body,
  ) => `<div class="ex-scroll" role="region" aria-label="${state.tab === "levels" ? "Reasoning settings" : "Retry policy"}" tabindex="0">
    <table><thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join("")}<th scope="col" aria-label="View output"></th></tr></thead><tbody>${body}</tbody></table></div>`;
  const score = (n) => `<span class="ex-value">${decimal(n)}</span>`;
  const cell = (label, content, cls = "") =>
    `<td class="ex-number ${cls}" data-label="${label}">${content}</td>`;
  const action = (m, a) =>
    `<button class="ex-action" data-m="${esc(m)}" data-a="${esc(a)}" aria-label="Inspect ${title(m)} ${esc(a)}">Inspect ${icon("arrow-up-right")}</button>`;
  const titleArm = (a) =>
    a === "recovery" ? "Retry" : a === "default" ? "Default" : esc(a);
  const pretty = (x) =>
    esc((x[0].toUpperCase() + x.slice(1)).replaceAll("_", " "));
  const caps = [
    "overall",
    "text",
    "formatting",
    "tables",
    "charts",
    "layout",
    "forms",
  ];
  const subsets = [...new Set(pages.map((p) => p.subset))];
  const order =
    "default disabled off none minimal low adaptive middle medium high xhigh max enabled on".split(
      " ",
    );
  const local = location.protocol === "file:";
  let data,
    refreshing = false;

  function timestamp(d) {
    const stamp = new Date(d.time).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    return (
      (d.final ? "Complete" : d.stopped ? "Stopped early" : "Snapshot") +
      " · " +
      stamp
    );
  }

  // Refresh the counts without interrupting a page inspection or a table selection.
  async function refresh() {
    if (refreshing || seq !== id) return;
    clearTimeout(timer);
    refreshing = true;
    if (q("#ex-refresh")) q("#ex-refresh").disabled = true;
    try {
      await script("experiments-data.js");
      if (seq !== id) return;
      const next = window.experiments;
      if (!next?.summary?.length) throw Error("Missing summary");
      if (!data) {
        if (
          deepModel &&
          pageId &&
          level &&
          Object.hasOwn(next.details[deepModel] || {}, level) &&
          Object.hasOwn(next.details[deepModel][level], pageId)
        ) {
          Object.assign(state, {
            tab: "compare",
            model: deepModel,
            arm: level,
            page: pageId,
            raw: false,
          });
        }
        data = next;
        render();
      } else if (
        next.time !== data.time ||
        next.final !== data.final ||
        next.stopped !== data.stopped
      ) {
        data = next;
        render(true);
      } else {
        q("#ex-time").textContent = timestamp(data);
      }
    } catch {
      if (seq !== id) return;
      if (q("#ex-time")) q("#ex-time").textContent = "Update unavailable";
      else {
        main.innerHTML = `<div class="ex-over">${back}<span>Snapshot unavailable</span><button id="ex-refresh">Try again</button></div>`;
        q("#ex-refresh").onclick = refresh;
        icons();
      }
    } finally {
      refreshing = false;
      if (seq !== id) return;
      if (q("#ex-refresh")) q("#ex-refresh").disabled = false;
      if (!local && !data?.final && !data?.stopped)
        timer = setTimeout(refresh, 45000);
    }
  }

  function render(update = false) {
    if (seq !== id) return;
    const d = data,
      { summary, partial, totals, probes } = d;
    const baseline = summary
      .filter((x) => x.plan === "baseline")
      .sort((a, b) => b.overall - a.overall);
    const recovery = summary
      .filter((x) => x.plan === "recovery")
      .sort((a, b) => b.baseline_overall - a.baseline_overall);
    const levels = summary
      .filter((x) => x.plan === "levels")
      .sort((a, b) => order.indexOf(a.arm) - order.indexOf(b.arm));
    const L = (m) => levels.filter((x) => x.model === m);
    const { model: m, arm: a, metric } = state;
    const selected = metric.startsWith("s/") ? metric.slice(2) : null;

    const subset = selected || (metric === "formatting" ? "headings" : metric);
    const dimension = (r) => {
      if (r.pending) return null;
      if (!selected) return r[metric];
      const cases = pages.filter((p) => p.subset === selected);
      const num = cases.reduce((n, p) => {
        if (r.arm === "default")
          return n + (p.runs[models.indexOf(r.model)].score || 0);
        const answer = d.details[r.model][r.arm][p.id];
        return n + (answer.completion === "ok" ? answer.score_0_100 : 0);
      }, 0);
      return num / cases.length;
    };
    const entries = d.details[m]?.[a];
    const costCSV = `<a id="ex-cost" href="experiments-cost.csv" download="experiments-cost.csv" class="btn">${icon("download")}Cost CSV</a>`;
    let section = "",
      titleText = "",
      note = "";

    if (state.tab === "recovery") {
      const done = totals.recovery.done,
        total = totals.recovery.total;
      const recovered = sum(recovery, "recovered");
      titleText = done
        ? `${recovered} of ${done} retries returned usable output`
        : "Retrying unfinished pages";
      note = `We retried ${total} unfinished pages once, raising the cap from 12,288 to 24,576 tokens and the read timeout from 290 to 600 seconds.`;
      section =
        table(
          [
            "Endpoint",
            "Original",
            "With retry",
            "Change",
            "Partial credit",
            "Recovered",
            "Still failed",
            "Extra cost",
          ],
          recovery
            .map((r) => {
              const failed = r.error + r.empty + r.truncated;
              const count = `${r.recovered} / ${r.planned_new}`;
              const cost = usd(
                r.incremental_attempts > r.incremental_unpriced_attempts
                  ? r.incremental_usd
                  : null,
              );
              return `<tr>
            <th scope="row">${title(r.model)}</th>
            ${cell("Original", decimal(r.baseline_overall))}
            ${cell("With retry", score(r.overall))}
            ${cell("Change", delta(r.delta), "ex-change")}
            ${cell("Partial", decimal(partial[r.model]))}
            <td>${count}</td><td>${failed}${r.pending ? ` · ${r.pending} pending` : ""}</td><td>${cost}</td>
            <td class="ex-open">${action(r.model, "recovery")}</td>
            <td class="ex-mobile">${count} recovered · ${failed} failed${r.pending ? ` · ${r.pending} pending` : ""} · ${cost} extra</td>
          </tr>`;
            })
            .join(""),
        ) +
        `<p class="ex-foot">All scores cover 65 pages. We kept completed originals and counted failed retries as zero. Partial credit grades the original text up to the cutoff.</p>`;
    } else if (state.tab === "levels") {
      titleText = "Reasoning by endpoint";
      note =
        "We requested each setting on the same 65 pages at a 12,288-token cap. The default ran earlier with no override.";
      const all = m === "all";
      const selector = select(
        "Endpoint",
        "ex-select",
        options(["all", ...baseline.map((x) => x.model)], m, (x) =>
          x === "all" ? "All endpoints" : title(x),
        ),
      );
      const measure = select(
        "Score",
        "ex-metric",
        `<optgroup label="Capabilities">${options(caps, metric, pretty)}</optgroup><optgroup label="Subsets · 5 pages">${options(
          subsets.map((x) => "s/" + x),
          metric,
          (x) => pretty(x.slice(2)) + " (5)",
        )}</optgroup>`,
      );
      section =
        `<div class="ex-controls">${selector}${measure}</div>` +
        table(
          [
            ...(all ? ["Endpoint"] : []),
            "Requested",
            "Score",
            "Change",
            "Median reasoning",
            "Est. cost",
            "Done",
            "Usable",
            "At cap",
            "Other",
          ],
          baseline
            .filter((b) => all || b.model === m)
            .flatMap((b) =>
              [b, ...L(b.model)].map((r) => {
                const orig = r.plan === "baseline";
                const value = dimension(r),
                  diff = orig || r.pending ? null : value - dimension(b);
                const original = `<a class="ex-action" href="#explore/${pages.find((p) => p.subset === subset)?.id || "charts-01"}/${models.indexOf(r.model)+2}/-1">Original ${icon("arrow-up-right")}</a>`;
                const reason = `<span title="${r.reasoning_reported} reports">${thousands(r.median_reasoning_tokens)}${r.reasoning_above_completion ? " *" : ""}</span>`;
                const count = `${r.pages - r.pending}/${r.pages}`;
                return `<tr class="${orig ? "ex-default" : ""}">
              ${all ? `<th class="ex-model" scope="row">${title(r.model)}</th>` : ""}
              <th class="ex-request" scope="row">${titleArm(r.arm)}</th>
              ${cell("Score", score(value))}
              ${cell("Change", delta(diff), "ex-change")}
              ${cell("Tokens", reason)}
              ${cell("Est. cost", usd(r.attempts > r.unpriced_attempts ? r.estimated_usd : null))}
              <td>${count}</td><td>${r.scored}</td><td>${r.truncated}</td><td>${r.error + r.empty}</td>
              <td class="ex-open">${orig ? original : action(r.model, r.arm)}</td>
              <td class="ex-mobile">${count} done · ${r.scored} usable · ${r.truncated} capped · ${r.error + r.empty} other</td>
            </tr>`;
              }),
            )
            .join(""),
        ) +
        `<p class="ex-foot">${m !== "all" && !L(m).length ? "Gemma has only a default run. " : ""}${selected ? `Score and change cover five pages. Counts and cost cover the full setting. ` : ""}Change is relative to default. We include capped replies in the median reasoning token count. Other counts empty replies and errors. Scores appear after 65 results.${levels.some((r) => (all || r.model === m) && r.reasoning_above_completion) ? " * Some reasoning counts exceeded completion totals." : ""}</p>`;
    } else {
      titleText = "Compare outputs";
      note =
        a === "recovery"
          ? "Only pages that needed a second attempt appear here."
          : "Both requests used the same page and prompt.";
      const arms = ["recovery", ...L(m).map((x) => x.arm)];
      const available = pages.filter((p) => entries[p.id]);
      const match = (p) => p.subset === subset,
        ok = (p) => entries[p.id].completion === "ok";
      const chosen =
        available.find((p) => p.id === state.page) ||
        (a !== "recovery" &&
          (available.find((p) => match(p) && ok(p)) ||
            available.find(match))) ||
        available.find(ok) ||
        available[0];
      state.page = chosen.id;
      const config = summary.find((s) => s.model === m && s.arm === a);
      section = `<div class="ex-controls ex-inspector">
        ${select(
          "Endpoint",
          "ex-which",
          options(
            baseline.map((x) => x.model),
            m,
            title,
          ),
        )}
        ${select("Compare with", "ex-arm", options(arms, a, titleArm))}
        ${select(
          "Page",
          "ex-page",
          options(
            available.map((p) => p.id),
            chosen.id,
            (p) => esc(p) + " · " + esc(entries[p].completion),
          ),
        )}
        <div class="ex-tools"><button id="ex-raw" aria-pressed="${state.raw}">${state.raw ? "Show rendered" : "Show raw"}</button>
        <a class="btn" href="${esc(chosen.source_url)}" target="_blank" rel="noopener">PDF ${icon("external-link")}</a></div></div>
        <div id="ex-compare"></div>
        <p class="ex-foot">${a === "recovery" ? "Retry" : `Requested <code>${esc(config.options)}</code>`} · ${thousands(config.max_tokens)} tokens · ${config.timeout}s read timeout. Costs are per response.</p>`;
    }

    const missing =
      sum(baseline, "unpriced_attempts") +
      totals.recovery.unpriced +
      totals.levels.unpriced +
      probes.unpriced;
    const totalUSD =
      sum(baseline, "estimated_usd") +
      totals.recovery.usd +
      totals.levels.usd +
      probes.usd;
    const previous = update && q("#ex-compare"),
      methodOpen = q(".ex-method")?.open;
    const positions = update
      ? [...main.querySelectorAll(".ex-scroll,.ex-view,.ex-view .scroll")].map(
          (el) => [el, el.scrollLeft, el.scrollTop],
        )
      : [];
    const focus = document.activeElement;
    const active = main.contains(focus) && focus.id ? focus.id : null;
    const current = update && focus?.dataset.xtab;
    const currentAction = update && focus?.closest("[data-m]");
    main.innerHTML = `<div id="experiments" class="ex-${state.tab}">
      <div class="ex-over">${back}<span id="ex-time" role="status">${timestamp(d)}</span>
        <button id="ex-refresh" title="Refresh snapshot" aria-label="Refresh snapshot" ${d.final ? "hidden" : ""}>${icon("rotate-ccw")}</button>
      </div>
      <div class="ex-head"><h1>Retries &amp; reasoning</h1>${costCSV}</div>
      <div class="ex-stat">
        ${stats(sum(baseline, "scored") + " / " + sum(baseline, "pages"), "Usable originals", "ex-base-count")}
        ${stats(count(totals.recovery), "Retries processed", "ex-retries")}
        ${stats(count(totals.levels), "Reasoning runs", "ex-levels")}
        ${stats(levels.filter((x) => !x.pending).length + " / " + levels.length, "Settings complete", "ex-full")}
      </div>
      <div class="ex-tabs" role="group" aria-label="Experiment view">${tab("recovery", "Retry policy")}${tab("levels", "Reasoning")}${tab("compare", "Page inspector")}</div>
      <h2>${titleText}</h2><p class="ex-note">${note}</p>${section}
      <details class="ex-method" ${methodOpen ? "open" : ""}><summary>Scoring, costs and downloads</summary>
      <p>11 Token Factory endpoints serve 10 open-weight models. DeepSeek has two routes. We kept the <a href="#method">original scoring weights</a> across six capabilities.</p>
      <p>Reasoning levels vary by model. An accepted request can still ignore the setting. We retry HTTP 429 or 529 once in the reasoning test. Empty, capped and failed responses count as zero.</p>
      <p><b>${usd(totalUSD)} estimated</b> for originals, retries, reasoning and ${probes.attempts} probes. ${missing} attempts lacked pricing. Estimates use reported tokens and catalog prices.</p>
      <p>The cost CSV excludes probes. Observed cost includes cache discounts. Cache-neutral cost applies full input prices to the same tokens. The retry row covers extra calls only. Its policy columns also include the originals.</p>
      <div class="ex-download">${["summary", "pages", "receipts", "paired", "sensitivity"].map((x, i) => `<a class="btn" href="${x === "sensitivity" ? "" : "experiments-"}${x}.csv" download>${icon("download")}${["Settings", "Pages", "Requests", "Paired checks", "Partial scores"][i]}</a>`).join("")}</div>
      </details></div>`;
    icons();
    q("#ex-refresh").onclick = refresh;
    if (local && window.costCsv)
      q("#ex-cost").onclick = (e) => {
        const link = e.currentTarget;
        const url = URL.createObjectURL(
          new Blob([window.costCsv], { type: "text/csv;charset=utf-8" }),
        );
        link.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      };
    main.querySelectorAll("[data-xtab]").forEach(
      (e) =>
        (e.onclick = () => {
          state.tab = e.dataset.xtab;
          if (state.tab === "compare" && state.model === "all") {
            state.model = baseline[0].model;
            state.arm = "recovery";
            state.page = null;
          }
          render();
          q(`[data-xtab="${state.tab}"]`).focus({ preventScroll: true });
        }),
    );
    main.querySelectorAll("[data-m]").forEach(
      (e) =>
        (e.onclick = () => {
          Object.assign(state, {
            model: e.dataset.m,
            arm: e.dataset.a,
            tab: "compare",
            page: null,
            raw: false,
          });
          render();
          q(".ex-tabs").scrollIntoView({ block: "start" });
          q("#ex-page").focus({ preventScroll: true });
        }),
    );
    if (q("#ex-metric"))
      q("#ex-metric").onchange = (e) => {
        state.metric = e.target.value;
        render();
      };
    for (const sel of ["#ex-select", "#ex-which"]) {
      const el = q(sel);
      if (el)
        el.onchange = () => {
          state.model = el.value;
          if (!L(state.model).some((r) => r.arm === state.arm))
            state.arm = "recovery";
          render();
        };
    }
    if (state.tab === "compare") {
      history.replaceState(
        null,
        "",
        "#results/settings/" + m.split("/")[1] + "/" + a + "/" + state.page,
      );
      q("#ex-arm").onchange = (e) => {
        state.arm = e.target.value;
        render();
      };
      q("#ex-page").onchange = (e) => {
        state.page = e.target.value;
        render();
      };
      q("#ex-raw").onclick = () => {
        state.raw = !state.raw;
        render();
      };
      const status = entries[state.page].completion;
      if (previous && previous.dataset.status === status)
        q("#ex-compare").replaceWith(previous);
      else compare(d, m, a, state.page, state.raw);
    } else if (location.hash.split("/").length > 2) {
      history.replaceState(null, "", "#results/settings");
    }
    for (const [el, x, y] of positions) {
      const node = el.matches(".ex-scroll") ? q(".ex-scroll") : el;
      if (node?.isConnected) node.scrollTo(x, y);
    }
    if (active) q("#" + active)?.focus({ preventScroll: true });
    else if (current)
      q(`[data-xtab="${current}"]`)?.focus({ preventScroll: true });
    else if (currentAction)
      q(
        `[data-m="${currentAction.dataset.m}"][data-a="${currentAction.dataset.a}"]`,
      )?.focus({ preventScroll: true });
  }

  async function compare(d, m, a, pid, raw) {
    const el = q("#ex-compare"),
      pg = pages.find((x) => x.id === pid);
    const orig = pg.runs[models.indexOf(m)],
      t = d.details[m][a][pid];
    el.dataset.status = t.completion;
    const box = (caption, meta, slot) =>
      `<div class="ex-pane"><div class="ex-label">${caption}<span>${meta}</span></div><div id="ex-${slot}" class="ex-view">Loading…</div></div>`;
    const met = (s, status, reason, cost) =>
      [
        s == null ? pretty(status) : decimal(s) + " / 100",
        reason != null ? thousands(reason) + " reasoning tokens" : "",
        cost == null ? "" : "$" + cost.toFixed(4),
      ]
        .filter(Boolean)
        .join(" · ");
    el.innerHTML =
      box("Source", esc(pid), "img") +
      box(
        "Default",
        met(orig.score, orig.state, orig.reasoning, orig.cost),
        "base",
      ) +
      box(
        titleArm(a),
        met(t.score_0_100, t.completion, t.reasoning_tokens, t.estimated_usd),
        "out",
      );
    const show = (key, text, status) => {
      if (!el.isConnected) return;
      const node = el.querySelector("#ex-" + key);
      if (!text?.trim()) {
        node.classList.add("ex-empty");
        node.textContent = status;
      } else if (raw) {
        const pre = document.createElement("pre");
        pre.textContent = text;
        node.replaceChildren(pre);
      } else {
        const parsed = formatted(text);
        if (parsed.textContent.trim()) node.replaceChildren(parsed);
        else
          show(
            key,
            null,
            "No rendered text. Select Show raw to inspect the response.",
          );
      }
    };
    show(
      "base",
      orig.text,
      orig.state === "error"
        ? "The original request failed."
        : "No text returned.",
    );
    loadPage(pg)
      .then((src) => {
        if (!el.isConnected) return;
        const im = document.createElement("img");
        im.src = src;
        im.alt = "Page " + pid;
        el.querySelector("#ex-img").replaceChildren(im);
      })
      .catch(() =>
        show("img", null, "Preview unavailable. Open the PDF above."),
      );
    if (t.completion === "pending" || t.completion === "error") {
      show(
        "out",
        "",
        t.completion === "pending"
          ? "Waiting for this run."
          : t.http
            ? "HTTP " + t.http
            : "Request failed",
      );
      return;
    }
    try {
      if (window.trialPages[pid]?.[m]?.[a] == null)
        await script("trial-" + pid + ".js");
      const output = window.trialPages[pid]?.[m]?.[a];
      show(
        "out",
        output,
        output == null
          ? "Reload the snapshot to view this result."
          : "No visible output.",
      );
    } catch {
      show("out", "", "Couldn’t open this result.");
    }
  }
  main.innerHTML = back + "<p>Loading saved results…</p>";
  await refresh();
}
