import { computed, immediateEffect, effect, proxy, signal } from "../src";
import { atomSymbol, ComputationAtom, ComputationFlags } from "../src/computations";
import { expectSpy, waitScheduler } from "./helpers";

describe("immediateEffect", () => {
  test("an immediate effect that throws does not stop the other effects", () => {
    class TestError extends Error {
      override name = "TestError";
    }
    const s = signal(0);
    const first: number[] = [];
    const second: number[] = [];
    immediateEffect(() => {
      first.push(s());
      if (s() === 1) {
        throw new TestError("one");
      }
    });
    immediateEffect(() => {
      second.push(s());
    });
    expect(() => s.set(1)).toThrow("one");
    s.set(2);
    expect(first).toEqual([0, 1, 2]);
    expect(second).toEqual([0, 1, 2]);
  });

  test("an immediate effect that throws on a new key does not stop the notification of the key", async () => {
    const p = proxy({} as Record<string, number>);
    const seen: (number | undefined)[] = [];
    immediateEffect(() => {
      if (Object.keys(p).length === 1) {
        throw new Error("keys");
      }
    });
    effect(() => {
      seen.push(p.a);
    });
    expect(() => (p.a = 1)).toThrow("keys");
    await waitScheduler();
    expect(seen).toEqual([undefined, 1]);
  });

  test("an immediate effect that throws on an array length does not stop the notification of the dropped indices", async () => {
    const p = proxy([1, 2]);
    const seen: (number | undefined)[] = [];
    immediateEffect(() => {
      if (p.length === 0) {
        throw new Error("length");
      }
    });
    effect(() => {
      seen.push(p[1]);
    });
    expect(() => (p.length = 0)).toThrow("length");
    await waitScheduler();
    expect(seen).toEqual([2, undefined]);
  });

  test("an immediate effect that throws on clear does not stop the notification of the keys", async () => {
    const p = proxy(new Map([["a", 1]]));
    const seen: (number | undefined)[] = [];
    immediateEffect(() => {
      if (p.size === 0) {
        throw new Error("clear");
      }
    });
    effect(() => {
      seen.push(p.get("a"));
    });
    expect(() => p.clear()).toThrow("clear");
    await waitScheduler();
    expect(seen).toEqual([1, undefined]);
  });

  test("an immediate effect that throws on a deleted key does not stop the notification of the key", async () => {
    const p = proxy({ a: 1 } as Record<string, number>);
    const seen: (number | undefined)[] = [];
    immediateEffect(() => {
      if (Object.keys(p).length === 0) {
        throw new Error("keys");
      }
    });
    effect(() => {
      seen.push(p.a);
    });
    expect(() => delete p.a).toThrow("keys");
    await waitScheduler();
    expect(seen).toEqual([1, undefined]);
  });

  test("an immediate effect that throws on a new key of a Map does not stop the notification of the key", async () => {
    const p = proxy(new Map<string, number>());
    const seen: (number | undefined)[] = [];
    immediateEffect(() => {
      if (p.size === 1) {
        throw new Error("size");
      }
    });
    effect(() => {
      seen.push(p.get("a"));
    });
    expect(() => p.set("a", 1)).toThrow("size");
    await waitScheduler();
    expect(seen).toEqual([undefined, 1]);
  });

  test("an immediate effect that throws on a new key of a Set does not stop the notification of the key", async () => {
    const p = proxy(new Set<string>());
    const seen: boolean[] = [];
    immediateEffect(() => {
      if (p.size === 1) {
        throw new Error("size");
      }
    });
    effect(() => {
      seen.push(p.has("a"));
    });
    expect(() => p.add("a")).toThrow("size");
    await waitScheduler();
    expect(seen).toEqual([false, true]);
  });

  test("immediateEffect runs directly", () => {
    const spy = vi.fn();
    immediateEffect(() => {
      spy();
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test("immediateEffect reruns immediately when dependency changes", () => {
    const state = proxy({ a: 1 });
    const spy = vi.fn();
    immediateEffect(() => spy(state.a));
    expectSpy(spy, 1, { args: [1] });
    state.a = 2;
    expectSpy(spy, 2, { args: [2] });
    state.a = 3;
    expectSpy(spy, 3, { args: [3] });
  });

  test("regular effect still runs in microtick", async () => {
    const state = proxy({ a: 1 });
    const spy = vi.fn();
    effect(() => spy(state.a));
    expectSpy(spy, 1, { args: [1] });
    state.a = 2;
    expectSpy(spy, 1, { args: [1] });
    await waitScheduler();
    expectSpy(spy, 2, { args: [2] });
  });

  test("immediateEffect with signal", () => {
    const s = signal(1);
    const spy = vi.fn();
    immediateEffect(() => spy(s()));
    expectSpy(spy, 1, { args: [1] });
    s.set(2);
    expectSpy(spy, 2, { args: [2] });
    s.set(3);
    expectSpy(spy, 3, { args: [3] });
  });

  test("immediateEffect keeps synchronous timing through a computed", () => {
    const s = signal(1);
    const double = computed(() => s() * 2);
    const spy = vi.fn();
    immediateEffect(() => spy(double()));
    expectSpy(spy, 1, { args: [2] });
    s.set(2);
    expectSpy(spy, 2, { args: [4] });
    s.set(3);
    expectSpy(spy, 3, { args: [6] });
  });

  test("computed dependency does not degrade a direct dependency to batched", () => {
    const a = signal(1);
    const b = signal(10);
    const isPositive = computed(() => a() > 0);
    const spy = vi.fn();
    immediateEffect(() => spy(isPositive(), b()));
    expectSpy(spy, 1, { args: [true, 10] });
    // Write reaching the effect through the computed: must not leave the
    // effect parked in the batched queue...
    a.set(-1);
    expectSpy(spy, 2, { args: [false, 10] });
    // ...nor with a non-EXECUTED state that would make onWriteAtom skip
    // scheduling this later direct write in the same task.
    b.set(20);
    expectSpy(spy, 3, { args: [false, 20] });
  });

  test("immediateEffect does not rerun when a computed dependency recomputes to an equal value", () => {
    const a = signal(1);
    const isPositive = computed(() => a() > 0);
    const spy = vi.fn();
    immediateEffect(() => spy(isPositive()));
    expectSpy(spy, 1, { args: [true] });
    a.set(2);
    expectSpy(spy, 1, { args: [true] });
    a.set(-1);
    expectSpy(spy, 2, { args: [false] });
  });

  test("immediateEffect should unsubscribe previous dependencies", () => {
    const state = proxy({ a: 1, b: 10, c: 100 });
    const spy = vi.fn();
    immediateEffect(() => {
      if (state.a === 1) {
        spy(state.b);
      } else {
        spy(state.c);
      }
    });
    expectSpy(spy, 1, { args: [10] });
    state.b = 20;
    expectSpy(spy, 2, { args: [20] });
    state.a = 2;
    expectSpy(spy, 3, { args: [100] });
    state.b = 30;
    expectSpy(spy, 3, { args: [100] });
    state.c = 200;
    expectSpy(spy, 4, { args: [200] });
  });

  test("immediateEffect should not run if dependencies do not change", () => {
    const state = proxy({ a: 1 });
    const spy = vi.fn();
    immediateEffect(() => {
      spy(state.a);
    });
    expectSpy(spy, 1, { args: [1] });
    state.a = 1;
    expectSpy(spy, 1, { args: [1] });
    state.a = 2;
    expectSpy(spy, 2, { args: [2] });
  });

  test("immediateEffect should call cleanup function", () => {
    const state = proxy({ a: 1 });
    const spy = vi.fn();
    const cleanup = vi.fn();
    immediateEffect(() => {
      spy(state.a);
      return cleanup;
    });
    expectSpy(spy, 1, { args: [1] });
    expect(cleanup).toHaveBeenCalledTimes(0);
    state.a = 2;
    expectSpy(spy, 2, { args: [2] });
    expect(cleanup).toHaveBeenCalledTimes(1);
    state.a = 3;
    expectSpy(spy, 3, { args: [3] });
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  test("immediateEffect should be able to unsubscribe", () => {
    const state = proxy({ a: 1 });
    const spy = vi.fn();
    const unsubscribe = immediateEffect(() => {
      spy(state.a);
    });
    expectSpy(spy, 1, { args: [1] });
    state.a = 2;
    expectSpy(spy, 2, { args: [2] });
    unsubscribe();
    state.a = 3;
    expectSpy(spy, 2, { args: [2] });
  });

  test("immediateEffect and effect can coexist", async () => {
    const state = proxy({ a: 1 });
    const immediateSpy = vi.fn();
    const batchedSpy = vi.fn();

    immediateEffect(() => immediateSpy(state.a));
    effect(() => batchedSpy(state.a));

    expectSpy(immediateSpy, 1, { args: [1] });
    expectSpy(batchedSpy, 1, { args: [1] });

    state.a = 2;

    expectSpy(immediateSpy, 2, { args: [2] });
    expectSpy(batchedSpy, 1, { args: [1] });

    await waitScheduler();

    expectSpy(batchedSpy, 2, { args: [2] });
  });

  test("a write inside an immediateEffect runs the dependent immediateEffect synchronously", () => {
    const a = signal(1);
    const b = signal(0);
    const spyB = vi.fn();
    immediateEffect(() => spyB(b()));
    immediateEffect(() => b.set(a() * 10));
    expectSpy(spyB, 2, { args: [10] });
    a.set(2);
    expectSpy(spyB, 3, { args: [20] });
  });

  test("an immediateEffect invalidated twice in one flush runs once", () => {
    const s = signal(1);
    const t = signal(0);
    const spy = vi.fn();
    // Both effects are queued by the write to `s`. The first one writes `t`,
    // which the second one also reads: the second one must not run twice.
    immediateEffect(() => {
      s();
      t.set(t() + 1);
    });
    immediateEffect(() => spy(s(), t()));
    expectSpy(spy, 1, { args: [1, 1] });
    s.set(2);
    expectSpy(spy, 2, { args: [2, 2] });
  });

  test("an immediateEffect reading a new key and its value runs once per write", () => {
    const p = proxy({} as Record<string, number>);
    const value = computed(() => p.a);
    const seen: [number, number | undefined][] = [];
    immediateEffect(() => {
      seen.push([Object.keys(p).length, value()]);
    });
    p.a = 1;
    expect(seen).toEqual([
      [0, undefined],
      [1, 1],
    ]);
  });

  test("an immediateEffect disposed by an earlier one in the same flush does not run", () => {
    const s = signal(1);
    const spy = vi.fn();
    let dispose: () => void;
    immediateEffect(() => {
      if (s() === 2) {
        dispose();
      }
    });
    dispose = immediateEffect(() => spy(s()));
    expectSpy(spy, 1, { args: [1] });
    s.set(2);
    expectSpy(spy, 1, { args: [1] });
    s.set(3);
    expectSpy(spy, 1, { args: [1] });
  });

  test("an error thrown by an immediateEffect surfaces from the write", () => {
    const s = signal(1);
    immediateEffect(() => {
      if (s() === 2) {
        throw new Error("boom");
      }
    });
    expect(() => s.set(2)).toThrow("boom");
  });

  test("push reruns an immediateEffect reading length once", () => {
    const state = proxy([1, 2]);
    const spy = vi.fn();
    immediateEffect(() => spy(state.length));
    expectSpy(spy, 1, { args: [2] });
    state.push(3);
    expectSpy(spy, 2, { args: [3] });
  });

  test("push notifies length before an immediateEffect throws on the new index", () => {
    const state = proxy([1, 2]);
    const spy = vi.fn();
    immediateEffect(() => spy(state.length));
    immediateEffect(() => {
      if (state[2] === 3) {
        throw new Error("boom");
      }
    });
    expect(() => state.push(3)).toThrow("boom");
    expectSpy(spy, 2, { args: [3] });
  });

  describe("nested immediateEffects", () => {
    test("should track correctly", () => {
      const state = proxy({ a: 1, b: 10 });
      const spy1 = vi.fn();
      const spy2 = vi.fn();
      immediateEffect(() => {
        spy1(state.a);
        if (state.a === 1) {
          immediateEffect(() => {
            spy2(state.b);
          });
        }
      });
      expectSpy(spy1, 1, { args: [1] });
      expectSpy(spy2, 1, { args: [10] });
      state.b = 20;
      expectSpy(spy1, 1, { args: [1] });
      expectSpy(spy2, 2, { args: [20] });
      state.a = 2;
      expectSpy(spy1, 2, { args: [2] });
      expectSpy(spy2, 2, { args: [20] });
      state.b = 30;
      expectSpy(spy1, 2, { args: [2] });
      expectSpy(spy2, 2, { args: [20] });
    });

    test("an immediateEffect nested in an effect is disposed when the parent re-runs", async () => {
      const a = signal(1);
      const b = signal(10);
      const spy = vi.fn();
      effect(() => {
        a();
        immediateEffect(() => spy(b()));
      });
      expectSpy(spy, 1, { args: [10] });
      b.set(20);
      expectSpy(spy, 2, { args: [20] });
      a.set(2);
      await waitScheduler();
      // the parent re-ran and created a fresh child
      expectSpy(spy, 3, { args: [20] });
      b.set(30);
      // only the fresh child reacts
      expectSpy(spy, 4, { args: [30] });
    });
  });

  test("an unchanged computed read by an immediate effect does not notify", async () => {
    const s = signal(1);
    const isPositive = computed(() => s() > 0);
    const spy = vi.fn();
    immediateEffect(() => spy(isPositive()));
    const label = computed(() => (isPositive() ? "positive" : "negative"));
    const labels: string[] = [];
    effect(() => {
      labels.push(label());
    });
    const labelAtom = (label as any)[atomSymbol] as ComputationAtom;
    s.set(2);
    expect(labelAtom.flags & ComputationFlags.STATE_MASK).toBe(ComputationFlags.EXECUTED);
    expectSpy(spy, 1, { args: [true] });
    s.set(-1);
    expectSpy(spy, 2, { args: [false] });
    await waitScheduler();
    expect(labels).toEqual(["positive", "negative"]);
  });

  test("a computed is lazy again once no immediate effect reads it", () => {
    const s = signal(1);
    const getter = vi.fn(() => s() > 0);
    const isPositive = computed(getter);
    const dispose = immediateEffect(() => {
      isPositive();
      isPositive();
    });
    s.set(2);
    expectSpy(getter, 2);
    dispose();
    s.set(3);
    expectSpy(getter, 2);
  });

  test("a changing computed read by an immediate effect runs its getter once per write", () => {
    const s = signal(0);
    const getter = vi.fn(() => s() * 2);
    const double = computed(getter);
    immediateEffect(() => double());
    s.set(1);
    s.set(2);
    expectSpy(getter, 3);
  });

  test("a computed reading below another changing computed runs its getter once per write", () => {
    const s = signal(0);
    const double = computed(() => s() * 2);
    const doublePlusOne = computed(() => double() + 1);
    const getter = vi.fn(() => s() + doublePlusOne());
    const sum = computed(getter);
    const sums: number[] = [];
    immediateEffect(() => sums.push(sum()));
    immediateEffect(() => double());
    s.set(1);
    expect(sums).toEqual([1, 4]);
    expectSpy(getter, 2);
  });

  test("an immediate effect writing the source of a changing computed leaves it fresh", () => {
    const s = signal(0);
    const double = computed(() => s() * 2);
    immediateEffect(() => {
      if (double() === 2) {
        s.set(2);
      }
    });
    s.set(1);
    expect(s()).toBe(2);
    expect(double()).toBe(4);
  });

  test("a throwing immediate effect does not leave a changing computed stale", () => {
    class TestError extends Error {
      override name = "TestError";
    }
    const s = signal(0);
    const double = computed(() => s() * 2);
    immediateEffect(() => {
      if (s() === 1) {
        throw new TestError("one");
      }
    });
    immediateEffect(() => {
      if (s() !== 1) {
        double();
      }
    });
    expect(() => s.set(1)).toThrow("one");
    expect(double()).toBe(2);
  });

  test("two computeds read by immediate effects change in one write without a glitch", () => {
    const s = signal(15);
    const isLarge = computed(() => s() > 10);
    const isPositive = computed(() => s() > 0);
    const sign = computed(() => (isPositive() ? "+" : "-"));
    const log: any[] = [];
    immediateEffect(() => log.push([s(), isLarge(), sign()]));
    immediateEffect(() => isPositive());
    s.set(-1);
    expect(log).toEqual([
      [15, true, "+"],
      [-1, false, "-"],
    ]);
  });

  test("an unchanged computed read by an immediate effect still disposes its unread readers", async () => {
    const s = signal(1);
    const isPositive = computed(() => s() > 0);
    immediateEffect(() => isPositive());
    const label = computed(() => (isPositive() ? "positive" : "negative"));
    label();
    const isPositiveAtom = (isPositive as any)[atomSymbol] as ComputationAtom;
    const labelAtom = (label as any)[atomSymbol] as ComputationAtom;
    expect(isPositiveAtom.observers.has(labelAtom)).toBe(true);
    s.set(2);
    await waitScheduler();
    expect(isPositiveAtom.observers.has(labelAtom)).toBe(false);
  });

  test("an unchanged computed read by an immediate effect disposes a reader an effect dropped", async () => {
    const s = signal(1);
    const isShown = signal(true);
    const isPositive = computed(() => s() > 0);
    immediateEffect(() => isPositive());
    const label = computed(() => (isPositive() ? "positive" : "negative"));
    effect(() => {
      if (isShown()) {
        label();
      }
    });
    await waitScheduler();
    isShown.set(false);
    await waitScheduler();
    const isPositiveAtom = (isPositive as any)[atomSymbol] as ComputationAtom;
    const labelAtom = (label as any)[atomSymbol] as ComputationAtom;
    expect(isPositiveAtom.observers.has(labelAtom)).toBe(true);
    s.set(2);
    await waitScheduler();
    expect(isPositiveAtom.observers.has(labelAtom)).toBe(false);
  });

  test("an unchanged computed read by an immediate effect disposes a chain of unread readers", async () => {
    const s = signal(1);
    const isPositive = computed(() => s() > 0);
    immediateEffect(() => isPositive());
    const label = computed(() => (isPositive() ? "positive" : "negative"));
    const upperLabel = computed(() => label().toUpperCase());
    upperLabel();
    const isPositiveAtom = (isPositive as any)[atomSymbol] as ComputationAtom;
    const labelAtom = (label as any)[atomSymbol] as ComputationAtom;
    const upperLabelAtom = (upperLabel as any)[atomSymbol] as ComputationAtom;
    expect(isPositiveAtom.observers.has(labelAtom)).toBe(true);
    expect(labelAtom.observers.has(upperLabelAtom)).toBe(true);
    s.set(2);
    await waitScheduler();
    expect(isPositiveAtom.observers.has(labelAtom)).toBe(false);
    expect(labelAtom.observers.has(upperLabelAtom)).toBe(false);
  });

  test("a computed over a new proxy key runs its getter once per write", () => {
    const p = proxy({} as Record<string, number>);
    const getter = vi.fn(() => Object.keys(p).length + (p.a ?? 0));
    const total = computed(getter);
    immediateEffect(() => total());
    p.a = 1;
    expectSpy(getter, 2);
  });

  for (const isSyncFirst of [true, false]) {
    test(`a computed reverted in its write runs its readers once, sync first: ${isSyncFirst}`, async () => {
      const draft = signal("a");
      const saved = signal("a");
      const isDirty = computed(() => draft() !== saved());
      const immediateValues: boolean[] = [];
      const values: boolean[] = [];
      const sync = () => immediateEffect(() => saved.set(draft()));
      if (isSyncFirst) {
        sync();
      }
      immediateEffect(() => immediateValues.push(isDirty()));
      effect(() => values.push(isDirty()));
      if (!isSyncFirst) {
        sync();
      }
      await waitScheduler();
      immediateValues.length = 0;
      values.length = 0;
      draft.set("b");
      await waitScheduler();
      expect(immediateValues).toEqual([false]);
      expect(values).toEqual([false]);
    });
  }

  test("immediate effects behind a computed run after the direct readers, in computed order", () => {
    const s = signal(1);
    const double = computed(() => s() * 2);
    const triple = computed(() => s() * 3);
    const log: string[] = [];
    immediateEffect(() => log.push(`double ${double()}`));
    immediateEffect(() => log.push(`triple ${triple()}`));
    immediateEffect(() => log.push(`s ${s()}`));
    log.length = 0;
    s.set(2);
    expect(log).toEqual(["s 2", "double 4", "triple 6"]);
  });
});
