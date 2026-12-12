// Run each build in a fresh Node process. Pass the built owl-core.es.js path
// or omit it to use the current build. --expose-gc enables the retention probe.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const path = process.argv[2] ?? "packages/owl-core/dist/owl-core.es.js";
const { effect, immediateEffect, proxy, signal } = await import(pathToFileURL(path));

const size = 1000;
const data = Array.from({ length: size }, (_, i) => [i, i]);
const map = proxy(new Map(data));
const expected = (size * (size - 1)) / 2;

function time(name, run, repeat = 100) {
  const samples = [];
  for (let i = 0; i < 16; i++) {
    const start = performance.now();
    for (let j = 0; j < repeat; j++) run(j);
    if (i >= 5) samples.push((performance.now() - start) / repeat);
  }
  console.log(name, samples.sort((a, b) => a - b)[5].toFixed(4), "ms");
}

// One tracked pass over 1,000 entries. Reuse the effect across samples.
function track(name, read, repeat) {
  const tick = signal(0);
  let result;
  const stop = immediateEffect(() => {
    tick();
    result = read();
  });
  time(name, () => tick.set(tick() + 1), repeat);
  assert.equal(result, expected);
  stop();
}

track("get", () => {
  let total = 0;
  for (let i = 0; i < size; i++) total += map.get(i);
  return total;
});
track("values", () => {
  let total = 0;
  for (const value of map.values()) total += value;
  return total;
});
track(
  "entries",
  () => {
    let total = 0;
    for (const [, value] of map) total += value;
    return total;
  },
  20
);
track("forEach", () => {
  let total = 0;
  map.forEach((value) => (total += value));
  return total;
});

const writes = proxy(new Map(data));
let current;
const stop = immediateEffect(() => {
  current = writes.get(5);
});
time("set, one observed key", (j) => {
  for (let i = 0; i < size; i++) writes.set(i, j);
});
assert.equal(current, 99);
stop();

if (globalThis.gc) {
  function sample(target, populate) {
    const keys = Array.from({ length: size }, () => ({}));
    if (populate) for (const key of keys) target.set(key, { key });
    const dispose = effect(() => {
      for (const key of keys) {
        target.has(key);
        target.get?.(key);
      }
    });
    dispose();
    return { target, refs: keys.map((key) => new WeakRef(key)) };
  }

  const probes = {
    native: sample(new WeakMap(), true),
    hit: sample(proxy(new WeakMap()), true),
    miss: sample(proxy(new WeakMap()), false),
    mapMiss: sample(proxy(new Map()), false),
    setMiss: sample(proxy(new Set()), false),
  };
  for (let i = 0; i < 5; i++) {
    await new Promise(setImmediate);
    globalThis.gc();
  }
  // GC timing is nondeterministic. Report the counts alongside a native control.
  for (const [name, { target, refs }] of Object.entries(probes)) {
    console.log(name, refs.filter((ref) => ref.deref()).length, "live keys");
    target.has({}); // Keep the collection alive through the count.
  }
}
