# Owl 3 code quality audit

**Reviewed 12 December 2026** · `master` at `c809bec5` · `3.0.0-beta.3`

## Verdict

Owl has a strong architecture and an extensive regression suite. I would keep the package boundaries and spend the next beta cycle on **rendering correctness and lifecycle cleanup**. I would fix the first four findings before calling 3.0 stable. They can silently show the wrong data, keep work running after failure, or retain application objects in a long-lived tab.

The clearest example is a template called twice with different values. Adding the documented `.signal` adapter made both children display the **second** value. The compiler already distinguishes these children for rendering, but uses a different identity for their signals. Similar omissions recur in the proxy and template caches. A useful review question for each cache is which inputs determine the result and exactly when an entry becomes disposable.

| Priority | Observed behavior                                                                                         | First change                                                         |
| -------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| High     | Two template calls produce `BB` instead of `AB`. Removed list items stay reachable.                       | Tie promoted signals to the rendered child and prop.                 |
| High     | A failed setup leaves a live effect, a window listener and a registered app.                              | Clean up partially constructed scopes and roll back failed mounts.   |
| High     | A proxied WeakMap retains even keys it never contained.                                                   | Use weak storage for object keys and skip untracked allocations.     |
| High     | Valid Map writes and nested mutations can leave observers stale.                                          | Fix collection notifications and separate deep and shallow wrappers. |
| Medium   | Overlapping `prepare()` and `mount()` leave the first promise pending.                                    | Signal render completion on both paths.                              |
| Medium   | Destroyed plugin managers can start more plugins. A throwing cleanup leaves child effects active.         | Guard startup and make disposal exception-safe.                      |
| Medium   | Apps sharing an XML document can inherit each other's directive output. Synthetic capture runs backwards. | Isolate compilation inputs and respect event phase.                  |
| Medium   | The template CLI reports success for invalid input.                                                       | Reject incomplete builds before writing output.                      |

Priority reflects likely impact and the scope of the triggering conditions. I did not measure how often these conditions occur in Odoo deployments.

## What works well

- **Package design.** Core reactivity runs in Node without a DOM. BlockDOM handles DOM operations, the compiler produces render functions, and the runtime owns component lifetimes. The [template contract](../packages/owl-compiler/src/template_contract.ts) gives the compiler and runtime a shared vocabulary without importing the runtime implementation into the compiler. Preserve this division.
- **Tests for complicated behavior.** The [concurrency tests](../packages/owl-runtime/tests/components/concurrency.test.ts) exercise interleavings with controlled promises. The [Suspense tests](../packages/owl-runtime/tests/components/suspense.test.ts) cover cancellation, error forwarding and the absence of a fallback flash. [Effect tests](../packages/owl-core/tests/effect.test.ts) check that one failure does not starve other work. These are valuable behavior tests alongside the generated-code snapshots.
- **Thoughtful performance work.** Lazy computed values, per-key dependencies, batched updates and compiled static blocks all have concrete reasons to exist. The [scheduler](../packages/owl-runtime/src/rendering/scheduler.ts) explains why a hidden tab can resemble a render loop. The [list reconciler](../packages/owl-blockdom/src/list.ts) explains how avoiding unnecessary moves preserves scroll state. Keep those explanations close to the optimizations.
- **Types and distribution.** Strict TypeScript settings and type assertions cover real consumer concerns such as defaulted props and collection types. The packed package passed the five existing type fixtures when imported by package name. Both module formats loaded. The minified IIFE measured **34,459 bytes** with `gzip -n -9` on the clean build, with no runtime package dependencies for `@odoo/owl`.

## Findings and regression tests

### 1. Promoted props share values across calls and retain removed rows

[Compiler key generation, lines 1082–1097](../packages/owl-compiler/src/code_generator.ts#L1082) · [Runtime cache, lines 198–217](../packages/owl-runtime/src/rendering/template_helpers.ts#L198) · [Probe](probes.mjs#L183)

Given an `entry` template containing `<Label value.signal="v"/>` and a label that renders `this.props.value()`, this renders **BB** in jsdom and Chrome.

```xml
<div>
  <t t-call="entry" v="'A'"/>
  <t t-call="entry" v="'B'"/>
</div>
```

`generateComponentKey()` includes the incoming caller key. `generateSignalCacheKey()` uses a local ID and loop keys alone. Both invocations reach the same parent cache entry, so the second write changes the first child's signal.

The outer WeakMap releases its cache when the parent dies. Its inner Map keeps every historical key while that parent lives. After removing 100 keyed rows, all 100 row objects passed through `data.signal` remained reachable in the retention probe. The plain-prop control retained zero. Both rendered lists were empty.

**Fix.** Reuse the full child identity plus the prop name. Prefer child-owned storage. If the cache stays on the parent, prune entries after a successful commit, accounting for cancelled renders. Test two calls, nested loops, reorder, removal and a cancelled update. Verify that surviving children keep stable signal references.

### 2. A failed component setup escapes teardown

[Component construction, lines 73–84](../packages/owl-runtime/src/component_node.ts#L73) · [App creation and root handling](../packages/owl-runtime/src/app.ts#L108) · [Probe](probes.mjs#L59)

A component registers `useEffect`, `useListener(window, …)` and `onWillDestroy`, then throws. The convenience `mount()` rejects and leaves one extra app in `App.apps`. Even after explicitly destroying that app, changing the signal and dispatching an event ran both callbacks. The destroy hook never ran.

The constructor restores the scope stack and tracking pointer, but the failed `new ComponentNode(...)` never assigns the node to its owner. The root's `node?.destroy()` cannot reach that scope. Removing the app from the global set alone would leave the listener and effect alive.

**Fix.** Finalize the incomplete scope where construction fails, preserving the original exception. Roll back apps created by the convenience mount helper on failure. Keep independently owned roots isolated in multi-root apps. Also test throwing field initializers, child setup, plugin startup failures and invalid targets. Assert that each registered cleanup runs exactly once.

### 3. Proxy bookkeeping defeats WeakMap lifetime

[Dependency storage, lines 67–96](../packages/owl-core/src/proxy.ts#L67) · [Key reads](../packages/owl-core/src/proxy.ts#L293) · [Retention probes](probes.mjs#L240)

I called `has(key)` on 1,000 temporary objects outside any computation and never inserted them. After five forced collection cycles, the native WeakMap control retained **0/1,000** and the proxied WeakMap retained **1,000/1,000**. Both maps remained alive.

The outer WeakMap is keyed by the collection. Its value is a strong Map keyed by each lookup argument. `getTargetKeyAtom` allocates before `onReadAtom` checks whether tracking is active. The strong reference is visible in the implementation independently of GC timing.

**Fix.** Avoid creating dependency records outside active tracking. Use weak indexing for weak keys even during tracked reads. For long-lived ordinary collections, reclaim unused metadata without losing subscriptions to absent keys. Test a tracked missing key, insertion, disposal and churn. Use heap comparisons for diagnosis. Exact GC counts would make CI unreliable.

### 4. Some reactive writes are invisible

[Collection wrappers, lines 355–435](../packages/owl-core/src/proxy.ts#L355) · [Proxy cache, lines 150–182](../packages/owl-core/src/proxy.ts#L150) · [Probes](probes.mjs#L129)

| Operation                                                                   | Observation                                                                                     | Correction                                                                                                     |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| An effect reads `m.has("entry")`, then `m.set("entry", undefined)`          | The effect only sees `false`. Presence changed while `get` returned `undefined` both times.     | Invalidate the key on presence changes as well as value changes.                                               |
| An effect reads `m.get("b")`, then `m.set("a", 1).set("b", 2)`              | The effect misses the second write. The first call returns the raw Map.                         | Return the proxy for chainable mutators. Retain native boolean returns for deletion. Test Set and WeakMap too. |
| Create `signal.Object(raw)`, then `proxy(raw)`, then mutate `deep.nested.n` | A deep observer sees only the initial value. The first wrapper determines the behavior of both. | Cache by raw target and wrapping mode. Test both creation orders and identity within each mode.                |

The distinction between deep and shallow wrapping is explicit in the [signal documentation](../doc/v3/owl/reference/signals.md#L187). Exercise each case with both a standalone effect and a rendered component.

### 5. A successfully mounted root can leave preparation pending

[Root promises](../packages/owl-runtime/src/app.ts#L169) · [MountFiber.complete](../packages/owl-runtime/src/rendering/fibers.ts#L351) · [Probe](probes.mjs#L89)

Call `const ready = root.prepare()`, then immediately `await root.mount(target)`. The DOM is mounted, yet `ready` remains unsettled until destruction. If the target is already supplied, `complete()` calls `_mount()` and skips `onPrepared`. This contradicts the [documented completion point](../doc/v3/owl/reference/app.md#L137).

**Fix.** Settle preparation once when rendering completes, whether or not a target is present. Cover both orderings, repeated preparation, failure and cancellation. Keep the separately documented pending mount promise for cancelled mounts.

### 6. Cleanup and startup need stronger lifetime guarantees

- [PluginManager, lines 192–221](../packages/owl-core/src/plugin_manager.ts#L192) chains later batches onto earlier ones. Destroying the app while batch one waits, then resolving it, still runs batch two's setup. Check manager status before starting each batch and before continuing after user callbacks. Define how `ready` settles on cancellation. [Probe](probes.mjs#L104)
- [Effect disposal, lines 90–109](../packages/owl-core/src/effect.ts#L90) calls user cleanup before disposing nested effects. When cleanup throws, a subsequent signal write runs the child again. Restore the active computation in `finally`, finish disposing all children, then propagate the first error. This matches the approach already used for [effect flushing](../packages/owl-core/src/computations.ts#L181). [Probe](probes.mjs#L162)

### 7. App isolation and event semantics have gaps

- [Parser, lines 201–218](../packages/owl-compiler/src/parser.ts#L201) caches the parsed tree by XML element alone. Two apps sharing a Document and supplying different custom directives both rendered `first`. The second should render `second`. Scope the cache to the directive configuration or bypass it for custom directives. Preserve the fast path for ordinary templates. [Probe](probes.mjs#L213)
- [Synthetic events, lines 102–131](../packages/owl-blockdom/src/events.ts#L102) always traverse from target to ancestors. Nested `.synthetic.capture` handlers ran inner first in jsdom and Chrome. Dispatch capture in reverse traversal order and test nested handlers with `.stop`. The registration key also omits `passive`. Test mixed passive and active handlers in both registration orders before changing delegation. [Probe](probes.mjs#L198)

### 8. The standalone compiler can publish incomplete output

[Compiler, lines 60–88](../packages/owl-compiler/src/standalone/index.ts#L60) · [CLI, lines 21–28](../tools/compile_owl_templates.mjs#L21) · [Devtools consumer](../tools/devtools/build.mjs#L30)

Malformed XML produced an empty module with exit status 0. A file with one valid template and one unknown directive printed an error, wrote only the valid template and also exited 0. A build pipeline can therefore ship a missing template and discover the problem only at runtime.

**Fix.** Reuse [parseXML](../packages/owl-compiler/src/parse_xml.ts), collect file and template diagnostics, then fail before writing if any errors occurred. Test that an existing output is preserved. Add a valid fixture that imports the generated module and renders it.

```sh
dir=$(mktemp -d)
echo '<templates><t t-name="broken"><div></t></templates>' > "$dir/broken.xml"
echo '<templates><t t-name="good"><div/></t><t t-name="bad"><div t-unknown="v"/></t></templates>' > "$dir/mixed.xml"
for name in broken mixed; do
  npm run compile_templates -- "$dir/$name.xml" -o "$dir/$name.mjs"
  echo "exit code $?"
done
```

## Engineering improvements

### Close the gaps in CI

1. **Lint every package.** The [root lint script](../package.json#L38) targets only `packages/owl`, which contains one of the 62 source TypeScript files. The [PR workflow](../.github/workflows/ci.yml#L25) runs that script. Extending it to all package sources and tests found only two errors, an unused catch binding in [error_handling.ts](../packages/owl-runtime/src/rendering/error_handling.ts#L88) and an unused type parameter in [tests/helpers.ts](../packages/owl-runtime/tests/helpers.ts#L310). Fix both and adopt the wider glob now.
2. **Add a small real-browser suite.** The DOM suites run in jsdom. Exercise the built bundle in Chromium first, then add Firefox and WebKit for event phases, focus and selection after keyed moves, Shadow DOM, portals and animation-frame scheduling. Keep fast logic tests in Vitest. Test a parent calling the same template twice in the built bundle.
3. **Test what ships.** The [umbrella test configuration](../packages/owl/vitest.config.ts#L9) aliases dependencies to source files. Add an isolated tarball consumer for ESM, CommonJS, declarations and a mount. The declaration generator warned about two `Item` aliases in [Resource](../packages/owl-core/src/resource.ts#L18) and [Registry](../packages/owl-core/src/registry.ts#L20). The emitted types passed my checks. Share or distinctly name the aliases and review public declaration changes at release time.
4. **Triage nine skipped tests.** Three concern prop validation, three proxy behavior, and one each refs, output and concurrency. Check each expectation against the v3 contract. Replace obsolete cases and give unresolved ones an issue and a short reason. The [delayed render case](../packages/owl-runtime/tests/components/concurrency.test.ts#L4098) is a good starting point.

### Keep performance work measurable

The [signal read benchmark](../packages/owl-core/bench/reactivity.bench.ts#L16) is labelled as running inside an effect. Its timed callback executes after the effect has returned and [tracking has been restored](../packages/owl-core/src/computations.ts#L256). It measures an untracked read. Keep it under that name and add a tracked workload with a known number of reads per rerun.

Track compressed size and a few representative interactions over time. Start with keyed list updates, repeated mount and destroy, switching pages of records with promoted props, and cancellation of an async subtree. Measure DOM moves and retained objects alongside elapsed time. Establish variance before making timings a merge requirement.

### Reduce maintenance risk

- The [code generator](../packages/owl-compiler/src/code_generator.ts) and [parser](../packages/owl-compiler/src/parser.ts) total 2,567 lines. The first extraction I would make is shared identity generation for components, slots, calls and signal props. The duplicate key logic already caused finding 1. Add behavior tests before reorganizing the rest.
- The [expression tokenizer](../packages/owl-compiler/src/inline_expressions.ts) deliberately supports a subset of JavaScript. Document that subset and test nested arrow scopes, interpolation and ambiguous tokens against expected values. Keep the small runtime footprint unless those tests establish a need for a larger parser.
- The full package [patches private TemplateSet methods](../packages/owl/src/index.ts#L7) using `as any`. [Runtime tests](../packages/owl-runtime/tests/setup.ts#L6) duplicate the wiring. Give both one typed compiler installation function. Preserve the separate runtime-only build and test it with precompiled templates.
- Document the beta installation path. The [release script](../tools/release.cjs#L80) publishes prereleases under a separate tag, while the [README](../README.md#L91) and [v3 installation guide](../doc/v3/owl/installation.md#L3) use unversioned commands. Show `npm install @odoo/owl@3.0.0-beta.3` for this revision and pin the CDN example consistently. The current public registry tags were outside this review.

## Suggested order of work

| Change set                           | Completion criterion                                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 1. Signal prop identity and lifetime | Repeated calls render `AB`. Surviving rows keep their signals. Removed rows can be collected while the parent remains mounted.   |
| 2. Component and plugin teardown     | Failed setup leaves no registrations. Throwing cleanup cannot skip siblings. Destroyed managers never start another batch.       |
| 3. Proxy correctness                 | Chained mutations notify observers, wrapping order is irrelevant and weak lookups do not retain keys.                            |
| 4. Mount, compiler and events        | Preparation settles on both success paths. Directives stay app-local. Capture runs outside-in. Invalid templates fail the build. |
| 5. Continuous checks                 | Widen lint immediately. Land regression tests with each fix. Add browser and packed-package checks before stable release.        |

## Verification and limits

I reviewed the five framework packages and sampled their tests, docs, benchmarks, CI, packaging and release tooling. They contain 11,305 lines of source TypeScript and 42,883 lines of test TypeScript, excluding snapshots. I did not measure line or branch coverage.

I repeated checks using `npm ci` in a temporary copy of the committed tree with Node 22.22.2 and npm 10.9.7. The existing workspace install was missing the BlockDOM workspace link and `monaco-vim`. The clean install resolved them. I left the workspace dependency tree in place.

| Check                                                       | Result                                                                                                                                                   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                  | 92 files passed. 1,871 tests passed, 9 skipped. Core 270, BlockDOM 136, compiler 139, runtime 1,324, umbrella 2.                                         |
| `test:types`, `lint`, `check-formatting`, `test:doc-links`  | Passed under the existing configuration. Wider lint found the two errors above.                                                                          |
| `build:site`, production Chrome and Firefox devtools builds | Passed, including both documentation versions, playground and declaration generation.                                                                    |
| Local `npm pack` consumer                                   | ESM and CommonJS signal smoke checks and all five type fixtures passed against the unpacked package.                                                     |
| [Additional probes](probes.mjs)                             | 11 failed expectations on this revision, grouped above by cause. Retention comparisons are logged separately.                                            |
| Headless Chrome 158                                         | Confirmed the repeated-call rendering, failed setup, preparation, plugin startup, proxy, nested effect and capture observations using the minified IIFE. |

To reproduce from the repository root with dependencies installed, run the following commands. The probes intentionally return a nonzero exit code while expectations fail. They run separately from the project suite.

```sh
npm run build
node --expose-gc audit/probes.mjs
node_modules/.bin/eslint 'packages/*/{src,tests}/**/*.ts'
```

This was a targeted code quality review. I did not run the full suite in browsers or on Node 20, profile a production Odoo workload, or audit the extension and playground internals. The memory comparisons used Node with explicit GC and live controls. They show retention under these conditions and do not estimate production heap growth.
