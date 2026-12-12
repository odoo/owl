import { observersOf } from "./graph";
import {
  atomSymbol,
  immediateEffect,
  proxy,
  shallowEqual,
  snapshotArray,
  signal,
  toRaw,
  type Signal,
} from "../src";
import { expectSpy, spyEffect, waitScheduler } from "./helpers";

test("signal can be created and read", () => {
  const s = signal(1);
  expect(s()).toBe(1);
});

test("signal can be updated ", () => {
  const s = signal(1);
  expect(s()).toBe(1);
  s.set(4);
  expect(s()).toBe(4);
});

test("updating a signal trigger an effect", async () => {
  const s = signal(1);
  const e = spyEffect(() => s());
  e();
  expectSpy(e.spy, 1);
  s.set(22);
  expectSpy(e.spy, 1, { result: 1 });
  await waitScheduler();
  expectSpy(e.spy, 2, { result: 22 });
});

test("trigger a signal", async () => {
  const s = signal(1);
  const e = spyEffect(() => s());
  e();
  expectSpy(e.spy, 1);
  s.set(1);
  expectSpy(e.spy, 1, { result: 1 });
  await waitScheduler();
  expectSpy(e.spy, 1, { result: 1 });
  signal.trigger(s);
  expectSpy(e.spy, 1, { result: 1 });
  await waitScheduler();
  expectSpy(e.spy, 2, { result: 1 });

  const fakeSignal = () => {};
  fakeSignal.set = () => {};
  fakeSignal.peek = () => {};
  expect(() => signal.trigger(fakeSignal)).toThrow(/Value is not a signal/);
});

describe("peek", () => {
  test("peek returns the value without subscribing", async () => {
    const s = signal(1);
    const e = spyEffect(() => s.peek());
    e();
    expectSpy(e.spy, 1, { result: 1 });
    s.set(2);
    await waitScheduler();
    expectSpy(e.spy, 1);
    expect(s.peek()).toBe(2);
  });

  test("peek returns the reactive value of a collection signal", async () => {
    const list = signal.Array([1, 2]);
    expect(list.peek()).toBe(list());
    // reading its content still subscribes
    const e = spyEffect(() => list.peek().length);
    e();
    expectSpy(e.spy, 1, { result: 2 });
    list().push(3);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 3 });
  });
});

test("untracked reads and writes allocate no observers, repeated reads subscribe once", () => {
  const count = signal(0);
  const atom = (count as any)[atomSymbol];
  count.set(1);
  expect(count()).toBe(1);
  expect(atom.observers).toBeUndefined();

  const values: number[] = [];
  const stop = immediateEffect(() => values.push(count() + count()));
  expect(observersOf(atom)).toHaveLength(1);
  const set = count.set;
  set(2);
  stop();
  set(3);
  expect(values).toEqual([2, 4]);
  expect(atom.observers).toBeUndefined();
});

test("removing readers preserves subscription order and allows appending again", () => {
  const count = signal(0);
  const calls: string[] = [];
  function subscribe(name: string) {
    return immediateEffect(() => {
      if (count()) calls.push(name);
    });
  }
  const [a, b, c, d, e] = ["a", "b", "c", "d", "e"].map(subscribe);
  c();
  a();
  e();
  const f = subscribe("f");
  count.set(1);
  expect(calls).toEqual(["b", "d", "f"]);
  b();
  d();
  count.set(2);
  expect(calls).toEqual(["b", "d", "f", "f"]);
  f();
  expect((count as any)[atomSymbol].observers).toBeUndefined();
});

test.each([true, false])(
  "shallow signals and deep proxies share key notifications (deep first: %s)",
  (deepFirst) => {
    const raw = { nested: { n: 1 } };
    const deep = deepFirst ? proxy(raw) : undefined;
    const shallow = signal.Object(raw);
    const state = deep ?? proxy(raw);
    expect(shallow().nested).toBe(raw.nested);
    expect(state.nested).not.toBe(raw.nested);
    expect(toRaw(state.nested)).toBe(raw.nested);
    expect(proxy(raw)).toBe(state);
    expect(signal.Object(raw)()).toBe(shallow());

    const shallowReads: number[] = [];
    const deepReads: number[] = [];
    const stopShallow = immediateEffect(() => shallowReads.push(shallow().nested.n));
    const stopDeep = immediateEffect(() => deepReads.push(state.nested.n));
    state.nested.n = 2;
    shallow().nested = { n: 3 };
    expect(shallowReads).toEqual([1, 3]);
    expect(deepReads).toEqual([1, 2, 3]);
    stopShallow();
    stopDeep();
  }
);

test("collection equality compares raw inputs before publishing the replacement", () => {
  const first = [1];
  const second = [2];
  const seen: number[][] = [];
  const list = signal.Array(first, {
    equals(previous, next) {
      seen.push(previous, next);
      return previous === next;
    },
  });
  const reads: number[] = [];
  const stop = immediateEffect(() => reads.push(list()[0]));
  const set = list.set;
  set(second);
  set(second);
  expect(seen[0]).toBe(first);
  expect(seen[1]).toBe(second);
  expect(seen[2]).toBe(second);
  expect(reads).toEqual([1, 2]);
  stop();
});

describe("signal.ref", () => {
  test("starts at null and behaves like a plain signal", async () => {
    const ref = signal.ref();
    expect(ref()).toBe(null);

    const e = spyEffect(() => ref());
    e();
    expectSpy(e.spy, 1, { result: null });

    const el = {} as HTMLElement;
    ref.set(el);
    expect(ref()).toBe(el);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: el });

    ref.set(null);
    expect(ref()).toBe(null);
  });
});

describe("signal.Array", () => {
  test("can be created without an initial value", async () => {
    const reactiveArray = signal.Array<number>();
    expect(reactiveArray()).toEqual([]);

    const e = spyEffect(() => [...reactiveArray()]);
    e();
    reactiveArray().push(1);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: [1] });
  });

  test("simple use", async () => {
    const reactiveArray = signal.Array<number>([]);

    const e = spyEffect(() => reactiveArray());
    e();
    expectSpy(e.spy, 1);

    reactiveArray.set([1]);
    expectSpy(e.spy, 1, { result: [] });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: [1] });

    expect(reactiveArray()[0]).toEqual(1);
  });

  test("array element is reactive", async () => {
    const reactiveArray = signal.Array<number>([0]);

    const e = spyEffect(() => reactiveArray()[0]);
    e();
    expectSpy(e.spy, 1);

    reactiveArray()[0] = 1;
    expectSpy(e.spy, 1, { result: 0 });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });

    reactiveArray.set([2]);
    expectSpy(e.spy, 2, { result: 1 });

    await waitScheduler();
    expectSpy(e.spy, 3, { result: 2 });
  });

  test("data in array element is not reactive", async () => {
    const obj = { value: 0 };
    const reactiveArray = signal.Array<{ value: number }>([obj]);
    expect(reactiveArray()[0]).toBe(obj);

    const e = spyEffect(() => reactiveArray()[0].value);
    e();
    expectSpy(e.spy, 1);

    reactiveArray()[0].value = 1;
    expectSpy(e.spy, 1, { result: 0 });
    expect(reactiveArray()[0]).toBe(obj);

    await waitScheduler();
    expectSpy(e.spy, 1, { result: 0 });
    expect(reactiveArray()[0]).toBe(obj);
  });

  test("push an element invalidates the signal", async () => {
    const reactiveArray = signal.Array<number>([]);

    const e = spyEffect(() => [...reactiveArray()]);
    e();
    expectSpy(e.spy, 1);

    reactiveArray().push(1);
    expectSpy(e.spy, 1, { result: [] });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: [1] });

    reactiveArray.set([2]);
    expectSpy(e.spy, 2, { result: [1] });

    await waitScheduler();
    expectSpy(e.spy, 3, { result: [2] });
  });

  test("writing an index only subscribes to that index", async () => {
    const reactiveArray = signal.Array<number>([0, 1, 2]);

    const e = spyEffect(() => reactiveArray()[0]);
    e();
    expectSpy(e.spy, 1, { result: 0 });

    reactiveArray()[0] = 0;
    await waitScheduler();
    expectSpy(e.spy, 1, { result: 0 });

    // writing an unobserved index must not trigger the effect
    reactiveArray()[2] = 42;
    await waitScheduler();
    expectSpy(e.spy, 1, { result: 0 });

    reactiveArray()[0] = 1;
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });
  });

  test("truncating through length invalidates the dropped indices", async () => {
    const reactiveArray = signal.Array<number>([0, 1, 2]);

    const e = spyEffect(() => reactiveArray()[2]);
    e();
    expectSpy(e.spy, 1, { result: 2 });

    reactiveArray().length = 1;
    await waitScheduler();
    expectSpy(e.spy, 2, { result: undefined });
  });
});

describe("signal.Object", () => {
  test("can be created without an initial value", async () => {
    const reactiveObject = signal.Object<Record<string, number>>();
    expect(reactiveObject()).toEqual({});

    const e = spyEffect(() => reactiveObject().a);
    e();
    reactiveObject().a = 1;
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });
  });

  test("simple use", async () => {
    const reactiveObject = signal.Object<Record<string, any>>({});

    const e = spyEffect(() => reactiveObject());
    e();
    expectSpy(e.spy, 1);

    reactiveObject.set({ value: 1 });
    expectSpy(e.spy, 1, { result: {} });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: { value: 1 } });

    expect(reactiveObject().value).toEqual(1);
  });

  test("object element is reactive", async () => {
    const reactiveObject = signal.Object<Record<string, any>>({ a: 0 });

    const e = spyEffect(() => reactiveObject().a);
    e();
    expectSpy(e.spy, 1);

    reactiveObject().a = 1;
    expectSpy(e.spy, 1, { result: 0 });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });

    reactiveObject.set({ a: 2 });
    expectSpy(e.spy, 2, { result: 1 });

    await waitScheduler();
    expectSpy(e.spy, 3, { result: 2 });
  });

  test("data in object element are not reactive", async () => {
    const obj = { value: 0 };
    const reactiveObject = signal.Object<{ data: { value: number } }>({ data: obj });
    expect(reactiveObject().data).toBe(obj);

    const e = spyEffect(() => reactiveObject().data.value);
    e();
    expectSpy(e.spy, 1);

    reactiveObject().data.value = 1;
    expectSpy(e.spy, 1, { result: 0 });
    expect(reactiveObject().data).toBe(obj);

    await waitScheduler();
    expectSpy(e.spy, 1, { result: 0 });
    expect(reactiveObject().data).toBe(obj);
  });

  test("add or remove element on object", async () => {
    const reactiveObject = signal.Object<Record<string, any>>({});

    const e = spyEffect(() => ({ ...reactiveObject() }));
    e();
    expectSpy(e.spy, 1);

    reactiveObject().a = 1;
    expectSpy(e.spy, 1, { result: {} });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: { a: 1 } });

    reactiveObject().b = 2;
    expectSpy(e.spy, 2, { result: { a: 1 } });

    await waitScheduler();
    expectSpy(e.spy, 3, { result: { a: 1, b: 2 } });

    delete reactiveObject().a;
    expectSpy(e.spy, 3, { result: { a: 1, b: 2 } });

    await waitScheduler();
    expectSpy(e.spy, 4, { result: { b: 2 } });
  });

  test("writing a key only subscribes to that key", async () => {
    const reactiveObject = signal.Object<Record<string, number>>({ a: 0, b: 0 });

    const e = spyEffect(() => reactiveObject().a);
    e();
    expectSpy(e.spy, 1, { result: 0 });

    // writing an unobserved key must not trigger the effect
    reactiveObject().b = 42;
    await waitScheduler();
    expectSpy(e.spy, 1, { result: 0 });

    reactiveObject().a = 1;
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });
  });
});

describe("signal.Map", () => {
  test("can be created without an initial value", async () => {
    const reactiveMap = signal.Map<string, number>();
    expect(reactiveMap()).toEqual(new Map());

    const e = spyEffect(() => reactiveMap().get("a"));
    e();
    reactiveMap().set("a", 1);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });
  });

  test("simple use", async () => {
    const reactiveMap = signal.Map(new Map<string, number>());

    const e = spyEffect(() => reactiveMap().get("a"));
    e();
    expectSpy(e.spy, 1);

    reactiveMap().set("a", 1);
    expectSpy(e.spy, 1, { result: undefined });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });
  });

  test("Map item is not reactive", async () => {
    const obj = { value: 0 };
    const reactiveMap = signal.Map(new Map<string, { value: number }>([["a", obj]]));
    expect(reactiveMap().get("a")).toBe(obj);

    const e = spyEffect(() => reactiveMap().get("a")!.value);
    e();
    expectSpy(e.spy, 1);

    reactiveMap().get("a")!.value = 1;
    expectSpy(e.spy, 1, { result: 0 });
    expect(reactiveMap().get("a")).toBe(obj);

    await waitScheduler();
    expectSpy(e.spy, 1, { result: 0 });
    expect(reactiveMap().get("a")).toBe(obj);
  });

  test("get(key) only subscribes to that key", async () => {
    const reactiveMap = signal.Map(new Map<string, number>());

    const e = spyEffect(() => reactiveMap().get("a"));
    e();
    expectSpy(e.spy, 1, { result: undefined });

    // mutating an unobserved key must not trigger the effect
    reactiveMap().set("b", 42);
    await waitScheduler();
    expectSpy(e.spy, 1, { result: undefined });

    reactiveMap().set("a", 1);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });

    reactiveMap().delete("b");
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 1 });

    reactiveMap().delete("a");
    await waitScheduler();
    expectSpy(e.spy, 3, { result: undefined });
  });

  test("has(key) only subscribes to that key", async () => {
    const reactiveMap = signal.Map(new Map<string, number>());

    const e = spyEffect(() => reactiveMap().has("a"));
    e();
    expectSpy(e.spy, 1, { result: false });

    reactiveMap().set("b", 42);
    await waitScheduler();
    expectSpy(e.spy, 1, { result: false });

    reactiveMap().set("a", 1);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: true });
  });

  test("set or delete element on map", async () => {
    const reactiveMap = signal.Map(new Map<string, number>());

    const e = spyEffect(() => [...reactiveMap()]);
    e();
    expectSpy(e.spy, 1);

    reactiveMap().set("a", 1);
    expectSpy(e.spy, 1, { result: [] });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: [["a", 1]] });

    reactiveMap().set("b", 2);
    expectSpy(e.spy, 2, { result: [["a", 1]] });

    await waitScheduler();
    expectSpy(e.spy, 3, {
      result: [
        ["a", 1],
        ["b", 2],
      ],
    });

    reactiveMap().delete("a");
    expectSpy(e.spy, 3, {
      result: [
        ["a", 1],
        ["b", 2],
      ],
    });

    await waitScheduler();
    expectSpy(e.spy, 4, { result: [["b", 2]] });
  });
});

describe("signal.Set", () => {
  test("can be created without an initial value", async () => {
    const reactiveSet = signal.Set<number>();
    expect(reactiveSet()).toEqual(new Set());

    const e = spyEffect(() => reactiveSet().has(1));
    e();
    reactiveSet().add(1);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: true });
  });

  test("simple use", async () => {
    const reactiveSet = signal.Set(new Set<number>());

    const e = spyEffect(() => [...reactiveSet()]);
    e();
    expectSpy(e.spy, 1);

    reactiveSet().add(1);
    expectSpy(e.spy, 1, { result: [] });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: [1] });
  });

  test("Set item is not reactive", async () => {
    const obj = { value: 0 };
    const reactiveSet = signal.Set(new Set<{ value: number }>([obj]));
    expect(reactiveSet().values().next().value).toBe(obj);

    const e = spyEffect(() => [...reactiveSet()]);
    e();
    expectSpy(e.spy, 1);

    reactiveSet().values().next().value!.value = 1;
    expectSpy(e.spy, 1, { result: [{ value: 1 }] }); // changed inplace
    expect(reactiveSet().values().next().value).toBe(obj);

    await waitScheduler();
    expectSpy(e.spy, 1, { result: [{ value: 1 }] });
    expect(reactiveSet().values().next().value).toBe(obj);
  });

  test("has(key) only subscribes to that key", async () => {
    const reactiveSet = signal.Set(new Set<number>());

    const e = spyEffect(() => reactiveSet().has(1));
    e();
    expectSpy(e.spy, 1, { result: false });

    // adding a different key must not trigger the effect
    reactiveSet().add(2);
    await waitScheduler();
    expectSpy(e.spy, 1, { result: false });

    reactiveSet().add(1);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: true });

    reactiveSet().delete(2);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: true });

    reactiveSet().delete(1);
    await waitScheduler();
    expectSpy(e.spy, 3, { result: false });
  });

  test("replacing the whole signal still invalidates per-key observers", async () => {
    const reactiveSet = signal.Set(new Set<number>([1]));

    const e = spyEffect(() => reactiveSet().has(1));
    e();
    expectSpy(e.spy, 1, { result: true });

    reactiveSet.set(new Set<number>([2]));
    await waitScheduler();
    expectSpy(e.spy, 2, { result: false });
  });

  test("add or delete item on Set", async () => {
    const reactiveSet = signal.Set(new Set<number>());

    const e = spyEffect(() => [...reactiveSet()]);
    e();
    expectSpy(e.spy, 1);

    reactiveSet().add(1);
    expectSpy(e.spy, 1, { result: [] });

    await waitScheduler();
    expectSpy(e.spy, 2, { result: [1] });

    reactiveSet().add(2);
    expectSpy(e.spy, 2, { result: [1] });

    await waitScheduler();
    expectSpy(e.spy, 3, { result: [1, 2] });

    reactiveSet().delete(1);
    expectSpy(e.spy, 3, { result: [1, 2] });

    await waitScheduler();
    expectSpy(e.spy, 4, { result: [2] });
  });
});

describe("signal atom notifications", () => {
  // Observe only replacement of the collection, never its individual keys.
  function countAtomNotifications(sig: Signal<unknown>): () => number {
    let count = 0;
    immediateEffect(() => {
      sig();
      count++;
    });
    return () => count - 1;
  }

  test("writing in a signal.Array does not notify its atom", () => {
    const reactiveArray = signal.Array<number>([0, 1]);
    const notified = countAtomNotifications(reactiveArray);

    reactiveArray()[2] = 2;
    reactiveArray().push(3);
    reactiveArray().length = 1;
    expect(notified()).toBe(0);
  });

  test("replacing a signal.Array notifies its atom once", () => {
    const reactiveArray = signal.Array<number>([0]);
    const notified = countAtomNotifications(reactiveArray);

    reactiveArray.set([1]);
    expect(notified()).toBe(1);
  });

  test("writing in a signal.Object does not notify its atom", () => {
    const reactiveObject = signal.Object<Record<string, number>>({ a: 1 });
    const notified = countAtomNotifications(reactiveObject);

    reactiveObject().b = 2;
    delete reactiveObject().a;
    expect(notified()).toBe(0);
  });

  test("replacing a signal.Object notifies its atom once", () => {
    const reactiveObject = signal.Object<Record<string, number>>({ a: 1 });
    const notified = countAtomNotifications(reactiveObject);

    reactiveObject.set({ b: 2 });
    expect(notified()).toBe(1);
  });
});

describe("equals option", () => {
  test("custom equals can skip notifications, and the equal value is discarded", async () => {
    const s = signal(1, { equals: (a, b) => Math.abs(a - b) < 2 });
    const e = spyEffect(() => s());
    e();
    expectSpy(e.spy, 1);

    s.set(2); // |1 - 2| < 2: considered equal
    await waitScheduler();
    expectSpy(e.spy, 1);
    expect(s()).toBe(1);

    s.set(5);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 5 });
  });

  test("equals: false notifies even when the value is identical", async () => {
    const obj = { a: 1 };
    const s = signal(obj, { equals: false });
    const e = spyEffect(() => s());
    e();
    expectSpy(e.spy, 1);

    s.set(obj);
    await waitScheduler();
    expectSpy(e.spy, 2);
  });

  test("shallowEqual keeps the previous array when contents are equal", async () => {
    const initial = [1, 2];
    const s = signal(initial, { equals: shallowEqual });
    const e = spyEffect(() => s());
    e();
    expectSpy(e.spy, 1);

    s.set([1, 2]);
    await waitScheduler();
    expectSpy(e.spy, 1);
    expect(s()).toBe(initial);

    s.set([1, 3]);
    await waitScheduler();
    expectSpy(e.spy, 2);
  });

  test("equals is forwarded by collection signals, and only gates set()", async () => {
    const s = signal.Array([1, 2], { equals: shallowEqual });
    const e = spyEffect(() => s().length);
    e();
    expectSpy(e.spy, 1);

    s.set([1, 2]);
    await waitScheduler();
    expectSpy(e.spy, 1);

    // mutations through the proxy are not gated by equals
    s().push(3);
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 3 });
  });

  test("equals on signal.Object", async () => {
    const s = signal.Object({ a: 1 }, { equals: shallowEqual });
    const e = spyEffect(() => s().a);
    e();
    expectSpy(e.spy, 1);

    s.set({ a: 1 });
    await waitScheduler();
    expectSpy(e.spy, 1);

    s.set({ a: 2 });
    await waitScheduler();
    expectSpy(e.spy, 2, { result: 2 });
  });

  test("reads made by a custom equals are not tracked", async () => {
    const other = signal(0);
    const s = signal(1, { equals: (a, b) => (other(), Object.is(a, b)) });
    const trigger = signal(0);

    // set() from inside an effect: equals runs while tracking is active, and
    // its read of `other` must not subscribe the effect
    const e = spyEffect(() => {
      trigger();
      s.set(1);
    });
    e();
    expectSpy(e.spy, 1);

    other.set(5);
    await waitScheduler();
    expectSpy(e.spy, 1);
  });
});

test("array snapshots preserve receiver, shallow identity, and frozen entries", () => {
  const item = { id: 1 };
  const raw = [item, item];
  const deep = proxy(raw);
  const shallow = signal.Array(raw)();
  Object.defineProperty(raw, 0, {
    get() {
      expect(this === deep || this === shallow).toBe(true);
      return item;
    },
  });
  Object.defineProperty(raw, 1, { value: item, writable: false, configurable: false });
  expect(snapshotArray(deep)![0]).toBe(deep[0]);
  expect(snapshotArray(deep)![1]).toBe(item);
  expect(snapshotArray(shallow)![0]).toBe(item);
});
