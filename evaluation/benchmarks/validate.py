"""Benchmark the local reference and save private, reproducible retrieval results."""

import argparse
import json
import os
import resource
import shutil
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory, mkdtemp
from time import perf_counter
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
from PIL import Image

from research.encoders.clip import ClipEncoder, select_device
from research.media.frames import sample_frames, video_duration
from research.retrieval.index import STATE_DIR, cache_path, read_index, thumbnail_name
from research.retrieval.ranking import cosine_scores, rank_segments
from research.search import run_search

QUERIES = (
    "A yellow sunflower",
    "A person playing acoustic guitar",
    "Extreme close-up of a human eye",
    "A collage of human eyes",
    "A woman wearing a red dress",
    "An orange autumn leaf",
    "A couple sitting near the ocean",
)
PROBES = {
    "unrelated": ("An astronaut repairing a satellite", "A submarine under Arctic ice"),
    "ambiguous": ("Eyes", "A couple"),
    "distractor": ("A woman wearing a blue dress", "A yellow daisy", "A brown dry leaf"),
}


def summarize(values):
    return {"min": min(values), "median": median(values), "max": max(values), "runs": values}


def save_warm_frames(video, directory):
    stride = max(1, int(video_duration(video)) // 16)
    frames = sample_frames(video, 1.0)
    try:
        for index, (_, frame) in enumerate(frames):
            if index % stride == 0:
                frame.save(directory / f"{index:05}.ppm")
                if index == 15 * stride:
                    return
    finally:
        frames.close()
    raise ValueError("Benchmark needs at least 16 sampled frames")


def frame_hits(archive, times, duration, scores, directory):
    directory.mkdir(parents=True)
    hits = []
    for rank, index in enumerate(np.argsort(-scores, kind="stable")[:5], 1):
        thumb = directory / f"{rank:02}.jpg"
        thumb.write_bytes(archive.read(thumbnail_name(index)))
        start = (times[index - 1] + times[index]) / 2 if index else 0.0
        end = (times[index] + times[index + 1]) / 2 if index + 1 < len(times) else duration
        hits.append({
            "peak_time": float(times[index]), "start": float(start), "end": float(end),
            "similarity": float(scores[index]), "thumbnail": str(thumb),
        })
    return hits


def compare_inputs(encoder, folder, batch):
    images = [Image.open(path) for path in sorted(folder.glob("*.ppm"))]
    try:
        for image in images:
            image.load()
        started = []
        for run in range(4):
            start = perf_counter()
            for offset in range(0, len(images), batch):
                encoder.images(images[offset:offset + batch])
            if run:
                started.append(perf_counter() - start)
        return summarize(started)
    finally:
        for image in images:
            image.close()


def query_benchmark(encoder, duration, times, vectors):
    for query in QUERIES:
        encoder.text(query)
    timings = []
    for query in QUERIES * 3:
        start = perf_counter()
        rank_segments(times, duration, cosine_scores(vectors, encoder.text(query)), 5, 1.0)
        timings.append(perf_counter() - start)
    return summarize(timings)


def worker(video, run_dir, device, batch, warm_dir):
    select_device(device)
    root = run_dir / f"{device}-{batch}"
    with patch("research.search.STATE_DIR", root), patch("research.retrieval.index.STATE_DIR", root):
        cold = run_search(video, QUERIES[0], 1.0, device, 5, batch)
        repeated = run_search(video, QUERIES[0], 1.0, device, 5, batch)
    assert not cold["cache_hit"] and repeated["cache_hit"]
    assert repeated["timings"]["frame_extraction_s"] == repeated["timings"]["embedding_generation_s"] == 0
    assert [{k: v for k, v in item.items() if k != "thumbnail"} for item in cold["results"]] == [
        {k: v for k, v in item.items() if k != "thumbnail"} for item in repeated["results"]
    ]
    index = Path(cold["index"])
    encoder = ClipEncoder(device)
    warm_image = compare_inputs(encoder, warm_dir, batch)
    queries = {}
    with ZipFile(index) as archive:
        duration, times, vectors = read_index(archive)
        assert vectors.shape == (len(times), 512) and np.isfinite(vectors).all()
        norm_error = float(np.max(np.abs(np.linalg.norm(vectors, axis=1) - 1)))
        assert norm_error < 0.001 and np.all(np.diff(times) > 0)
        warm_query = query_benchmark(encoder, duration, times, vectors)
        if batch == 4:
            inputs = [(query, "requested") for query in QUERIES]
            inputs.extend((query, category) for category, values in PROBES.items() for query in values)
            for order, (query, category) in enumerate(inputs, 1):
                scores = cosine_scores(vectors, encoder.text(query))
                grouped = rank_segments(times, duration, scores, 5, 1.0)
                directory = root / "queries" / f"{order:02}"
                hits = frame_hits(archive, times, duration, scores, directory / "frames")
                segments = []
                for rank, segment in enumerate(grouped, 1):
                    assert 0 <= segment.start <= segment.peak_time < segment.end <= duration
                    thumb = directory / f"segment-{rank:02}.jpg"
                    thumb.write_bytes(archive.read(thumbnail_name(segment.peak_index)))
                    segments.append({**asdict(segment), "thumbnail": str(thumb)})
                queries[query] = {"category": category, "frame_hits": hits, "segments": segments}
            # The standard CLI can reuse the validated index on this path.
            target = cache_path(video, 1.0, device, batch)
            target.parent.mkdir(mode=0o700, exist_ok=True)
            try:
                os.link(index, target)
            except FileExistsError:
                pass
    result = {
        "device": device, "batch": batch, "frames": cold["frames"],
        "duration_s": duration, "cold": cold["timings"], "index": str(index),
        "repeated_cli": repeated["timings"],
        "cold_peak_rss_bytes": cold["peak_rss_bytes"],
        "worker_peak_rss_bytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (
            1 if sys.platform == "darwin" else 1024
        ),
        "index_bytes": index.stat().st_size, "max_unit_norm_error": norm_error,
        "warm_image_16_frames_s": warm_image, "resident_query_s": warm_query, "queries": queries,
    }
    (run_dir / f"{device}-{batch}.json").write_text(json.dumps(result, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--worker", nargs=4, metavar=("RUN_DIR", "DEVICE", "BATCH", "WARM_DIR"))
    args = parser.parse_args()
    video = args.video.expanduser().resolve(strict=True)
    if args.worker:
        root, device, batch, warm_dir = args.worker
        worker(video, Path(root), device, int(batch), Path(warm_dir))
        return
    select_device("mps")
    parent = STATE_DIR / "validation"
    parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    run_dir = Path(mkdtemp(dir=parent, prefix="phase-2-"))
    print(run_dir, flush=True)
    print(f"Starting free bytes: {shutil.disk_usage(STATE_DIR).free}", flush=True)
    with TemporaryDirectory(dir=run_dir) as folder:
        warm_dir = Path(folder)
        save_warm_frames(video, warm_dir)
        for batch in (1, 4, 8):
            for device in ("cpu", "mps"):
                print(f"Benchmarking {device}, batch {batch}", flush=True)
                subprocess.run(
                    [sys.executable, "-m", "evaluation.benchmarks.validate", str(video),
                     "--worker", str(run_dir), device, str(batch), folder], check=True,
                )
    print(f"Remaining free bytes: {shutil.disk_usage(STATE_DIR).free}", flush=True)


if __name__ == "__main__":
    main()
