"""Private, atomic local index with one JPEG preview per sampled frame."""

import hashlib
import io
import json
import os
import tempfile
from pathlib import Path
from time import perf_counter
from zipfile import ZIP_STORED, ZipFile

import numpy as np

from research.encoders.assets import REVISION
from research.media.frames import sample_frames, video_duration

STATE_DIR = Path(__file__).resolve().parents[2] / ".visioniq"
MAX_SAMPLES = 10_000
INDEX_VERSION = 1


def cache_path(video, interval, device, batch_size):
    stat = video.stat()
    identity = (
        str(video), stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns,
        interval, device, batch_size, REVISION, INDEX_VERSION,
    )
    key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
    return STATE_DIR / "indexes" / f"{key}.zip"


def _save_array(archive, name, values):
    with archive.open(name, "w") as target:
        np.save(target, values, allow_pickle=False)


def _load_array(archive, name):
    with archive.open(name) as source:
        return np.load(source, allow_pickle=False)


def read_index(archive):
    duration = json.loads(archive.read("duration.json"))
    return duration, _load_array(archive, "times.npy"), _load_array(archive, "vectors.npy")


def thumbnail_name(index):
    return f"previews/{index:06d}.jpg"


def _preview(image):
    preview = image.copy()
    preview.thumbnail((224, 224))
    with io.BytesIO() as buffer:
        preview.save(buffer, "JPEG", quality=75)
        return buffer.getvalue()


def _encode_frames(archive, video, interval, encoder, batch_size, duration, timings):
    times = []
    vectors = []
    batch = []
    frames = sample_frames(video, interval)
    try:
        while True:
            started = perf_counter()
            sample = next(frames, None)
            timings["frame_extraction_s"] += perf_counter() - started
            if sample is None:
                break
            timestamp, image = sample
            if len(times) >= MAX_SAMPLES:
                raise ValueError(f"Index exceeds {MAX_SAMPLES} frames. Increase --interval.")
            if not 0 <= timestamp < duration or (times and timestamp <= times[-1]):
                raise ValueError("Video presentation timestamps must increase within the playback duration")
            archive.writestr(thumbnail_name(len(times)), _preview(image))
            times.append(timestamp)
            batch.append(image)
            if len(batch) == batch_size:
                started = perf_counter()
                vectors.append(encoder.images(batch))
                timings["embedding_generation_s"] += perf_counter() - started
                batch.clear()
        if batch:
            started = perf_counter()
            vectors.append(encoder.images(batch))
            timings["embedding_generation_s"] += perf_counter() - started
        if not times:
            raise ValueError("FFmpeg did not produce any sampled frames")
        return np.asarray(times, dtype=np.float64), np.concatenate(vectors)
    finally:
        frames.close()


def build_index(target, video, interval, encoder, batch_size, timings):
    started = perf_counter()
    duration = video_duration(video)
    timings["frame_extraction_s"] += perf_counter() - started
    STATE_DIR.mkdir(mode=0o700, exist_ok=True)
    target.parent.mkdir(mode=0o700, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(dir=target.parent, suffix=".partial")
    os.close(fd)
    temporary = Path(temporary_name)
    try:
        with ZipFile(temporary, "w", compression=ZIP_STORED) as archive:
            times, vectors = _encode_frames(archive, video, interval, encoder, batch_size, duration, timings)
            archive.writestr("duration.json", json.dumps(duration))
            _save_array(archive, "times.npy", times)
            _save_array(archive, "vectors.npy", vectors)
        if target != cache_path(video, interval, encoder.device, batch_size):
            raise ValueError("Video changed while indexing. Retry once it is stable.")
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
