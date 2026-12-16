# PDF parsing on Token Factory

The explorer compares 11 endpoints serving 10 open-weight models on 65 pages sampled from [LlamaIndex ParseBench 2](https://github.com/run-llama/ParseBench). Each of the 13 subsets contributes five pages. The results apply to this sample and the settings shown in Method. See [LlamaIndex’s leaderboard](https://www.parsebench.ai/) for the full benchmark.

## Try your own PDF

Choose **Try your PDF** on the leaderboard or in Explorer. Selecting models on the leaderboard prefills up to two model selectors. Use a public or synthetic PDF up to 20 MB without password protection. Avoid sensitive or personal data. Preview and zoom locally without a key, then pick a page and edit the shared prompt.

After you confirm and press Run, the browser sends a PNG of that page (2,200 px on the long edge), the prompt and your key directly to Token Factory. Each selected endpoint gets one billable request, temperature 0, with a 4,096-token completion cap and no automatic retries. The endpoint list comes from the study and availability may change. Stopping a request does not undo charges.

The local PDF bypasses the study cache. The site does not persist your document, key or replies. Copy any output you need before switching pages, editing the prompt or leaving the view. These live comparisons are unscored and never change the published study.

## Run a benchmark with your coding agent

Open [Benchmark vision models on PDFs](https://github.com/nebius/token-factory-cookbook/tree/main/evaluations/benchmark-vision-models) in the Nebius Token Factory cookbook. To work with a coding agent, [copy a prompt from the Method page](https://token-factory-parsebench.vercel.app/#method) or paste this into an agent with terminal access.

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

From the repository root, use `vercel --prod` in the linked project. Vercel serves only `public/`. The ready-to-serve site does not require an install or cloud build. Keep local settings and credentials out of both the repo and the public directory.
