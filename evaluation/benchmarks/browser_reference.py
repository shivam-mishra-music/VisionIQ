"""Write ignored lossless RGB fixtures and reference text vectors for browser validation."""

import argparse
import json
from pathlib import Path
from zipfile import ZipFile

from research.encoders.clip import ClipEncoder
from research.media.frames import sample_frames
from research.retrieval.index import STATE_DIR, read_index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("phase2_json", type=Path)
    args = parser.parse_args()
    reference = json.loads(args.phase2_json.read_text())
    with ZipFile(reference["index"]) as archive:
        duration, times, _ = read_index(archive)
    root = STATE_DIR / "browser-fixtures"
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Include the top Phase 2 frame for each requested prompt, plus sparse
    # negative and neighboring examples spread across this clip.
    anchors = {
        row["frame_hits"][0]["peak_time"] for row in reference["queries"].values()
        if row["category"] == "requested"
    }
    anchors.update(times[::max(1, len(times) // 10)])
    frames = sample_frames(args.video.resolve(strict=True), 1.0)
    try:
        for time, frame in frames:
            if time in anchors:
                frame.save(root / f"{time:010.4f}.png")
    finally:
        frames.close()
    encoder = ClipEncoder("cpu")
    text = {query: encoder.text(query).tolist() for query in reference["queries"]}
    tokens = {
        query: encoder.tokenizer(query, max_length=77, truncation=True)["input_ids"]
        for query in reference["queries"]
    }
    (root / "text.json").write_text(json.dumps({"duration": duration, "text": text, "tokens": tokens}))
    print(root)


if __name__ == "__main__":
    main()
