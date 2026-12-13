# Component template contexts

This comparison starts at `e6f89ba0`, including [direct loop variable
reads](ROW_CONTEXTS.md). The new build also isolates `t-call` arguments.
See the [template call rules](../../OWL4_DESIGN.md#template-calls).

A compiled component receives its instance as the JavaScript receiver.
For `<li t-out="this.label()"/>`, the hoisted binding reads
`self => self.label()` and stores a reference to the instance. A template
that needs a lexical scope can still create one. Explicit arguments in
a named view or template call remain separate from the receiver.

Events carry the host node separately from the input to the handler. This
lets a button call a method directly on its instance while still routing
events and errors to the slot insertion site. Compiling the DevTools
templates showed that 9 of 14 could skip the root context. Without the
event change, all 14 still needed one. This count measures coverage in
one application.

## Measurements

Minified production builds in headless Chrome 158.0.8127.88 on Linux with
an AMD Ryzen 5 PRO 7530U on AC power. Each time is the median of six run
medians in milliseconds. Parentheses show the range. The runner alternated
which Owl build went first.

### Retained JS heap

The clearest benefit is a saving of 97 KiB for 5,000 live component rows,
about 20 bytes per component. The interactive table grew by 20 KiB.
Its event handlers already had a row context and now retain the host too.

These are medians of four forced-GC runs with alternating build order,
relative to a warmed empty list. They include data and exclude native DOM
storage. One baseline inline sample reported a negative post-clear delta
of 1,055 KiB. Two additional runs brought the total to four and confirmed
the other sample. All four are included.

| Operation, KiB | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5000 interactive table rows | 5263 | 5283 |
| 5000 live components | 2413.5 | 2316.5 |
| After clearing components | 56 | 56 |
| 5000 inline rows | 1550.5 | 1551 |
| 5000 plain rows | 2088.5 | 2088 |
| 5000 rows with empty child lists | 2405 | 2405 |

### First render of 4,000 prepared components

Each run used ten warmups and 21 samples. The first three cases are
handwritten control functions that still receive an ordinary context.
The rest use compiled XML. The one-field and one-signal labels were
essentially tied. The two-label subtree had a higher median.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Context and direct assignment | 0.45 (0.2–0.6) | 0.40 (0.3–0.5) |
| Context and effect | 0.60 (0.6–0.8) | 0.60 (0.5–0.7) |
| Context, effect and signal read | 0.60 (0.5–1.1) | 0.60 (0.5–1.1) |
| Static label | 2.55 (2.3–3.1) | 2.75 (2.4–3) |
| One field label | 3.40 (3.1–3.8) | 3.30 (3.1–3.6) |
| One signal label | 3.60 (3.1–4) | 3.55 (3.1–4.1) |
| Insertion of signal labels | 0.85 (0.8–1) | 0.90 (0.9–1) |
| Two labels inside a subtree | 8.95 (8.5–11.2) | 9.75 (9–10.9) |

### Creation of 3,000 rows

The construction benchmark used all six permutations of the two Owl
builds and SolidJS 1.9.12. It alternated which case ran first, with 15
warmups and 45 samples. The lower component creation median includes
three wins, two losses and one tie. The smaller mixed suite moved in
the other direction. These runs give no consistent evidence of a speedup.

| Operation, ms | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create components | 7.75 (5.7–8) | 6.90 (6–7.9) | 5.20 (4.7–8.4) |
| Clear components | 1.00 (0.7–1.3) | 0.90 (0.8–0.9) | 1.00 (0.9–1.8) |
| Create inline | 4.45 (3.6–5.6) | 3.75 (3.5–4.4) | 3.60 (3.2–4.8) |
| Clear inline | 0.65 (0.5–0.8) | 0.55 (0.5–0.6) | 0.65 (0.5–0.9) |

### Mixed suite

The standard runner uses five warmups and 15 samples per operation.
Timings include the DOM update and stop before paint.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Create 1000 rows | 9.15 (8.8–9.7) | 8.65 (8–10.2) |
| Replace all rows | 12.35 (11.3–14.1) | 11.95 (10.1–13.1) |
| Update every 10th row | 0.50 (0.4–0.6) | 0.40 (0.4–0.4) |
| Select row | 1.00 (0.9–1.1) | 1.05 (0.8–1.1) |
| Swap rows | 0.90 (0.7–1) | 0.80 (0.6–0.9) |
| Remove row | 1.30 (1.1–1.6) | 1.20 (0.9–1.4) |
| Clear rows | 1.40 (1.3–1.5) | 1.25 (1.1–1.4) |
| 50 edits in 50 fields | 0.60 (0.5–0.8) | 0.60 (0.5–0.7) |
| 50 edits in 300 fields | 0.60 (0.5–1.1) | 0.60 (0.5–0.8) |
| 10 updates to 100 child props | 0.45 (0.3–0.6) | 0.50 (0.3–0.6) |
| 10 updates to 1000 child props | 2.55 (2.4–3) | 2.80 (2.3–3) |
| 10 updates to 2000 child props | 5.20 (4.9–5.7) | 4.90 (4.4–5.1) |
| 10 updates to 1000 children, direct signal | 2.60 (2.3–3.2) | 2.55 (2.4–2.7) |
| Create 1000 components | 3.45 (3.2–3.7) | 3.70 (3.3–4.1) |
| Clear 1000 components | 0.40 (0.4–0.5) | 0.50 (0.4–0.5) |
| Replace 1000 records with same IDs | 0.50 (0.5–0.7) | 0.60 (0.5–0.8) |
| 10 swaps in plain list | 0.80 (0.7–1) | 0.85 (0.7–1.4) |
| 5 remove and restore pairs in plain list | 0.70 (0.6–0.8) | 0.65 (0.6–0.8) |
| Create 1000 inline rows | 1.70 (1.6–1.9) | 1.70 (1.6–2.8) |
| Clear 1000 inline rows | 0.25 (0.2–0.3) | 0.30 (0.2–0.3) |

### Bundle sizes

The minified browser build grew from 86,504 to 87,132 bytes before
compression. The compiler and runtime share a private calling convention.
Recompile existing templates when switching to this build.

| Gzipped bytes | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Browser with compiler | 29,958 | 30,165 |
| Runtime with internal helpers | 18,692 | 18,711 |
| Precompiled counter | 9,173 | 9,174 |
| Direct template counter | 9,151 | 9,153 |
