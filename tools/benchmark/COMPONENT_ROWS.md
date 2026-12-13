# Keyed component rows

The compiler can tell when removing a key is exactly what ends the lifetime
of a component. For example, each key here owns one Item.

```xml
<Item t-foreach="this.items()" t-as="item" t-key="item.id"
      label="() => item.label"/>
```

Previously Owl allocated a branch per key and a component node inside the
branch. Now the component node owns the row and holds the reactive item.
A new record with the same key updates the reader while preserving the
instance and DOM. The general list algorithm still handles moves and removal.
Dynamic components, named views, event catchers and compound bodies keep a
separate branch. See [rendering](../../packages/owl-runtime/src/rendering/README.md)
for how argument cleanup works.

The clearest gain was 224 KiB less live JS heap for 5,000 component rows
in both runs. Creation improved in the mixed suite, but the longer
construction benchmark showed no consistent speedup. The full browser
bundle grew by 275 bytes gzipped.

## Method

The previous build includes [template initialization](TEMPLATES.md) and
the earlier props optimization. Both Owl builds used minified production
bundles. Tests ran in headless Chrome 158.0.8127.88 on Linux with an AMD
Ryzen 5 PRO 7530U on AC power. Times are medians of six run medians with
the range in parentheses. Timers include the DOM update and stop before paint.

### Construction with 3,000 prepared records

The runner used all six permutations of the two Owl builds and SolidJS
1.9.12 with its production DOM transform. It alternated which case ran
first using `--construction=components` and `--construction=inline`.
Each case had 15 warmups and 45 timed samples. The inline version renders
the same labels without child components.

| Operation, ms | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create components | 7.45 (6.8–8) | 7.50 (6.9–9) | 5.15 (4.7–6.3) |
| Clear components | 1.10 (1–1.1) | 1.10 (0.9–1.2) | 1.20 (1–1.5) |
| Create inline | 4.25 (4–5.2) | 4.60 (3.9–5.2) | 3.85 (3.1–4.7) |
| Clear inline | 0.50 (0.5–0.7) | 0.60 (0.6–0.7) | 0.60 (0.5–0.8) |

Each Owl build won three rounds of component creation. The inline case
still uses ordinary branches, but shares the revised list code. Its median
creation time increased by 0.35 ms with overlapping ranges. This warrants
watching in future runs.

### Mixed suite

The default runner alternated build order and used five warmups and 15
samples. Creation of 1,000 components improved in all six pairs and
clearing improved in five. The different list sizes, warmup and surrounding
work make it hard to isolate why the two suites differ.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Create 1000 rows | 9.35 (8.5–10.6) | 9.05 (8.3–9.6) |
| Replace all rows | 12.30 (11.2–13.2) | 11.35 (10.9–12.2) |
| Update every 10th row | 0.40 (0.4–0.5) | 0.50 (0.4–0.5) |
| Select row | 1.00 (0.9–1.1) | 0.95 (0.9–1.1) |
| Swap rows | 0.95 (0.7–1.1) | 0.85 (0.8–1.1) |
| Remove row | 1.35 (1.1–1.6) | 1.20 (1.2–1.5) |
| Clear rows | 1.45 (1.2–1.7) | 1.40 (1.2–1.6) |
| 50 edits in 50 fields | 0.70 (0.6–0.7) | 0.60 (0.5–0.7) |
| 50 edits in 300 fields | 0.60 (0.6–0.8) | 0.60 (0.5–0.7) |
| 10 updates to 100 child props | 0.40 (0.3–0.6) | 0.50 (0.3–0.6) |
| 10 updates to 1000 child props | 2.65 (2.5–3.1) | 2.60 (2.4–3.2) |
| 10 updates to 2000 child props | 5.35 (4.5–6.2) | 5.00 (4.9–5.1) |
| 10 updates to 1000 children, direct signal | 2.50 (2.4–3.6) | 2.60 (2.5–3.2) |
| Create 1000 components | 4.40 (3.8–5) | 3.80 (3.6–4.1) |
| Clear 1000 components | 0.60 (0.5–0.7) | 0.40 (0.3–0.5) |
| Replace 1000 records with same IDs | 0.60 (0.5–0.6) | 0.60 (0.5–0.7) |
| 10 swaps in plain list | 1.00 (0.9–1.1) | 1.00 (0.9–1.1) |
| 5 remove and restore pairs in plain list | 0.75 (0.7–0.9) | 0.80 (0.7–0.8) |
| Create 1000 inline rows | 2.00 (1.8–2.5) | 1.95 (1.7–2.2) |
| Clear 1000 inline rows | 0.30 (0.2–0.4) | 0.20 (0.2–0.3) |

### Retained heap

The table shows medians of two `--heap` runs in opposite build orders.
Deltas are relative to a warmed empty list after forced GC. They include
input records and exclude native DOM storage. The component difference
averages about 46 bytes per row. The smaller changes in the other cases
suggest some of that saving is common to lists.

| Operation, KiB | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5000 interactive table rows | 5288 | 5269 |
| 5000 live components | 2818.5 | 2594.5 |
| After clearing components | 65.5 | 50.5 |
| 5000 inline rows | 1751.5 | 1728 |
| 5000 plain rows | 2295 | 2266 |
| 5000 rows with empty child lists | 2893.5 | 2871 |

### Bundle sizes

Measured with `tools/benchmark/compare.mjs`. The full minified browser
build grew from 84,278 to 85,101 bytes before compression. Precompiled
templates need recompilation with the matching runtime to use the new helper.

| Gzipped bytes | Previous Owl 4 | New Owl 4 | Change |
| --- | ---: | ---: | ---: |
| Browser with compiler | 29,140 | 29,415 | +275 |
| Public runtime | 13,391 | 13,425 | +34 |
| Runtime with internal helpers | 18,457 | 18,655 | +198 |
| Precompiled counter | 9,146 | 9,170 | +24 |
| Direct template counter | 9,126 | 9,151 | +25 |
