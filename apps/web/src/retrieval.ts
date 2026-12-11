export const DIMENSION = 512;

export type Segment = {
  start: number;
  end: number;
  peakTime: number;
  similarity: number;
  peakIndex: number;
};

export function normalize(values: ArrayLike<number>): Float32Array<ArrayBuffer> {
  if (values.length !== DIMENSION) throw new Error("Expected a 512-dimensional CLIP vector.");
  let squaredNorm = 0;
  for (let i = 0; i < values.length; i++) squaredNorm += values[i] ** 2;
  if (!Number.isFinite(squaredNorm) || squaredNorm === 0) throw new Error("Invalid CLIP vector.");
  const norm = Math.sqrt(squaredNorm);
  return Float32Array.from(values, (value) => value / norm);
}

export function cosineScores(matrix: Float32Array, query: Float32Array) {
  if (query.length !== DIMENSION || matrix.length % DIMENSION) throw new Error("Invalid embedding shape.");
  const scores = new Float32Array(matrix.length / DIMENSION);
  for (let row = 0; row < scores.length; row++) {
    let sum = 0;
    for (let column = 0; column < DIMENSION; column++) {
      sum += matrix[row * DIMENSION + column] * query[column];
    }
    scores[row] = Math.min(1, Math.max(-1, sum));
  }
  return scores;
}

export function rankFrames(scores: ArrayLike<number>) {
  return Array.from({ length: scores.length }, (_, i) => i)
    .sort((a, b) => scores[b] - scores[a] || a - b);
}

export function rankSegments(
  times: readonly number[], duration: number, scores: ArrayLike<number>, limit = 5, interval = 1,
): Segment[] {
  const selected = rankFrames(scores).slice(0, Math.max(10, limit)).sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const index of selected) {
    const group = groups.at(-1);
    if (group?.at(-1) === index - 1 && times[index] - times[index - 1] <= 2 * interval) {
      group.push(index);
    } else {
      groups.push([index]);
    }
  }
  return groups.map((group) => {
    const first = group[0];
    const last = group[group.length - 1];
    const peakIndex = group.reduce((best, i) => scores[i] > scores[best] ? i : best);
    const before = first > 0 ? times[first] - times[first - 1] : 0;
    const after = last + 1 < times.length ? times[last + 1] - times[last] : 0;
    const start = before > 2 * interval ? times[first] - interval / 2 : first ? times[first] - before / 2 : 0;
    const end = after > 2 * interval ? times[last] + interval / 2 : last + 1 < times.length ? times[last] + after / 2 : duration;
    return { start, end, peakTime: times[peakIndex], similarity: scores[peakIndex], peakIndex };
  }).sort((a, b) => b.similarity - a.similarity || a.peakTime - b.peakTime).slice(0, limit);
}
