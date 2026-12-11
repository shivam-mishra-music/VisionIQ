"""Fast tests for ranking, video timestamps and cache behavior without model weights."""

import io
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
from PIL import Image

from research.encoders.clip import BackendError, normalize
from research.media.frames import sample_frames, video_duration
from research.retrieval.ranking import cosine_scores, rank_segments
from research.search import run_search, search


class MathTest(unittest.TestCase):
    def test_normalizes_rows_to_float32(self):
        output = normalize([[3, 4], [0, -2]])
        np.testing.assert_allclose(output, [[0.6, 0.8], [0, -1]])
        self.assertEqual(output.dtype, np.float32)

    def test_rejects_invalid_vectors(self):
        for vector in ([0, 0], [float("nan"), 1]):
            with self.subTest(vector=vector), self.assertRaises(ValueError):
                normalize([vector])

    def test_cosine_scores(self):
        frames = normalize([[2, 0], [0, 2], [-2, 0], [1, 1]])
        np.testing.assert_allclose(cosine_scores(frames, normalize([2, 0])), [1, 0, -1, 2**-0.5])

    def test_groups_neighbors_and_breaks_ties_by_timestamp(self):
        times = np.arange(12, dtype=float)
        scores = np.array([0.9, 0.9, -1, -1, 0.8, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2])
        first, second = rank_segments(times, 12, scores, 2, 1)
        self.assertEqual((first.start, first.end, first.peak_time), (0, 1.5, 0))
        self.assertEqual((second.start, second.end, second.peak_time), (3.5, 12, 4))

    def test_does_not_merge_across_timestamp_gaps(self):
        first, second = rank_segments([0, 1, 5, 6], 7, np.array([1, 0, 0.5, 0]), 2, 1)
        self.assertEqual((first.end, second.start), (1.5, 4.5))


class TimestampTest(unittest.TestCase):
    def test_vfr_buckets_return_actual_decoded_times(self):
        with tempfile.TemporaryDirectory() as folder:
            video = Path(folder) / "vfr.mp4"
            subprocess.run(
                ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x48:r=4:d=3",
                 "-vf", "select='eq(n,0)+eq(n,1)+eq(n,3)+eq(n,5)+eq(n,6)+eq(n,11)'",
                 "-fps_mode", "vfr", "-c:v", "mpeg4", str(video)],
                check=True,
            )
            all_frames = list(sample_frames(video, 0.1))
            np.testing.assert_allclose([time for time, _ in all_frames], [0, 0.25, 0.75, 1.25, 1.5, 2.75])
            np.testing.assert_allclose([time for time, _ in sample_frames(video, 1)], [0, 1.25, 2.75])
            self.assertTrue(all(frame.size == (64, 48) for _, frame in all_frames))
            self.assertGreater(video_duration(video), all_frames[-1][0])


    def test_mp4_timestamp_offset_is_relative_to_playback_start(self):
        with tempfile.TemporaryDirectory() as folder:
            video = Path(folder) / "offset.mp4"
            subprocess.run(
                ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x48:r=4:d=1",
                 "-c:v", "mpeg4", "-output_ts_offset", "5", str(video)],
                check=True,
            )
            self.assertEqual(video_duration(video), 1)
            np.testing.assert_array_equal(
                [time for time, _ in sample_frames(video, 0.25)], [0, 0.25, 0.5, 0.75]
            )


class MockEncoder:
    def __init__(self, device):
        self.device = device

    def images(self, images):
        return np.array([[1, 0]] * len(images), dtype=np.float32)

    def text(self, query):
        return np.array([1, 0], dtype=np.float32)


class MockPipelineTest(unittest.TestCase):
    def test_warm_query_reads_index_and_creates_thumbnail_without_decoding(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            video = root / "sample.mp4"
            video.touch()
            state = root / "state"
            frames = iter([(0.0, Image.new("RGB", (8, 8), "red"))])
            with (
                patch("research.search.STATE_DIR", state),
                patch("research.retrieval.index.STATE_DIR", state),
                patch("research.search.ClipEncoder", MockEncoder),
                patch("research.retrieval.index.video_duration", return_value=1),
                patch("research.retrieval.index.sample_frames", wraps=lambda *_: (x for x in frames)) as decode,
            ):
                cold = run_search(video, "first", 1, "cpu", 3, 4)
                warm = run_search(video, "second", 1, "cpu", 3, 4)
                decode.assert_called_once()
            self.assertFalse(cold["cache_hit"])
            self.assertTrue(warm["cache_hit"])
            self.assertEqual(warm["results"][0]["similarity"], 1)
            with Image.open(warm["results"][0]["thumbnail"]) as preview:
                self.assertEqual(preview.size, (8, 8))

    def test_auto_retries_backend_error_on_cpu(self):
        args = SimpleNamespace(device="auto", video=Path("x"), query="test", interval=1, results=1, batch_size=4)
        with (
            patch("research.search.select_device", return_value="mps"),
            patch("research.search.run_search", side_effect=[BackendError("failed"), {"device": "cpu"}]) as run,
            patch("sys.stderr", new_callable=io.StringIO) as stderr,
        ):
            self.assertEqual(search(args)["device"], "cpu")
        self.assertEqual([call.args[3] for call in run.call_args_list], ["mps", "cpu"])
        self.assertIn("Retrying on CPU", stderr.getvalue())
