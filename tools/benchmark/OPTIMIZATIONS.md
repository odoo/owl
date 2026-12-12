# Owl 4 construction, list updates and tree shaking

Measured on 2026-12-13 with production builds of Owl 3 beta 3 (`c809bec5`),
Owl 4 before (`e71f89d5`) and after (`eeba3611`), and SolidJS 1.9.12.
The two Owl 4 builds use the same templates and explicit readers.
The [previous comparison](ARGUMENTS.md) covers the earlier change in prop
semantics.

## Findings

- **Reordering was the clearest win.** Ten swaps in a plain list took
  1.35 ms, down from 4.25 ms. Five remove/restore pairs took 1.00 ms,
  down from 2.95 ms. Each operation was faster in all eight rounds.
  Retaining common ends and indexing only displaced rows helps even on
  ordinary arrays.
- **The interactive table still pays for proxy access.** Swapping two
  distant rows took 35% less time and removing a middle row took 21%
  less. Solid was faster on both. Owl 4 matched Solid on sparse edits
  and used 42% less JS heap for the populated interactive table.
- **Component construction remains a good place to investigate.** The
  smaller scope saved about 16 bytes per live component row. The timings
  for 1,000 components were effectively tied. Solid created those rows
  in 2.85 ms against Owl 4's 7.45 ms. Owl 4 updated 1,000 children in
  3.95 ms against 5.20 ms for Solid across ten writes.
- **Creating the table was slower in the mixed benchmark.** The median
  rose from 13.35 to 14.80 ms. A separate longer run found a smaller
  difference, described below. Keep the mixed result in mind for apps
  that repeatedly construct tables.
- **Tree shaking helped selective imports most.** Importing only `computed`
  from the runtime went from 8,037 to 2,055 bytes gzipped. A working
  precompiled counter still ships 9,230 bytes against Solid's 4,914.
  The full build gained 281 bytes gzipped and the source gained 29 lines.

## Browser results

Headless Chrome 158.0.8127.88 on Linux, AMD Ryzen 5 PRO 7530U, AC power.
The build, type checks and test suite finished before measurement. Existing
desktop browsers were active in the background. Each build ran twice in
each position over eight rounds, with a fresh Chrome profile per round.
Compare the builds within this run. The ranges show how much results varied.

Each timing is the median of eight run medians in milliseconds. Each run
discards five warmups and measures 15 iterations. Parentheses show the
lowest and highest run medians for Owl 4. Chrome's clock resolution is
about 0.1 ms. The timer stops when the DOM reflects the update, before
paint. The harness replaces Owl 3's frame wait with a microtask.

| Operation, ms | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| create 1000 rows | 13.35 | 13.35 (12.6–14.7) | 14.8 (12.8–16.2) | 15.5 |
| replace all rows | 17.2 | 18.8 (17.7–20.6) | 18 (15.6–21.5) | 19.25 |
| update every 10th row | 6.6 | 0.7 (0.6–0.8) | 0.7 (0.6–0.8) | 0.7 |
| select row | 5.35 | 1.7 (1.4–1.9) | 1.7 (1.5–2) | 1.9 |
| swap rows | 5.15 | 2.55 (2.2–3.2) | 1.65 (1.3–2.1) | 1.2 |
| remove row | 6.7 | 3.05 (2.8–4.1) | 2.4 (1.5–2.9) | 1.3 |
| clear rows | 2.6 | 2.4 (2.1–3) | 2.4 (1.7–2.8) | 3.8 |
| 50 edits in 50 fields | 5.2 | 1.1 (0.9–1.2) | 1 (0.8–1.1) | 1.2 |
| 50 edits in 300 fields | 17.05 | 1.15 (0.8–1.4) | 1 (0.9–1.2) | 1.2 |
| 10 updates to 100 child props | 2.6 | 0.6 (0.5–0.9) | 0.55 (0.5–0.8) | 0.9 |
| 10 updates to 1000 child props | 54.45 | 3.85 (3.5–4.5) | 3.95 (3.6–4.9) | 5.2 |
| 10 updates to 2000 child props | 123 | 7.95 (6.8–9.3) | 8.3 (8–10) | 10.9 |
| create 1000 components | 8.5 | 7.5 (6.3–8.5) | 7.45 (6.2–9.1) | 2.85 |
| clear 1000 components | 1.2 | 0.8 (0.7–1) | 0.9 (0.6–1) | 0.5 |
| replace 1000 records with same IDs | 6.2 | 0.8 (0.6–1) | 0.8 (0.6–0.9) | — |
| 10 swaps in plain list | 3.1 | 4.25 (3.5–5) | 1.35 (1.1–1.7) | 1.9 |
| 5 remove and restore pairs in plain list | 2.9 | 2.95 (2.5–3.4) | 1 (0.9–1.3) | 1.35 |
| 10 updates to 1000 children, direct signal | — | 4.1 (3.4–5.6) | 3.85 (3.6–4.7) | — |

The table uses a proxy array in Owl and a mutable store in Solid. Plain
lists use prepared arrays of the same records. The swap and remove/restore
controls each exercise ten DOM updates on 1,000 items. The harness checks
that retained elements keep their identities. Component lists use
`label="() => row.label"` on both Owl 4 builds. The same-ID replacement
check verifies every new label and every original list element. Solid's
`For` keys by object identity, so the benchmark skips this case for Solid.

Each form edit waits for the corresponding computed output. A child update
sample includes ten separately flushed writes. Both Owl 4 builds pass a
signal directly. The second 1,000-child measurement repeats the same case
and serves as a check on timing variability.

### Creation check

The full table benchmark interleaves creation, replacement, edits and
removal. In a separate check, four rounds alternated the order of the
two Owl 4 builds with 15 warmups and 45 measurements per case. Each page
first filled and cleared a component list with the same prepared array of
3,000 records. It then repeatedly pushed 1,000 freshly generated records
into an empty interactive table and cleared it, waiting for the DOM between
operations. Medians and ranges are in milliseconds.

| Isolated workload | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Create 3,000 components | 14.70 (14.1–15.3) | 14.45 (13.8–14.8) |
| Clear 3,000 components | 2.25 (2.2–2.5) | 2.40 (2.4–2.5) |
| Create 1,000 interactive rows | 13.05 (12.9–13.8) | 13.20 (12.8–13.7) |

The isolated table medians differed by about 1%. Both warmup and the
operation sequence changed, so this check cannot establish what caused
the 11% difference in the mixed workload.

## Memory

Median JS heap delta in KiB over four rounds, with explicit GC. The baseline
is an empty list after a 100-row warmup. The figures include row data and
bindings and exclude native DOM storage. Cleared deltas use the same baseline.
The table repeats five fill and clear cycles. The subscription probes start
with the signals already allocated and measure individual effects and their
disposers. Solid uses root-based disposal, so those cells are left blank.

| JS heap delta, KiB | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| 5000 interactive table rows | 5916 | 5716 | 5282 | 9083 |
| after clearing table | 869 | 491 | 220 | 699 |
| after clearing table 5 times | 882 | 513 | 240 | 711.5 |
| 5000 live components | 8239 | 3389 | 3308.5 | 2521 |
| after clearing components | 112 | 77.5 | 76 | 37 |
| 5000 plain rows | 1914 | 2286 | 2287 | 3096.5 |
| after clearing plain rows | 15 | 9 | 9 | 90.5 |
| 5000 rows with empty child lists | 1262 | 2890 | 2893 | 4560 |
| after clearing empty child lists | 12 | 19 | 21 | 31 |
| 10000 unobserved signals | 2662 | 1217 | 1222 | 1331 |
| 10000 signals, 1 effect | 162 | 325 | 321 | — |
| after disposing the effect | 3 | 14.5 | 9 | — |
| 1 signal, 10000 effects | 2829 | 1430 | 1429 | — |
| after disposing 10000 effects | 24 | 30.5 | 29.5 | — |
| 100 signals, 100 effects | 270 | 330 | 330 | — |
| after disposing 100 effects | 1.5 | 10 | 6 | — |

A reactive array now has one dependency for list iteration. Reads of
individual positions still subscribe separately. The interactive table
saved 434 KiB live and 273 KiB after five clears. The plain list uses an
ordinary array in a signal, so its live heap barely changed.

## Source and bundle sizes

TypeScript code lines from `cloc --include-ext=ts packages/*/src`, excluding
comments and blank lines. The installed Solid package contains built
JavaScript and declarations.

| Code lines | Owl 3 | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: | ---: |
| Core | 2,307 | 2,326 | 2,357 |
| Runtime including BlockDOM where present | 3,733 | 2,267 | 2,258 |
| Compiler | 2,661 | 2,140 | 2,147 |
| Package entry point | 20 | 22 | 22 |
| Total | 8,721 | 6,755 | 6,784 |

Minified / gzipped bytes, ES2022, gzip level 9. The export sets and
counters use the same esbuild version. The browser IIFE is the production
distribution. Every counter had to mount and update on click. For direct
template imports the harness also disables runtime compilation and checks
that an unused view disappears.

| Bundle | Owl 3 | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: | ---: |
| Core signal, computed and effect | 6,705 / 2,574 | 10,594 / 4,286 | 10,852 / 4,388 | 6,937 / 2,691 |
| Precompiled counter | 58,287 / 19,745 | 24,978 / 9,545 | 24,223 / 9,230 | 12,300 / 4,914 |
| Counter with direct template import | — | 24,936 / 9,527 | 24,181 / 9,209 | — |
| Public runtime | 65,323 / 22,103 | 37,760 / 13,590 | 37,257 / 13,385 | 45,758 / 16,904 |
| Runtime including internal helpers | — | 51,102 / 18,150 | 51,550 / 18,353 | — |
| Browser IIFE with XML compiler | 104,756 / 34,590 | 83,059 / 28,678 | 83,650 / 28,959 | — |

These additional measurements bundle one export at a time from
`@odoo/owl-runtime`. They cannot be added together because the exports
share code.

| Runtime export | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| `signal` | 19,860 / 7,643 | 8,005 / 3,357 |
| `computed` | 20,897 / 8,037 | 4,525 / 2,055 |
| `effect` | 19,861 / 7,641 | 3,606 / 1,668 |
| `onCleanup` | 19,933 / 7,660 | 352 / 253 |
| `useProps` | 26,053 / 9,503 | 9,744 / 3,944 |
| `toRaw` | 19,859 / 7,644 | 83 / 98 |

The app publishes the DevTools hook when the first app is constructed.
Version metadata uses the version constant directly. Object validation
can load independently of the validator namespace. Native listeners can
omit delegation. The compiler now selects the listener helper, so regenerate
precompiled templates when upgrading.

The public signal retains `signal.Array`, `signal.Map`, `signal.Object` and
`signal.Set`. Consumers of `signal` still pull in the shallow proxy code.
The counter shrank by 315 bytes gzipped, while the full browser bundle grew
by 281 bytes and the three core primitives grew by 102 bytes.

## Node checks

Node 22.22.2 ran four rounds of the collection harness in alternating
order. Times are median milliseconds for a tracked pass over 1,000 entries
or 1,000 writes. These short probes have overlapping ranges.

| Map operation | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| `get` | 0.141 | 0.136 |
| `values` | 0.058 | 0.058 |
| `entries` | 0.104 | 0.100 |
| `forEach` | 0.021 | 0.022 |
| `set`, one key observed | 0.116 | 0.104 |

All five disposal probes reported zero live keys in every run. The new
build also completed all 12 reactivity microbenchmarks.

## Reproduction

Use Node 22.22.2 and Bash. Install the
[optional Solid dependencies](COMPARISON.md#reproduce) in the new checkout.
Run `npm run build` in all three Owl checkouts. Run the following in the new
checkout to use the same benchmark code for both Owl 4 builds.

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
for flag in --heap ''; do
  orders="abdc bcad cdba dacb"
  if [[ -z "$flag" ]]; then orders+=" acdb cbad bdca dabc"; fi
  for order in $orders; do
    args=()
    for i in 0 1 2 3; do
      key=${order:i:1}
      args+=("${!key}")
    done
    node tools/benchmark/run.mjs $flag "${args[@]}"
  done
done
node --expose-gc tools/benchmark/collections.mjs
npm run bench -w packages/owl-core
```
