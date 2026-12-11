"""Exact cosine ranking and deterministic grouping of selected samples."""

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class Segment:
    start: float
    end: float
    peak_time: float
    similarity: float
    peak_index: int


def cosine_scores(unit_frames, unit_query):
    return np.clip(unit_frames @ unit_query, -1.0, 1.0)


def rank_segments(times, duration, scores, limit, interval):
    rank = np.argsort(-scores, kind="stable")
    selected = sorted(rank[:max(10, limit)])
    groups = []
    for index in selected:
        if (
            groups and index == groups[-1][-1] + 1
            and times[index] - times[index - 1] <= 2 * interval
        ):
            groups[-1].append(index)
        else:
            groups.append([index])

    segments = []
    for group in groups:
        first, last = group[0], group[-1]
        peak = max(group, key=lambda index: scores[index])
        start = (times[first - 1] + times[first]) / 2 if first else 0.0
        end = (times[last] + times[last + 1]) / 2 if last + 1 < len(times) else duration
        if first and times[first] - times[first - 1] > 2 * interval:
            start = times[first] - interval / 2
        if last + 1 < len(times) and times[last + 1] - times[last] > 2 * interval:
            end = times[last] + interval / 2
        segments.append(Segment(float(start), float(end), float(times[peak]), float(scores[peak]), int(peak)))
    return sorted(segments, key=lambda segment: (-segment.similarity, segment.peak_time))[:limit]
