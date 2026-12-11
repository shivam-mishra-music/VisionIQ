"""Opt-in integration benchmark with pinned pretrained weights and generated media."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
import torch

from research.encoders.assets import require_assets
from research.retrieval.index import read_index

# Run each search in a fresh process. Only the repeat query reuses a frame index.
SEARCH = """
import json, sys
from pathlib import Path
from unittest.mock import patch
from research.search import run_search

video, state = map(Path, sys.argv[1:3])
with patch("research.search.STATE_DIR", state), patch("research.retrieval.index.STATE_DIR", state):
    print(json.dumps(run_search(video, sys.argv[3], 0.5, sys.argv[4], 3, 4)))
"""


@unittest.skipUnless(os.environ.get("VISIONIQ_RUN_PRETRAINED") == "1", "pretrained benchmark is opt-in")
class PretrainedTest(unittest.TestCase):
    def test_search_on_synthetic_clip(self):
        require_assets()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            video = root / "test-pattern.mp4"
            subprocess.run(
                ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x240:r=12:d=8",
                 "-c:v", "mpeg4", str(video)],
                check=True,
            )
            devices = ["cpu"]
            if torch.backends.mps.is_available():
                devices.append("mps")
            timings = {}
            reference = None
            for device in devices:
                cold = self.run_query(root, video, device, "a colorful test pattern")
                warm = self.run_query(root, video, device, "a black rectangle")
                self.assertFalse(cold["cache_hit"])
                self.assertTrue(warm["cache_hit"])
                self.assertEqual(warm["timings"]["frame_extraction_s"], 0)
                self.assertEqual(warm["timings"]["embedding_generation_s"], 0)
                self.assertEqual(cold["frames"], 16)
                self.assertTrue(cold["results"])
                self.assertNotEqual(
                    [row["similarity"] for row in cold["results"]],
                    [row["similarity"] for row in warm["results"]],
                )
                for result in cold["results"]:
                    self.assertTrue(0 <= result["start"] <= result["peak_time"] < result["end"] <= 8)
                    self.assertTrue(-1 <= result["similarity"] <= 1)
                    self.assertTrue(Path(result["thumbnail"]).is_file())
                with ZipFile(cold["index"]) as archive:
                    _, times, vectors = read_index(archive)
                self.assertEqual(vectors.shape, (16, 512))
                np.testing.assert_array_equal(times, np.arange(16) * 0.5)
                np.testing.assert_allclose(np.linalg.norm(vectors, axis=1), 1, atol=0.001)
                timings[device] = {
                    "cold": cold["timings"],
                    "warm_query_s": warm["timings"]["query_latency_s"],
                    "peak_rss_bytes": cold["peak_rss_bytes"],
                    "index_bytes": Path(cold["index"]).stat().st_size,
                    "top_result": {key: value for key, value in cold["results"][0].items() if key != "thumbnail"},
                }
                if reference is None:
                    reference = vectors
                else:
                    drift = np.max(np.abs(reference - vectors))
                    self.assertLess(drift, 0.005)
                    timings["max_cpu_mps_image_component_delta"] = float(drift)
            print("\n" + json.dumps(timings, indent=2))
            if len(devices) == 1:
                print("MPS was unavailable in this process. CPU is the only measured backend.")

    def run_query(self, root, video, device, query):
        completed = subprocess.run(
            [sys.executable, "-c", SEARCH, str(video), str(root / "state"), query, device],
            check=True, capture_output=True, text=True,
        )
        return json.loads(completed.stdout)
