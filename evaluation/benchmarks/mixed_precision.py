"""Compare measured browser text vectors on a fixed image candidate matrix."""

import argparse
import json
from pathlib import Path
from statistics import median, quantiles
from zipfile import ZipFile

import numpy as np

from research.retrieval.index import read_index


def compare(browser, images, reference_images, reference_text):
    hits, full_hits, exact, text_cosines, score_errors = [], [], [], [], []
    for query, text in browser["vectors"].items():
        reference = np.asarray(reference_text[query], dtype=np.float32)
        tested = np.asarray(text, dtype=np.float32)
        actual = images @ tested
        same_image_reference = images @ reference
        full_reference = reference_images @ reference
        found = np.argsort(-actual, kind="stable")[:5]
        fixed = np.argsort(-same_image_reference, kind="stable")[:5]
        full = np.argsort(-full_reference, kind="stable")[:5]
        hits.append((int(found[0] == fixed[0]), len(set(found) & set(fixed))))
        full_hits.append((int(found[0] == full[0]), len(set(found) & set(full))))
        exact.append(bool(np.array_equal(found, full)))
        text_cosines.append(float(reference @ tested))
        score_errors.append(float(np.abs(actual - same_image_reference).mean()))
    return {
        "same_image_top1": sum(x for x, _ in hits),
        "same_image_top5_hits": sum(x for _, x in hits),
        "full_reference_top1": sum(x for x, _ in full_hits),
        "full_reference_top5_hits": sum(x for _, x in full_hits),
        "full_reference_exact_top5": sum(exact),
        "text_cosine_median": median(text_cosines),
        "text_cosine_min": min(text_cosines),
        "mean_score_error_same_images": float(np.mean(score_errors)),
        "resident_query_median_ms": median(browser["latencies"]),
        "resident_query_p95_ms": quantiles(browser["latencies"], n=100, method="inclusive")[94],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("phase2_report", type=Path)
    parser.add_argument("reference_text", type=Path)
    args = parser.parse_args()
    directory = args.directory
    phase2 = json.loads(args.phase2_report.read_text())
    with ZipFile(phase2["index"]) as archive:
        _, times, reference_images = read_index(archive)
    reference_text = json.loads(args.reference_text.read_text())["text"]
    comparisons = []
    for result in json.loads((directory / "release.json").read_text()):
        if "error" in result:
            comparisons.append(result)
            continue
        images = json.loads((directory / f"{result['actual']}.json").read_text())
        assert np.array_equal(times, images["times"])
        matrix = np.asarray(images["matrix"], dtype=np.float32).reshape(-1, 512)
        metrics = compare(result, matrix, reference_images, reference_text)
        comparisons.append({key: result[key] for key in (
            "requested", "actual", "dtype", "loadMs", "firstResultMs", "baselineMiB", "peakMiB", "progress"
        )} | metrics)
    (directory / "release-comparison.json").write_text(json.dumps(comparisons, indent=2))
    for row in comparisons:
        print(json.dumps({key: value for key, value in row.items() if key not in ("observed", "errors")}))


if __name__ == "__main__":
    main()
