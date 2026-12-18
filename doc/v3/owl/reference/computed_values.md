# Computed Values

A computed value is a lazily-evaluated derived value. It tracks its dependencies
automatically and only recomputes when accessed and at least one dependency has
changed:

```js
const s1 = signal(3);
const s2 = signal(5);
const d1 = computed(() => 2 * s1());
const d2 = computed(() => d1() + s2());

d1(); // evaluates the function, returns 6
d2(); // evaluates d2, does not reevaluate d1, returns 11
d2(); // returns cached result immediately
s2.set(6);
d2(); // evaluates d2, does not reevaluate d1, returns 12
```

Dependency tracking is dynamic: only the values read during the **last**
evaluation are tracked. If a branch is not taken, the values it would have
read are not subscribed to.

A computed value is read-only by default: calling `.set()` throws an
`OwlError`. To make it writable, provide a `set` option (see below).

Like a signal, a computed value has a
[`peek()`](signals.md#reading-without-subscribing) method, which returns the
value without subscribing to it. It still recomputes the value first if a
dependency changed.

Computed values build on [signals](signals.md) and other reactive reads. See
[Reactivity](reactivity.md) for the bigger picture.

## Writable Computed

It is possible to provide a custom `set` function to make a computed value
writable:

```js
const s = signal(3);
const triple = computed(() => 3 * s(), {
  set: (value) => s.set(value / 3),
});

triple(); // returns 9
triple.set(6); // sets s to 2
s(); // returns 2
triple(); // returns 6
```

## Custom Equality

After a recompute, a computed value notifies its observers only when the new
result differs from the previous one (`Object.is` by default). A getter that
builds a fresh object on every run therefore always notifies, even when the
contents are identical:

```js
const todos = proxy([...]);
const visible = computed(() => todos.filter((t) => !t.done));
```

Here, adding a `done` todo recomputes `visible` to a new array with the same
contents — and everything reading `visible()` re-runs for nothing. The
`equals` option replaces the comparison:

```js
const visible = computed(() => todos.filter((t) => !t.done), {
  equals: shallowEqual,
});
```

With [`shallowEqual`](utils.md#shallowequal), an equal result stops the
propagation right there: observers are not notified, and `visible()` keeps
returning the previous array (stable identity). Dependents further down the
graph are not even recomputed.

Passing `equals: false` disables the comparison entirely: every recompute
notifies, even when the result is identical. This can be useful when the
getter returns a value that is mutated in place.

The comparison is skipped on the very first evaluation: a custom `equals`
never receives the initial `undefined`.

`asyncComputed` (below) accepts the same option for its resolved value: a
fetch resolving to an equal value does not notify. Note that there, the
previous value _can_ be `undefined` when no `initial` is given.

## Keeping an Unobserved Computed Value Alive

When nothing observes a computed value (no effect, component or other computed
value), the next write to one of its sources detaches it and drops its cache.
This way, a long-lived signal does not retain a discarded computed value. The
cost: a computed value only read on demand (in an event handler for example)
recomputes after each write, even when its result did not change.

With `keepAlive`, it keeps its cache, and the cache of the computed values it
reads, until the [scope](scope.md) it was created in is destroyed. Outside of
a scope, the option is ignored.

```js
const total = computed(() => expensiveSum(lines()));
const label = computed(() => `${title()}: ${total()}`, { keepAlive: true });

label();
title.set("Order");
// later, in an event handler:
label(); // recomputes label only: without keepAlive, total recomputes too
```

## Manual Invalidation

A computed value only tracks reactive reads. If its getter also depends on
something Owl cannot observe (`Date.now()`, `localStorage`, a third-party
object), call [`signal.trigger`](signals.md#manual-trigger) on it when that
input changes:

```js
const isLate = computed(() => Date.now() > deadline());

setInterval(() => signal.trigger(isLate), 1000);
```

The computed value is invalidated as if one of its sources had changed: it
recomputes on its next read, and its observers are notified only if the result
differs (see [Custom Equality](#custom-equality)). So if the getter returns the
same object after it was mutated in place, the computed value needs
`equals: false` for the trigger to reach its observers.

## Async Computed Values

> **Experimental.** `asyncComputed` is still shaking out; the exact API
> (option names, method surface, cancellation semantics) is subject to
> change in future versions. Use with that caveat in mind.

An `asyncComputed` is the asynchronous counterpart to `computed`. It runs a
fetcher that returns a `Promise`, exposes the resolved value as a reactive
read, and re-runs the fetcher whenever any of its tracked dependencies change:

```js
const userId = signal(1);

const user = asyncComputed(
  async ({ abortSignal }) => {
    const id = userId();
    const res = await fetch(`/api/users/${id}`, { signal: abortSignal });
    return res.json();
  },
  { initial: null }
);

user(); // current value (initial → resolved → next resolved)
user.loading(); // reactive boolean: true while a run is in flight
user.error(); // reactive Error | null
user.refresh(); // re-run the fetcher even if nothing changed, returns a promise
user.dispose(); // tear down (auto-called when the surrounding scope dies)
user.currentPromise(); // promise that resolves once no run is in flight
```

The `abortSignal` argument follows the same convention as
[`onWillStart`](scope.md#async-cancellation): it fires when the run is
superseded (deps changed, or `refresh()` called), or when the surrounding
[scope](scope.md) is destroyed. Any `fetch` keyed to it is cancelled
automatically; the resulting `AbortError` is silently dropped.

While a fetch is in flight, the previous resolved value remains visible via
`user()` — branch on `user.loading()` if you want a different visual.

When created inside a component or a plugin's `setup`, `asyncComputed` cleans
up automatically on destroy. Outside any scope, you must call `.dispose()`
yourself.

### Awaiting the current run

`currentPromise()` returns a promise that resolves as soon as no run is in
flight: if a run is currently running it resolves once that run — or any run
that supersedes it — settles, otherwise it resolves immediately. It never
rejects; a fetcher error is reported through `error()`, not by rejecting.

This pairs naturally with [`onWillStart`](scope.md) to hold the first render
until the initial data is available:

```js
class UserCard extends Component {
  static template = xml`<div t-out="this.user()?.name"/>`;
  user = asyncComputed(async ({ abortSignal }) => {
    const res = await fetch(`/api/users/${userId()}`, { signal: abortSignal });
    return res.json();
  });
  setup() {
    onWillStart(() => this.user.currentPromise());
  }
}
```

The component mounts only once the first fetch settles, so `this.user()` is
already populated on the initial render. Later re-runs (a dependency changed,
or `refresh()`) update the value reactively without blocking, and you can
branch on `loading()` to show a spinner for those.

`refresh()` returns the same promise as `currentPromise()`. The re-run itself
starts in the next microtask, like any other effect, but it already counts as
in flight when `refresh()` returns, so awaiting the result waits for the fresh
value:

```js
async reload() {
  await this.user.refresh();
  // this.user() holds the refreshed value (or error() is set)
}
```

### Tracking only happens before the first `await`

Like every reactive system that supports async derivations, dependency
tracking captures only the reads that happen on the **synchronous** path of
the fetcher — that is, before the first `await`. Reads after an `await` are
not tracked, because by the time the continuation runs, the reactive context
is no longer active:

```js
// `filter` is read after `await` — changes to it will not re-run the fetcher
const results = asyncComputed(async ({ abortSignal }) => {
  const id = userId();
  const res = await fetch(`/api/users/${id}`, { signal: abortSignal });
  const filter = search();
  return (await res.json()).filter((u) => u.name.includes(filter));
});
```

The idiomatic fix is to split fetching from deriving: use `asyncComputed` for
the fetch, and a regular `computed` for any further transformation that
depends on synchronous reactive state:

```js
// asyncComputed for fetching, computed for deriving
const data = asyncComputed(async ({ abortSignal }) => {
  const id = userId();
  const res = await fetch(`/api/users/${id}`, { signal: abortSignal });
  return res.json();
});

const results = computed(() => {
  const filter = search();
  return (data() ?? []).filter((u) => u.name.includes(filter));
});
```

This split is also a free performance win: changing `search` re-runs the
filter without triggering a network request.

### Errors

Errors thrown by the fetcher (sync or async) populate `error()` and clear
`loading()`. The next successful run clears the error. `AbortError` is treated
as a cancellation, not a real error — it never reaches `error()`.

### No `.set` (read-only)

Unlike `computed`, `asyncComputed` has no `set` option. Asynchronous writes
(PUT/POST against an API) are conceptually a different operation and are best
modelled with a plain async function rather than wrapped behind a reactive
read.
