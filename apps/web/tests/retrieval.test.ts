import assert from "node:assert/strict";
import test from "node:test";
import { cosineScores, DIMENSION, normalize, rankFrames, rankSegments } from "../src/retrieval.ts";

test("normalizes finite 512-dimensional projections and rejects invalid inputs", () => {
  const input = new Float32Array(DIMENSION);
  input.set([3, 4]);
  const unit = normalize(input);
  assert.ok(Math.abs(unit[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(unit[1] - 0.8) < 1e-6);
  assert.throws(() => normalize(new Float32Array(DIMENSION)));
  assert.throws(() => normalize([1]));
  input[0] = NaN;
  assert.throws(() => normalize(input));
});

test("scores unit vectors in order and resolves ties by timestamp", () => {
  const rows = new Float32Array(4 * DIMENSION);
  rows[0] = 1;
  rows[DIMENSION + 1] = 1;
  rows[2 * DIMENSION] = -1;
  rows[3 * DIMENSION] = 1;
  const query = rows.subarray(0, DIMENSION);
  const scores = cosineScores(rows, query);
  assert.deepEqual([...scores], [1, 0, -1, 1]);
  assert.deepEqual(rankFrames(scores), [0, 3, 1, 2]);
});

test("matches the Python shortlist, tie, boundary and gap rules", () => {
  const times = Array.from({ length: 12 }, (_, i) => i);
  const scores = [0.9, 0.9, -1, -1, 0.8, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const [first, next] = rankSegments(times, 12, scores, 2);
  assert.deepEqual([first.start, first.end, first.peakTime], [0, 1.5, 0]);
  assert.deepEqual([next.start, next.end, next.peakTime], [3.5, 12, 4]);
  const gaps = rankSegments([0, 1, 5, 6], 7, [1, 0, 0.5, 0], 2);
  assert.deepEqual([gaps[0].end, gaps[1].start], [1.5, 4.5]);
});
