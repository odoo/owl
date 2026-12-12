# What Owl 4 retains

These measurements follow the [three-framework comparison](COMPARISON.md)
on the same machine. The baseline here includes the removal of `STATUS`.
All other changes described below were isolated experiments on local copies
of the bundles. Only the baseline is suitable for general use.

## 1. Tree shaking

The [precompiled counter](compare.mjs) needs `createBlock` and uses no
template helpers directly. Yet the full helper object survives tree shaking.
Removing the spread in `TemplateSet.runtimeUtils` alone changed the minified
size by just six bytes. `Loading` and `Portal` also access `helpers.callSlot`.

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

The first two changes are the best starting point. Module-level XML constants
preserve registration order while allowing unused classes and their props
machinery to drop out. A pure annotation is safe only while constructing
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
Moving the four methods would break existing call sites, so first decide
whether a standalone core bundle warrants this API change.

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
| Current | 1,206 | 1,251 |
| Hold the single child directly, promote to a Set for siblings | 1,129–1,130 | 1,175 |
| Hold the single prop update callback directly, promote to an array | 1,114 | 1,159 |
| Both | 1,038 | 1,083 |

Together the prototypes saved about 820 KiB per 5,000 rows and added 88
gzip bytes in a matched re-minification of the browser bundles. Start with
the prop callback. It is local to prop registration and notification.
Changing child storage also affects traversal, detachment, portal ownership
and iteration during insertion. Test those paths and measure teardown
before adopting it. Neither prototype has been through the full test suite.
