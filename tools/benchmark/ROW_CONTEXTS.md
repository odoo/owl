# Direct loop variable reads

This experiment compares the [component row](COMPONENT_ROWS.md) build
at `6c0faaa1` with a compiler that can omit the loop context.

The final build created 3,000 components in 6.80 ms instead of 7.45 ms
and 3,000 inline labels in 3.90 ms instead of 4.60 ms. Both cases improved
in all six rounds. The mixed suite showed little difference for 1,000
rows. Clearing 1,000 inline rows went from 0.20 to 0.30 ms, one timer
tick. Treat the speed benefit as specific to larger self-contained lists.
The cost is 543 more bytes gzipped in the full browser bundle and 37
more bytes in the runtime with internal helpers.

## How it works

```xml
<Item t-foreach="this.items()" t-as="r" t-key="r.id" label="() => r.label"/>
```

The generated key and argument functions reduce to the following.

```js
const key = (item) => item.id;
const props = (row) => ({ label: () => readAtom(row).label });
```

The list evaluates keys under tracking. The child subscribes to the row
when it calls the label reader. Replacing a record under the same key
updates the label without recreating the component. A plain argument such
as `label="r.label"` keeps its construction-time value.

The compiler checks both the key and the body. It can pass the raw item,
index, value and last flag to the key function, then emit atom reads for
the body. Only loop metadata read by the body needs reactive storage. A
loop keyed by `r_index` can therefore skip the index atom too.

Simple component arguments, DOM attributes and text bindings can use this
path. Inherited locals, calls, handlers, slots and structural children
keep the existing context. The analysis is conservative. For example,
parentheses inside a reader can keep an otherwise eligible expression on
the general path. This adds compile-time work for loops that fall back.

Compiling the 14 DevTools templates selected the new path for 7 of 16
loops, including 4 keyed by index. This measures coverage, not execution
frequency. The interactive benchmark table has event handlers and still
uses the general path.

## Measurements

Production bundles in headless Chrome 158.0.8127.88 on Linux with an AMD
Ryzen 5 PRO 7530U on AC power. Timers stop after the DOM update, before
paint. Parentheses show the range of run medians.

### Construction of 3,000 rows

The construction runner used every permutation of the two Owl builds and
SolidJS 1.9.12. It alternated which case ran first. Each run used 15
warmups and 45 timed samples per case. The results below are medians of
six run medians for the final build.

| Operation, ms | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create components | 7.45 (6.7–8.7) | 6.80 (5.7–7.2) | 4.95 (4.1–5.6) |
| Clear components | 1.00 (0.8–1.1) | 1.00 (0.8–1.1) | 1.10 (0.9–1.3) |
| Create inline | 4.60 (4.2–5.6) | 3.90 (3.7–4.6) | 3.50 (3.3–4.3) |
| Clear inline | 0.60 (0.5–0.6) | 0.55 (0.5–0.6) | 0.55 (0.5–0.7) |

An earlier build still created the four names of the loop variables
eagerly. In 12 rounds it won 11 component creation comparisons, with
medians of 8.70 ms before and 7.40 ms after. Inline creation went from
4.75 to 4.45 ms with eight wins. Timing varied considerably, including
a component creation range of 5.7 to 14.4 ms on that build. The final
measurements keep those earlier rounds separate.

### Mixed suite

The standard runner alternated Owl build order across six rounds with
five warmups and 15 samples per operation.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Create 1000 rows | 8.90 (8.3–10.3) | 9.00 (8.5–9.7) |
| Replace all rows | 12.40 (11.3–13.6) | 11.65 (10.7–12.4) |
| Update every 10th row | 0.45 (0.4–0.5) | 0.45 (0.4–0.6) |
| Select row | 0.95 (0.8–1.3) | 0.95 (0.8–1.2) |
| Swap rows | 0.80 (0.7–1.2) | 0.90 (0.7–1.2) |
| Remove row | 1.30 (1.1–1.4) | 1.25 (1–1.7) |
| Clear rows | 1.30 (1.2–1.8) | 1.30 (1.2–1.5) |
| 50 edits in 50 fields | 0.60 (0.5–0.7) | 0.60 (0.6–0.9) |
| 50 edits in 300 fields | 0.55 (0.5–0.7) | 0.60 (0.5–1.2) |
| 10 updates to 100 child props | 0.35 (0.3–0.7) | 0.45 (0.3–0.7) |
| 10 updates to 1000 child props | 2.55 (2.4–3.2) | 2.80 (2.4–2.9) |
| 10 updates to 2000 child props | 5.10 (4.6–6.7) | 5.25 (4.6–6.9) |
| 10 updates to 1000 children, direct signal | 2.45 (2.3–2.9) | 2.85 (2.2–3.1) |
| Create 1000 components | 3.75 (3.6–5) | 3.85 (3.4–4.2) |
| Clear 1000 components | 0.45 (0.4–0.5) | 0.40 (0.3–0.5) |
| Replace 1000 records with same IDs | 0.65 (0.5–0.9) | 0.50 (0.5–0.7) |
| 10 swaps in plain list | 1.00 (0.9–1.1) | 0.75 (0.7–1) |
| 5 remove and restore pairs in plain list | 0.90 (0.7–0.9) | 0.80 (0.6–0.9) |
| Create 1000 inline rows | 1.85 (1.6–2.1) | 1.85 (1.6–2.4) |
| Clear 1000 inline rows | 0.20 (0.2–0.3) | 0.30 (0.2–0.4) |

### Retained JS heap

The runner measured deltas from a warmed empty list after forced GC.
This includes the input data and excludes native DOM storage. Each
number is the median of two runs with reversed build order.

| Operation, KiB | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5000 interactive table rows | 5269 | 5263 |
| 5000 live components | 2594.5 | 2414 |
| After clearing components | 50.5 | 56 |
| 5000 inline rows | 1727 | 1550.5 |
| 5000 plain rows | 2266 | 2088 |
| 5000 rows with empty child lists | 2875 | 2405 |

For the second comparison, change `t-key="row.id"` to
`t-key="row_index"` in the `mountList` templates in `list.html` and
repeat the heap run. This measures the extra benefit of removing the
index atom when only the key reads the position.

The second run reported a post-clear delta of −1,095 KiB for inline
rows, so this table uses the median of three runs including that outlier.

| Operation, KiB | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5000 live components | 2712 | 2414 |
| 5000 inline rows | 1845 | 1551 |
| 5000 plain rows | 2384 | 2088 |
| 5000 rows with empty child lists | 2993 | 2595 |

In the first index-keyed experiment, 5,000 empty child lists took
about 80 KiB more than the baseline. Deferring construction of the
four loop variable names until the list actually needs getters removed
the regression. This also helps lists which stay empty.

### Size

Measured with `tools/benchmark/compare.mjs`. The minified full build grew
from 85,101 to 86,504 bytes before compression. Most of the increase is
in the compiler. Existing precompiled templates can continue using their
original list calls. Recompile to use the new path.

| Gzipped bytes | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Browser with compiler | 29,415 | 29,958 |
| Runtime with internal helpers | 18,655 | 18,692 |
| Precompiled counter | 9,170 | 9,173 |
| Direct template counter | 9,151 | 9,151 |
