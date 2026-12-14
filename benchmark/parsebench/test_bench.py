"""Run with python benchmark/parsebench/test_bench.py, no credentials or network."""

import csv
import io
import json
import sys
import tempfile
import unittest
from collections import defaultdict
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError

import bench


class BaselineTest(unittest.TestCase):
    def test_inputs_and_summaries(self):
        with redirect_stdout(io.StringIO()):
            bench.check()
        rows = defaultdict(list)
        with (bench.PUBLIC / "page-scores.csv").open(encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                complete = r["completion"] == "ok"
                rows[r["model"]].append(
                    {
                        "subset": r["subset"],
                        "strict_credit": float(r["score_0_100"]) if complete else 0,
                        "text_format": float(r["secondary_formatting_0_100"] or 0)
                        if complete
                        else 0,
                    }
                )
        with (bench.PUBLIC / "overview.csv").open(encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                for metric, value in bench.aggregate(rows[r["model"]]).items():
                    self.assertEqual(round(value, 5), float(r[metric]))

    def test_default_is_a_preview(self):
        argv = [
            "bench.py",
            "run",
            "--name",
            "test",
            "--page",
            "forms-05",
            "--model",
            "moonshotai/Kimi-K3.1-Pro",
        ]
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(bench, "RUNS", Path(tmp)),
            patch.object(sys, "argv", argv),
            patch.object(bench, "api") as api,
            patch.object(bench, "urlopen", side_effect=AssertionError),
            patch.object(bench.os, "getenv", side_effect=AssertionError),
            patch.object(bench, "CACHE", Path(tmp) / "_reference"),
            redirect_stdout(io.StringIO()),
        ):
            bench.main()
            api.assert_not_called()
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_full_replay_without_references_or_installs(self):
        argv = ["bench.py", "replay", "--name", "test", "--all-original"]
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(bench, "RUNS", Path(tmp)),
            patch.object(bench, "CACHE", Path(tmp) / "_reference"),
            patch.object(sys, "argv", argv),
            patch.object(bench, "api", side_effect=AssertionError),
            patch.object(bench, "urlopen", side_effect=AssertionError),
            patch.object(bench.os, "getenv", side_effect=AssertionError),
            patch.dict(sys.modules, {"metric": None, "render_page": None}),
            redirect_stdout(io.StringIO()),
        ):
            bench.check()
            bench.main()
            self.assertFalse(bench.CACHE.exists())
            folder = Path(tmp) / "test"
            with (folder / "pages.csv").open(encoding="utf-8", newline="") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), 715)
            self.assertEqual(sum(r["completion"] == "ok" for r in rows), 637)
            with (folder / "summary.csv").open(encoding="utf-8", newline="") as f:
                summaries = {r["model"]: r["overall"] for r in csv.DictReader(f)}
            with (bench.PUBLIC / "overview.csv").open(
                encoding="utf-8", newline=""
            ) as f:
                self.assertEqual(
                    summaries, {r["model"]: r["overall"] for r in csv.DictReader(f)}
                )
            path = folder / "0-text-01.json"
            receipt = json.loads(path.read_bytes())
            receipt["text"] += "edited"
            bench.save(path, receipt)
            with self.assertRaisesRegex(SystemExit, "Archived reply mismatch"):
                bench.main()

    def test_execute_requires_verified_input_before_account_access(self):
        argv = [
            "bench.py",
            "run",
            "--name",
            "test",
            "--model",
            "example",
            "--page",
            "forms-05",
            "--execute",
        ]
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(bench, "RUNS", Path(tmp)),
            patch.object(bench, "CACHE", Path(tmp)),
            patch.object(sys, "argv", argv),
            patch.object(bench, "api", side_effect=AssertionError),
            patch.object(bench, "urlopen", side_effect=AssertionError),
            patch.object(bench.os, "getenv", side_effect=AssertionError),
            redirect_stdout(io.StringIO()),
        ):
            with self.assertRaisesRegex(SystemExit, "Missing reference"):
                bench.main()
            with patch.object(bench, "prepare"):
                with self.assertRaisesRegex(SystemExit, "Missing input"):
                    bench.main()
                (bench.CACHE / "forms-05.png").write_bytes(b"corrupt")
                with self.assertRaisesRegex(SystemExit, "Image hash mismatch"):
                    bench.main()

    def test_prepare_verifies_pinned_sources_and_reuses_png(self):
        slug = "charts-01"
        files = {"pdf": b"pdf", "test.json": b"{}", "image": b"png"}
        hashes = {k: bench.digest(v) for k, v in files.items()}
        renderer = Mock()
        renderer.render.side_effect = lambda pdf, n, out: out.write_bytes(
            files["image"]
        )
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(bench, "CACHE", Path(tmp)),
            patch.dict(bench.HASHES, {slug: hashes}),
            patch.dict(sys.modules, {"render_page": renderer}),
            patch.object(
                bench,
                "urlopen",
                side_effect=[io.BytesIO(files["pdf"]), io.BytesIO(files["test.json"])],
            ) as fetch,
            patch.object(sys, "argv", ["bench.py", "prepare", "--page", slug]),
            redirect_stdout(io.StringIO()),
        ):
            bench.main()
            bench.main()
            self.assertEqual(fetch.call_count, 2)
            self.assertEqual(
                fetch.call_args_list[0].args[0], bench.PAGES[slug]["source_url"]
            )
            renderer.render.assert_called_once_with(
                Path(tmp) / f"{slug}.pdf", 1, Path(tmp) / f"{slug}.png"
            )
            (Path(tmp) / f"{slug}.pdf").write_bytes(b"changed")
            with self.assertRaisesRegex(SystemExit, "Corrupt reference"):
                bench.main()

    def test_only_page_and_prompt(self):
        with patch.object(bench, "read_png", return_value=b"fixture"):
            data = json.loads(bench.payload("example", "forms-05"))
        self.assertEqual(data["temperature"], 0)
        self.assertEqual(data["max_tokens"], 12288)
        self.assertEqual([x["role"] for x in data["messages"]], ["system", "user"])
        image, prompt = data["messages"][1]["content"]
        self.assertTrue(image["image_url"]["url"].startswith("data:image/png;base64,"))
        self.assertEqual(prompt["text"], bench.STUDY["prompts"][0]["USER_PROMPT"])

    def test_timeout_is_final(self):
        with patch.object(bench, "api", side_effect=TimeoutError) as api:
            receipt = bench.infer("", b"")
            self.assertEqual(receipt["state"], "error")
            self.assertEqual(api.call_count, 1)

    def test_overload_and_truncation(self):
        limit = {
            "choices": [{"finish_reason": "length", "message": {"content": "partial"}}]
        }
        with (
            patch.object(
                bench, "api", side_effect=[HTTPError("", 529, "", {}, None), limit]
            ),
            patch.object(bench.time, "sleep"),
        ):
            receipt = bench.infer("", b"")
        self.assertEqual(receipt["attempts"], [529, 200])
        self.assertEqual(receipt["state"], "truncated")


if __name__ == "__main__":
    unittest.main()
