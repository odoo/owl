# Component construction

The first change is one line in [useProps](../../packages/owl-runtime/src/props.ts).
It creates the snapshot with `Object.setPrototypeOf({}, null)` before copying
the arguments and freezing the result. Props keep their null prototype,
including when a caller passes keys such as `__proto__` or `constructor`.
Construction, `setup()`, injection, and disposal still use the same path.

## Why this change

Chrome CPU sampling of repeated creation and clearing attributed about 15%
of samples to the component constructor including `useProps`, and about 30%
to cloning, updating text and insertion combined. The allocation profile
attributed about 15% of sampled JS allocation bytes to `useProps` alone.
These profiles included teardown and used the unminified production build
for legible function names. They guide the investigation, and do not predict
how much time a change will save.

A V8 probe in Node 22.22.2 showed that freezing two one-key snapshots made
with `Object.create(null)` produced dictionary properties with different
internal shapes. Starting with an object literal and immediately clearing its
prototype allowed both frozen objects to share a shape. A different experiment
used a shared empty prototype. That also saved memory, but Owl's
`shallowEqual` would stop treating the snapshots as plain objects.

## Mixed workloads

Headless Chrome 158.0.8127.88 on Linux, AMD Ryzen 5 PRO 7530U, AC power.
Production builds of Owl 3 beta 3 (`c809bec5`), Owl 4 before (`25546bf2`)
and after the props change, and SolidJS 1.9.12. Each build ran twice in
each position across eight rounds. Times are medians of eight run medians
in milliseconds, with ranges for the Owl 4 builds. Each run discarded five
warmups and measured 15 iterations. The timer stops at DOM update, before
paint. The harness replaces Owl 3's frame wait with a microtask. Compare
within these runs because absolute times varied across sessions.

| Operation, ms | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| 10 updates to 1000 child props | 14.8 | 2.8 (2.6–3.4) | 2.7 (2.4–3.4) | 4.1 |
| 10 updates to 2000 child props | 42.65 | 5.95 (5–6.9) | 5.05 (5–6.9) | 8.05 |
| create 1000 components | 4.8 | 4.5 (3.9–5.3) | 4.55 (3.5–6.1) | 1.95 |
| clear 1000 components | 0.6 | 0.55 (0.4–0.7) | 0.55 (0.3–0.7) | 0.3 |
| replace 1000 records with same IDs | 3.2 | 0.6 (0.5–0.8) | 0.5 (0.5–0.7) | — |
| create 1000 inline rows | 1.2 | 1.9 (1.6–3.8) | 1.95 (1.5–2.5) | 1.45 |
| clear 1000 inline rows | 0.1 | 0.2 (0.2–0.6) | 0.25 (0.2–0.3) | 0.2 |

The mixed test found no clear construction speedup. Four preliminary rounds
had all favored the new code. With the inline control added to the suite,
only three of eight rounds favored it and one tied.

## Live memory

Median JS heap deltas in KiB over four rounds with explicit collection,
relative to an empty list after warmup. These include the row data and
exclude native DOM storage.

| JS heap delta, KiB | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| 5000 live components | 8240 | 3308 | 2800 | 2521.5 |
| after clearing components | 112 | 76 | 69 | 37.5 |
| 5000 inline rows | 1384 | 1732 | 1732 | 1739 |
| after clearing inline rows | 11 | 5 | 5 | 13 |

Both cases render a keyed list with one `<li>` and one label per row.
The inline case binds the label directly. The component case adds a child
with one prop. Both Owl 4 builds use a reader to follow replacements with
the same key. Solid's `For` keys by object identity.

The additional heap over inline rows fell from 1,576 to 1,068 KiB for
5,000 components, about 323 to 219 bytes each. The 104-byte saving is for
this single-prop shape on this engine. Other prop shapes and engines may
differ. The production browser bundle grew by 11 bytes minified and 6
bytes gzipped. The precompiled counter stayed at 9,230 bytes gzipped.

## Isolating the work

The longer Chrome run compared the same two lists with 3,000 rows, 15
warmups and 45 measurements per case. Six rounds used all permutations
of the three builds, with each list first three times. The harness verifies
every label outside the timer.

| Operation, ms | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create components | 8.40 (7.8–9.4) | 7.90 (7.0–9.2) | 5.40 (4.5–5.9) |
| Create inline | 5.30 (4.2–7.8) | 4.60 (4.2–5.2) | 3.70 (3.0–6.5) |
| Clear components | 1.10 (0.9–1.2) | 1.00 (0.9–1.1) | 1.10 (0.9–1.4) |
| Clear inline | 0.65 (0.5–0.8) | 0.60 (0.5–0.6) | 0.55 (0.4–1.0) |

The new build was faster in four of six component creation rounds.
The unchanged inline control moved by more than the component test.
This comparison does not establish a speedup for rendering a complete list.

A separate headless Firefox 160.0.1 check used the same two 3,000-row
workloads, alternating build order and list order over four pairs.
Median component creation went from 16 to 17 ms, with overlapping ranges
of 15–33 and 15–23 ms. Both inline medians were 12 ms. These measurements
are too variable to establish a change in Firefox.

### Component nodes without rendering

The [node benchmark](README.md#component-construction) constructs 10,000
nodes with prepared inputs in Chrome. It includes the scope, instance,
field initializers and synchronous setup. There is no parent attachment,
template execution, DOM or keyed list. The harness verifies the instance
and reader results and destroys each node outside the timer. Six rounds
alternated the two builds. Each discarded 15 warmups and used the median
of 25 measurements.

| Case, ms per 10,000 | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| No props read | 1.75 (1.4–1.9) | 1.65 (1.4–2.0) |
| `useProps(["label"])` | 4.70 (4.0–5.4) | 3.65 (3.4–3.8) |
| `useProps()` | 3.60 (3.4–3.8) | 3.30 (3.0–3.7) |
| `useProps({ label: t.function() })` | 4.25 (3.8–4.7) | 3.50 (3.4–3.6) |
| Selected key and `setup()` reads the label | 5.35 (4.8–6.1) | 3.15 (3.0–3.4) |

Selected keys, the schema, and the setup case took less time in all six
rounds. Compare each row across builds. Each class exercises a distinct
optimized code path, so subtracting two rows cannot price a single hook.
The selected-key case saved roughly 0.1 ms per thousand instances in
isolation. That is small relative to the variation in complete list times.

The next useful measurement is the cost of rendering already constructed
instances. Compare the same markup with and without a tracked reader, then
measure insertion separately. This would help distinguish template and
binding costs from the cost of publishing a new subtree.

## Reproduction

Build both checkouts with `npm run build` and use the same runner from this
checkout for both. The [benchmark instructions](README.md#component-construction)
cover the two list orders and the isolated node test. To include Solid,
regenerate its adapter with [compare.mjs](COMPARISON.md#reproduce) for the
inline control. The mixed and heap runs follow the
[previous order schedule](OPTIMIZATIONS.md#reproduction) with `25546bf2`
as the previous Owl 4 build.
