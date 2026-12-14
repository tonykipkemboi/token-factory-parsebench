"""Replay archived scores offline, regrade replies or run a new benchmark."""

import argparse
import base64
import csv
import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from hashlib import sha256
from http.client import HTTPException
from pathlib import Path
from statistics import mean
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PUBLIC = ROOT / "public"
RUNS = ROOT / "runs" / "parsebench"
CACHE = RUNS / "_reference"
API = "https://api.tokenfactory.nebius.com/v1"
REV = "66b3830444683607d68ac247b4b0295e101dcc4c"
BASE = f"https://huggingface.co/datasets/llamaindex/ParseBench-2/resolve/{REV}/"
HASHES = json.loads((HERE / "hashes.json").read_bytes())
# Treat the shipped snapshot as data. Never run JavaScript from a document.
STUDY, _ = json.JSONDecoder().raw_decode(
    (PUBLIC / "snapshot.js").read_text(encoding="utf-8").removeprefix("window.study=")
)
PAGES = {p["id"]: p for p in STUDY["pages"]}
MODELS = STUDY["models"]
LIMIT = 12288


def digest(data):
    return sha256(data).hexdigest()


def output_hash(record):
    return digest(record["text"].encode()) if record["text"] else ""


def read_png(slug):
    path = CACHE / f"{slug}.png"
    if not path.is_file():
        raise SystemExit(f"Missing input. Run prepare --page {slug} first.")
    png = path.read_bytes()
    if digest(png) != HASHES[slug]["image"]:
        raise SystemExit(
            f"Image hash mismatch for {slug}. Check renderer versions, "
            f"move {path} aside and re-run prepare."
        )
    return png


def render_inputs(pages):
    # Render serially. PyMuPDF cannot safely share a process across threads.
    sys.path.insert(0, str(HERE.parent / "custom"))
    try:
        from render_page import render
    finally:
        sys.path.pop(0)
    for slug in pages:
        path = CACHE / f"{slug}.png"
        if not path.exists():
            render(CACHE / f"{slug}.pdf", 1, path)
        read_png(slug)
    # Both prompt variants are pinned against actual request hashes.
    for model, slug, expected in (
        (
            "moonshotai/Kimi-K3.1-Pro",
            "forms-05",
            "05a0d6d6d3f2f19c092a4362771452b238118b0aafa80114a716a5a3120da682",
        ),
        (
            "Qwen/Qwen3.8-27B",
            "layout-01",
            "0708ffd8943326cff3893ab43788e92042144361ff5ecdd9532c74ae9e849204",
        ),
    ):
        if slug in pages and digest(payload(model, slug)) != expected:
            raise SystemExit(f"Request hash mismatch for {slug}")


def prepare(slug, fetch):
    page = PAGES[slug]
    url = BASE + page["subset"] + "/" + page["source_id"]
    if page["source_url"] != url + ".pdf":
        raise SystemExit("Unexpected source URL")
    for ext in ("pdf", "test.json", "md"):
        if ext not in HASHES[slug]:
            continue
        target = CACHE / f"{slug}.{ext}"
        if not target.exists():
            if not fetch:
                raise SystemExit(f"Missing reference. Run prepare --page {slug} first.")
            # Public read only. Never forward the inference credential.
            with urlopen(url + "." + ext, timeout=90) as response:
                data = response.read()
            if digest(data) != HASHES[slug][ext]:
                raise SystemExit(f"Source hash mismatch for {target.name}")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        if digest(target.read_bytes()) != HASHES[slug][ext]:
            raise SystemExit(
                f"Corrupt reference {target}. Move it aside and re-run prepare."
            )


def payload(model, slug):
    prompts = STUDY["prompts"][int(PAGES[slug]["subset"] == "layout")]
    uri = "data:image/png;base64," + base64.b64encode(read_png(slug)).decode()
    data = {
        "model": model,
        "temperature": 0,
        "max_tokens": LIMIT,
        "messages": [
            {"role": "system", "content": prompts["SYSTEM_PROMPT"]},
            {
                "role": "user",
                "content": [
                    {"type": "image_url", "image_url": {"url": uri}},
                    {"type": "text", "text": prompts["USER_PROMPT"]},
                ],
            },
        ],
    }
    return json.dumps(data, separators=(",", ":")).encode()


def archived_scores():
    if (
        set(PAGES) != set(HASHES)
        or len(PAGES) != 65
        or len(set(MODELS)) != 11
        or set(Counter(p["subset"] for p in PAGES.values()).values()) != {5}
    ):
        raise SystemExit("Unexpected snapshot dimensions")
    manifest = json.dumps([HASHES, STUDY["prompts"]], sort_keys=True).encode()
    if (
        digest(manifest)
        != "44a87b5eb6603c85766f826c76c0e472534f0c980e5ee7a13891230ef4c6564d"
    ):
        raise SystemExit("Unexpected image or reference hashes, dimensions or prompts")
    with (PUBLIC / "page-scores.csv").open(encoding="utf-8", newline="") as f:
        frozen = list(csv.DictReader(f))
    scores = {(r["model"], r["id"]): r for r in frozen}
    if len(frozen) != 715 or set(scores) != {(m, p) for m in MODELS for p in PAGES}:
        raise SystemExit("Incomplete snapshot")
    for (model, slug), row in scores.items():
        page = PAGES[slug]
        run = page["runs"][MODELS.index(model)]
        if (
            any(row[k] != page[k] for k in ("subset", "source_id", "metric"))
            or row["completion"] != run["state"]
            or output_hash(run) != row["output_sha256"]
            or run["score"]
            != (float(row["score_0_100"]) if row["score_0_100"] else None)
        ):
            raise SystemExit(f"Snapshot mismatch for {model} {slug}")
    return scores


def check():
    archived_scores()
    print(
        "Checked 65 page records, 13 subsets and 715 recorded outcomes offline. Historical endpoints:"
    )
    print(*MODELS, sep="\n")


# Weights from ParseBench 2. Every planned page counts, including failures.
WEIGHTS = {
    "text": {"text": 1},
    "formatting": {
        "text_format": 3 / 4,
        "headings": 1 / 8,
        "strikeout": 1 / 16,
        "underline": 1 / 16,
    },
    "tables": {
        "tables": 1 / 2,
        "complex_table_headers": 1 / 8,
        "financial_tables": 1 / 8,
        "insurance_filing_tables": 1 / 8,
        "dense_tables": 1 / 8,
    },
    "charts": {"charts": 1},
    "layout": {"layout": 1},
    "forms": {"forms": 7 / 8, "fillable_forms": 1 / 8},
}


def aggregate(rows):
    by_subset = defaultdict(list)
    for r in rows:
        by_subset[r["subset"]].append(r["strict_credit"])
        if r["subset"] == "text":
            by_subset["text_format"].append(r["text_format"] or 0)
    scores = {
        k: sum(w * mean(by_subset[sub]) for sub, w in parts.items())
        for k, parts in WEIGHTS.items()
    }
    return {"overall": mean(scores.values()), **scores}


def write_csv(path, rows):
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def load_grader():
    try:
        if __package__:
            from .metric import grade
        else:
            from metric import grade
    except ImportError as exc:
        raise SystemExit(
            "Install scoring dependencies with python -m pip install -r "
            "benchmark/parsebench/requirements.txt"
        ) from exc
    return grade


def score(folder, *, recorded=False):
    plan = json.loads((folder / "plan.json").read_bytes())
    reference = archived_scores() if plan["mode"] == "replay" else {}
    if not recorded:
        grade = load_grader()
    results, summaries = [], []
    for i, model in enumerate(plan["models"]):
        rows = []
        for slug in plan["pages"]:
            path = folder / f"{i}-{slug}.json"
            if not path.is_file():
                raise SystemExit("Run incomplete. Resume the original command first.")
            r = json.loads(path.read_bytes())
            if r["model"] != model or r["page"] != slug:
                raise SystemExit("Run record mismatch")
            if r["state"] == "pending":
                raise SystemExit(
                    f"Unknown request outcome at {path}. Check usage before a fresh run."
                )
            page = PAGES[slug]
            score_value, secondary = None, None
            if reference and output_hash(r) != reference[model, slug]["output_sha256"]:
                raise SystemExit(f"Archived reply mismatch for {model} {slug}")
            if recorded:
                saved = reference[model, slug]
                score_value = (
                    float(saved["score_0_100"]) if saved["score_0_100"] else None
                )
                value = saved["secondary_formatting_0_100"]
                secondary = float(value) if value else None
            elif r["state"] == "ok":
                prepare(slug, False)
                score_value, secondary = grade(
                    CACHE, page, HASHES[slug]["image_px"], model, r["text"]
                )
            rows.append(
                dict(
                    model=model,
                    page=slug,
                    subset=page["subset"],
                    metric=page["metric"],
                    completion=r["state"],
                    score=score_value,
                    text_format=secondary,
                    strict_credit=score_value or 0,
                )
            )
        results.extend(rows)
        summary = dict(
            model=model,
            completed=sum(r["completion"] == "ok" for r in rows),
            planned=len(rows),
        )
        if len(rows) == 65:
            summary.update({k: round(v, 5) for k, v in aggregate(rows).items()})
        summaries.append(summary)
        print(summary, flush=True)
    write_csv(folder / "pages.csv", results)
    write_csv(folder / "summary.csv", summaries)
    if plan["mode"] == "replay":
        for row in results:
            expected = reference[row["model"], row["page"]]
            for source, dest in (
                ("score_0_100", "score"),
                ("secondary_formatting_0_100", "text_format"),
            ):
                value = float(expected[source]) if expected[source] else None
                if row[dest] != value or row["completion"] != expected["completion"]:
                    raise SystemExit(
                        f"Replay mismatch for {row['model']} {row['page']}. Inspect pages.csv."
                    )
        action = (
            "Replayed recorded scores for" if recorded else "Independently reproduced"
        )
        print(f"{action} {len(results)} archived outcomes.")
    print(folder)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(key, body=None):
    if not key.isascii() or not key.isprintable() or " " in key:
        raise SystemExit("Check the local API key format. No request submitted.")
    path = "/models" if body is None else "/chat/completions"
    req = Request(
        API + path,
        data=body,
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    with build_opener(NoRedirect).open(req, timeout=290) as response:
        return json.load(response)


def infer(key, body):
    attempts = []
    # No retry after timeout. The server may already have processed the call.
    for attempt in range(1, 4):
        try:
            data = api(key, body)
            choice = data["choices"][0]
            text = choice["message"].get("content") or ""
            if isinstance(text, list):
                text = "".join(c.get("text", "") for c in text if isinstance(c, dict))
            finish = choice.get("finish_reason")
            state = (
                "truncated"
                if finish == "length"
                else ("ok" if text.strip() else "empty")
            )
            return dict(
                state=state,
                text=text,
                finish=finish,
                attempts=attempts + [200],
                usage=data.get("usage"),
                returned_model=data.get("model"),
            )
        except HTTPError as exc:
            attempts.append(exc.code)
            if (exc.code == 429 and attempt < 3) or (exc.code == 529 and attempt < 2):
                time.sleep(30)
                continue
        except (
            OSError,
            HTTPException,
            ValueError,
            LookupError,
            TypeError,
            AttributeError,
        ) as exc:
            attempts.append(type(exc).__name__)
        return dict(state="error", text="", attempts=attempts)


def save(path, obj):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    tmp.replace(path)


def run(args, folder, pages, models):
    replay = args.command == "replay"
    if replay and not set(models) <= set(MODELS):
        raise SystemExit("Replay is only available for the archived endpoints.")
    plan = dict(
        mode=args.command,
        models=models,
        pages=pages,
        revision=REV,
        prompts=STUDY["prompts"],
        temperature=0,
        max_tokens=LIMIT,
        timeout=290,
    )
    plan_file = folder / "plan.json"
    if folder.exists() and (
        not plan_file.exists() or json.loads(plan_file.read_bytes()) != plan
    ):
        raise SystemExit("Different plan or existing folder. Choose a fresh --name.")
    jobs = [
        (model, slug, folder / f"{i}-{slug}.json")
        for i, model in enumerate(models)
        for slug in pages
    ]
    remaining = [(m, s, p) for m, s, p in jobs if not p.exists()]
    if not replay:
        for _, _, path in jobs:
            if path.exists() and json.loads(path.read_bytes())["state"] == "pending":
                raise SystemExit(
                    f"Uncertain billing status at {path}. Review before proceeding."
                )
    print(
        f"Endpoints × pages: {len(models)} × {len(pages)}. Pairs remaining: {len(remaining)}."
    )
    print(*models, sep="\n")
    if not replay:
        print(
            f"At most {len(remaining) * 3} attempts including rate-limit retries, "
            f"up to {LIMIT} completion tokens per call, plus input. Fees apply."
        )
        if not args.execute:
            print("Dry run. No requests. Add --execute only after approving the cost.")
            return
    if not replay and remaining:
        # Validate every local input before account access or any billable call.
        for slug in pages:
            prepare(slug, False)
            read_png(slug)
        load_grader()

        key = os.getenv("NEBIUS_API_KEY", "").strip()
        if not re.fullmatch(r"[!-~]+", key):
            raise SystemExit(
                "Set a valid NEBIUS_API_KEY in the environment before inference."
            )
        visible = {r["id"] for r in api(key)["data"]}
        missing = set(models) - visible
        if missing:
            raise SystemExit(
                "Unavailable to this key, no inference started: "
                + ", ".join(sorted(missing))
            )
    folder.mkdir(exist_ok=True, parents=True)
    save(plan_file, plan)
    for model, slug, path in remaining:
        if replay:
            r = PAGES[slug]["runs"][MODELS.index(model)]
            record = {k: r[k] for k in ("state", "text", "finish", "cost", "tokens")}
        else:
            body = payload(model, slug)
            record = dict(
                model=model,
                page=slug,
                state="pending",
                request_sha256=digest(body),
                started=datetime.now(UTC).isoformat(),
            )
            # An interrupted request must not incur a duplicate charge on resume.
            with path.open("x", encoding="utf-8") as stream:
                json.dump(record, stream)
            record.update(infer(key, body))
        record.update(model=model, page=slug)
        save(path, record)
        print(model, slug, record["state"], record.get("attempts", ""), flush=True)
        if not replay and record["attempts"][-1] in (400, 401, 402, 403, 404):
            raise SystemExit(
                "Stopped on a configuration, account or model error. Review the receipt."
            )
    if replay:
        score(folder, recorded=True)
    else:
        print("Saved replies. Run score --name", args.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True, dest="command")
    sub.add_parser("check", help="verify the manifest and recorded outcomes offline")
    for action, description in (
        (
            "prepare",
            "download pinned public references and render verified PNGs locally",
        ),
        ("run", "preview the plan offline or send prepared images with --execute"),
        ("replay", "rebuild results from archived scores and replies offline"),
        ("score", "independently grade replies using prepared local references"),
    ):
        cmd = sub.add_parser(action, help=description, description=description)
        if action != "prepare":
            cmd.add_argument(
                "--name", required=True, help="local run ID, for example pilot-01"
            )
        if action != "score":
            cmd.add_argument(
                "--page", action="append", help="repeatable, default all 65 pages"
            )
        if action in ("run", "replay"):
            group = cmd.add_mutually_exclusive_group(required=True)
            group.add_argument(
                "--model", action="append", help="repeatable Token Factory endpoint ID"
            )
            group.add_argument(
                "--all-original",
                action="store_true",
                help="all 11 historical endpoints",
            )
        if action == "run":
            cmd.add_argument(
                "--execute", action="store_true", help="authorize billable API calls"
            )
    args = parser.parse_args()
    if args.command == "check":
        return check()
    if args.command != "prepare":
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,79}", args.name):
            parser.error(
                "Use letters, numbers, - or _ in a run name, starting with a letter or number."
            )
        folder = RUNS / args.name
        if args.command == "score":
            return score(folder)
    pages = args.page or list(PAGES)
    if len(set(pages)) != len(pages) or not set(pages) <= set(PAGES):
        parser.error("Unknown or repeated page. See hashes.json for IDs.")
    if args.command == "prepare":
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda slug: prepare(slug, True), pages))
        render_inputs(pages)
        print(f"Verified reference files and PNGs for {len(pages)} pages.")
        return
    models = MODELS if args.all_original else args.model
    if len(set(models)) != len(models) or not all(
        re.fullmatch(r"[a-zA-Z0-9][\w./:-]*", m) for m in models
    ):
        parser.error("Invalid or repeated model ID.")
    run(args, folder, pages, models)


if __name__ == "__main__":
    try:
        main()
    except HTTPError as err:
        raise SystemExit(
            f"HTTP {err.code} while contacting the reference host or checking access."
        )
    except (OSError, HTTPException) as err:
        raise SystemExit(
            f"{type(err).__name__}. Check the local run and network before resuming."
        )
