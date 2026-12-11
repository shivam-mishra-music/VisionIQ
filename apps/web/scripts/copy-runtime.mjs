import { copyFile, mkdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const target = new URL("public/runtime/", root);
await mkdir(target, { recursive: true });
for (const extension of ["mjs", "wasm"]) {
  const name = "ort-wasm-simd-threaded.asyncify." + extension;
  await copyFile(new URL("node_modules/onnxruntime-web/dist/" + name, root), new URL(name, target));
}
