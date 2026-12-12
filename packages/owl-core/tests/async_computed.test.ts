import {
  computed,
  effect,
  getAbortSignal,
  immediateEffect,
  onCleanup,
  OwlError,
  signal,
  untrack,
} from "../src";
import { waitScheduler } from "./helpers";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("a chain starts lazily and resumes as each input becomes available", async () => {
  const first = deferred<{ name: string; company: number }>();
  const second = deferred<string>();
  const fetchUser = vi.fn(() => first.promise);
  const fetchCompany = vi.fn((_id: number) => second.promise);
  const user = computed(fetchUser);
  const company = computed(() => fetchCompany(user().company));
  const title = computed(() => user().name + " at " + company());
  expect(fetchUser).not.toHaveBeenCalled();
  const log = vi.fn();
  const stop = effect(() => log(title()));
  expect(fetchUser).toHaveBeenCalledTimes(1);
  expect(fetchCompany).not.toHaveBeenCalled();
  first.resolve({ name: "Ada", company: 42 });
  await waitScheduler();
  expect(fetchCompany).toHaveBeenCalledWith(42);
  expect(log).not.toHaveBeenCalled();
  second.resolve("Odoo");
  await waitScheduler();
  expect(log.mock.calls).toEqual([["Ada at Odoo"]]);
  stop();
});

test("async getters cannot lose a wakeup when a pending read becomes a rejection", async () => {
  const user = computed(() => Promise.resolve(21));
  const result = computed(async () => user() * 2);
  const log = vi.fn();
  const stop = effect(() => log(result()));
  await waitScheduler();
  await waitScheduler();
  expect(log.mock.calls).toEqual([[42]]);
  stop();
});

test("refresh cannot combine a new id with a previous result, even if the answer is equal", async () => {
  const id = signal(0);
  const requests = [deferred<string>(), deferred<string>()];
  const name = computed(() => requests[id()].promise);
  const log = vi.fn();
  const stop = effect(() => log(id(), name()));
  requests[0].resolve("Ada");
  await waitScheduler();
  id.set(1);
  await waitScheduler();
  expect(log.mock.calls).toEqual([[0, "Ada"]]);
  requests[1].resolve("Ada");
  await waitScheduler();
  expect(log.mock.calls).toEqual([
    [0, "Ada"],
    [1, "Ada"],
  ]);
  stop();
});

test("an obsolete fulfillment or rejection cannot publish, including A to B to A", async () => {
  const id = signal("a");
  const requests: ReturnType<typeof deferred<string>>[] = [];
  const signals: AbortSignal[] = [];
  const record = computed(() => {
    id();
    signals.push(getAbortSignal());
    requests.push(deferred<string>());
    return requests.at(-1)!.promise;
  });
  const log = vi.fn();
  const stop = effect(() => log(record()));
  id.set("ignored");
  expect(signals[0].aborted).toBe(true);
  id.set("b");
  await waitScheduler();
  id.set("a");
  await waitScheduler();
  expect(requests).toHaveLength(3);
  requests[2].resolve("fresh");
  await waitScheduler();
  requests[0].reject(new Error("obsolete"));
  requests[1].resolve("stale");
  await waitScheduler();
  expect(log.mock.calls).toEqual([["fresh"]]);
  expect(record()).toBe("fresh");
  stop();
});

test("settlement checks indirect invalidation before the scheduled flush", async () => {
  const raw = signal(1);
  const id = computed(() => raw() % 2);
  const requests = [deferred<string>(), deferred<string>()];
  const user = computed(() => requests[id()].promise);
  const log = vi.fn();
  const stop = immediateEffect(() => log(user()));
  requests[1].resolve("old");
  raw.set(2);
  await waitScheduler();
  expect(log).not.toHaveBeenCalled();
  requests[0].resolve("current");
  raw.set(4);
  await waitScheduler();
  expect(log.mock.calls).toEqual([["current"]]);
  stop();
});

test("a shared request survives until its last reader leaves, even via another computed", async () => {
  const enabled = signal(true);
  let abort!: AbortSignal;
  const source = computed(() => {
    abort = getAbortSignal();
    return new Promise<number>(() => {});
  });
  const doubled = computed(() => source() * 2);
  const stop1 = effect(() => source());
  const stop2 = effect(() => enabled() && doubled());
  stop1();
  expect(abort.aborted).toBe(false);
  enabled.set(false);
  await waitScheduler();
  expect(abort.aborted).toBe(true);
  stop2();
});

test("rejection is a real error and a new run can recover", async () => {
  const retry = signal(false);
  const failure = new Error("failed");
  const request = deferred<number>();
  const result = computed(() => (retry() ? 42 : request.promise));
  const log = vi.fn();
  const stop = effect(() => {
    try {
      log(result());
    } catch (e) {
      if (e !== failure) throw e;
      log(e);
    }
  });
  request.reject(failure);
  await waitScheduler();
  expect(result).toThrow(failure);
  retry.set(true);
  await waitScheduler();
  expect(log.mock.calls).toEqual([[failure], [42]]);
  stop();
});

test("a suspended effect releases partial work before retrying", async () => {
  const request = deferred<number>();
  const result = computed(() => request.promise);
  const cleanup = vi.fn();
  const stop = effect(() => {
    onCleanup(cleanup);
    result();
  });
  expect(cleanup).toHaveBeenCalledTimes(1);
  request.resolve(42);
  await waitScheduler();
  stop();
  expect(cleanup).toHaveBeenCalledTimes(2);
});

test("pending reads outside tracking never leak the suspension token", async () => {
  const result = computed(async () => 42);
  expect(result).toThrow(OwlError);
  expect(() => effect(() => untrack(result))).toThrow("pending computed");
  await waitScheduler();
  expect(result()).toBe(42);
});

test("reads after await do not subscribe the getter", async () => {
  const input = signal(1);
  const result = computed(async () => {
    await Promise.resolve();
    return input();
  });
  const log = vi.fn();
  const stop = effect(() => log(result()));
  await waitScheduler();
  input.set(2);
  await waitScheduler();
  expect(log.mock.calls).toEqual([[1]]);
  stop();
});

test("a broad catch in a getter cannot publish a placeholder while waiting", async () => {
  const request = deferred<number>();
  const result = computed(() => request.promise);
  const wrapped = computed(() => {
    try {
      return result();
    } catch {
      return -1;
    }
  });
  const log = vi.fn();
  const stop = effect(() => log(wrapped()));
  expect(log).not.toHaveBeenCalled();
  request.resolve(42);
  await waitScheduler();
  expect(log.mock.calls).toEqual([[42]]);
  stop();
});

test("a fresh direct read survives cleanup queued for an obsolete request", async () => {
  const id = signal(0);
  const requests = [deferred<number>(), deferred<number>()];
  const result = computed(() => requests[id()].promise);
  expect(result).toThrow(OwlError);
  id.set(1);
  expect(result).toThrow(OwlError);
  requests[1].resolve(42);
  await waitScheduler();
  expect(result()).toBe(42);
});

test("independent effects start requests together and dispose them separately", async () => {
  const fetchA = vi.fn(async () => 1);
  const fetchB = vi.fn(async () => 2);
  const a = computed(fetchA);
  const b = computed(fetchB);
  const log = vi.fn();
  const stopA = effect(() => log(a()));
  const stopB = effect(() => log(b()));
  expect(fetchA).toHaveBeenCalledTimes(1);
  expect(fetchB).toHaveBeenCalledTimes(1);
  stopA();
  await waitScheduler();
  expect(log.mock.calls).toEqual([[2]]);
  stopB();
});

test("two runs returning the same promise still publish only once", async () => {
  const request = deferred<number>();
  const result = computed(() => request.promise);
  const log = vi.fn();
  const stop = immediateEffect(() => log(result()));
  signal.trigger(result);
  request.resolve(42);
  await waitScheduler();
  expect(log.mock.calls).toEqual([[42]]);
  stop();
});

test.each([effect, immediateEffect])(
  "%s cleans up an async callback as soon as it suspends",
  async (watch) => {
    const request = deferred<number>();
    const result = computed(() => request.promise);
    const events: (string | number)[] = [];
    const stop = watch(async () => {
      onCleanup(() => events.push("released"));
      events.push(result());
    });
    expect(events).toEqual(["released"]);
    request.resolve(42);
    await waitScheduler();
    expect(events).toEqual(["released", 42]);
    stop();
    expect(events).toEqual(["released", 42, "released"]);
  }
);

test("a stopped async effect ignores late failures and cancels its last pending read", async () => {
  let abort!: AbortSignal;
  const result = computed(() => {
    abort = getAbortSignal();
    return new Promise<number>(() => {});
  });
  const failure = deferred<void>();
  const stop = effect(async () => result());
  const stopOther = effect(async () => await failure.promise);
  stop();
  stopOther();
  expect(abort.aborted).toBe(true);
  failure.reject(new Error("obsolete"));
  await waitScheduler();
});
