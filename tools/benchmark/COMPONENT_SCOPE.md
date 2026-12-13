# Smaller component scopes

Compared with `a3937d95`, the common case of a child outside a loading
boundary stores four fewer fields. The [component scope](../../packages/owl-runtime/src/component_node.ts)
passes the resolved template directly to rendering, reuses the outer scope
as its parent when possible, and only records an enclosing loading boundary
when one exists. Core scopes use one state for the three stages of disposal.

## Retained memory

Medians of two Chrome runs in opposite order, in KiB of JS heap after
forced GC relative to a warmed empty list. This includes row data and
excludes native DOM storage.

| Workload | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| 5,000 live component rows | 2,316 | 2,237 |
| After clearing components | 56 | 56 |
| 5,000 inline rows | 1,551 | 1,530 |
| 5,000 interactive table rows | 5,283 | 5,262 |

This saves about 16 bytes per live component row. Inline rows also benefit
from the optional loading boundary. An experiment that reused incoming
props saved more memory, but checking for an exact match of the requested
keys slowed construction in both trial runs. The final build keeps the
existing props snapshots.

## Timing

Production builds in headless Chrome 158.0.8127.88 on Linux with a Ryzen 5
PRO 7530U on AC power. Each time is the median of six run medians in ms,
alternating Owl build order. The node cases construct 10,000 instances
without rendering. The list cases include rendering and DOM insertion.

| Operation | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Empty nodes | 1.70 | 1.50 |
| Nodes with selected props | 3.50 | 3.55 |
| Nodes with all props | 3.55 | 3.50 |
| Nodes with a props schema | 3.60 | 3.80 |
| Nodes with selected props and setup | 3.45 | 3.25 |
| Create 3,000 component rows | 7.75 | 7.90 |
| Clear 3,000 component rows | 0.95 | 0.95 |
| Create 1,000 component rows in the mixed suite | 3.80 | 3.85 |
| Update a signal shared by 1,000 children ten times | 2.60 | 2.75 |
| Repeat the shared signal case | 2.70 | 2.65 |

Eight more paired runs of the 3,000-component case balanced build order
and whether inline or component rows ran first. The medians flipped to
7.65 and 6.50 ms. Across all 14 pairs, the new build was faster five times,
slower seven times and tied twice. The median paired difference was 0.10 ms
slower. There is no consistent speed change in this workload.

## Bundle sizes

Bytes from [compare.mjs](compare.mjs), minified with gzip sizes in parentheses.

| Bundle | Previous Owl 4 | New Owl 4 |
| --- | ---: | ---: |
| Runtime exports | 37,348 (13,404) | 37,285 (13,384) |
| Precompiled counter | 24,158 (9,174) | 24,093 (9,155) |
| Full IIFE | 87,132 (30,165) | 87,090 (30,160) |
