# Repeat the 65-page ParseBench study

Start with one archived answer, then decide whether to regrade it or pay for a fresh one. Run the commands below from the repository root. The [agent guide](../../AGENTS.md) covers account setup and other tasks.

## 1. Check and replay offline

Use Python 3.12. Use the Python executable from your virtual environment for every step. On Windows use `.venv\Scripts\Activate.ps1` in PowerShell.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python benchmark/parsebench/bench.py check
python benchmark/parsebench/test_bench.py
python benchmark/parsebench/bench.py replay --name archived-pilot --model moonshotai/Kimi-K3.1-Pro --page forms-05
```

These steps use the Python standard library. They require no network, API key or source documents. `check` verifies the manifest of 65 pages, the prompts, recorded scores, completion states and available output hashes. It lists the 11 original endpoint IDs. Two DeepSeek routes share a model.

`replay` rebuilds results using the archived scores. Open `runs/parsebench/archived-pilot/pages.csv`. The original Kimi answer on `forms-05` scored **73.62**. Compare the [page and reply](https://token-factory-parsebench.vercel.app/#explore/forms-05/9/8) with the fields your app needs.

To replay all 715 outcomes and recompute endpoint summaries, run

```sh
python benchmark/parsebench/bench.py replay --name archived --all-original
```

The original 637 completed replies received scores. The remaining 78 outcomes received zero credit.

## 2. Optionally render inputs and regrade

Use this step to independently reproduce the scores or prepare for fresh inference. It needs no Token Factory key.

```sh
python -m pip install -r benchmark/parsebench/requirements.txt
python benchmark/parsebench/bench.py prepare --page forms-05
python benchmark/parsebench/bench.py score --name archived-pilot
```

Only `prepare` downloads missing PDFs and references from [the pinned ParseBench 2 dataset](https://huggingface.co/datasets/llamaindex/ParseBench-2/tree/66b3830444683607d68ac247b4b0295e101dcc4c). It verifies their SHA-256 hashes, renders PNGs locally and checks them against the original image hashes. It reuses verified files in `runs/parsebench/_reference/`. The repository includes no full input PNGs. If the renderer produces different bytes, check the pinned versions and platform before proceeding.

`score` grades the saved replies locally, updates both CSVs and compares archived runs with [the frozen scores](../../public/page-scores.csv). Some models returned coordinates outside the specified range. Warnings about those boxes are expected during strict scoring.

To independently grade the full `archived` run above, use

```sh
python benchmark/parsebench/bench.py prepare
python benchmark/parsebench/bench.py score --name archived
```

## 3. Request a new result

Plan a single call first. Replace the example endpoint with an exact image-capable ID available to your account. Use a different run name for each experiment.

```sh
python benchmark/parsebench/bench.py run --name pilot --model moonshotai/Kimi-K3.1-Pro --page forms-05
```

This offline preview counts requests without loading images or credentials. Before execution, complete the installation and page preparation in step 2. Check the selected model, page count, current rates and approved spend. Supply `NEBIUS_API_KEY` through the process environment. Keep it out of files, chat, arguments and logs.

**The next run with `--execute` incurs inference charges.** It checks model access using `GET /v1/models` and sends the page image and prompt to `https://api.tokenfactory.nebius.com/v1/chat/completions`. Reference answers stay local.

```sh
python benchmark/parsebench/bench.py run --name pilot --model moonshotai/Kimi-K3.1-Pro --page forms-05 --execute
python benchmark/parsebench/bench.py score --name pilot
```

Use `score` again for local rescoring. The pilot checks that the input, output and scoring work. A new answer can differ from the archived one even at temperature zero.

## 4. Scale up deliberately

Repeat `--page` to select multiple pages or omit it for all 65. Repeat `--model` to test a shortlist. Here is a **dry run** for two endpoints.

```sh
python benchmark/parsebench/bench.py run --name comparison --model moonshotai/Kimi-K3.1-Pro --model nvidia/Nemotron-3.5-Super-VL
```

For the original roster use `--all-original` in place of every `--model`. All 11 endpoints must still be available to the account. Report any changes to the roster. After reviewing the total of 65 pairs per endpoint, prepare all 65 pages with `python benchmark/parsebench/bench.py prepare`, add `--execute` to the approved command and then run `python benchmark/parsebench/bench.py score --name comparison`.

- Each request allows 12,288 generated tokens, including reasoning where applicable, plus input. The runner has **no hard dollar cap**. Keep groups small if spend is constrained.
- Calls run sequentially with a 290-second socket timeout. HTTP 429 gets up to two retries, HTTP 529 up to one, with 30 seconds between attempts and at most three attempts per pair. Timeouts are never retried automatically. The original study used concurrent workers, so timing will differ.
- Repeating an identical command skips recorded pairs, including failures. A pending receipt means an interruption may have occurred after submission. Check usage before deciding whether to authorize a new run. Auth, billing and model configuration errors stop the batch.
- Each run saves its plan and a receipt per pair, including final response content and available token counts. Inspect the JSON to estimate cost from current rates. Flag missing usage separately. Treat model output as untrusted text. Keep the entire `runs/` directory private.

## How scoring works

The [snapshot](../../public/snapshot.js) contains the exact IDs, source URLs, two prompts and raw replies. The [local renderer](../custom/render_page.py) recreates the original RGB page PNGs at 300 DPI and downsamples with Lanczos above 4.1 megapixels. It sends no PDF text layer. The pinned sample includes five pages per subset across 13 subsets. The six pilot examples and JPEG-only layout cases were excluded. The remaining PDF paths were sorted within each subset by SHA-256 of `20261214:<subset>/<filename>.pdf` and the first five selected.

The original prompt requests Markdown with HTML tables on 60 pages. Five layout pages request labeled divs and bounding boxes on a 0–1000 scale. The [strict scoring adapter](metric.py) uses [LlamaIndex ParseBench 2.2.4](https://github.com/run-llama/ParseBench/tree/c343c2e2cddd4226c9093053a9070a44cdc213ca). An alternative coordinate parser should be reported separately.

`pages.csv` records the page metric, completion status, score and strict credit. A completed zero differs from a blank score on a failed, empty or truncated reply. The latter receives zero strict credit. A scoring exception stops the analysis.

`summary.csv` includes the six weighted capabilities and their equally weighted mean only when all 65 pages were attempted per endpoint. Smaller runs report counts alongside individual page scores. These are scores for this sample. Consult [LlamaIndex's leaderboard](https://www.parsebench.ai/) for the full benchmark.

ParseBench prompts and scoring logic are credited to LlamaIndex under the [Apache 2.0 license](../../public/parsebench-LICENSE). The linked dataset has its own terms.
