# Template initialization

This comparison starts with the [props optimization](CONSTRUCTION.md)
already applied to Owl 4. Both builds use the same component constructor,
scope, effect implementation and scheduler.

## What changed

For a fixed HTML tag with no attributes or children to copy, the compiler
emits `elementFactory`. The factory creates the tag in an inert document on
each call. Larger blocks still use `cloneNode(true)`. Dynamic tags keep their
per-tag cache. Separating the factories lets a precompiled view import only
the one it uses.

For a plain `t-out` that occupies the entire block root, the compiler emits
`bindContent`. On the first successful read, a nonempty string or number can
fill the element directly. The effect keeps a reference to the resulting
text node and caches the previous value. Subsequent writes use the existing
output logic. Empty values get a text node, and markup or a lazy template
can replace it with a range. Nested outputs and outputs with siblings still
use the usual clone paths and grouping.

This keeps tracking, cleanup and suspension active on the very first read.
An earlier experiment compared new values against live DOM text. That added
a DOM read on each update and was slower in a child update test. The final
implementation compares values in JavaScript.

## Measurements

Production bundles in headless Chrome 158.0.8127.88 on Linux with an AMD
Ryzen 5 PRO 7530U on AC power. Each time is the median of six run medians
in milliseconds. Parentheses show the range. Each build ran first three
times in paired tests. Compare within this run, as desktop activity and JIT
warmup can shift the absolute times.

### First render of 4,000 prepared components

Each case starts with fresh instances. Construction, verification, later
edits, and disposal are outside the timer. The first three cases retain
their context to make the work observable. One writes a field directly,
one performs that write inside a render effect, and one subscribes to a
signal in the effect. They include the scope change and template call.
Each run used ten warmups and 21 samples.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Context and direct assignment | 0.45 (0.3–0.7) | 0.45 (0.3–0.6) |
| Context and effect | 0.50 (0.4–0.6) | 0.50 (0.4–0.7) |
| Context, effect and signal read | 0.80 (0.5–1.2) | 0.60 (0.5–0.7) |
| Static label | 2.55 (2.3–2.7) | 2.35 (2.3–2.9) |
| One field label | 4.05 (3.8–4.5) | 3.20 (3–3.9) |
| One signal label | 4.50 (4.1–4.8) | 3.40 (3.2–4) |
| Insertion of signal labels | 0.95 (0.9–1.1) | 0.95 (0.8–1.4) |
| Two labels inside a subtree | 9.40 (8.5–10.8) | 8.60 (8–9.2) |

Rendering a single field took 21% less time and rendering a signal label
took 24% less time. Both improved in all six paired rounds. Insertion had
the same median. The larger subtree, context and subscription controls
still run the original code. Their variation is a useful check on noise.
The probe cannot assign a precise cost to each allocation by subtracting
medians. It does show that scope entry and effect setup together were
small compared with rendering the DOM.

### Complete lists with 3,000 rows

These include all construction, the keyed list, DOM insertion and waiting
for the DOM update. The two lists have identical labels. One creates a
child per row. The other renders the label inline. The comparison used all
six permutations of the three builds, alternating list order, with 15 warmups
and 45 measurements per case. SolidJS 1.9.12 used its production DOM
transform.

| Operation, ms | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create components | 8.00 (7.7–9.4) | 7.70 (7.2–9.5) | 5.20 (4.9–6.8) |
| Clear components | 1.05 (0.9–1.3) | 1.15 (1–1.2) | 1.20 (1.1–1.6) |
| Create inline | 4.85 (4.7–5.9) | 4.45 (4.2–4.8) | 3.70 (3.4–4.5) |
| Clear inline | 0.60 (0.6–0.7) | 0.60 (0.5–0.6) | 0.60 (0.5–0.8) |

Inline creation improved in all six rounds. Component creation improved in
five rounds, with a much smaller change than the isolated template test.
In the mixed suite below, creation of 1,000 components was effectively tied.
These results support the optimization for simple labels. They give little
evidence of a general speedup for component-heavy applications.

A separate headless Firefox 160.0.1 check used four pairs, alternating
build and list order. Component creation had a median of 18.5 ms before
and 17.5 ms after. Only the first pair favored the new code. Inline
creation went from 12 to 12.5 ms. The ranges overlap and there is no
clear speedup in Firefox.

### Mixed suite

The standard runner uses 5 warmups and 15 measurements. Timings stop at
DOM update, before paint. The median for 50 edits in 50 fields rose by
0.10 ms. That is one timer tick in these runs. This form uses nested
bindings and still follows the original clone path.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Create 1000 rows | 9.95 (8.7–10.6) | 9.45 (8.4–10.8) |
| Replace all rows | 12.30 (11.6–13.9) | 12.00 (10.7–13.9) |
| Update every 10th row | 0.45 (0.4–0.5) | 0.45 (0.4–0.5) |
| Select row | 1.00 (0.8–1.3) | 1.00 (0.8–1.1) |
| Swap rows | 0.90 (0.8–1.2) | 0.90 (0.7–1.1) |
| Remove row | 1.45 (1.1–1.7) | 1.15 (1–1.6) |
| Clear rows | 1.50 (1.1–1.6) | 1.35 (1.2–1.5) |
| 50 edits in 50 fields | 0.65 (0.6–0.8) | 0.75 (0.7–0.8) |
| 50 edits in 300 fields | 0.65 (0.6–0.7) | 0.70 (0.6–0.7) |
| 10 updates to 100 child props | 0.40 (0.3–0.6) | 0.50 (0.4–0.6) |
| 10 updates to 1000 child props | 2.80 (2.6–3.1) | 2.70 (2.5–3.2) |
| 10 updates to 2000 child props | 5.80 (5.2–6.4) | 5.00 (4.7–6.4) |
| 10 updates to 1000 children, direct signal | 2.70 (2.5–3) | 2.50 (2.4–2.7) |
| Create 1000 components | 4.35 (4.2–4.9) | 4.40 (3.9–4.7) |
| Clear 1000 components | 0.50 (0.4–0.6) | 0.50 (0.4–0.6) |
| Replace 1000 records with same IDs | 0.55 (0.5–0.6) | 0.55 (0.5–0.6) |
| 10 swaps in plain list | 1.00 (0.9–1.3) | 1.00 (0.9–1.4) |
| 5 remove and restore pairs in plain list | 0.85 (0.6–1) | 0.85 (0.6–0.9) |
| Create 1000 inline rows | 2.20 (1.8–2.6) | 1.90 (1.7–2.3) |
| Clear 1000 inline rows | 0.30 (0.2–0.4) | 0.30 (0.2–0.3) |

### Memory and bundle sizes

Median JS heap deltas in KiB over two opposite build orders after explicit
collection. These include the input data and exclude native DOM storage.

| Operation, KiB | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5000 interactive table rows | 5282 | 5291 |
| 5000 live components | 2799.5 | 2817 |
| After clearing components | 69 | 65 |
| 5000 inline rows | 1734 | 1750 |
| 5000 plain rows | 2287 | 2295 |
| 5000 rows with empty child lists | 2893 | 2891 |

The live component list used about 18 KiB more, or 0.6%. The inline control
had a similar increase.

| Production bundle, gzip bytes | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Public runtime | 13,391 | 13,391 |
| Runtime with internal helpers | 18,359 | 18,457 |
| Browser build including compiler | 28,965 | 29,140 |
| Precompiled counter | 9,230 | 9,146 |
| Direct template import counter | 9,209 | 9,126 |

Existing precompiled templates continue to use their original helpers.
Recompile with the new compiler and matching runtime to use the new path.

## Reproduction

Use the [benchmark setup](README.md#component-construction) and Node 22.
Run the same harness against production IIFEs with and without the template
changes. Alternate build order and run the complete list comparison in
both orders with a freshly built Solid adapter.

```sh
before=Previous=/path/to/previous/owl.iife.min.js
after=New=packages/owl/dist/owl.iife.min.js
solid=Solid=/path/to/solid.js
node tools/benchmark/run.mjs --construction=templates "$before" "$after"
node tools/benchmark/run.mjs --construction=components "$before" "$after" "$solid"
node tools/benchmark/run.mjs --construction=inline "$solid" "$after" "$before"
node tools/benchmark/run.mjs "$before" "$after"
node tools/benchmark/run.mjs --heap "$after" "$before"
```
