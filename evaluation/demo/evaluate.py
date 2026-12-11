"""Explore top-score rejection across frozen design cases without accuracy labels."""

import json
from pathlib import Path

import numpy as np

from evaluation.demo.generate import PUBLIC
from research.encoders.clip import ClipEncoder
from research.retrieval.index import STATE_DIR
from research.retrieval.ranking import rank_segments

CASES = Path(__file__).with_name("cases.json")


def score_split(directory, cases, encoder):
    manifest = json.loads((directory / "manifest.json").read_text())
    indexes = [
        (clip, np.fromfile(directory / clip["vectors"], dtype="<f4").reshape(-1, 512))
        for clip in manifest["clips"]
    ]
    results = []
    for case in cases:
        text = encoder.text(case["query"])
        candidates = []
        for clip, vectors in indexes:
            scores = vectors @ text
            candidates.extend(
                (segment.similarity, clip["id"], segment.peak_time)
                for segment in rank_segments(clip["times"], clip["duration"], scores, 5, 1)
            )
        score, clip_id, peak = max(candidates, key=lambda candidate: candidate[0])
        results.append({**case, "cosine": score, "clip": clip_id, "peak_s": peak})
    return results


def main():
    cases = json.loads(CASES.read_text())
    encoder = ClipEncoder("cpu")
    development = score_split(PUBLIC, cases["development"], encoder)
    boundary = max(row["cosine"] for row in development if row["intent"] == "absent")
    holdout = score_split(STATE_DIR / "demo-holdout", cases["holdout"], encoder)
    output = {
        "status": cases["status"], "development_only_candidate_threshold": boundary,
        "rule": "Show a result only when its best raw cosine exceeds the boundary.",
        "development": development, "holdout": holdout,
    }
    path = STATE_DIR / "demo-evaluation.json"
    path.write_text(json.dumps(output, indent=2))
    print(path)
    for split, rows in (("development", development), ("holdout", holdout)):
        for intent in ("target", "absent"):
            values = [row["cosine"] for row in rows if row["intent"] == intent]
            print(f"{split} {intent} raw cosine {min(values):.4f}–{max(values):.4f}; kept {sum(v > boundary for v in values)}/{len(values)}")


if __name__ == "__main__":
    main()
