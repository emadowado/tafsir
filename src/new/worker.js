import { buildLayout, buildTrigrams, locate } from "./index-core.js";

let L = null;
let map = null;
self.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === "init") {
    L = buildLayout(msg.surahs);
    map = buildTrigrams(L);
    self.postMessage({ type: "ready" });
  } else if (msg.type === "locate") {
    self.postMessage({ type: "located", id: msg.id, result: locate(L, map, msg.input, msg.hint) });
  }
};
