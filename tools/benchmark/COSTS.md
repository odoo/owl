# What Owl 4 retains

These measurements follow the [three-framework comparison](COMPARISON.md)
on the same machine. The baseline (`5dbe105e`) includes the removal of
`STATUS`. The experiments below isolate individual costs. The final section
reports measurements of the changes implemented in the runtime.

## 1. Tree shaking

The [precompiled counter](compare.mjs) needs `createBlock` and uses no
template helpers directly. Yet the full helper object survives tree shaking.
Removing the spread in `TemplateSet.runtimeUtils` alone changed the minified
size by just six bytes. In the baseline, `Loading` and `Portal` also access
`helpers.callSlot`.

The following changes are cumulative. The last two apply only to this
counter. Each resulting application was mounted in jsdom and checked for a
working click from zero to one.

| Counter build | Minified bytes | Gzip bytes |
| --- | ---: | ---: |
| Baseline | 51,513 | 18,147 |
| Hoist the XML tagged templates of Portal and ErrorBoundary into module constants | 46,946 | 16,696 |
| Also construct the runtime types with a pure Object.assign into a fresh object | 42,235 | 15,361 |
| Also omit the helper spread for this template | 42,229 | 15,355 |
| Also reference callSlot directly in the built-ins | 35,089 | 12,936 |

Module-level XML constants preserve registration order while allowing
unused classes and their props machinery to drop out. A pure annotation
is safe only while constructing
the types object has no observable side effects. Keep tests for runtime
validation and both built-ins in bundles that actually use them.

For the next step, the precompiler could emit named imports for helpers used
by its templates. Keep the helper object for runtime XML compilation. A
precompiled application can still use dynamic templates, slots, named views
and built-ins, so the counter is a lower bound for that workload. A separate
remaining cost is BlockDOM's block compiler. It still interprets the block
markup at runtime even when Owl has precompiled the template.

## 2. Reactive core

For `signal`, `computed` and `effect` imported from `@odoo/owl-core`, the
minified bundle grew by 3,238 bytes. The table attributes minified bytes
to the source sections of the built ESM files using esbuild source maps.
Rounding and export wrappers are included in the remainder.

| Source | Owl 3 | Owl 4 | Change |
| --- | ---: | ---: | ---: |
| Computations, dependency links and scheduler | 1,542 | 3,555 | +2,013 |
| Scope or ownership functions retained | 59 | 764 | +705 |
| Effects | 575 | 898 | +323 |
| Computed values | 487 | 794 | +307 |
| Proxies | 3,106 | 3,058 | −48 |
| Signals | 754 | 635 | −119 |
| Remainder | 182 | 239 | +57 |
| Total | 6,705 | 9,943 | +3,238 |

The three exports compress to 2,574 bytes in Owl 3 and 3,954 in Owl 4.
Owl 3 reaches 3,005 bytes if the import also includes `asyncComputed`.
Owl 4 already handles async getters and reaches 4,015 bytes with
`getAbortSignal`. These APIs have different semantics.

The proxy code is a large **shared cost**. Assigning `Array`, `Object`,
`Map` and `Set` to the signal function keeps it reachable. Giving these
four factories independent named exports and retaining `signal.ref` and
`signal.trigger` produced the following gzip sizes.

| Core exports | Current | Separate collection exports |
| --- | ---: | ---: |
| signal | 2,903 | 1,686 |
| computed | 3,402 | 2,197 |
| effect | 3,518 | 2,320 |
| All three | 3,954 | 2,744 |

With an explicit `proxy` import the experimental trio grew back to 3,834
bytes. The browser runtime also keeps a proxy reference for DevTools.
Owl keeps the four methods. Collection signals track shallow mutations
while preserving the identity of plain objects stored in the collection.

As a separate size estimate, cutting the render queue and its loop guard
from the trio saved 279 gzip bytes. Those builds cannot render correctly.
The small saving makes splitting the scheduler a lower priority. Keep
the dependency links, cleanup and async semantics for now.

## 3. Component memory

A headless Chrome 158 probe loaded 5,000 keyed rows after warming up with
100. Each row held an ID and a string label. Numbers are incremental **JS
heap bytes per row** relative to an empty mount after two explicit garbage
collections. Native DOM memory is excluded. These figures include the data,
loop, component where present, and DOM bindings. The totals cover the complete row.

| Row shape | Owl 3 | Owl 4 |
| --- | ---: | ---: |
| Inline list item displaying the label | 283 | 398 |
| Child rendering an empty list item | 755 | 591 |
| Pass the label to that child | 742 | 659 |
| Also declare the label with useProps, leave it unread | 1,499 | 867 |
| Display the declared label | 1,671 | 1,206 |
| Display the label through schema-free useProps() | 1,782 | 1,577 |

Solid's `For` with an `Item` displaying the label measured 525 bytes per row.
The comparison uses new objects with the same IDs on replacement. Owl
retains the component and updates its prop. Solid keys by object identity
and can recreate the row. This difference matters to the memory comparison.

The Owl 4 heap snapshot showed 5,000 component sites, 5,001 component
nodes including the root, 10,001 effects and 10,001 dependency links.
Each row has one effect for parent props and one for the child's text.
The component node itself was 96 bytes in the pre-removal snapshot.
Eliminating the class instance alone would save very little. Its shallow
size was 16 bytes.

Two experiments deferred container allocation to a second registration.
The second run reversed the order of the builds. The probe checked updated text and
preserved DOM identity after replacing the records with equal IDs.

| Storage for a child displaying one declared prop | Initial bytes/row | After replacement |
| --- | ---: | ---: |
| Baseline | 1,206 | 1,251 |
| Hold the single child directly, promote to a Set for siblings | 1,129–1,130 | 1,175 |
| Hold the single prop update callback directly, promote to an array | 1,114 | 1,159 |
| Both | 1,038 | 1,083 |

Together the prototypes saved about 820 KiB per 5,000 rows and added 88
gzip bytes in a matched re-minification of the browser bundles.

## 4. Verification on the implemented changes

The runtime hoists the two XML registrations, builds the types namespace
with a pure call and lets built-ins import slot functions directly. Compiled
templates still receive the complete helper object. The renderer now stores
a single child and a single prop callback directly.

| Production build | Baseline | Tree shaking only | Both changes |
| --- | ---: | ---: | ---: |
| Precompiled counter, gzip bytes | 18,147 | 15,351 | 15,429 |
| All runtime exports, gzip bytes | 19,732 | 19,728 | 19,844 |
| Browser IIFE with compiler, gzip bytes | 30,109 | 30,110 | 30,235 |

The [size script](compare.mjs) verified the counter click. A second minified
application exercised typed props, loading, portal insertion and cleanup,
and the error boundary fallback.

The [heap benchmark](README.md#heap-measurements) ran in both build orders
in Chrome 158. The 5,000 component rows used **5,073 KiB**, down from
5,899–5,902 KiB. After clearing, the deltas were 68 KiB and 72–73 KiB
respectively. Plain rows stayed within 3 KiB of baseline. The separate
same-ID replacement probe measured 1,037–1,038 bytes per component row
on first insertion and 1,083 after replacement.

Four paired runs on battery power exercised creation, same-ID updates and
clear with 2,000 component rows. Clear medians ranged from 0.6 to 1.3 ms
after the changes and 0.7 to 1.5 ms before. The ranges overlap and power
conditions varied, so these runs only check for a large regression.

## 5. Direct templates and compiled blocks

The [comparison script](compare.mjs) now bundles the generated module as a
separate input. Both versions use the named template map and the same
mount and click checks. The previous column uses `3a40f5a2` with that harness.
All sizes below are gzip bytes.

| Build | Previous | Direct templates |
| --- | ---: | ---: |
| Precompiled counter with named lookup | 15,426 | 10,165 |
| All public runtime exports | 19,842 | 13,696 |
| Runtime including every template helper | 19,842 | 18,543 |
| Full browser IIFE with compiler | 30,235 | 29,685 |
| DevTools template module alone, 14 templates | 7,611 | 8,241 |

Previously, importing the runtime retained the whole helper table. The
public entry now excludes unused helpers, so use the third row to compare
the complete runtime. The counter shrank **34%**. The signals, computed
values and effects bundle stayed at 3,954 bytes.

The direct-import counter measured 10,146 bytes. It imports one function
from a two-template module. The script checks that the unused view was
eliminated and runs this counter with `DOMParser` and `Function` disabled.

Moving binding paths and setter selection into generated JavaScript adds
code per template. To isolate that cost, compile `tools/devtools/src` with
each standalone compiler and minify the resulting module using esbuild
with format `esm` and target `es2022`. Gzip at level 9 without bundling
imports. The module grew by 630 bytes. Measure the combined application
for larger catalogs because this cost depends on template structure and
which views the application imports. These measurements cover size only.

## 6. Native nodes in place of block instances

The baseline is `0aaeb779`. Both versions build a prototype lazily and use
`cloneNode(true)` for every instance. The compiler now emits local DOM
references. Templates return native nodes or ranges, and effects retain
the previous values for their bindings. Regenerate precompiled templates
when upgrading the runtime.

| Build, gzip bytes | Before | Native nodes |
| --- | ---: | ---: |
| Precompiled counter with named lookup | 10,165 | 9,818 |
| Precompiled counter with direct import | 10,146 | 9,798 |
| All public runtime exports | 13,696 | 13,725 |
| Runtime including every template helper | 18,543 | 18,441 |
| Full browser IIFE with compiler | 29,685 | 29,144 |
| DevTools template module alone, 14 templates | 8,241 | 8,005 |

### Speed

[run.mjs](run.mjs) ran the minified browser builds in Chrome 158 on battery
power. We reversed the order between pairs and took the median of four page
medians per build. Each page ran five warmups and 15 measured rounds. The
clock resolution was 0.1 ms. The times include waiting for the DOM update
and exclude painting. Small differences are within run-to-run variation.

| Operation, ms | Before | Native nodes |
| --- | ---: | ---: |
| Create 1,000 rows | 6.75 | 7.00 |
| Replace all rows | 8.00 | 8.10 |
| Update every tenth row | 0.30 | 0.25 |
| Select | 0.40 | 0.40 |
| Swap | 0.90 | 0.90 |
| Remove one | 1.20 | 1.15 |
| Clear | 0.90 | 1.00 |
| 50 edits in 300 fields | 0.50 | 0.40 |
| 10 updates to 1,000 child props | 4.55 | 5.90 |
| 10 updates to 2,000 child props | 9.20 | 9.05 |

Repeating the list operations with 30 warmups and 51 measured rounds
gave 6.65 vs 6.75 ms for creation and 7.65 vs 7.95 ms for replacement.
Selection stayed at 0.40 ms and updating every tenth row stayed at 0.30 ms.

At 1,000 children the short run showed a slowdown in three pairs. Repeating
just the form and child tests with `measureUpdates(results, 30, 51)` in fresh
pages gave 4.60 vs 4.30 ms for 1,000 children and 8.65 vs 8.70 ms for
2,000. The gap depends on the workload and warmup. These runs do not
establish a general speed improvement.

### Live JavaScript heap

Two runs of `run.mjs --heap` used opposite build orders. The ranges below
show the two readings after forced garbage collection. They exclude native
DOM memory.

| 5,000 rows, KiB | Before | Native nodes |
| --- | ---: | ---: |
| Interactive table | 6,477–6,484 | 6,655 |
| After clearing the table five times | 517–527 | 521 |
| Component per row | 5,073 | 4,911 |
| Plain rows | 2,094–2,256 | 2,286 |
| Empty child lists | 3,150 | 2,897–2,898 |

Single bindings keep a previous value directly. Groups keep an array of
targets and an array of previous values. The interactive rows cost about
36 extra bytes each. A prototype specializing groups of exactly two
bindings saved space in that case, with no repeatable speed advantage.
The runtime uses the general path for all group sizes above one.

## 7. Reactive collections

The [collection probe](collections.mjs) compared `4a812496` with the revised
collection handlers on Node 22.22.2, Linux x86-64, on AC power. Each build
ran in four fresh processes, alternating order between pairs. Numbers are
the median of the four process medians. See the [method](README.md#reactive-collections).

| One pass over 1,000 numeric Map entries, ms | Before | After |
| --- | ---: | ---: |
| Tracked `get` by key | 0.101 | 0.097 |
| Tracked `values()` | 0.104 | 0.044 |
| Tracked `for (const [, value] of map)` | 6.158 | 0.069 |
| Tracked `forEach` | 0.143 | 0.016 |
| `set` with one key observed | 0.106 | 0.078 |

The old entry iterator wrapped every temporary pair in a proxy. Destructuring
the pair in an effect created dependencies on the temporary array. The new
iterator wraps individual keys and values as needed. A pass depends on one
collection-wide atom. This also means an effect that stops partway through
the entries can rerun after a change to an entry it never visited. Individual
`get` and `has` calls stay specific to one key. These timings isolate collection
work and do not predict application-wide speedups.

After effect disposal and five forced collections, the old build retained
1,000 of 1,000 object keys for each of the WeakMap hit, WeakMap miss, Map
miss and Set miss probes. The new build retained zero in all four cases,
matching the native WeakMap control. GC counts can vary.

The two production files lost 33 lines overall. The implementation now
tracks presence and value independently, stores object keys weakly and
invalidates all affected reads before running a synchronous effect. The
gzip size of `signal`, `computed` and `effect` together grew from 3,954 to
4,286 bytes. The browser build grew from 29,144 to 29,456 bytes.
