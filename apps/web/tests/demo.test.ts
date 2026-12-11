import assert from "node:assert/strict";
import test from "node:test";
import { rankDemo, validateManifest, type DemoIndex } from "../src/demo.ts";
import { DIMENSION } from "../src/retrieval.ts";

const clip = {
  id: "test", title: "Test clip", duration: 2, video: "test.mp4",
  times: [0, 1], previews: ["zero.jpg", "one.jpg"], vectors: "test.f32",
};
const manifest = {
  version: 1, model: "openai/clip-vit-base-patch32",
  revision: "3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268", precision: "fp32",
  dimension: DIMENSION, interval: 1, license: "CC0-1.0", clips: [clip],
};

test("accepts only the compatible demo manifest and local asset names", () => {
  assert.doesNotThrow(() => validateManifest(manifest));
  assert.throws(() => validateManifest({ ...manifest, revision: "main" }));
  assert.throws(() => validateManifest({ ...manifest, clips: [{ ...clip, video: "https://example.com/video" }] }));
  assert.throws(() => validateManifest({ ...manifest, clips: [{ ...clip, times: [1, 0] }] }));
});

test("ranks one query across the library and retains playback sources", () => {
  const image = (id: string, axis: number): DemoIndex => {
    const matrix = new Float32Array(2 * DIMENSION);
    matrix[axis] = matrix[DIMENSION + axis] = 1;
    return { ...clip, id, video: id + ".mp4", matrix };
  };
  const query = new Float32Array(DIMENSION);
  query[0] = 1;
  const hits = rankDemo([image("distractor", 1), image("target", 0)], query);
  assert.deepEqual(hits.map(({ video, similarity }) => [video, similarity]), [["target.mp4", 1], ["distractor.mp4", 0]]);
  assert.equal(hits[0].image, clip.previews[0]);
});
