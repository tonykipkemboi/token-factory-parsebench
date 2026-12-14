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
from unittest.mock import patch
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
            redirect_stdout(io.StringIO()),
        ):
            bench.main()
            api.assert_not_called()
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_only_page_and_prompt(self):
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
