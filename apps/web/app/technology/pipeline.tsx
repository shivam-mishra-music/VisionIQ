"use client";

import { useState } from "react";

const nodes = [
  { name: "Sample frames", tag: "VIDEO INPUT", symbol: "▥", detail: "Studio seeks through the local video at the chosen interval. The decoder supplies each presented frame’s playback timestamp. A small preview travels with that frame through retrieval." },
  { name: "Image encoder", tag: "CLIP · INT8", symbol: "▧", detail: "The worker preprocesses sampled RGB frames in batches of four and runs the CLIP ViT-B/32 visual projection. Each frame becomes a 512-component vector." },
  { name: "Tokenize query", tag: "TEXT INPUT", symbol: "Aa", detail: "The matching CLIP tokenizer converts your description to token IDs, within the model’s 77-token context. Queries stay in this browser session." },
  { name: "Text encoder", tag: "CLIP · FP32", symbol: "≋", detail: "The FP32 ONNX text encoder projects the token sequence into the same 512-dimensional space used by the image encoder. It loads on the first search." },
  { name: "Shared space", tag: "L2 NORMALIZATION", symbol: "⟨v⟩", detail: "Each image or text vector is divided by its Euclidean length. CLIP was pretrained to bring related image and text representations closer together in this space." },
  { name: "Rank intervals", tag: "COSINE SIMILARITY", symbol: "≡", detail: "The dot product of two unit vectors equals their cosine similarity. Studio ranks frames by this raw score, groups nearby hits into intervals and seeks to the best sampled frame." },
];

export function Pipeline() {
  const [current, setCurrent] = useState(0);
  const node = (i: number) => <button type="button" aria-controls="node-detail" aria-pressed={current === i} className="graph-node" onClick={() => setCurrent(i)}>
    <i aria-hidden="true">{nodes[i].symbol}</i><span><small>{nodes[i].tag}</small>{nodes[i].name}</span></button>;
  return <section className="graph" aria-label="Interactive retrieval pipeline">
    <div className="graph-legend"><span className="record-light" /> Retrieval pipeline <span>Select a stage</span></div>
    <div className="graph-board">
      <div className="branches">
        <div className="branch">{node(0)}<span className="wire" />{node(1)}</div>
        <div className="branch">{node(2)}<span className="wire" />{node(3)}</div>
      </div><span className="join-wire" aria-hidden="true" /><div className="projection">{node(4)}<span className="wire" />{node(5)}</div>
    </div>
    <div className="node-detail" id="node-detail" aria-live="polite"><h2>{nodes[current].name}</h2><p>{nodes[current].detail}</p></div>
  </section>;
}
