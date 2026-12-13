# Lazy component nodes in Owl 4

Measured on 2026-12-13 with production builds of Owl 3 (`c809bec5`,
3.0.0-beta.3), the Owl 4 working tree based on `99e7e6cb`, and SolidJS
1.9.12. **Previous Owl 4** is the saved [shared ownership build](SHARED_OWNERS.md)
immediately before lazy nodes. Both Owl 4 versions share the enclosing render
owner. The current version can skip creating a temporary `ComponentNode` for
a child that reads props and renders a label.

## What changed

- **Child updates are a strength.** Ten changes across 1,000 children took
  2.55 ms in Owl 4, 16.15 ms in Owl 3 and 4.15 ms in Solid. Owl 4 passes
  a signal to the child, Owl 3 passes a value, and Solid uses a JSX prop.
- **Construction depends on the work per row.** Owl 4 took 47% less time
  than Owl 3 to create 3,000 label components. Solid took 16% less time
  than Owl 4. Owl 3 and Owl 4 were effectively tied on initial creation
  of the interactive table, where rows use inline markup.
- **The incremental gain is uncertain.** Skipping temporary nodes reduced median
  creation time from 6.45 to 6.25 ms. The current build was faster in five
  of eight paired runs, tied once and slower twice. The code grew by 127
  TypeScript lines and 487 gzipped bytes in the full browser bundle.
- **Retained heap depends on row shape.** Owl 4 used 75% less JavaScript
  heap than Owl 3 for 5,000 component rows and 19% less than Solid. It
  used 89% more than Owl 3 for rows with empty child lists. Skipping
  temporary nodes changed retained component heap by less than 0.5%.

**Recommendation.** Keep shared ownership. I would leave lazy node creation
experimental. The second test below reversed the small creation advantage
for plain labels, and explicitly scoped children consistently cost more
to clear. The current evidence gives little reason to keep the extra code.

## Creating and clearing 3,000 labels

Times in milliseconds. Each cell gives the median of eight run medians
and their range. Each run warmed up for 15 cycles and measured 45 cycles.
The component and inline versions produce the same DOM. The harness
verifies every label outside the timer.

| Workload | Owl 3 | Previous Owl 4 | Current Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| Create components | 11.80 (11.2–13.9) | 6.45 (5.5–6.8) | 6.25 (5.6–6.8) | 5.25 (4.8–6.2) |
| Clear components | 1.90 (1.8–2.1) | 1.05 (0.9–1.2) | 0.90 (0.7–1.1) | 1.10 (1–1.4) |
| Create inline | 4.25 (3.6–5.7) | 4.30 (3.9–4.9) | 4.40 (3.6–4.7) | 3.75 (3.2–4.4) |
| Clear inline | 0.40 (0.3–0.4) | 0.60 (0.5–0.7) | 0.60 (0.5–0.7) | 0.55 (0.4–0.8) |

## Mixed workloads

Times in milliseconds, with the current Owl 4 range in parentheses.
Each run used five warmups and 15 measured iterations. The table contains
1,000 rows. The list controls use prepared arrays with stable object
identities. Same-ID replacement only runs in Owl because Solid's
`For` keys by object identity. The direct signal row repeats the
1,000-child workload in these two Owl 4 builds.

| Workload | Owl 3 | Previous Owl 4 | Current Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 8.95 | 8.60 | 9.00 (8.2–10.2) | 10.75 |
| Replace all rows | 11.15 | 11.30 | 11.90 (10.6–13.1) | 13.60 |
| Update every 10th row | 3.45 | 0.40 | 0.45 (0.3–0.5) | 0.40 |
| Select row | 2.45 | 0.90 | 1.00 (0.8–1.1) | 1.00 |
| Swap rows | 2.40 | 0.70 | 0.80 (0.7–1.1) | 0.70 |
| Remove row | 3.10 | 1.15 | 1.25 (1–1.5) | 0.90 |
| Clear rows | 1.40 | 1.30 | 1.25 (1.1–1.6) | 2.40 |
| 50 edits in 50 fields | 3.70 | 0.65 | 0.60 (0.6–0.8) | 0.70 |
| 50 edits in 300 fields | 12.25 | 0.65 | 0.50 (0.5–0.9) | 0.80 |
| 10 updates to 100 child props | 1.65 | 0.40 | 0.35 (0.3–0.6) | 0.50 |
| 10 updates to 1,000 child props | 16.15 | 2.70 | 2.55 (2.5–3.1) | 4.15 |
| 10 updates to 2,000 child props | 55.15 | 4.85 | 5.20 (4.5–5.6) | 8.35 |
| Create 1,000 components | 5.85 | 3.65 | 3.40 (2.9–3.5) | 2.00 |
| Clear 1,000 components | 0.70 | 0.45 | 0.40 (0.4–0.6) | 0.20 |
| Replace 1,000 records with same IDs | 3.60 | 0.60 | 0.50 (0.4–0.8) | — |
| 10 swaps in plain list | 2.40 | 0.90 | 0.80 (0.7–1.2) | 1.40 |
| 5 remove and restore pairs in plain list | 2.35 | 0.70 | 0.70 (0.6–0.8) | 1.00 |
| Create 1,000 inline rows | 1.25 | 1.80 | 1.80 (1.7–2.1) | 1.40 |
| Clear 1,000 inline rows | 0.10 | 0.30 | 0.40 (0.3–0.4) | 0.20 |
| 10 updates to 1,000 children, direct signal | — | 2.65 | 2.70 (2.4–3.1) | — |

The 2,000-child Owl 3 run medians varied from 45.3 to 87.4 ms. The
1,000-child result is a steadier basis for comparison. The table uses an
Owl proxy array or a batched Solid mutable store. Editing a field dispatches
an input event and waits for its computed uppercase output. Timing stops
at the DOM change and excludes layout and paint. Owl 3's scheduler uses
a microtask to remove the frame wait. Differences close to Chrome's
0.1 ms timer resolution deserve little weight.

## Retained JavaScript heap

Median KiB above a warmed empty baseline across four runs. Each list
sample follows a 30 ms drain and two forced collections. Figures include
row data and JavaScript wrappers. Native DOM memory and temporary allocations
are outside this measurement. Signal tests retain the read and write APIs.
Owl's per-effect disposal tests have no matching Solid case here.

| Workload | Owl 3 | Previous Owl 4 | Current Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| 5,000 interactive table rows | 5,916 | 5,263 | 5,263 | 9,093 |
| After clearing table | 869 | 222 | 222 | 710 |
| After clearing table 5 times | 882 | 242 | 242 | 716 |
| 5,000 live components | 8,239 | 2,030.5 | 2,040 | 2,521 |
| After clearing components | 112 | 58 | 57 | 38 |
| 5,000 inline rows | 1,384 | 1,532 | 1,531 | 1,739 |
| After clearing inline rows | 11 | 17.5 | 17 | 13 |
| 5,000 plain rows | 1,914 | 2,076 | 2,080 | 3,096 |
| After clearing plain rows | 15 | 27 | 27.5 | 90 |
| 5,000 rows with empty child lists | 1,262 | 2,385 | 2,386.5 | 4,560 |
| After clearing empty child lists | 12 | 20 | 21 | 31 |
| 10,000 unobserved signals | 2,662 | 1,223 | 1,217 | 1,331 |
| 10,000 signals, 1 effect | 163.5 | 320 | 321 | — |
| After disposing the effect | 2 | 10 | 13.5 | — |
| 1 signal, 10,000 effects | 2,829 | 1,429 | 1,430 | — |
| After disposing 10,000 effects | 24 | 29 | 31 | — |
| 100 signals, 100 effects | 270 | 336 | 336 | — |
| After disposing 100 effects | 0 | 11 | 11 | — |

## Code and distribution size

TypeScript code lines from `cloc --include-ext=ts` on the four Owl packages'
source directories plus the separate Owl 3 BlockDOM package. This excludes
comments, blank lines, tests and other packages. Solid's installed package
provides built JavaScript and declarations.

| Source | Owl 3 | Previous Owl 4 | Current Owl 4 |
| --- | ---: | ---: | ---: |
| Core | 2,307 | 2,366 | 2,395 |
| Runtime including BlockDOM | 3,733 | 2,349 | 2,429 |
| Compiler | 2,661 | 2,265 | 2,283 |
| Package entry point | 20 | 23 | 23 |
| Total | 8,721 | 7,003 | 7,130 |

Minified / gzipped bytes. [compare.mjs](compare.mjs) uses esbuild 0.27.7,
ES2022 and gzip level 9. Each counter mounted and updated on click.
The previous Owl 4 sizes come from the saved build's original measurement.

| Bundle | Owl 3 | Previous Owl 4 | Current Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| Signal, computed and effect | 6,705 / 2,574 | 10,852 / 4,387 | 10,922 / 4,416 | 6,937 / 2,691 |
| Precompiled counter | 58,287 / 19,745 | 24,901 / 9,413 | 24,949 / 9,451 | 12,300 / 4,914 |
| Direct template import counter | — | 24,859 / 9,391 | 24,907 / 9,429 | — |
| Public runtime exports | 65,323 / 22,103 | 38,167 / 13,683 | 39,313 / 14,028 | 45,758 / 16,904 |
| Runtime with all internal helpers | — | 53,080 / 18,879 | 54,290 / 19,245 | — |
| Full browser bundle with XML compiler | 104,756 / 34,590 | 87,407 / 30,272 | 88,907 / 30,759 | — |

The counter is the closest comparison of shipped application code.
Public runtime exports cover different APIs. Solid includes web and store
exports. Owl 4's precompiled templates import internal helpers as needed.
The full Owl browser bundle also includes the XML compiler.

## Extra check on children that need a node

A separate paired test used a temporary copy of [list.html](list.html).
For each variant it ran the 3,000-component case with 15 warmups and
45 timed cycles. The first variant kept the original label. The second
added `t-on-click="this.click"` to the label and an empty click method.
The third kept the plain label and added `setup() { owl.useScope(); }`.
Each pair alternated build order. The variant order reversed every two
pairs. The final pair was retried after Chrome failed to load the benchmark
function. Values are milliseconds with the run range in parentheses.

| 3,000 children | Previous Owl 4 | Current Owl 4 | Current faster |
| --- | ---: | ---: | ---: |
| Create plain labels | 6.00 (5.1–6.8) | 6.20 (5.8–8.3) | 3/8 |
| Clear plain labels | 1.10 (0.9–1.3) | 1.00 (0.9–1.2) | 5/8 |
| Create with click handler | 11.50 (11–12.1) | 11.70 (10.7–12.6) | 3/8 |
| Clear with click handler | 1.15 (1–1.4) | 0.80 (0.7–0.9) | 8/8 |
| Create with `useScope()` | 7.50 (6.3–8.1) | 8.10 (7.7–9.1) | 1/8 |
| Clear with `useScope()` | 0.95 (0.7–1.1) | 1.10 (1.1–1.3) | 0/8 |

The two tests of plain label creation moved by 0.20 ms in opposite
directions. Across the 16 pairs the current build was faster eight times,
slower six times and tied twice. Adding a click handler favored the current
build on teardown in all eight pairs. Calling `useScope()` increased median
creation time by 8% and teardown by 16% relative to the previous build.

## Method

The machine ran on AC power with a Ryzen 5 PRO 7530U, Linux, Node 22.22.2
and headless Chrome 158.0.8127.88. Each invocation used a fresh browser
profile. The eight rounds placed each build in each position twice.
The construction suite alternated components first and inline first.
The heap suite rotated the order for four additional runs.

Use the [build instructions](COMPARISON.md#reproduce) to generate the Solid
adapter and verify the bundle sizes. For the four-build comparison, assign
A to Owl 3, B to current Owl 4, C to Solid and D to previous Owl 4. Run
[run.mjs](run.mjs) once with `--construction=components` or
`--construction=inline`, then once without flags, in each of these orders.

```text
ABDC  BCAD  CDBA  DACB  ACBD  CADB  BDAC  DBCA
```

For `--heap` use ABCD, BCDA, CDAB and DABC. The Owl 4 builds were
uncommitted snapshots. The minified browser bundle SHA-256 prefixes
were `3531730941af` (current) and `0925419ee8a1` (previous). Rebuilding
changes the embedded timestamp.
