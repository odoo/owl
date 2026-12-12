# Owl 4 with construction-only arguments

Measured on 2026-12-13 in Chrome 158.0.8127.88 on Linux, AMD Ryzen 5 PRO
7530U, on AC power. The comparison uses Owl 3 beta 3 (`c809bec5`), Owl 4
before this change (`287e9e46`), Owl 4 with this change, and SolidJS 1.9.12.
The [design notes](../../OWL4_DESIGN.md#arguments-are-values) describe the
new contract and how to migrate templates.

## What changed

- **Ten updates to 1,000 children fell from 8.90 to 3.65 ms.** The previous
  build already reached 4.70 ms when given the signal itself. With that
  same template on both builds, the new median was 3.45 ms, a 27% reduction.
  Passing the signal accounts for much of the gain.
- **Creating 1,000 child components took 28% less time.** Replacing 1,000
  records under the same keys took 1.00 ms, down from 1.65 ms. All 1,000
  labels changed and every list element kept its identity.
- **5,000 live component rows used 31% less JS heap**, saving about 312
  bytes per row including its binding. After clearing, the median delta
  rose from 72 to 78 KiB. Plain rows and the interactive table used
  essentially the same amount of memory as before.
- **The main remaining costs are visible on creation.** Solid created the
  components in half the time and used 26% less heap for them. Owl 3
  created and replaced the interactive table fastest. The two Owl 4 builds
  overlapped across most workloads without child components.

## Source and bundle sizes

TypeScript code lines counted with `cloc --include-ext=ts packages/*/src`.
The installed Solid package contains built JavaScript and declarations.

| Code lines | Owl 3 | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: | ---: |
| Core | 2,307 | 2,326 | 2,326 |
| Runtime including BlockDOM where present | 3,733 | 2,455 | 2,267 |
| Compiler | 2,661 | 2,171 | 2,140 |
| Entry point | 20 | 22 | 22 |
| Total | 8,721 | 6,974 | 6,755 |

Minified / gzipped bytes, gzip level 9. The export sets and counter
use esbuild targeting ES2022. The browser IIFE is Owl's production build.
The counter includes mounting a precompiled button and updating the text
on click. The size script verifies the click. The precompiled Owl 4
runtime exposes extra compiler helpers through a separate internal module.

| Bundle | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| Signal, computed and effect | 6,705 / 2,574 | 10,594 / 4,286 | 10,594 / 4,286 | 6,937 / 2,691 |
| Counter | 58,287 / 19,745 | 26,670 / 10,158 | 24,978 / 9,545 | 12,300 / 4,914 |
| Counter with direct template import | — | 26,628 / 10,139 | 24,936 / 9,527 | — |
| Public runtime | 65,323 / 22,103 | 39,407 / 14,068 | 37,760 / 13,590 | 45,758 / 16,904 |
| Runtime including internal exports | — | 52,945 / 18,762 | 51,102 / 18,150 | — |
| Browser IIFE with XML compiler | 104,756 / 34,590 | 85,497 / 29,456 | 83,059 / 28,678 | — |

## DOM timings

Each cell gives the median of four run medians in milliseconds. Parentheses
show the range of those four medians for Owl 4. Each run uses five warmups
and 15 measured iterations. The four orders balance position and immediate
neighbors. Chrome's timer resolution is about 0.1 ms. Small differences
within overlapping ranges are inconclusive.

| State change through DOM update, ms | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| create 1000 rows | 12.2 | 14.05 (13.4–15.1) | 14.2 (12.5–15.1) | 14.2 |
| replace all rows | 15.65 | 20.85 (19.1–21.2) | 19.4 (17.1–20.1) | 18.45 |
| update every 10th row | 6.15 | 0.7 (0.7–0.9) | 0.75 (0.5–0.9) | 0.6 |
| select row | 4.3 | 1.7 (1.3–2) | 1.5 (1.4–1.6) | 1.8 |
| swap rows | 4.05 | 2.85 (2–3.2) | 2.45 (2.2–3) | 1 |
| remove row | 5.65 | 3.6 (2.8–3.9) | 3.25 (2.3–3.7) | 1.05 |
| clear rows | 2.45 | 2.4 (2.2–3.2) | 2.3 (1.9–2.5) | 3.45 |
| 50 edits in 50 fields | 4.85 | 1.05 (0.9–1.5) | 0.95 (0.8–1) | 1.1 |
| 50 edits in 300 fields | 17.55 | 1.1 (0.9–1.2) | 0.9 (0.9–1.3) | 1.2 |
| 10 updates to 100 child props | 3.25 | 1.1 (1–1.6) | 0.5 (0.4–0.6) | 1.1 |
| 10 updates to 1000 child props | 46.1 | 8.9 (7.6–12.2) | 3.65 (3.5–5.3) | 5.3 |
| 10 updates to 2000 child props | 111.95 | 16.65 (14.7–18.8) | 7.7 (6.8–8.5) | 10.05 |
| create 1000 components | 9 | 9.7 (9–10.2) | 7 (6.5–8.3) | 3.5 |
| clear 1000 components | 1.1 | 1.15 (1–1.3) | 0.9 (0.8–1.1) | 0.5 |
| replace 1000 records with same IDs | 6.75 | 1.65 (1.4–1.8) | 1 (0.5–1.1) | — |
| 10 updates to 1000 children, direct signal | — | 4.7 (4.4–5.2) | 3.45 (3.3–4.3) | — |

Owl 3 commits in a microtask here to exclude the frame wait. The table
uses Owl's proxy array and Solid's mutable store. The form times 50 separate
input events and checks the corresponding computed outputs. Child updates
time ten successive writes, waiting for each DOM update and checking all
cells after the batch. The elapsed time excludes paint.

Owl 3 and the previous Owl 4 pass `v="this.value()"`. New Owl 4 passes
`v="this.value"` and calls `this.props.v()`. The direct signal control
repeats the latter on both Owl 4 builds. Solid uses its compiled JSX props.
Component lists pass `label="row.label"` on the earlier builds and
`label="() => row.label"` on new Owl 4. Creation and clearing use prepared
arrays. Replacement alternates two arrays with different objects and labels
but identical IDs. Solid's `For` keys by object identity, so that operation
would recreate the rows and is omitted.

## JavaScript heap

Median delta in KiB across four runs with explicit GC. Lists warm up with
100 rows and start from an empty list. Figures include JavaScript row data,
bindings and wrappers, excluding native DOM storage. Cleared values are
relative to the same empty baseline. The table repeats five fill and clear
cycles. Graph measurements start with signals allocated and include
individual immediate effects and their disposers, which differ from Solid's
root-based disposal.

| JS heap delta, KiB | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| 5000 interactive table rows | 5916 | 5717 | 5715.5 | 9093 |
| after clearing table | 869 | 494 | 491.5 | 704.5 |
| after clearing table 5 times | 882 | 516 | 511.5 | 718 |
| 5000 live components | 8240 | 4910.5 | 3389.5 | 2521 |
| after clearing components | 112 | 72 | 78 | 37.5 |
| 5000 plain rows | 1914 | 2286 | 2286 | 3096.5 |
| after clearing plain rows | 15 | 11 | 9 | 90.5 |
| 5000 rows with empty child lists | 1262 | 2891 | 2889 | 4560.5 |
| after clearing empty child lists | 12 | 23 | 16.5 | 31.5 |
| 10000 unobserved signals | 2662 | 1215.5 | 1217.5 | 1331 |
| 10000 signals, 1 effect | 162 | 325 | 325 | — |
| after disposing the effect | 3 | 12.5 | 15 | — |
| 1 signal, 10000 effects | 2829 | 1429 | 1430.5 | — |
| after disposing 10000 effects | 23 | 29 | 30 | — |
| 100 signals, 100 effects | 270 | 336.5 | 330.5 | — |
| after disposing 100 effects | 1.5 | 8.5 | 9.5 | — |

## Core checks

The two Owl 4 builds had byte-identical core modules in the benchmark.
On Node 22.22.2, one tracked pass over 1,000 Map entries took 0.156 ms
with `get`, 0.057 ms with `values`, 0.107 ms with `entries` and 0.020 ms
with `forEach`. Updating 1,000 keys with one observed key took 0.118 ms.
All five disposal probes reported zero live keys after GC. The core suite
also ran all 12 reactivity benchmarks. Its timings depend on the Node
process and hardware, so use the browser runs above for the props comparison.

## Reproduce

Build the three Owl checkouts with `npm run build` and install the
[optional Solid benchmark dependencies](COMPARISON.md#reproduce).
Run from the new checkout using Bash and Node 22.

```bash
owl3=/path/to/owl3
previous=/path/to/previous-owl4
out=$(mktemp -d)
node tools/benchmark/compare.mjs "$owl3" "$previous" "$out/solid.js"
node tools/benchmark/compare.mjs "$owl3" . "$out/solid.js"
a="Owl3=$owl3/packages/owl/dist/owl.iife.min.js"
b="Previous=$previous/packages/owl/dist/owl.iife.min.js"
c="Owl4=packages/owl/dist/owl.iife.min.js"
d="Solid=$out/solid.js"
for flag in '' --heap; do
  for order in abdc bcad cdba dacb; do
    args=()
    for i in 0 1 2 3; do
      key=${order:i:1}
      args+=("${!key}")
    done
    node tools/benchmark/run.mjs $flag --legacy-props=Previous "${args[@]}"
  done
done
node --expose-gc tools/benchmark/collections.mjs
npm run bench -w packages/owl-core
```
