# Owl 3, Owl 4 and SolidJS

Measured on 2026-12-12 with headless Chrome 158.0.8127.88 on Linux, AMD Ryzen 5
PRO 7530U, on AC power. Owl 3 is `c809bec5` (3.0.0-beta.3), Owl 4 is the
experimental branch at `48861b6f`, and SolidJS is 1.9.12. All used production
browser bundles.

See the [follow-up investigation](COSTS.md) for tree shaking, reactive core
size and component allocations.

## Findings

- **Localized edits scale well in Owl 4.** Going from 50 fields to 300 more
  than tripled the cost of editing the Owl 3 form. Owl 4 and Solid stayed
  around half a millisecond for 50 edits. The differences between these two
  are close to Chrome's timer resolution.
- **There is a cost to creating bindings.** Owl 3 had the fastest median
  creation and replacement times. Owl 4 won back that cost on sparse updates.
  Solid had the fastest swaps, removals and updates across many child components.
- **The representation of a row matters.** Owl 4 saved 29% of the heap on
  component rows versus Owl 3, but used 18% more on plain rows and 10% more on
  the interactive table. Solid used the least memory on component rows and the
  most on the interactive table with a mutable store.
- **Small apps still pull in most of Owl.** A precompiled click counter
  ships 17.81 KiB compressed with Owl 4, close to the entire runtime at
  19.36 KiB. One place to investigate is the shared
  [template helpers object](../../packages/owl-runtime/src/rendering/template_helpers.ts).
  Even a template with no loops receives helpers for lists, slots and components.

## Size

TypeScript code lines from `cloc --include-ext=ts packages/*/src`, excluding
comments and blank lines. Owl 4 includes BlockDOM under the runtime. The
installed Solid package contains built JavaScript and type declarations, so
the source line counts cover the two Owl checkouts.

| Source | Owl 3 | Owl 4 |
| --- | ---: | ---: |
| Core | 2,307 | 2,311 |
| Runtime including BlockDOM | 3,733 | 2,818 |
| Compiler | 2,661 | 2,169 |
| Package entry point | 20 | 20 |
| Total | 8,721 | 7,318 |

Each pair below shows **minified / gzipped KiB** (1 KiB = 1,024 bytes).
Sizes are for ES2022, gzip level 9. The first three rows use the same
esbuild version for all three frameworks.

| Bundle | Owl 3 | Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Signal, computed and effect exports | 6.55 / 2.51 | 9.71 / 3.86 | 6.77 / 2.63 |
| Precompiled counter app | 56.91 / 19.27 | 50.56 / 17.81 | 12.01 / 4.80 |
| All runtime exports | 63.79 / 21.58 | 55.06 / 19.36 | 44.69 / 16.51 |
| Owl IIFE including XML compiler | 102.30 / 33.78 | 86.38 / 29.48 | — |

The counter includes the precompiled template, mount, signal, text and click
handler. The size script mounts each resulting bundle in jsdom and checks that
clicking changes 0 to 1. The runtime row exports all of `@odoo/owl-runtime`
or `solid-js` plus `solid-js/web` and `solid-js/store`. Their APIs differ.
The primitives row uses `createSignal`, `createMemo` and `createEffect` for
Solid. Solid compiles JSX ahead of time. Its Babel compiler never ships to
the browser in these tests.

## State change to updated DOM

Times are in **milliseconds**, with the median of six run medians followed by
their range. Each run used five warmups and 15 measured iterations. We ran all
six framework orders with a fresh Chrome profile per order and a separate page
per framework. A change of 0.1 ms is one timer tick. The two decimal places
in some medians come from averaging the middle two runs.

| Operation | Owl 3 | Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create 1,000 rows | 6.45 (6.3–6.6) | 7.00 (6.5–7.7) | 7.85 (7.4–8.8) |
| Replace all 1,000 | 7.55 (7.1–7.9) | 8.30 (7.9–9.1) | 9.35 (8.8–9.9) |
| Update 100 labels | 1.90 (1.6–2.2) | 0.30 (0.3–0.4) | 0.20 (0.2–0.3) |
| Select one | 1.45 (1.2–1.6) | 0.50 (0.4–0.6) | 0.60 (0.5–0.8) |
| Swap two | 1.35 (1.2–1.6) | 0.95 (0.9–1.1) | 0.50 (0.5–0.6) |
| Remove one | 1.75 (1.6–2.0) | 1.30 (1.2–1.5) | 0.70 (0.6–0.7) |
| Clear the rest | 1.00 (1.0–1.0) | 1.05 (0.9–1.2) | 1.05 (1.0–1.3) |
| 50 edits in 50 fields | 2.80 (2.6–3.0) | 0.50 (0.5–0.7) | 0.60 (0.5–0.7) |
| 50 edits in 300 fields | 9.40 (9.0–9.8) | 0.40 (0.4–0.6) | 0.50 (0.5–0.6) |
| 10 prop changes across 100 children | 1.15 (1.0–1.2) | 0.75 (0.7–1.4) | 0.50 (0.4–0.7) |
| 10 prop changes across 1,000 children | 10.80 (10.3–12.5) | 5.25 (4.5–6.2) | 3.35 (3.1–3.6) |
| 10 prop changes across 2,000 children | 21.70 (20.4–23.8) | 9.00 (8.6–10.3) | 6.65 (6.3–6.9) |

The interactive table uses Owl's proxy array and Solid's `createMutable`
with `batch` for each operation. Each row has an ID, a label, a click handler
and a class driven by a shared selection signal. Owl keys by ID and Solid's
`For` keys by object identity. Reorders reuse objects, replacements use new
IDs and objects, and a swap must preserve both DOM nodes. The results apply
to these implementations. Using per-row signals or a specialized selection
helper would be a different workload.

Form edits dispatch bubbling input events and wait individually for computed
uppercase output. Each prop change waits for the last child to update. The
harness checks all fields and children outside the timer. Owl 3's frame
scheduler runs via microtask for this comparison. Times include table data
generation and DOM mutation. They exclude initial mount, compilation, frame
waits, layout and paint.

## Memory

Median **JavaScript heap delta in KiB** over six separate runs in the same six
orders. The baseline is the empty mounted view after a 100-row warmup. Each
sample follows a 30 ms drain and two explicit collections. Row data, bindings
and JS wrappers count. Native DOM allocations and total browser memory are
outside this measurement.

| Workload | Owl 3 | Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| 10,000 unobserved numeric signals | 2,662 | 1,217 | 1,331 |
| 5,000 plain rows with two texts | 1,914 | 2,254 | 3,095 |
| 5,000 child components with one prop | 8,239 | 5,878 | 2,522 |
| 5,000 rows with an empty child list each | 1,262.5 | 3,150 | 4,560 |
| 5,000 interactive table rows | 5,916 | 6,480 | 9,083 |
| After clearing the table once | 869 | 504 | 700 |
| After the fifth fill and clear | 882 | 516 | 706 |
| After clearing plain rows | 15 | 7 | 90 |
| After clearing child components | 112 | 72 | 40 |
| After clearing rows with empty child lists | 12 | 19 | 31 |

The first three list shapes use a signal containing an array of plain objects.
They update by replacing the array. Only the interactive table uses a mutable
proxy. The signal measurement retains both getter and setter for Solid.
Owl 4's fifth table clear ranged from 514 to 717 KiB. An earlier smoke check
showed 2,494 KiB on the first clear, which did not recur in the six measured
runs. Longer runs would be needed to assess leaks.

## Reproduce

Use two checkouts with dependencies installed and `npm run build` completed
in each. Run from the Owl 4 root with Node 22.22.2 and Chrome on the path.
The Solid comparison has optional local dependencies. The regular Owl-only
runner still needs just Node and Chrome.

```sh
npm install --prefix tools/benchmark --no-save --package-lock=false \
  solid-js@1.9.12 babel-preset-solid@1.9.12 @babel/core@7.29.0 \
  babel-plugin-jsx-dom-expressions@0.40.6 esbuild@0.27.7 jsdom@25.0.1
owl3=/path/to/owl3
out=$(mktemp -d)
node tools/benchmark/compare.mjs "$owl3" . "$out/solid.js"
a="Owl3=$owl3/packages/owl/dist/owl.iife.min.js"
b="Owl4=packages/owl/dist/owl.iife.min.js"
c="Solid=$out/solid.js"
for flag in '' --heap; do
  for order in abc cba bca acb cab bac; do
    first=${order:0:1}
    second=${order:1:1}
    third=${order:2:1}
    node tools/benchmark/run.mjs $flag "${!first}" "${!second}" "${!third}"
  done
done
```

The loop uses Bash. The size script prints minified and gzipped byte counts.
The browser runner reports only the shared workloads when Solid participates.
The Owl-only heap run also reports dependency graph sizes.
