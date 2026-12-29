// Pure Node, synthetic page images and in-memory replies. No API or PDF worker.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {setImmediate as tick} from "node:timers/promises";
import test from "node:test";

// Browser sources are ES modules in a CommonJS package.
const source = await readFile(new URL("./run-rounds.js", import.meta.url));
const {runRounds} = await import("data:text/javascript;base64," + source.toString("base64"));

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

const reply = () => ({text: "ok", usage: {input: 120, output: 9}, latency_ms: 12});
function fixture(count = 2) {
  const controller = new AbortController();
  const models = Array.from({length: count}, (_, i) => ({id: "model" + i, input: 1, output: 2}));
  const run = {models, pages: [], prompt: "Read this page.", max_tokens: 4096, system: "Extract only."};
  const calls = [], events = [], rendered = [], destroyed = [];
  const options = {
    run, docs: [{file: "private.pdf", name: "private.pdf", count: 2}],
    expected: [{fieldA: "private-value"}, {fieldB: "private-value"}],
    token: "test-credential", signal: controller.signal,
    openLocalPdf: async file => ({
      render: async n => { rendered.push(n); return "data:image/mock," + n; },
      destroy: async () => { destroyed.push(file); },
    }),
    request: args => { calls.push(args); return reply(); },
    score(row, truth) {
      if (!truth) return;
      row.fields = Object.keys(truth);
      row.matches = row.error ? 0 : 1;
    },
    onUpdate(event) {
      events.push({...structuredClone(event), included: run.pages.includes(event.page)});
    },
  };
  return {options, run, calls, events, rendered, destroyed, controller};
}

test("four at once, same inputs, ordered rows, and a pause between pages", async () => {
  const {options, run, calls, events, rendered, destroyed} = fixture(6);
  const gates = Array.from({length: 6}, deferred), resume = deferred();
  let pages = 0;
  options.beforePage = signal => {
    assert.equal(signal, options.signal);
    if (++pages === 2) return resume.promise;
  };
  options.request = (args, signal) => {
    calls.push({...args, signal});
    return calls.length <= 6 ? gates[calls.length - 1].promise : reply();
  };
  const result = runRounds(options);
  await tick();
  assert.equal(calls.length, 4);
  assert.deepEqual(events.map(e => [e.stage, e.included, e.pending]),
    [["rendering", false, []], ["running", true, [0, 1, 2, 3]]]);
  gates[3].resolve(reply());
  await tick();
  assert.equal(events.at(-1).page.rows[3].model, "model3");
  assert.deepEqual(events.at(-1).pending, [0, 1, 2]);
  assert.equal(events.at(-1).attempted, 4);
  for (const i of [1, 2]) gates[i].resolve(reply());
  await tick();
  assert.equal(calls.length, 4);
  gates[0].resolve(reply());
  await tick();
  assert.equal(calls.length, 6);
  assert.deepEqual(events.at(-1).pending, [4, 5]);
  assert.equal(pages, 1);
  gates[5].resolve(reply());
  gates[4].resolve(reply());
  await tick();
  assert.equal(pages, 2);
  assert.deepEqual(rendered, [1]);
  assert.equal(events.at(-1).stage, "settled");
  resume.resolve();
  assert.deepEqual(await result, {attempted: 12, failed: 0});
  assert.deepEqual(rendered, [1, 2]);
  assert.deepEqual(destroyed, ["private.pdf"]);
  assert.equal(events.length, 2 * (1 + 2 + 6));
  for (const [i, page] of run.pages.entries()) {
    assert.deepEqual(page.rows.map(row => row.model), run.models.map(m => m.id));
    assert.match(page.prompt, i ? /\["fieldB"\]$/ : /\["fieldA"\]$/);
    for (const [j, row] of page.rows.entries()) {
      assert.equal(row.estimated_usd, 138 / 1e6);
      assert.deepEqual(calls[6 * i + j], {
        signal: options.signal, key: options.token, model: row.model, system: run.system,
        url: "data:image/mock," + (i + 1), limit: run.max_tokens, prompt: page.prompt,
      });
    }
  }
  assert.doesNotMatch(JSON.stringify({events, run}), /test-credential|private.pdf|private-value|data:image/);
});

test("sample prompt unchanged and first-page-only applies per PDF", async () => {
  const {options, run, calls, rendered, destroyed} = fixture(1);
  options.docs[0].sample = true;
  options.first = true;
  await runRounds(options);
  assert.equal(calls[0].prompt, run.prompt);
  run.pages = [];
  options.docs.push({file: "other.pdf", count: 3});
  await runRounds(options);
  assert.deepEqual(rendered, [1, 1, 1]);
  assert.deepEqual(destroyed, ["private.pdf", "private.pdf", "other.pdf"]);
  assert.deepEqual(run.pages.map(p => [p.document, p.page, ...p.rows[0].fields]),
    [[1, 1, "fieldA"], [2, 1, "fieldB"]]);
});

test("opening or rendering failures score zero per model, with no attempted calls", async () => {
  const {options, run, calls, events} = fixture(5);
  options.first = true;
  options.docs.push({file: "other.pdf", count: 1});
  options.openLocalPdf = async file => {
    if (file === "private.pdf") throw Error(file);
    return {render() { throw Error(file); }, destroy() { throw Error(file); }};
  };
  assert.deepEqual(await runRounds(options), {attempted: 0, failed: 10});
  assert.equal(calls.length, 0);
  assert.deepEqual(events.filter(e => e.stage === "settled").map(e => e.failed), [5, 10]);
  assert.doesNotMatch(JSON.stringify(run), /private.pdf|other.pdf/);
  for (const row of run.pages.flatMap(p => p.rows)) {
    assert.equal(row.matches, 0);
    assert.equal(row.latency_ms, undefined);
  }
});

test("fatal status keeps in-flight results, stops all later cohorts and pages", async () => {
  for (const status of [401, 402, 403, 429, 529]) {
    const {options, run, calls, events, rendered} = fixture(5);
    const slow = deferred();
    options.request = ({model}) => {
      calls.push(model);
      if (model === "model0") return slow.promise;
      return model === "model1" ? {status, error: "Stopped", latency_ms: 8} : reply();
    };
    const result = runRounds(options);
    await tick();
    assert.equal(run.halt, "Stopped");
    assert.deepEqual(events.at(-1).pending, [0]);
    slow.resolve(reply());
    assert.deepEqual(await result, {attempted: 4, failed: 1});
    assert.deepEqual(rendered, [1]);
    assert.deepEqual(run.pages[0].rows.map(r => r.model), calls);
    assert.equal(events.at(-1).stage, "settled");
  }
});

test("a rejected request is counted without leaking its message or blocking later pages", async () => {
  const {options, run} = fixture(1);
  options.request = async ({key, url}) => { throw Error(key + url); };
  assert.deepEqual(await runRounds(options), {attempted: 2, failed: 2});
  assert.doesNotMatch(JSON.stringify(run), /test-credential|data:image/);
  assert(run.pages.every(p => p.rows[0].latency_ms >= 0 && p.rows[0].matches === 0));
});

test("abort retains dispatched rows, ignores late replies, and releases a paused page", async () => {
  for (const paused of [true, false]) {
    const {options, run, controller, destroyed} = fixture(5);
    const wait = deferred();
    if (paused) options.beforePage = () => wait.promise;
    else options.request = ({model}) => model === "model0" ? reply() : wait.promise;
    const result = runRounds(options);
    await tick();
    controller.abort();
    assert.deepEqual(await result, paused ? {attempted: 0, failed: 0} : {attempted: 4, failed: 3});
    wait.resolve(reply());
    await tick();
    assert.equal(run.pages.length, paused ? 0 : 1);
    assert.equal(destroyed.length, paused ? 0 : 1);
    if (!paused) assert.deepEqual(run.pages[0].rows.map(r => r.matches), [1, 0, 0, 0]);
  }
});

test("abort during rendering or dispatch never sends an extra request", async () => {
  for (const stage of ["render", "running", "dispatch"]) {
    const {options, run, calls, controller} = fixture(4);
    const stop = at => { if (at === stage) controller.abort(); };
    options.openLocalPdf = async () => ({
      render() { stop("render"); return "data:image/mock"; }, destroy() {},
    });
    options.onUpdate = event => stop(event.stage);
    options.request = ({model}) => {
      calls.push(model);
      stop("dispatch");
      return Promise.reject(Error("Cancelled"));
    };
    const sent = Number(stage === "dispatch");
    assert.deepEqual(await runRounds(options), {attempted: sent, failed: sent});
    assert.equal(calls.length, sent);
    assert.equal(run.pages.length, sent);
  }
});
