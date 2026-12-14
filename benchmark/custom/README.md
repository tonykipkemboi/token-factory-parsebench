# Benchmark your own fields

Use this starter when you know what the correct JSON should look like. You can score an invoice total, a support ticket category or a set of required fields on a form. Each example is one text input or one page image and its expected values. This is an application test with exact matches. For the published PDF study and its scoring rules, use the [ParseBench runner](../parsebench/).

Run commands from the repository root with Python 3.10 or newer. The runner uses the standard library. Only the optional PDF renderer needs packages. The [agent guide](../../AGENTS.md) covers setup, account access, model selection and cost estimates.

## 1. Check the scoring offline

```sh
python3 benchmark/custom/run.py --demo
python3 -B benchmark/custom/test_run.py
```

The demo uses three synthetic invoices and canned replies. The first passes. The second returns the subtotal instead of the amount due. The third cuts off mid-response. One of three passes the whole case, while two of three get the invoice ID right. These are test fixtures, so no API key or inference fees are involved.

## 2. Build your test set

Copy [examples.jsonl](examples.jsonl) into a new local folder under `runs/` and edit that copy. Keep the original examples intact for offline tests. Use only documents you have permission to send to the selected service. Keep the inputs, answers and results out of Git and public uploads.

Each line is a JSON object. Here are two ways to represent a case.

```jsonl
{"id":"case-1","text":"Invoice 00421 • GBP 19.20 due","expected":{"invoice_id":"00421","currency":"GBP","total":"19.20"}}
{"id":"case-2","image":"pages/002.png","expected":{"invoice_id":"92","currency":null,"total":"11.00"}}
```

- Give every case a unique string ID. Use the same field names in every answer. Strings preserve leading zeros and decimal places. Use JSON `null` for absent values.
- For a PDF, export each page you want to test as a PNG or JPEG and use a relative path inside the cases directory. Keep the rendering settings fixed. Image inputs need a vision-capable endpoint. This runner loads the selected cases into memory, so start small.
- Choose examples that reflect the actual mix of requests, including easy cases and failures. Keep a separate file of unseen documents for the final comparison. Split by customer or template if repeated layouts could bias the result.
- For task-specific instructions, add a plain-text file such as `runs/task.txt` and pass `--prompt runs/task.txt` in every run. For example, “Return the total due without a currency symbol. Keep two decimal places. Preserve leading zeros in invoice IDs.” The runner adds the field names and JSON requirement. Expected values stay local.

### Optional PDF conversion

For the same preprocessing as the study, put your PDF under `private/`. In an activated virtual environment, install PyMuPDF and Pillow and select a page starting at 1.

```sh
python3 -m pip install PyMuPDF Pillow
python3 benchmark/custom/render_page.py private/sample.pdf --page 1 --output runs/pages/sample-1.png
```

The helper renders RGB at 300 dpi and uses Lanczos resizing for pages over 4.1 megapixels. It saves a new PNG under `runs/` or `private/`, refuses overwrites and never uploads the document. For a case in `runs/my-cases.jsonl`, set the image field to `"image":"pages/sample-1.png"`. Only a subsequent live run sends the selected page to Token Factory. Run `python3 -B benchmark/custom/test_render_page.py` to test PDF conversion offline.

## 3. Preview, then run a pilot

Replace the model placeholders with exact IDs available to your account. A dry run checks the dataset and reports request count and maximum completion tokens. It does not check the API or send data.

```sh
python3 benchmark/custom/run.py --cases runs/my-cases.jsonl \
  --model '<model-id-a>' --model '<model-id-b>' --limit 2
```

Two cases across two models means four calls and up to 4,096 completion tokens at the default cap. Input tokens, including images, add to the bill. Confirm the data, scope and estimated spend. With `NEBIUS_API_KEY` available in the process environment, append `--execute` to the same command to send paid requests to Token Factory. The runner uses HTTPS, sends one request per case per model and never retries automatically. Temperature is zero. Defaults are `--max-tokens 1024` and `--timeout 90` seconds per socket operation. Provider defaults for reasoning can differ.

Inspect the pilot replies before enlarging the run. Omit `--limit` to plan all rows in the chosen file. A new execution sends every selected case again, including any repeated pilot cases.

## 4. Inspect the results

Each run prints a new folder under `runs/`. It contains the following files.

| File | Contents |
| --- | --- |
| `plan.json` | Model IDs, prompt, token and timeout settings, case IDs and a hash of the selected cases |
| `replies.jsonl` | Local answer key, raw assistant text when returned, finish status, request duration and reported usage |
| `scores.json` | Per-case result and one pass flag per field |
| `summary.json` | Whole-case and per-field percentages, outcome counts, median request duration and reported token totals |

A whole case passes only if the model finishes and returns a single JSON object with exactly the requested keys and values. A missing key fails even if the expected value is null. Extra keys fail the case while correctly matched fields still receive credit. Invalid JSON, duplicate keys, timeouts, truncated responses and failed requests receive zero on every field. Authorization or billing errors (HTTP 401, 402 or 403) stop the run so a partial sample cannot look like a final comparison.

The latency median includes failed attempts. Check `attempts_with_usage` against the case count before using token totals. Missing usage is unknown. For cost per passing case, divide the total spend across all attempts, including retries, by the number of successful cases. If none passed, report that explicitly.

## 5. Test your own output parser

To see whether your production parser changes the result, adapt `parse()` in [run.py](run.py) and replay the same saved replies. Leave the original answers and scoring rule in place.

```sh
python3 benchmark/custom/run.py --rescore 'runs/<run-id>'
```

Replace `<run-id>` with the folder name printed by the original run. Rescoring is offline and writes a separate `rescore-*` folder. Compare the cases that changed and explain why. Keep both results. A parser that helps on familiar templates still needs testing on the held-out set.
