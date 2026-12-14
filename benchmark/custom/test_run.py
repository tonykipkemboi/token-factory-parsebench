"""Offline tests only, including a simulated Token Factory response."""

import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import run


class Checks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.use(patch.object(run, "RUNS", self.folder))
        self.http = self.use(patch.object(run.http.client, "HTTPSConnection"))
        self.connection = self.http.return_value
        self.response = self.connection.getresponse.return_value
        self.response.status = 200

    def use(self, manager):
        self.addCleanup(manager.stop)
        return manager.start()

    def cli(self, *args):
        with (
            patch.object(sys, "argv", ["run.py", *args]),
            redirect_stdout(io.StringIO()),
            redirect_stderr(io.StringIO()),
        ):
            run.main()

    def test_demo_then_replay(self):
        self.cli("--demo")
        path = next(self.folder.glob("demo-*"))
        scores = (path / "summary.json").read_text()
        result = json.loads(scores)["offline-fixture"]
        self.assertEqual(result["whole_case_pct"], 33.33)
        self.assertEqual(result["field_pct"]["invoice_id"], 66.67)
        self.assertEqual(result["outcomes"], {"ok": 1, "truncated": 1, "mismatch": 1})
        self.cli("--rescore", str(path))
        self.assertEqual(next(path.glob("rescore-*/summary.json")).read_text(), scores)
        self.http.assert_not_called()

    def test_dry_by_default_and_key_required(self):
        with patch.dict(os.environ, {"NEBIUS_API_KEY": ""}):
            self.cli("--model", "test")
            with self.assertRaises(SystemExit):
                self.cli("--execute", "--model", "test")
        self.http.assert_not_called()
        self.assertFalse(list(self.folder.iterdir()))

    def test_field_types_and_missing_keys(self):
        for answer, status in [
            ('{"a":null}', "ok"),
            ("{}", "mismatch"),
            ('{"a":"null"}', "mismatch"),
            ('{"a":null,"b":1}', "mismatch"),
            ('{"a":1,"a":null}', "invalid_output"),
            ('```json\n{"a":null}\n```', "invalid_output"),
        ]:
            result = run.score(
                {"model": "x", "id": "one", "status": "ok", "expected": {"a": None}, "content": answer}
            )
            self.assertEqual(result["result"], status)

    def test_simulated_http(self):
        self.response.read.return_value = json.dumps(
            {
                "choices": [{"finish_reason": "stop", "message": {"content": run.DEMO["digits"]}}],
                "usage": {"total_tokens": 31},
            }
        )
        with patch.dict(os.environ, {"NEBIUS_API_KEY": "fixture"}):
            self.cli("--execute", "--model", "m", "--limit", "1")
        self.http.assert_called_once_with("api.tokenfactory.nebius.com", timeout=90)
        method, path, body, headers = self.connection.request.call_args.args
        self.assertEqual((method, path), ("POST", "/v1/chat/completions"))
        self.assertEqual(headers["Authorization"], "Bearer fixture")
        self.assertNotIn("expected", body)
        self.assertEqual(json.loads(body)["max_tokens"], 1024)
        result = json.loads(next(self.folder.glob("custom-*/summary.json")).read_text())["m"]
        self.assertEqual(result["whole_case_pct"], 100)
        self.assertEqual(result["reported_total_tokens"], 31)

    def test_failure_handling(self):
        self.response.status = 302
        self.assertEqual(run.call({}, "fixture", 1)["status"], "http_302")
        self.connection.request.side_effect = TimeoutError
        self.assertEqual(run.call({}, "fixture", 1)["status"], "timeout")

    def test_image_input(self):
        path = self.folder / "cases.jsonl"
        (self.folder / "x.png").write_bytes(b"\x89PNG\r\n\x1a\n")
        row = {"id": "p1", "image": "x.png", "expected": {"total": "secret"}}
        path.write_text(json.dumps(row))
        body = run.payload(run.load_cases(path, None)[0], "m", "request", 8)
        self.assertNotIn("secret", json.dumps(body))
        self.assertIn("data:image/png;base64", json.dumps(body))
        path.write_text(json.dumps(dict(row, image="../x.png")))
        with self.assertRaises(ValueError):
            run.load_cases(path, None)


if __name__ == "__main__":
    unittest.main()
