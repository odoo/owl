# Rendering optimizations and the two SolidJS versions

The comparison uses production builds of Owl 3 (`c809bec5`, 3.0.0-beta.3),
Owl 4 before (`7f719246`) and after (`e7dbc9ce`), SolidJS 1.9.12 and
SolidJS 2.0.5. Both Owl 4 builds include [lazy component nodes](LAZY_NODES.md).
All five ran on the same machine in the same rounds.

## Findings

- **The changes saved about 5% in this mix.** Adding the 18 shared
  operation medians once per round gave a median sum of 41.55 ms before
  and 39.45 ms after. The optimized build had the lower sum in eight
  of ten pairs. This index weights the workloads by their durations,
  including the batched updates. It does not predict application latency.
- **Table replacement and child updates improved.** Replacing 1,000 rows
  took 9.3% less time. Updating 2,000 children ten times took 3.2% less.
  Both improved in eight of ten pairs. Initial table creation took 0.15 ms
  longer and a swap took 0.05 ms longer. The 3,000-component creation
  median improved, though only four pairs favored the new build.
- **Solid 2 led on table mutations.** It swapped two rows in 0.30 ms and
  removed one in 0.60 ms. Owl 4 led on changes to 2,000 child props at
  4.50 ms versus 7.95 ms for Solid 1 and 9.10 ms for Solid 2. Solid 1
  had the fastest creation of 1,000 label components.
- **Retained heap stayed close to baseline.** With 5,000 live label
  components, the median moved from 2,040 to 2,042 KiB.
  The interactive table retained 5,257 KiB. Owl 3 used the least
  heap on the plain, inline and empty nested lists.

## Timing

Milliseconds from the state change to the expected DOM change. Lower is
better. Each value is the median of ten run medians. **Change** compares
Owl 4 after and before. **Faster pairs** counts rounds in which the new
build finished faster than the baseline. Ties count for neither build.
Chrome's timer resolves about 0.1 ms, so small absolute differences can
produce large percentage swings.

### Creating and clearing 3,000 labels

The two cases create the same DOM. One instantiates a child with a label
prop for each row. The other binds the label directly. Each run used
15 warmup and 45 timed cycles, checking every label outside the timer.

| Workload, ms | Owl 3 | Owl 4 before | Owl 4 after | Solid 1 | Solid 2 | Change | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create components | 11.60 | 6.30 | 6.10 | 5.25 | 5.30 | -3.2% | 4/10 |
| Clear components | 1.95 | 0.85 | 0.75 | 1.20 | 1.10 | -11.8% | 6/10 |
| Create inline | 4.35 | 4.10 | 3.95 | 3.70 | 4.00 | -3.7% | 7/10 |
| Clear inline | 0.40 | 0.50 | 0.50 | 0.55 | 0.65 | 0% | 3/10 |

### Mixed suite

Each run used five warmups and 15 measured iterations per operation.
The first seven operations work on a 1,000-row interactive table. The
plain list controls change array order while reusing the original objects.
The harness checks that swapped rows retain their DOM nodes.

| Workload, ms | Owl 3 | Owl 4 before | Owl 4 after | Solid 1 | Solid 2 | Change | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 8.90 | 8.45 | 8.60 | 10.80 | 7.20 | +1.8% | 5/10 |
| Replace all rows | 10.80 | 11.85 | 10.75 | 12.95 | 9.95 | -9.3% | 8/10 |
| Update every 10th row | 3.60 | 0.40 | 0.40 | 0.40 | 0.40 | 0% | 0/10 |
| Select row | 2.85 | 0.85 | 0.80 | 1.10 | 0.80 | -5.9% | 4/10 |
| Swap rows | 2.60 | 0.75 | 0.80 | 0.75 | 0.30 | +6.7% | 1/10 |
| Remove row | 3.35 | 1.15 | 1.20 | 0.90 | 0.60 | +4.3% | 3/10 |
| Clear rows | 1.40 | 1.20 | 1.20 | 2.40 | 1.35 | 0% | 2/10 |
| 50 edits in 50 fields | 4.15 | 0.90 | 0.80 | 1.00 | 1.55 | -11.1% | 6/10 |
| 50 edits in 300 fields | 12.55 | 0.80 | 0.85 | 0.90 | 1.40 | +6.3% | 2/10 |
| 10 updates to 100 child props | 1.65 | 0.40 | 0.30 | 0.50 | 0.50 | -25.0% | 7/10 |
| 10 updates to 1,000 child props | 15.50 | 2.50 | 2.40 | 3.85 | 4.90 | -4.0% | 7/10 |
| 10 updates to 2,000 child props | 52.10 | 4.65 | 4.50 | 7.95 | 9.10 | -3.2% | 8/10 |
| Create 1,000 components | 5.35 | 3.20 | 3.00 | 1.75 | 2.50 | -6.3% | 5/10 |
| Clear 1,000 components | 0.70 | 0.50 | 0.30 | 0.20 | 0.30 | -40.0% | 9/10 |
| Replace 1,000 records with same IDs | 3.25 | 0.50 | 0.50 | — | — | 0% | 1/10 |
| 10 swaps in plain list | 2.40 | 0.90 | 0.75 | 1.40 | 0.60 | -16.7% | 7/10 |
| 5 remove and restore pairs in plain list | 2.45 | 0.80 | 0.60 | 1.00 | 0.70 | -25.0% | 7/10 |
| Create 1,000 inline rows | 1.40 | 1.85 | 1.60 | 1.50 | 1.65 | -13.5% | 7/10 |
| Clear 1,000 inline rows | 0.10 | 0.30 | 0.20 | 0.20 | 0.20 | -33.3% | 7/10 |
| 10 updates to 1,000 children, direct signal | — | 2.70 | 2.15 | — | — | -20.4% | 9/10 |

Owl 3 passes a value to each child. Owl 4 passes a signal. Both Solid
adapters use JSX props. The direct signal row repeats the Owl 4 workload
later in the run and provides a check on timing variability. The same-ID
replacement case only runs on Owl because the Solid adapters key their
lists by object identity. Owl 3 uses a microtask in place of its frame
wait. The timings exclude initial compilation, layout and paint.

## Retained JavaScript heap

Median of five measurements in KiB. Change is the difference in KiB
between the Owl 4 medians. The list baseline is a warmed empty view.
Each sample follows a 30 ms drain and two forced collections and includes
JavaScript row data. Native DOM memory and transient allocation are outside
this measurement. The last six rows use Owl-specific effect disposers.

| Workload, KiB | Owl 3 | Owl 4 before | Owl 4 after | Solid 1 | Solid 2 | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 5,000 interactive table rows | 5,916 | 5,263 | 5,257 | 9,083 | 8,338 | -6 |
| After clearing table | 869 | 222 | 218 | 699 | 1,767 | -4 |
| After clearing table 5 times | 882 | 242 | 232 | 706 | 1,875 | -10 |
| 5,000 live components | 8,238 | 2,040 | 2,042 | 2,521 | 3,029 | +2 |
| After clearing components | 112 | 57 | 60 | 37 | 131 | +3 |
| 5,000 inline rows | 1,384 | 1,532 | 1,530 | 1,739 | 2,178 | -2 |
| After clearing inline rows | 11 | 18 | 15 | 13 | 7 | -3 |
| 5,000 plain rows | 1,914 | 2,076 | 2,068 | 3,097 | 3,719 | -8 |
| After clearing plain rows | 15 | 27 | 29 | 91 | 75 | +2 |
| 5,000 rows with empty child lists | 1,262 | 2,387 | 2,377 | 4,564 | 4,543 | -10 |
| After clearing empty child lists | 12 | 21 | 11 | 35 | 52 | -10 |
| 10,000 unobserved signals | 2,662 | 1,217 | 1,223 | 1,331 | 1,728 | +6 |
| 10,000 signals, 1 effect | 162 | 321 | 321 | — | — | 0 |
| After disposing the effect | 5 | 12 | 12 | — | — | 0 |
| 1 signal, 10,000 effects | 2,829 | 1,430 | 1,431 | — | — | +1 |
| After disposing 10,000 effects | 24 | 31 | 31 | — | — | 0 |
| 100 signals, 100 effects | 270 | 336 | 336 | — | — | 0 |
| After disposing 100 effects | 0 | 11 | 11 | — | — | 0 |

## Size

[compare.mjs](compare.mjs) bundles the export sets with esbuild 0.27.7
for ES2022 and measures gzip at level 9. The public exports differ between
frameworks. The precompiled counter gives a common application example.
Each bundle had to mount and change its label on click. The Solid compilers
run at build time.

| Bytes, minified / gzip | Owl 3 | Owl 4 before | Owl 4 after | Solid 1 | Solid 2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Signal, computed and effect | 6,705 / 2,574 | 10,922 / 4,416 | 11,252 / 4,572 | 6,937 / 2,691 | 25,113 / 10,486 |
| Precompiled counter | 58,287 / 19,745 | 24,949 / 9,451 | 25,456 / 9,678 | 12,300 / 4,914 | 33,358 / 13,797 |
| Direct template import counter | — | 24,907 / 9,429 | 25,414 / 9,658 | — | — |
| Public runtime exports | 65,323 / 22,103 | 39,313 / 14,030 | 39,827 / 14,257 | 45,758 / 16,904 | 175,419 / 65,603 |
| Runtime with all internal helpers | — | 54,290 / 19,246 | 55,209 / 19,624 | — | — |
| Browser bundle with XML compiler | 104,756 / 34,590 | 88,907 / 30,761 | 89,829 / 31,127 | — | — |

The full Owl 4 browser bundle grew by 366 bytes gzipped. The precompiled
counter grew by 227 bytes gzipped. Counting TypeScript with `cloc` in the
core, runtime, compiler and entry package source directories gives 7,232
lines, up from 7,130. Core added 32 lines and the runtime added 70.
Owl 3 has 8,721 lines including its separate BlockDOM package.

## What was measured

- The scheduler drains a queue of equal-depth bindings directly. If a
  nested write schedules more work, the remaining siblings enter the
  normal depth buckets in their original order. A queued list with one
  observer can skip repeated notifications during an array mutation.
- Component nodes and branches use flags for lifecycle state. Bindings
  reuse the active render context. The runtime handles zero- and
  one-argument owner calls directly and skips redundant tracking changes.
- The list uses indexed loops, skips mounting rows without insertion work,
  and updates the item atom directly when no loop metadata is read. Props
  selected by name use a separate loop from schema defaults and validation.
- The DOM path caches native insert, remove and clone methods. A separate
  trial cached the text setters too. Creating 1,000 components slowed from
  3.15 to 3.50 ms across four pairs and lost in all four. That trial was
  discarded before the main comparison.

The comparison measures the combined changes. Only the text setter trial
isolated a specific change.

## Reproduction

Measured on 2026-12-13 in headless Chrome 158.0.8127.88 on Linux with
Node 22.22.2 and an AMD Ryzen 5 PRO 7530U on AC power.
Follow [the setup instructions](README.md#comparing-both-solid-versions)
and retain browser bundles from both Owl 4 commits. Solid 1 uses the Babel
preset and a mutable store. Solid 2 uses `@solidjs/compiler` 2.0.4,
`@solidjs/web` 2.0.5 and a store setter. Both render the same JSX.

A denotes Owl 3, B and C denote Owl 4 before and after, D denotes Solid 1,
and E denotes Solid 2. The following order puts every build in each position
twice. Run `--construction=components` on odd rounds and
`--construction=inline` on even rounds, followed by the mixed suite in
the same order. Each invocation starts a new Chrome profile.

```text
ABECD BCADE CDBEA DECAB EADBC DCEBA EDACB AEBDC BACED CBDAE
```

For `--heap` use ABCDE, BCDEA, CDEAB, DEABC and EABCD.
