# PDF parsing on Token Factory

The explorer compares 11 endpoints serving 10 open-weight models on 65 pages sampled from [LlamaIndex ParseBench 2](https://github.com/run-llama/ParseBench). Each of the 13 subsets contributes five pages. The results apply to this sample and the settings shown in Method. See [LlamaIndex’s leaderboard](https://www.parsebench.ai/) for the full benchmark.

## Run a benchmark in your browser

Choose **Run tests** from the [leaderboard](https://token-factory-parsebench.vercel.app/). Start with the [two synthetic forms](https://token-factory-parsebench.vercel.app/#benchmark/sample) or select public PDFs up to 20 MB each. Compare all pages or the first page of each file. **Compare one page** lets you zoom in on an individual page before a larger run.

For a demo without a key, open [Replay benchmark](https://token-factory-parsebench.vercel.app/#benchmark/replay) or the [Nebius replay](https://nebius-parsebench.vercel.app/#benchmark/replay). Four endpoints replay their recorded scores and latencies on 65 pages at 20×. The running mean gives way to the weighted ParseBench score at the end. Click a model to zoom in or press 1–4. Z restores the comparison, Space pauses playback and N steps through a page. **View results** skips to the summary.

For your own documents, choose **4 from replay** to keep the same lineup or pick your own. Up to four endpoints run in parallel on each page. Pause waits for the current page to finish. Results open automatically. **Replay run** uses the responses in this tab without sending any new requests. Estimated cost per correct field divides total estimated spend by the number of matched fields. A perfect page matches every expected field. Missing usage or prices leave cost unknown.

- Pick endpoints or carry a shortlist over from the study. The runner uses a separate Token Factory vision catalog snapshot from December 24, 2026. A custom ID always routes to Token Factory. Check current availability and rates before running.
- You can download a plan without a key. The browser reads the files locally. When you consent and run, it sends the page images, prompts and API key directly to Token Factory. Use only public or synthetic data. No original PDF is uploaded.
- Each page and endpoint pair means one billable request, with a 4,096-token output cap, a 2,200-pixel image on the long edge, temperature zero and no retries. Stop cancels pending work. Sent requests may still count toward usage.
- For exact field checks, supply one flat JSON object per page in document order. Use strings to preserve leading zeros and null for blanks. Only the field names enter the prompt. A missing, malformed or incomplete answer gets zero on the affected fields. Without expected values you can inspect replies and timing without a score.
- Results include completed attempts, errors, response times and estimated standard-rate cost when token usage is available. Download the JSON before changing settings or leaving. It includes the prompts and model replies. The site keeps the key out of the export and browser storage.

The original study is unchanged. **All configurations** adds 29 rescored sets of published outputs and one local pipeline, separated by source. Each uses the same page IDs, with potentially different prompts, preprocessing and limits.

## Run a benchmark with your coding agent

Open [Benchmark vision models on PDFs](https://github.com/nebius/token-factory-cookbook/tree/main/evaluations/benchmark-vision-models) in the Nebius Token Factory cookbook. To work with a coding agent, [copy a prompt from the Method page](https://nebius-parsebench.vercel.app/#method) or paste this into an agent with terminal access.

```text
Help me benchmark models on Nebius Token Factory. Check my setup, ask what counts as a correct result, then show me a small pilot and its cost before making any paid calls. Work from evaluations/benchmark-vision-models/ in nebius/token-factory-cookbook. Follow the instructions in https://raw.githubusercontent.com/nebius/token-factory-cookbook/main/evaluations/benchmark-vision-models/AGENTS.md
```

The cookbook’s [AGENTS.md](https://github.com/nebius/token-factory-cookbook/blob/main/evaluations/benchmark-vision-models/AGENTS.md) walks through setup, model availability, cost estimates and scoring. To try it yourself, replay the recorded scores and run the invoice demo with Python 3.12. Both work offline after cloning and need no API key.

```sh
git clone --depth 1 https://github.com/nebius/token-factory-cookbook.git
cd token-factory-cookbook/evaluations/benchmark-vision-models
python3.12 bench.py replay
python3.12 custom/run.py --demo
```

## Work with the explorer’s original runners

Run these commands from the root of [the explorer repository](https://github.com/tonykipkemboi/token-factory-parsebench). Its [local agent guide](AGENTS.md) covers these runners and the archived replies.

| To get started | First local check |
| --- | --- |
| [Repeat the published study](benchmark/parsebench/README.md) | `python3.12 benchmark/parsebench/bench.py check` checks the 65 page records and all 715 archived outcomes offline. |
| [Try a task with known answers](benchmark/custom/README.md) | `python3 benchmark/custom/run.py --demo` scores three synthetic invoices offline. |
| [Find vision models and current rates](benchmark/models.py) | `python3 benchmark/models.py --vision` reads the public catalog. |

You can replay all 715 archived outcomes without an API key. For fresh inference, use a project key through `NEBIUS_API_KEY`, review the dry run, then add `--execute` when ready to spend credits. Keep your documents in `private/` and use `runs/` for local results. Never commit those directories.

## What ships

- `public/index.html` opens the default explorer. `public/nebius.html` uses the same views and data with Nebius colors.
- `#method/formatting` shows a separate comparison of strict and flexible coordinate parsing. The leaderboard retains the original scores.
- `public/` contains the scores, saved model responses, charts, CSVs, attribution and licenses. Source PDFs and rendered input pages are excluded. No credentials are required to browse the snapshot.
- `web/` contains the editable frontend, reproducible dependency lock and browser checks. The public study stays fixed when you run new experiments.
- `benchmark/` contains the two local runners, model lookup, optional PDF renderer and tests.

## Where the pages come from

The leaderboard and saved outputs load independently. Opening an original page fetches its PDF directly from [LlamaIndex’s ParseBench 2 dataset](https://huggingface.co/datasets/llamaindex/ParseBench-2/tree/66b3830444683607d68ac247b4b0295e101dcc4c). The browser checks the PDF against the recorded SHA-256 digest before rendering it. A local browser cache holds verified PDFs for this dataset revision when storage is available. Only the eight most recent previews stay in memory. Clearing site data removes the local PDF cache.

The browser uses PDF.js at the original study dimensions. Fonts, form widgets and antialiasing can differ from the PyMuPDF images used to measure the published scores. For exact inputs, follow the [cookbook’s renderer instructions](https://github.com/nebius/token-factory-cookbook/tree/main/evaluations/benchmark-vision-models#requirements-and-setup). The sample and scores are independent of LlamaIndex’s full leaderboard. See [dataset terms](https://huggingface.co/datasets/llamaindex/ParseBench-2#copyright-statement) and the [bundled license](public/parsebench-LICENSE).

The optional **Run page** action sends the browser-rendered PNG directly to the Token Factory API using the visitor’s key. The key is never sent to Hugging Face or the site server. Normal inference fees may apply. The site has no server-side key. Live results are temporary and do not affect the study.

## Edit and test

Serve the directory on localhost or HTTPS to preview PDFs and run live requests. Opening the HTML file directly still shows saved outputs. To change the UI, edit files in `web/`, then run these commands using Node.js 22.13 or newer, npm and Python 3.

```sh
cd web
npm ci
npm run build
npm run preview
```

Open [the local explorer](http://127.0.0.1:8731/). Run `npm test` from a second terminal in `web/` with Chrome installed. The browser tests use recorded results and mock inference. They use verified PDFs under `runs/parsebench/_reference/` or fetch missing fixtures directly from Hugging Face.

The build updates both entry points, the JS and CSS bundles, the logo, PDF.js viewer files and the fonts for chart downloads. It preserves the published dataset. Commit the updated frontend and generated public files together.

## Deploy

Run `scripts/deploy-nebius.sh` from the repository root after building, testing and committing the static bundle. The script verifies the CLI user and checks the local link against the Nebius project before sending only tracked public assets and vercel.json. The only shipped PDF is the two-page fictional example.

The deployment target is `tonykipkemboi-1807/nebius-parsebench`. Link a fresh checkout with `vercel link --scope tonykipkemboi-1807 --project nebius-parsebench --yes`. This site deploys from the CLI. Git pushes may trigger a legacy deployment, so check the destination before publishing changes.
