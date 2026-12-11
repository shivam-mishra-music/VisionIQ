"""Stream selected RGB frames and their presentation times through FFmpeg."""

import json
import math
import re
import subprocess
from collections import deque
from fractions import Fraction
from queue import Empty, Queue
from threading import Thread

from PIL import Image

TIME_BASE = re.compile(r"config in time_base: (\d+/\d+)")
PTS = re.compile(r"\bn:\s*\d+\s+pts:\s*(-?\d+)\s")
MAX_PIXELS = 16_777_216


def video_duration(path):
    completed = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "V:0",
         "-show_entries", "stream=index,duration:format=duration", "-of", "json", str(path)],
        capture_output=True, text=True,
    )
    if completed.returncode:
        raise ValueError(f"ffprobe could not read the video: {completed.stderr.strip()}")
    info = json.loads(completed.stdout)
    if not info.get("streams"):
        raise ValueError("Expected a video stream other than attached cover art")
    for value in (info.get("format", {}).get("duration"), info["streams"][0].get("duration")):
        if value and value != "N/A" and math.isfinite(float(value)) and float(value) > 0:
            return float(value)
    raise ValueError("Video must expose a finite, positive duration")


def _read_frame(stream):
    # The PPM encoder emits three header lines followed by width * height RGB pixels.
    magic = stream.readline(64)
    if not magic:
        return None
    if magic != b"P6\n":
        raise ValueError("Unexpected FFmpeg frame encoding")
    width, height = map(int, stream.readline(64).split())
    if not (0 < width * height <= MAX_PIXELS) or stream.readline(16) != b"255\n":
        raise ValueError("Unsupported FFmpeg frame header")
    data = stream.read(width * height * 3)
    if len(data) != width * height * 3:
        raise ValueError("FFmpeg produced a truncated frame")
    return Image.frombytes("RGB", (width, height), data)


def _read_timestamps(stream, timestamps, log):
    time_base = None
    try:
        for raw_line in stream:
            line = raw_line.decode(errors="replace")
            log.append(line.rstrip())
            if "Parsed_showinfo" not in line:
                continue
            if match := TIME_BASE.search(line):
                time_base = Fraction(match[1])
            elif time_base is not None and (match := PTS.search(line)):
                timestamps.put(float(int(match[1]) * time_base))
    finally:
        timestamps.put(None)


def sample_frames(path, interval):
    """Select the first actual frame in each occupied interval bucket."""
    if not math.isfinite(interval) or interval <= 0:
        raise ValueError("Sampling interval must be finite and positive")
    # A tiny rounding allowance keeps timestamps on exact bucket edges stable.
    selection = f"isnan(prev_selected_t)+gt(floor(t/{interval:.17g}+1e-9),floor(prev_selected_t/{interval:.17g}+1e-9))"
    filters = f"select='{selection}',showinfo=checksum=0"
    command = [
        "ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "info", "-xerror",
        "-threads", "2", "-i", str(path), "-map", "0:V:0", "-an", "-sn", "-dn",
        "-filter_threads", "1", "-vf", filters, "-fps_mode", "passthrough",
        "-c:v", "ppm", "-pix_fmt", "rgb24", "-threads", "1", "-f", "image2pipe", "pipe:1",
    ]
    timestamps = Queue()
    log = deque(maxlen=8)
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
        reader = Thread(target=_read_timestamps, args=(process.stderr, timestamps, log))
        reader.start()
        try:
            while (frame := _read_frame(process.stdout)) is not None:
                try:
                    timestamp = timestamps.get(timeout=10)
                except Empty as error:
                    raise ValueError("FFmpeg did not report a timestamp for a decoded frame") from error
                if timestamp is None:
                    raise ValueError("FFmpeg emitted a frame without a presentation timestamp")
                yield timestamp, frame
            if process.wait():
                reader.join()
                raise ValueError("FFmpeg sampling failed:\n" + "\n".join(log))
            reader.join()
            if timestamps.get() is not None:
                raise ValueError("FFmpeg emitted a timestamp without a frame")
        finally:
            if process.poll() is None:
                process.kill()
            reader.join()
