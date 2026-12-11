"""Run local video semantic search from the command line."""

import argparse
import gc
import json
import math
import resource
import sys
import tempfile
from dataclasses import asdict
from pathlib import Path
from time import perf_counter
from zipfile import BadZipFile, ZipFile

from research.encoders.clip import BackendError, ClipEncoder, select_device
from research.retrieval.index import STATE_DIR, build_index, cache_path, read_index, thumbnail_name
from research.retrieval.ranking import cosine_scores, rank_segments


def run_search(video, query, interval, device, limit, batch_size):
    started = perf_counter()
    encoder = ClipEncoder(device)
    timings = {
        "model_load_s": perf_counter() - started,
        "frame_extraction_s": 0.0,
        "embedding_generation_s": 0.0,
    }
    index_path = cache_path(video, interval, device, batch_size)
    cache_hit = index_path.is_file()
    if not cache_hit:
        started = perf_counter()
        build_index(index_path, video, interval, encoder, batch_size, timings)
        timings["index_build_s"] = perf_counter() - started
    with ZipFile(index_path) as archive:
        duration, times, vectors = read_index(archive)
        started = perf_counter()
        scores = cosine_scores(vectors, encoder.text(query))
        segments = rank_segments(times, duration, scores, limit, interval)
        timings["query_latency_s"] = perf_counter() - started
        output_root = STATE_DIR / "results"
        output_root.mkdir(mode=0o700, exist_ok=True)
        output = Path(tempfile.mkdtemp(dir=output_root))
        results = []
        for rank, segment in enumerate(segments, 1):
            thumbnail = output / f"{rank:02d}.jpg"
            thumbnail.write_bytes(archive.read(thumbnail_name(segment.peak_index)))
            results.append({**asdict(segment), "thumbnail": str(thumbnail)})
    return {
        "device": device, "cache_hit": cache_hit, "index": str(index_path),
        "duration_s": duration, "frames": len(times), "timings": timings,
        # On macOS ru_maxrss is in bytes. Linux reports KiB.
        "peak_rss_bytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (
            1 if sys.platform == "darwin" else 1024
        ),
        "results": results,
    }


def search(args):
    device = select_device(args.device)
    try:
        return run_search(args.video, args.query, args.interval, device, args.results, args.batch_size)
    except BackendError as error:
        if args.device != "auto" or device != "mps":
            raise
        print(f"{error}. Retrying on CPU.", file=sys.stderr)
    gc.collect()
    return run_search(args.video, args.query, args.interval, "cpu", args.results, args.batch_size)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path, help="Local video file")
    parser.add_argument("query", help="Visual description to find")
    parser.add_argument("--interval", type=float, default=1.0, help="Sampling bucket width in seconds")
    parser.add_argument("--device", choices=("auto", "cpu", "mps"), default="auto")
    parser.add_argument("--results", type=int, default=5, help="Maximum number of ranked intervals")
    parser.add_argument("--batch-size", type=int, default=4, choices=range(1, 17), metavar="1–16")
    args = parser.parse_args()
    args.video = args.video.expanduser().resolve()
    if not args.video.is_file() or not args.query.strip():
        parser.error("Provide a readable local video file and a nonempty query")
    if not math.isfinite(args.interval) or args.interval <= 0 or args.results < 1:
        parser.error("--interval and --results must be positive")
    try:
        print(json.dumps(search(args), indent=2, allow_nan=False))
    except KeyboardInterrupt:
        parser.exit(130, "Search cancelled\n")
    except (ValueError, OSError, BadZipFile, BackendError) as error:
        parser.exit(1, f"VisionIQ: {error}\n")


if __name__ == "__main__":
    main()
