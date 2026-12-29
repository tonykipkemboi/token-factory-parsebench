const cohortSize = 4;
const stopStatuses = new Set([401, 402, 403, 429, 529]);

// A paused run or a slow request must release the queue even if its promise
// never settles. A late reply cannot update the report after cancellation.
async function untilStopped(work, signal) {
  let cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, {once: true});
    if (signal.aborted) cancel();
  });
  try {
    return await Promise.race([work, stopped]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function runRounds({
  run, docs, first, expected, token, signal, request, score, openLocalPdf,
  onUpdate = () => {}, beforePage = () => {},
}) {
  const sample = docs.length === 1 && docs[0].sample;
  const {models, system, max_tokens: limit} = run;
  let attempted = 0, failed = 0;
  if (!models.length) return {attempted, failed};

  async function send(model, url, prompt) {
    const start = performance.now();
    attempted++;
    try {
      return await untilStopped(request({model, key: token, url, prompt, system, limit}, signal), signal);
    } catch (error) {
      // Never put a thrown message (potentially containing private inputs) in the report.
      return {
        error: signal.aborted ? "Stopped while waiting." : "Request failed.",
        status: Number.isInteger(error?.status) ? error.status : undefined,
        latency_ms: Math.round(performance.now() - start),
      };
    }
  }

  outer: for (const [d, doc] of docs.entries()) {
    let pdf;
    try {
      for (let n = 1; n <= (first ? 1 : doc.count); n++) {
        if (signal.aborted || run.halt) break outer;
        try {
          await untilStopped(beforePage(signal), signal);
        } catch (error) {
          if (signal.aborted) break outer;
          throw error;
        }
        if (signal.aborted) break outer;

        const truth = expected?.[run.pages.length];
        const prompt = run.prompt + (truth && !sample
          ? "\nReturn only one JSON object with these field names: " + JSON.stringify(Object.keys(truth)) : "");
        const page = {document: d + 1, page: n, prompt, rows: []};
        const update = (stage, pending = []) =>
          onUpdate({stage, page, pending: [...pending], attempted, failed});
        update("rendering");
        if (signal.aborted) break outer;
        let url;
        try {
          // openLocalPdf and render already support cancellation via the signal.
          if (n === 1) pdf = await openLocalPdf(doc.file, signal);
          if (pdf && !signal.aborted) url = await pdf.render(n, signal);
        } catch { /* Count local failures against every model on this page. */ }
        if (signal.aborted) break outer;

        function record(index, row) {
          const model = models[index];
          row.model = model.id;
          if (row.usage && [model.input, model.output].every(Number.isFinite))
            row.estimated_usd = (row.usage.input * model.input + row.usage.output * model.output) / 1e6;
          score(row, truth);
          if (row.error) failed++;
          page.rows[index] = row;
          if (stopStatuses.has(row.status)) run.halt ||= row.error || "Endpoint returned HTTP " + row.status;
        }

        run.pages.push(page);
        if (!url) {
          models.forEach((_, i) => record(i, {error: "Couldn’t render this page locally."}));
          update("settled");
          continue;
        }

        for (let offset = 0; offset < models.length; offset += cohortSize) {
          const indices = models.slice(offset, offset + cohortSize).map((_, i) => offset + i);
          const pending = new Set(indices);
          update("running", pending);
          if (signal.aborted) {
            if (!offset) run.pages.pop();
            break outer;
          }
          await Promise.all(indices.map(async index => {
            if (signal.aborted) {
              pending.delete(index);
              return;
            }
            const row = await send(models[index].id, url, prompt);
            record(index, row);
            pending.delete(index);
            const finished = signal.aborted || run.halt || offset + cohortSize >= models.length;
            update(!pending.size && finished ? "settled" : "running", pending);
          }));
          // A fatal response stops later cohorts. Keep every already-sent result.
          if (signal.aborted || run.halt) break outer;
        }
      }
    } finally {
      try { await pdf?.destroy(); } catch { /* Best-effort worker cleanup. */ }
    }
  }
  return {attempted, failed};
}
