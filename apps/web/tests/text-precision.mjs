import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { AutoTokenizer, CLIPTextModelWithProjection, env } from "@huggingface/transformers";
import { normalize } from "../src/retrieval.ts";

const [models, textPath, output] = process.argv.slice(2);
env.allowRemoteModels = false;
const directory = resolve(models);
const tokenizer = await AutoTokenizer.from_pretrained(directory, { local_files_only: true });
const source = JSON.parse(await readFile(textPath, "utf8"));
const dot = (a, b) => a.reduce((total, value, i) => total + value * b[i], 0);
const rows = {};
for (const dtype of ["int8", "fp32"]) {
  const model = await CLIPTextModelWithProjection.from_pretrained(directory, {
    device: "cpu", dtype, local_files_only: true,
  });
  for (const [query, expected] of Object.entries(source.text)) {
    const inputs = tokenizer(query, { truncation: true, max_length: 77 });
    const tokens = Array.from(inputs.input_ids.data, Number);
    const { text_embeds } = await model(inputs);
    const vector = [...normalize(text_embeds.data)];
    rows[query] ??= { tokens, pythonTokens: source.tokens?.[query] };
    rows[query][dtype] = { vector, pythonCosine: dot(vector, expected) };
  }
  await model.dispose();
}
for (const row of Object.values(rows)) row.int8ToFp32Cosine = dot(row.int8.vector, row.fp32.vector);
await writeFile(output, JSON.stringify(rows, null, 2));
