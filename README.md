# PDF parsing on Token Factory

The explorer compares 11 endpoints serving 10 open-weight models on 65 pages sampled from [LlamaIndex ParseBench 2](https://github.com/run-llama/ParseBench). Each of the 13 subsets contributes five pages. The results apply to this sample and the settings shown in Method. See [LlamaIndex’s leaderboard](https://www.parsebench.ai/) for the full benchmark.

## What ships

- `public/index.html` opens the default explorer. `public/nebius.html` uses the same views and data with Nebius colors.
- `#method/formatting` shows a separate comparison of strict and flexible coordinate parsing. The leaderboard retains the original scores.
- `public/` contains the complete offline site, including the scores, output previews, charts, CSVs, attribution and licenses. No credentials are required to browse the snapshot.
- `web/` contains the editable frontend, reproducible dependency lock and browser checks. The source study, local setup, model runner and raw request logs stay outside this repository.

The optional **Run page** action sends a single request from the browser directly to the Token Factory API using the visitor’s key. Normal inference fees may apply. The site has no server-side key. Live results are temporary and do not affect the study.

## Edit and test

Open either entry point directly from disk, or serve the directory locally. To change the UI, edit files in `web/`, then run these commands using Node.js, npm and Python 3.

```sh
cd web
npm ci
npm run build
npm run preview
```

Open [the local explorer](http://127.0.0.1:8731/). Run `npm test` from a second terminal in `web/` with Chrome installed. The browser tests use recorded results and mock live requests.

The build updates both entry points, the JS and CSS bundles, the logo and the fonts for chart downloads. It preserves the published dataset. Commit the updated frontend and generated public files together.

## Deploy

From the repository root, use `vercel --prod` in the linked project. Vercel serves only `public/`. The ready-to-serve site does not require an install or cloud build. Keep local settings and credentials out of both the repo and the public directory.
