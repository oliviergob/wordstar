"""Run with python -m unittest discover -s pipelines/sentences."""
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

import generate


class PollyPipelineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "words"
        self.pack = self.source / "year-4" / "week-1.yaml"
        self.pack.parent.mkdir(parents=True)
        self.original = "words:\n  - word: caught\n    sentence: I caught the ball today.\n"
        self.pack.write_text(self.original)
        self.args = SimpleNamespace(source=self.source, output=self.source / "audio",
            region="eu-west-2", voice="Amy", engine="neural", language="en-GB",
            profile=None, limit=None, dry_run=False, force=False)
        self.calls = []
        outer = self

        class Client:
            def synthesize_speech(self, **request):
                outer.calls.append(request)
                return {"AudioStream": io.BytesIO(b"mock-mp3-" + request["Text"].encode())}
        self.factory = Client

    def test_resume_changes_and_corrupt_file(self):
        self.assertEqual(generate.run(self.args, self.factory), 0)
        folder = self.args.output / "year-4" / "week-1"
        self.assertTrue((folder / "001-caught.word.mp3").exists())
        self.assertTrue((folder / "001-caught.sentence.mp3").exists())
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.calls[0]["TextType"], "text")
        self.assertEqual(self.pack.read_text(), self.original)
        self.assertEqual(generate.run(self.args, self.factory), 0)
        self.assertEqual(len(self.calls), 2)
        self.pack.write_text(self.original.replace("today", "yesterday"))
        generate.run(self.args, self.factory)
        self.assertEqual(len(self.calls), 3)
        self.assertIn("yesterday", self.calls[-1]["Text"])
        (folder / "001-caught.word.mp3").write_bytes(b"corrupt")
        generate.run(self.args, self.factory)
        self.assertEqual(len(self.calls), 4)
        self.assertEqual(self.calls[-1]["Text"], "caught")

    def test_dry_run_and_preflight(self):
        self.args.dry_run = True
        generate.run(self.args, lambda: self.fail("AWS client created during dry run"))
        self.assertFalse(self.args.output.exists())
        self.pack.write_text("words:\n  - word: caught\n")
        self.args.dry_run = False
        with self.assertRaisesRegex(ValueError, "missing sentence"):
            generate.run(self.args, self.factory)
        self.assertFalse(self.calls)

    def test_failure_checkpoints_and_retry(self):
        outer = self
        class Flaky:
            def synthesize_speech(self, **request):
                if request["Text"] == "caught":
                    raise RuntimeError("simulated failure")
                return outer.factory().synthesize_speech(**request)
        self.assertEqual(generate.run(self.args, Flaky), 1)
        self.assertEqual(generate.run(self.args, self.factory), 0)
        self.assertEqual(self.calls[-1]["Text"], "caught")
        self.assertEqual(len(self.calls), 2)

    def test_limit_and_engine_change(self):
        self.args.limit = 1
        generate.run(self.args, self.factory)
        self.assertEqual(len(self.calls), 1)
        self.args.limit = None
        generate.run(self.args, self.factory)
        self.assertEqual(len(self.calls), 2)
        self.args.engine = "generative"
        generate.run(self.args, self.factory)
        self.assertEqual(len(self.calls), 4)
        self.assertEqual(self.calls[-1]["Engine"], "generative")

    def test_colliding_packs(self):
        self.pack.with_suffix(".yml").write_text(self.original)
        with self.assertRaisesRegex(ValueError, "Colliding"):
            generate.run(self.args, self.factory)
        self.assertFalse(self.calls)


if __name__ == "__main__":
    unittest.main()
