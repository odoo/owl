# Shared render ownership

This prototype compares the previous [component scopes](COMPONENT_SCOPE.md)
at `99e7e6cb` with shared render ownership. The [earlier experiment](SCOPE_DETECTION.md)
tested one known class. This version runs the same construction path for all
ordinary children, including classes with a patched `setup()`.

A component still creates an instance and a temporary `ComponentNode` for
props, injection and setup. Registration in the render tree is conditional.
A label that just reads a prop can drop the node after rendering. Its binding
belongs to the current branch and can keep the instance alive. Events, nested
templates, setup resources and captured scopes can extend the node's lifetime.

All keyed rows use the same branch. This removes the compiler and runtime
special cases for a fixed component as the entire row. Existing precompiled
templates importing `componentRows` must be regenerated.

One observable change is cleanup order. Siblings sharing an owner release
their setup resources in reverse registration order. Dedicated owners are
visited before the enclosing owner's cleanups. The internal `children` field
now lists child owners, so it can omit class instances. Slot and template
call tests check the relationship through injection.

## Construction

Production builds in headless Chrome 158 on Linux, Ryzen 5 PRO 7530U on AC
power. Each time is the median of six run medians in milliseconds. Parentheses
show the range. Each build ran in each position twice. Each list held 3,000
rows, with 15 warmup cycles and 45 timed cycles per run. The list harness
checks labels after creation. See [running the benchmark](README.md#component-construction).

| Operation, ms | Previous Owl 4 | New Owl 4 | SolidJS |
| --- | ---: | ---: | ---: |
| Create components | 7.50 (6.9–8.1) | 5.85 (5.4–6.4) | 5.00 (4.5–6.2) |
| Clear components | 1.00 (0.9–1) | 0.95 (0.9–1.1) | 1.10 (1–1.4) |
| Create inline | 4.05 (3.9–4.4) | 4.20 (3.7–4.9) | 3.40 (3.2–3.8) |
| Clear inline | 0.60 (0.5–0.6) | 0.60 (0.5–0.7) | 0.50 (0.5–0.7) |

The component case improved in six of six pairs, with a 22% reduction in
median creation time. The 1,000-component mixed case improved by only
0.05 ms. The inline median increased by 0.15 ms and table replacement
took 0.60 ms longer. The strongest evidence is for large component lists.

## Retained JS heap

Medians of two runs in opposite order. The deltas from a warmed empty list
include data and exclude native DOM storage. Each sample follows forced GC.

| Operation, KiB | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5000 interactive table rows | 5262.5 | 5262.5 |
| 5000 live components | 2236 | 2030 |
| After clearing components | 56.5 | 58 |
| 5000 inline rows | 1530 | 1532 |
| 5000 plain rows | 2067 | 2076 |
| 5000 rows with empty child lists | 2384 | 2385 |

## Bundle sizes

Minified bytes with gzip sizes in parentheses from [compare.mjs](compare.mjs).

| Bundle | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Runtime exports | 37,285 (13,384) | 38,167 (13,683) |
| Runtime with all internal helpers | 52,559 (18,699) | 53,080 (18,879) |
| Precompiled counter | 24,093 (9,155) | 24,901 (9,413) |
| Full IIFE | 87,090 (30,160) | 87,407 (30,272) |

## Mixed suite

The suite uses 1,000 table rows and smaller batches of component creation.
The two 1,000-child update cases exercise the same reader in these builds.

| Operation, ms | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Create 1000 rows | 9.20 (8.7–9.5) | 9.50 (8.7–10.3) |
| Replace all rows | 11.85 (11.5–12.8) | 12.45 (12–13.3) |
| Update every 10th row | 0.40 (0.4–0.5) | 0.40 (0.4–0.6) |
| Select row | 1.20 (0.9–1.3) | 1.00 (0.8–1.3) |
| Swap rows | 0.90 (0.8–1.1) | 0.80 (0.7–1.5) |
| Remove row | 1.25 (1.1–1.6) | 1.35 (1.1–1.6) |
| Clear rows | 1.35 (1.3–1.6) | 1.40 (1.2–1.7) |
| 50 edits in 50 fields | 0.60 (0.6–0.7) | 0.60 (0.6–0.7) |
| 50 edits in 300 fields | 0.60 (0.5–0.6) | 0.60 (0.5–0.7) |
| 10 updates to 100 child props | 0.30 (0.3–0.6) | 0.40 (0.3–0.5) |
| 10 updates to 1000 child props | 2.55 (2.3–3.1) | 2.75 (2.4–3.1) |
| 10 updates to 2000 child props | 5.20 (4.6–6) | 5.15 (5–7) |
| 10 updates to 1000 children, direct signal | 2.70 (2.4–2.8) | 2.65 (2.5–3) |
| Create 1000 components | 3.70 (3.3–4.4) | 3.65 (3.1–4.5) |
| Clear 1000 components | 0.50 (0.4–0.6) | 0.45 (0.4–0.6) |
| Replace 1000 records with same IDs | 0.60 (0.4–0.7) | 0.55 (0.5–0.7) |
| 10 swaps in plain list | 1.10 (0.8–1.4) | 0.80 (0.7–1) |
| 5 remove and restore pairs in plain list | 0.75 (0.6–1.1) | 0.65 (0.6–0.8) |
| Create 1000 inline rows | 1.80 (1.6–2.1) | 1.80 (1.7–1.9) |
| Clear 1000 inline rows | 0.25 (0.2–0.3) | 0.30 (0.2–0.3) |
