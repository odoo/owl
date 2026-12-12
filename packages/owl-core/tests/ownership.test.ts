import {
  computed,
  effect,
  immediateEffect,
  onCleanup,
  Scope,
  signal,
  untrack,
  useListener,
  useScope,
} from "../src";

test("a scope closes before cleanup and finishes destruction afterwards", () => {
  const scope = new Scope({});
  const states: boolean[] = [];
  scope.onDestroy(() => {
    states.push(scope.abortSignal.aborted, scope.isDestroyed());
    scope.destroy();
  });
  scope.destroy();
  expect(states).toEqual([true, false]);
  expect(scope.isDestroyed()).toBe(true);
  expect(scope.abortSignal.aborted).toBe(true);
  expect(() => scope.run(() => {})).toThrow(/destroyed scope/);
});

test("a scope owns effects, including queued work and cleanup of the last run", async () => {
  const scope = new Scope({});
  const value = signal(0);
  const steps: string[] = [];
  scope.run(() => {
    onCleanup(() => steps.push("scope"));
    effect(() => {
      const v = value();
      steps.push("run " + v);
      onCleanup(() => steps.push("first " + v));
      effect(() => () => steps.push("child " + v));
      return () => steps.push("last " + v);
    });
  });
  value.set(1);
  await Promise.resolve();
  value.set(2);
  scope.destroy();
  scope.destroy();
  await Promise.resolve();
  expect(steps).toEqual([
    "run 0",
    "last 0",
    "child 0",
    "first 0",
    "run 1",
    "last 1",
    "child 1",
    "first 1",
    "scope",
  ]);
});

test("throwing cleanup releases siblings and restores tracking and ownership", () => {
  const source = signal(0);
  const key = signal(0);
  const child = vi.fn();
  const outer = vi.fn();
  const cleanup = vi.fn();
  const dispose = effect(() => {
    immediateEffect(() => child(source()));
    onCleanup(() => {
      throw new Error("broken");
    });
  });
  const stop = immediateEffect(() => {
    if (!outer.mock.calls.length) expect(dispose).toThrow("broken");
    outer(key());
    onCleanup(cleanup);
  });
  dispose();
  source.set(1);
  key.set(1);
  expect(child).toHaveBeenCalledTimes(1);
  expect(outer).toHaveBeenCalledTimes(2);
  stop();
  expect(cleanup).toHaveBeenCalledTimes(2);
});

test("a scope explicitly entered within an effect owns its own resources", () => {
  const scope = new Scope({});
  const cleanup = vi.fn();
  const stop = effect(() => {
    scope.run(() => effect(() => cleanup));
  });
  stop();
  expect(cleanup).not.toHaveBeenCalled();
  scope.destroy();
  expect(cleanup).toHaveBeenCalledTimes(1);
});

test("computed cannot acquire resources, including inside untrack", () => {
  const target = new EventTarget();
  const callback = vi.fn();
  const scope = new Scope({});
  scope.run(() => {
    for (const acquire of [
      () => effect(callback),
      () => immediateEffect(callback),
      () => onCleanup(callback),
      () => useListener(target, "event", callback),
      () => scope.run(callback),
      () => scope.onDestroy(callback),
    ]) {
      expect(computed(() => untrack(acquire))).toThrow("inside a computed getter");
      expect(useScope()).toBe(scope);
    }
    expect(computed(() => computed(() => 42)())()).toBe(42);
  });
  target.dispatchEvent(new Event("event"));
  scope.destroy();
  expect(callback).not.toHaveBeenCalled();
});

test("failed setup releases effects and registered resources", () => {
  const scope = new Scope({});
  const cleanup = vi.fn();
  class Broken {
    setup() {
      effect(() => cleanup);
      throw new Error("setup");
    }
  }
  expect(() => scope.provide([Broken])).toThrow("setup");
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(() => useScope()).toThrow("No active scope");
});

test("ownership ends at the first await", async () => {
  const scope = new Scope({});
  await scope.run(async () => {
    await Promise.resolve();
    expect(() => onCleanup(() => {})).toThrow("No active scope");
  });
  scope.destroy();
});

test("an effect releases untracked local computed values without disconnecting shared ones", () => {
  const source = signal(0);
  const local = vi.fn(() => source());
  const shared = vi.fn(() => source());
  let read!: () => number;
  let borrowed!: () => void;
  const stop = effect(() => {
    read = computed(local);
    untrack(read);
    const value = computed(shared);
    borrowed = new Scope({}).run(() => immediateEffect(() => value()));
  });
  stop();
  read();
  expect(local).toHaveBeenCalledTimes(2);
  source.set(1);
  expect(shared).toHaveBeenCalledTimes(2);
  borrowed();
});
