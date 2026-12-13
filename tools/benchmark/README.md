# List benchmark

See [rendering optimizations](MICRO_OPTIMIZATIONS.md) for the comparison with
Owl 3 and both Solid versions, [lazy component nodes](LAZY_NODES.md) for the
baseline, [shared render ownership](SHARED_OWNERS.md) for the previous prototype,
[scope detection](SCOPE_DETECTION.md) for the exploratory measurements,
[component scopes](COMPONENT_SCOPE.md) for retained state,
[component contexts](COMPONENT_CONTEXTS.md) for direct instance reads,
[row contexts](ROW_CONTEXTS.md) for direct loop variable reads,
[component rows](COMPONENT_ROWS.md) for compiler-directed ownership,
[template initialization](TEMPLATES.md) for simple labels and
[component construction](CONSTRUCTION.md) for the earlier props change.
The [list updates and tree shaking](OPTIMIZATIONS.md) report compares the
runtime imports. The
[construction-only arguments comparison](ARGUMENTS.md) measures the earlier
change to explicit readers.
The [earlier comparison](COMPARISON.md) covers the original Owl 4 prototype.

The runner detects Owl 3 automatically. When comparing against an older
Owl 4 build that propagated values, use `--legacy-props=Previous` with
`Previous=/path/to/owl.iife.min.js` to exercise its original prop behavior.
Without the flag both Owl 4 builds use explicit readers.

Measures common list operations on a table of 1000 keyed rows, in headless
Chrome, for one or more Owl builds:

```sh
npm run build
node tools/benchmark/run.mjs master-no-vdom=packages/owl/dist/owl.iife.js
```

Several builds can be compared in one run. For instance, against the published
3.0.0-beta.1:

```sh
mkdir /tmp/owl-beta && cd /tmp/owl-beta && npm pack @odoo/owl@3.0.0-beta.1 && tar -xzf odoo-owl-*.tgz && cd -
node tools/benchmark/run.mjs \
  3.0.0-beta.1=/tmp/owl-beta/package/dist/owl.iife.js \
  master-no-vdom=packages/owl/dist/owl.iife.js
```

`run.mjs` needs Node 22 (it drives Chrome through the DevTools protocol with
`fetch` and `WebSocket`, without dependencies). Set `CHROME` to use another
browser binary than `google-chrome`.

## Comparing both Solid versions

Build Owl 3 and Owl 4 in separate checkouts. Run the following in the Owl 4
checkout using Node 22.12 or newer. Keep the two Solid dependency trees
separate. The optional fourth and fifth arguments to [compare.mjs](compare.mjs)
enable Solid 2. With three arguments the script only needs Solid 1.

```sh
owl3=/path/to/owl3
out=$(mktemp -d)
npm install --prefix tools/benchmark --no-save --package-lock=false \
  solid-js@1.9.12 babel-preset-solid@1.9.12 @babel/core@7.29.0 \
  babel-plugin-jsx-dom-expressions@0.40.6 esbuild@0.27.7 jsdom@25.0.1
npm install --prefix "$out/v2" --no-save --package-lock=false \
  solid-js@2.0.5 @solidjs/web@2.0.5 @solidjs/signals@2.0.5 @solidjs/compiler@2.0.4
node tools/benchmark/compare.mjs "$owl3" . "$out/solid1.js" "$out/v2" "$out/solid2.js"
for flag in '' --construction=components --heap; do
  node tools/benchmark/run.mjs $flag \
    Owl3="$owl3/packages/owl/dist/owl.iife.min.js" \
    Owl4=packages/owl/dist/owl.iife.min.js \
    Solid1="$out/solid1.js" Solid2="$out/solid2.js"
done
```

The two Solid builds compile [the same JSX](solid.jsx) for client-side DOM
rendering. Solid 1 uses the Babel preset and a batched mutable store. Solid 2
uses its native compiler and mutates the table inside a `createStore` setter.
The table checks replacement and swap IDs against the intended rows even
when store reads still see the previous state. Form edits and child updates
wait for the DOM between writes. Heap measurements include the row data
and exclude native DOM allocations.

## What is measured

`list.html` mounts a component rendering the rows (`t-foreach` with `t-key`, a
class computed from a selected signal, two `t-out` and a click handler per
row), then runs each operation 5 times as a warmup and 15 times measured, and
reports the median. An operation is timed from the state change to the moment
the dom reflects it.

A vdom build commits its renderings on animation frames: the benchmark makes it
commit in a microtask instead, so that the comparison is about the work done,
not the time spent waiting for a frame.

The plain list controls use prepared arrays with the same object identities.
One swaps two distant records ten times, and the other removes and restores a
middle record five times. Each change waits for the DOM. The harness verifies
the order and identity of retained elements outside the measured interval.

## Component construction

The component and inline cases produce identical lists of labels. One creates a
child per row and passes the label through props. The other binds the label
directly in the loop. Both check every label outside the timer. Rebuild the
[Solid adapter](COMPARISON.md#reproduce) to include the inline case.

The regular suite measures 1,000 rows. To isolate creation and teardown,
run both orders with 3,000 rows, 15 warmups and 45 timed iterations each.

```sh
node tools/benchmark/run.mjs --construction=components before=/tmp/before.js after=packages/owl/dist/owl.iife.min.js
node tools/benchmark/run.mjs --construction=inline after=packages/owl/dist/owl.iife.min.js before=/tmp/before.js
```

For Owl 4, `--construction=nodes` times 10,000 component nodes without
attaching a parent or rendering a template. It uses Owl's internal constructor
and checks each instance before destroying it outside the timer. The cases
cover no props, selected keys, all props, a schema and a setup method that
reads a prop. The runner discards 15 warmups and reports the median of 25
iterations.

```sh
node tools/benchmark/run.mjs --construction=nodes before=/tmp/before.js after=packages/owl/dist/owl.iife.min.js
```

Use `--construction=templates` with Owl 4 to time the first render after
construction. The first three cases keep a context, then add an effect and
a signal read. The DOM cases measure template execution and insertion
separately. Each uses 4,000 prepared nodes, 10 warmups and 21 samples.
Validation, signal updates and destruction happen outside the timer.

```sh
node tools/benchmark/run.mjs --construction=templates before=/tmp/before.js after=packages/owl/dist/owl.iife.min.js
```

## Heap measurements

Use `--heap` with Owl 3 or Owl 4 builds to measure five keyed lists. The first uses one
component and one prop per row. The second uses plain DOM with two text
bindings per row, one for the id and one for the label. The third gives
each row an empty nested loop over a shared array. The fourth uses the
interactive table from the timing benchmark and repeats the fill and clear
cycle five times. The fifth uses the inline label control. The benchmark also
measures 10,000 unobserved numeric signals and three graphs with 10,000
subscriptions each. The graph measurements start with the signals already
allocated and include the immediate effects and their disposers.

```sh
node tools/benchmark/run.mjs --heap before=/tmp/before.js after=packages/owl/dist/owl.iife.js
```

The runner enables precise heap reporting and explicit garbage collection
in its temporary Chrome profile. After warming up each list with 100 rows, it
measures the change from an empty list to 5,000 rows, then measures
again after clearing the list. Values include row data and reactive state.
They exclude native DOM memory. Compare builds in the same browser and repeat
in reverse order to check for noise.

## Results

2026-11-26, headless Chrome 158, Linux, median ms (the numbers vary by about
20% between runs):

| operation (median ms) | 3.0.0-beta.1 | master-no-vdom |
| --------------------- | ------------ | -------------- |
| create 1000 rows      | 5.7          | 8              |
| replace all rows      | 6.8          | 10.4           |
| update every 10th row | 1.5          | 0.3            |
| select row            | 1.2          | 0.8            |
| swap rows             | 1.1          | 1.8            |
| remove row            | 1.5          | 1.3            |
| clear rows            | 0.8          | 1.9            |

Updating rows is faster without the vdom: only the render effects reading what
changed run, instead of the whole component and a diff of its rows. Creating
and disposing rows costs more: each row has an owner, signals for its loop
variables, and render effects (one per block, and one per `t-out`).

## Owl 4 text bindings and keyed rows

On 2026-12-12, headless Chrome 158 on Linux compared the Owl 4 build at
`ed52f278` with the changes to text bindings and keyed rows. The ranges
cover two runs with the order of the builds reversed. Each timing is the
median of 15 iterations per run. Machine load affects the timings.

| Measurement | Before | After |
| --- | ---: | ---: |
| 5,000 plain rows, JS heap (KiB) | 7,445 | 4,413 |
| 5,000 component rows, JS heap (KiB) | 10,222–10,226 | 8,728 |
| Create 1,000 rows (ms) | 7.9–8.1 | 7.1–7.9 |
| Replace all rows (ms) | 10.3–11.5 | 8.8–9.8 |
| Update every tenth row (ms) | 0.3–0.4 | 0.3 |
| Select a row (ms) | 0.9 | 0.7 |
| Swap two rows (ms) | 1.9–2.0 | 1.2 |
| Remove a row (ms) | 1.4–1.5 | 1.2–1.3 |
| Clear the list (ms) | 1.8–2.2 | 1.6–1.8 |

A plain row now shares one effect across its two text bindings. A row is
its own owner, and all rows in a list share getter functions. Only the two
displaced rows move during the swap.

## Shared reactive storage

On 2026-12-12, headless Chrome 158 on Linux compared `519f8142` with the
implementation that shares atom operations across signals, props and loop
variables. Each build ran first once and second once.

| JavaScript heap delta | Before (KiB) | After (KiB) |
| --- | ---: | ---: |
| 10,000 unobserved numeric signals | 2,395 | 1,218 |
| 5,000 plain rows | 4,413–4,414 | 4,037 |
| 5,000 component rows | 8,728 | 7,986 |

Signals allocate their observer sets on the first tracked read. Render
effects usually have no downstream readers, so they also save an empty set.
The first build in each run generally finished the list operations faster.
The timings did not establish a speed difference between builds.

## Shared dependency links

On 2026-12-12, headless Chrome 158 on Linux compared Owl 4 at `11b06cfe`
with reusable dependency links. Each build ran first once and second once.
The ranges cover those two runs.

| JavaScript heap delta | Before (KiB) | After (KiB) |
| --- | ---: | ---: |
| 5,000 plain rows | 4,037 | 3,471–3,492 |
| 5,000 component rows | 7,983–7,986 | 6,891 |
| 10,000 unobserved signals | 1,218 | 1,224 |
| One effect reading 10,000 signals | 907 | 320 |
| After disposing that effect, signals still alive | 752 | 8 |
| 10,000 effects reading one signal | 2,366 | 1,855 |
| 100 effects each reading the same 100 signals | 273 | 335 |

The three graph shapes each have 10,000 subscriptions. Releasing the
last reader used to leave an empty set on each signal. The new graph drops
the link completely. In the dense 100 × 100 case, the sets held enough entries
each that they took less space in aggregate than individual link objects.
The link implementation adds 271 bytes to the minified, gzipped IIFE.

| Median over 15 iterations (ms) | Before | After |
| --- | ---: | ---: |
| Create 1,000 rows | 11.1–13.1 | 10.1–11.3 |
| Replace all rows | 14.2–17.2 | 11.8–11.9 |
| Update every tenth row | 0.4–0.6 | 0.4 |
| Select a row | 1.1–1.4 | 0.6 |
| Swap two rows | 1.9–2.5 | 1.4 |
| Remove a row | 2.1–2.9 | 1.8–2.0 |
| Clear the list | 2.6–3.1 | 1.5–1.6 |

Selection and clearing improved in both orders. Creation was sensitive to
run order. Machine load varied, so compare timings within this pair of builds.

## Shared text readers and effect execution

On 2026-12-12, headless Chrome 158 on Linux compared minified Owl 4 builds
before (`504a768c`) and after sharing text readers across block instances.
Both ran on AC power. The builds alternated first position. Heap values are
medians of four runs, and list times are medians of six run medians.

| Measurement | Before | After |
| --- | ---: | ---: |
| 5,000 plain rows (KiB) | 3,492 | 2,459 |
| After clearing plain rows (KiB) | 16 | 19 |
| 5,000 component rows (KiB) | 6,893 | 6,077 |
| After clearing component rows (KiB) | 75 | 80 |
| 10,000 effects reading one signal (KiB) | 1,855 | 1,432 |
| Create 1,000 rows (ms) | 7.00 | 7.15 |
| Replace all rows (ms) | 8.30 | 8.75 |
| Update every tenth row (ms) | 0.30 | 0.30 |
| Select a row (ms) | 0.45 | 0.45 |
| Swap two rows (ms) | 1.00 | 1.05 |
| Remove a row (ms) | 1.40 | 1.40 |
| Clear the list (ms) | 1.15 | 1.10 |

A heap snapshot of the two-text row showed one bound function per row,
down from four closures. Each block keeps one array for DOM references and
previous values. Live plain rows used about 212 fewer bytes per row.
The timing ranges overlapped. Replacing the list took longer in five of
the six runs. The minified IIFE grew by 150 bytes after gzip.

## Empty lists and keyed rows

On 2026-12-12, headless Chrome 158 on Linux compared minified Owl 4 builds
before (`9b5d03ad`) and after the empty-list changes. These JavaScript heap
deltas cover two runs with reversed build order. No timing data was used.

| Live list (KiB) | Before | After |
| --- | ---: | ---: |
| 5,000 rows with empty child lists | 7,007–7,058 | 3,151 |
| 5,000 plain rows | 2,456–2,459 | 2,255 |
| 5,000 component rows | 6,077 | 5,876 |

In a separate check, 2,000 nested lists alternated between one child and
zero children five times. At the fifth fill, heap use rose from 4,396 to
4,453–4,460 KiB. After the fifth clear, it fell from 3,481 to 1,937–1,944 KiB.
The list releases its loop contexts on clear and recreates them on refill.
The minified IIFE grew by 95 bytes after gzip.

A row serves as its own branch and item atom. In an intermediate build
with 5,000 plain rows, a separate lightweight owner used 2,305 KiB versus
2,301 KiB for the existing branch with optional fields allocated on demand.
Grouping ownership by list used 2,286 KiB but changed teardown order after
a reorder. We kept individual branches. The final build also drops the
persistent key map.

## Reactive collections

Build the core with `npm run build -w packages/owl-core`, then run

```sh
node --expose-gc tools/benchmark/collections.mjs
```

Pass a saved core ESM file as the last argument to measure another build.
Use separate Node processes and alternate the order between runs.

Each time is the median of 11 samples after five warmups. One pass reads
1,000 numeric Map entries inside an immediate effect, or writes 1,000
entries with a single observed key. The entry iterator includes the cost
of destructuring the returned pairs. These measurements isolate core
operations and exclude DOM work.

With `--expose-gc`, the script also tracks 1,000 temporary keys, disposes
the effect and counts live keys after five forced collections. The maps
and sets stay alive during the count. The native WeakMap is a control.
Treat the counts as a diagnostic because GC timing can vary.
