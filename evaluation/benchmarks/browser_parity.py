"""Summarize private browser predictions against the Phase 2 Python reference."""

import argparse
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from research.retrieval.index import read_index


def rank(scores):
    return np.argsort(-scores, kind="stable")[:5]


def summarize(deltas):
    return {
        "mean_abs": float(np.abs(deltas).mean()),
        "p95_abs": float(np.percentile(np.abs(deltas), 95)),
        "max_abs": float(np.abs(deltas).max()),
    }


def parity(report, reference, ref_text, times, ref_images):
    browser_times = np.asarray(report["times"])
    browser = np.asarray(report["matrix"], dtype=np.float32).reshape(-1, 512)
    ref_rows = np.searchsorted(times, browser_times)
    ref_rows = np.clip(ref_rows, 0, len(times) - 1)
    before = np.maximum(ref_rows - 1, 0)
    ref_rows = np.where(np.abs(times[before] - browser_times) < np.abs(times[ref_rows] - browser_times), before, ref_rows)
    timestamps = summarize(browser_times - times[ref_rows])
    queries = report["results"]
    matched_times = [item["time"] for item in report["matched"]]
    matched = np.asarray([item["vector"] for item in report["matched"]], dtype=np.float32)
    subset = np.searchsorted(times, matched_times)
    browser_rows = np.searchsorted(browser_times, matched_times)
    assert np.allclose(times[subset], matched_times)
    assert np.allclose(browser_times[browser_rows], matched_times, atol=0.02)

    comparisons = []
    for query, prediction in queries.items():
        previous = reference["queries"][query]
        ref_scores = ref_images[ref_rows] @ np.asarray(ref_text[query], dtype=np.float32)
        browser_scores = np.asarray(prediction["scores"])
        expected = [hit["peak_time"] for hit in previous["frame_hits"]]
        found = [float(times[ref_rows[index]]) for index in rank(browser_scores)]
        expected_groups = [(hit["start"], hit["end"], hit["peak_time"]) for hit in previous["segments"]]
        found_groups = [(hit["start"], hit["end"], hit["peakTime"]) for hit in prediction["groupHits"]]
        same_intervals = len(expected_groups) == len(found_groups) and np.allclose(expected_groups, found_groups, atol=0.02)
        ref_subset_scores = ref_images[subset] @ np.asarray(ref_text[query], dtype=np.float32)
        matched_scores = matched @ np.asarray(prediction["vector"], dtype=np.float32)
        matched_expected, matched_found = rank(ref_subset_scores), rank(matched_scores)
        comparisons.append({
            "query": query, "top1": found[0] == expected[0], "top5_exact": found == expected,
            "top5_overlap": len(set(found) & set(expected)), "group_exact": bool(same_intervals),
            "group_top1": bool(np.allclose(expected_groups[0], found_groups[0], atol=0.02)),
            "expected_times": expected, "browser_times": found,
            "matched_top1": bool(matched_expected[0] == matched_found[0]),
            "matched_top5_exact": bool(np.array_equal(matched_expected, matched_found)),
            "matched_top5_overlap": len(set(matched_expected) & set(matched_found)),
            "score_error": summarize(browser_scores - ref_scores),
            "matched_score_error": summarize(matched_scores - ref_subset_scores),
        })
    image_cosines = (ref_images[subset] * matched).sum(axis=1)
    decode_cosines = (browser[browser_rows] * matched).sum(axis=1)
    return {
        "frames": len(browser), "dimensions": browser.shape[1], "matched_frames": len(matched),
        "timestamp_error_s": timestamps,
        "max_unit_norm_error": float(np.max(np.abs(np.linalg.norm(browser, axis=1) - 1))),
        "same_rgb_python_browser_cosine": {"median": float(np.median(image_cosines)), "min": float(image_cosines.min())},
        "browser_decode_vs_matched_rgb_cosine": {"median": float(np.median(decode_cosines)), "min": float(decode_cosines.min())},
        "comparisons": comparisons,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase2_json", type=Path)
    parser.add_argument("fixture_text_json", type=Path)
    parser.add_argument("browser_json", type=Path)
    args = parser.parse_args()
    reference = json.loads(args.phase2_json.read_text())
    ref_text = json.loads(args.fixture_text_json.read_text())["text"]
    with ZipFile(reference["index"]) as archive:
        _, times, images = read_index(archive)
    report = json.loads(args.browser_json.read_text())
    result = parity(report, reference, ref_text, times, images)
    output = args.browser_json.with_name(args.browser_json.stem + "-parity.json")
    output.write_text(json.dumps(result, indent=2))
    print(output)


if __name__ == "__main__":
    main()
