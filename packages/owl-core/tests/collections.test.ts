import { effect, immediateEffect, proxy, signal, toRaw } from "../src";
import { waitScheduler } from "./helpers";

function observe<T>(read: () => T) {
  const values: T[] = [];
  const stop = effect(() => {
    values.push(read());
  });
  return { values, stop };
}

describe.each([
  ["proxy(Map)", () => proxy(new Map<object, number | undefined>())],
  ["signal.Map", () => signal.Map<object, number | undefined>()()],
  ["proxy(WeakMap)", () => proxy(new WeakMap<object, number | undefined>())],
] as const)("%s", (_, make) => {
  test("presence and value are independent, including for undefined", async () => {
    const map = make();
    const key = {};
    const present = observe(() => map.has(key));
    const value = observe(() => map.get(key));
    map.set(key, undefined);
    await waitScheduler();
    expect(present.values).toEqual([false, true]);
    expect(value.values).toEqual([undefined]);
    map.set(key, 1);
    await waitScheduler();
    map.set(key, 1);
    await waitScheduler();
    expect(present.values).toEqual([false, true]);
    expect(value.values).toEqual([undefined, 1]);
    map.set(key, undefined);
    await waitScheduler();
    expect(map.delete(key)).toBe(true);
    await waitScheduler();
    expect(present.values).toEqual([false, true, false]);
    expect(value.values).toEqual([undefined, 1, undefined]);
    present.stop();
    value.stop();
  });

  test("chained writes keep the wrapper and notify readers of the second key", async () => {
    const map = make();
    const key = {};
    const value = observe(() => map.get(key));
    const result = map.set({}, 1).set(key, 2);
    await waitScheduler();
    expect(value.values).toEqual([undefined, 2]);
    expect(result).toBe(map);
    value.stop();
  });
});

test("key iteration and size ignore value changes, value iteration observes them", async () => {
  const raw = new Map([["a", 1]]);
  const map = proxy(raw);
  const shallow = signal.Map(raw)();
  const keys = observe(() => [map.size, ...map.keys()]);
  const values = observe(() => [...shallow.values()]);
  const entries = observe(() => [...map]);
  const key = observe(() => map.has("a"));
  const value = observe(() => shallow.get("a"));
  shallow.set("a", 2);
  await waitScheduler();
  map.set("b", 3);
  await waitScheduler();
  shallow.clear();
  await waitScheduler();
  map.clear();
  await waitScheduler();
  expect(keys.values).toEqual([[1, "a"], [2, "a", "b"], [0]]);
  expect(values.values).toEqual([[1], [2], [2, 3], []]);
  expect(entries.values).toEqual([
    [["a", 1]],
    [["a", 2]],
    [
      ["a", 2],
      ["b", 3],
    ],
    [],
  ]);
  expect(key.values).toEqual([true, false]);
  expect(value.values).toEqual([1, 2, undefined]);
  for (const reader of [keys, values, entries, key, value]) reader.stop();
});

test("shallow map forEach exposes original items and the reactive map", async () => {
  const key = {};
  const obj = {};
  const map = signal.Map(new Map([[key, obj]]))();
  const present = observe(() => map.has(key));
  map.forEach((value, k, collection) => {
    expect(k).toBe(key);
    expect(value).toBe(obj);
    expect(collection).toBe(map);
    collection.delete(k);
  });
  await waitScheduler();
  expect(present.values).toEqual([true, false]);
  present.stop();
});

test("chained Set.add and forEach preserve the wrapper in both modes", async () => {
  const item = {};
  const raw = new Set<object>();
  const shallow = signal.Set(raw)();
  const deep = proxy(raw);
  const reader = observe(() => deep.has(item));
  expect(shallow.add({}).add(item)).toBe(shallow);
  await waitScheduler();
  expect(reader.values).toEqual([false, true]);
  expect(deep.add(item)).toBe(deep);
  shallow.forEach((value, key, collection) => {
    expect(collection).toBe(shallow);
    expect(value).toBe(key);
    if (value === item) collection.delete(key);
  });
  await waitScheduler();
  expect(reader.values).toEqual([false, true, false]);
  reader.stop();
});

test("a proxy key from iteration reads and updates the same entry", async () => {
  const key = {};
  const value = {};
  const map = proxy(new Map([[key, value]]));
  const [[wrappedKey, wrappedValue]] = map;
  expect(wrappedKey).not.toBe(key);
  expect(toRaw(wrappedValue)).toBe(value);
  const present = observe(() => map.has(wrappedKey));
  map.delete(key);
  await waitScheduler();
  map.set(wrappedKey, value);
  await waitScheduler();
  expect(present.values).toEqual([true, false, true]);
  expect(map.get(key)).toBe(wrappedValue);
  present.stop();
});

test("a WeakMap read with an invalid key is still a miss while tracking", () => {
  const map = proxy(new WeakMap());
  const reader = observe(() => [map.has(1 as any), map.get(null as any)]);
  expect(reader.values).toEqual([[false, undefined]]);
  expect("clear" in map).toBe(false);
  expect((map as any).clear).toBeUndefined();
  reader.stop();
});

test("failed or missing property deletions do not invalidate Object.keys", async () => {
  const obj = signal.Object<Record<string, number>>({})();
  Object.defineProperty(obj, "fixed", { value: 1, enumerable: true });
  const reader = observe(() => Object.keys(obj));
  expect(Reflect.deleteProperty(obj, "absent")).toBe(true);
  expect(Reflect.deleteProperty(obj, "fixed")).toBe(false);
  await waitScheduler();
  expect(reader.values).toEqual([["fixed"]]);
  reader.stop();
});

test("inserting an item preserves its identity in signal.Array and wraps it in a deep view", () => {
  const raw: object[] = [];
  const item = {};
  const items = signal.Array(raw);
  items().push(item);
  expect(items()[0]).toBe(item);
  expect(proxy(raw)[0]).toBe(proxy(item));
});

test("map iteration tracks replacements without tracking key reads", async () => {
  const map = proxy(new Map([["a", 1]]));
  const reader = observe(() => {
    let sum = 0;
    map.forEach((value) => (sum += value));
    return sum;
  });
  map.set("a", 2);
  await waitScheduler();
  map.set("a", 2);
  await waitScheduler();
  map.clear();
  await waitScheduler();
  expect(reader.values).toEqual([1, 2, 0]);
  reader.stop();
});

test("clearing a map with undefined values only invalidates changed reads", async () => {
  const map = proxy(new Map([["a", undefined]]));
  const present = observe(() => map.has("a"));
  const value = observe(() => map.get("a"));
  const other = observe(() => map.has("b"));
  map.clear();
  await waitScheduler();
  expect(present.values).toEqual([true, false]);
  expect(value.values).toEqual([undefined]);
  expect(other.values).toEqual([false]);
  for (const reader of [present, value, other]) reader.stop();
});

test("an immediate effect sees one consistent update per mutation", () => {
  const map = proxy(new Map<string, number>());
  const seen: unknown[] = [];
  const stop = immediateEffect(() => {
    seen.push([map.has("a"), map.get("a"), map.size, [...map.values()]]);
  });
  map.set("a", 1);
  map.set("a", 2);
  map.set("b", 3);
  map.clear();
  expect(seen).toEqual([
    [false, undefined, 0, []],
    [true, 1, 1, [1]],
    [true, 2, 1, [2]],
    [true, 2, 2, [2, 3]],
    [false, undefined, 0, []],
  ]);
  stop();
});
