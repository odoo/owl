# Owl 4 design

Working draft based on the [render-once prototype](packages/owl-runtime/src/rendering/README.md)
at `master-no-vdom` (`834de6d7`). The examples describe proposed Owl 4 behavior.
Implementation is incremental. The [ownership tests](packages/owl-core/tests/ownership.test.ts),
[async tests](packages/owl-core/tests/async_computed.test.ts),
[view tests](packages/owl-runtime/tests/components/views.test.ts) and
[loading tests](packages/owl-runtime/tests/components/loading.test.ts) exercise
the first four steps.

## Design criterion

**Prefer a few primitives with simple rules and many uses.** Signals and computed
values are the model. Once a relationship between values can be expressed with
`computed`, a component no longer needs a lifecycle hook to keep them in sync.
Look for more rules that let us delete code in several places at once.

**Whenever a feature requires substantial machinery, first question whether we
have chosen the right semantics.** Implementation size is design feedback. If a simple example needs a growing list
of exceptions, revisit the semantics. Count the compiler, runtime and helpers
together. Moving complexity between packages or hiding it behind a short API
does little for the maintainer.

For each proposed primitive, ask what its rule is, what becomes expressible,
what existing machinery disappears, and what it costs a program that never uses
it. Prefer a small working implementation to speculative generality.

### Decisions so far

- Build on render-once templates and direct DOM updates. Allow breaking changes
  to Owl 3, including scheduling. There is no requirement to wait for an animation frame.
- Use ordinary JavaScript classes. No required base class. **Keep `setup()`**
  as a first-class, patchable extension point for Odoo.
- Unify components and plugins. An instance may have no view, a default template,
  or several named views. Every instance automatically provides itself to
  descendants. Both `use(P)` and `<P.someView/>` resolve the nearest P, including subclasses.
- `computed` automatically unwraps promises. Keep getters pure. Forbid creating
  effects or acquiring resources inside them, even inside `untrack`. Owl can
  supply cancellation for work that produces the value.
- Show a loading fallback on first load and refresh. Detach the default slot
  while waiting and preserve its instances, local state and DOM.
- Make a clean break. Remove APIs and machinery wherever the primitives cover
  the use case. Preserve the ability to patch `setup()` throughout.
- Minimize work and allocation on the common path. Measure the cost of ownership
  and async support on ordinary synchronous computations.

The remainder proposes how to achieve this. API names are provisional.

## Four core concepts

| Concept  | Rule                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------- |
| Signal   | Holds a value. A write that changes it invalidates its readers.                                      |
| Computed | Derives a value from the inputs it reads. Reuse the result while those inputs are unchanged.         |
| Effect   | Runs a consequence of reading reactive values. Clean up the previous execution before running again. |
| Scope    | Owns resources for a lifetime. Disposing it releases what it owns, including nested scopes.          |

Keep the reactive core usable without an application, a compiler or a DOM.
Build dependency injection, instance construction and rendering on top. A
concept does not automatically need a public constructor, a new object per use,
or a separate package.

### One way to track a value

Internally, an atom stores a value and its readers. A tracked read registers
the computation. A write compares the values with `Object.is` by default,
stores the new value and invalidates readers.

Each source shares one link with each of its readers. A computation follows its
links in read order to check pending inputs. An atom follows the same links
in subscription order to notify readers. Removing a reader takes constant
time per link. An unread signal has none.

When a computation runs again, it detaches its links and reuses them in the
new read order. Unused links fall out of scope when the run ends. Repeated
reads usually find the current computation at the end of the reader list.
If another computation subscribed during a nested call, Owl can build a
temporary set of inputs for this run to check for duplicates.

`signal()` exposes a callable reader and a setter. Loop variables, proxy
keys and computed values share the tracking mechanism and decide when to
notify readers. Passing a signal to a child adds no dependency of its own.
The consumer subscribes when it calls the signal.

### Two independent relationships

A read answers **what should run again?** Creation answers **who should clean
this up?** A cart can outlive a hundred badges that read its count. Removing a
badge must unsubscribe its render effects without destroying the cart.

Keep tracking and ownership independent. `untrack(fn)` suppresses dependency
collection while preserving ownership. Entering a scope alone does not subscribe
it to reads. Restore both contexts on exceptions. Neither implicit context
should remain installed across an `await`.

### How much scope does a computation need?

```js
const price = signal(10);
const quantity = signal(3);
const total = computed(() => price() * quantity());
```

This should work outside a component. A signal needs no disposal. An unobserved
pure computed must be able to disconnect from long-lived sources and recompute
on a later read. Keep pure getters free of acquired resources and side effects.

An effect can be owned by a surrounding scope and can itself own resources for
one execution. Its cleanup runs before the next execution and on final disposal.
Nested effects stop with that execution. A standalone effect can return an
explicit disposer. This makes a separate `useEffect` unnecessary.

```js
effect(() => {
  const channel = chat.subscribe(roomId());
  onCleanup(() => channel.close());
});
```

### One rule for ownership

The current owner receives anything created for that lifetime. Every owner
uses the same optional cleanup field. The first resource fits directly in the
field. A second resource creates an array. A computation that owns nothing
allocates no cleanup storage. An owner can store a computation directly,
avoiding a disposer closure for each template binding.

| Owner | Lifetime ends |
| --- | --- |
| Instance scope | When the host is destroyed |
| Render branch | When a conditional branch, separately owned row or portal is removed |
| Effect execution | Before its next run, on suspension or when the effect is disposed |

A component call establishes an instance and an injection context. Ordinary
compiled bindings join the enclosing render owner. A component that needs
an independent lifetime can still register as a child of that owner.
Destruction visits registered child owners first, then releases the owner's
resources in reverse registration order. This means siblings that share an
owner release their setup resources in reverse setup order.

Provider lookup belongs to instance scopes. DOM order and visibility belong
to the render tree. Neither requires extra fields on a signal or a computed.
See the [rendering tests](packages/owl-runtime/tests/components/render_once.test.ts)
for examples of these lifetimes working together.

Disposal must be idempotent. Skip queued work for disposed owners. Finish
cleaning up siblings even if one callback throws. A failed constructor or
`setup()` must release resources already registered in its scope.

## One instance, several views

```js
class Selection {
  ids = signal.Set();
  count = computed(() => this.ids().size);

  setup() {
    // Odoo extensions can patch this method.
  }

  clear() {
    this.ids().clear();
  }

  static badge = xml`<span t-out="this.count()"/>`;
  static reset = xml`
    <button t-att-disabled="!this.count()" t-on-click="this.clear">
      <t t-call-slot="default"/>
    </button>`;
}

class Records {
  selection = use(Selection);

  static template = xml`
    <button t-on-click="() => this.selection.ids().add(42)">
      Select record 42
    </button>`;
}

class Screen {
  static components = { Selection, Records };
  static template = xml`
    <Selection>
      <header>Selected <Selection.badge/></header>
      <Records/>
      <Selection.reset>Clear selection</Selection.reset>
    </Selection>`;
}
```

Selecting record 42 updates the badge and enables the reset button. Both
views and `Records` use the same selection. Two separate `<Selection>` elements
give independent selections.

| Expression      | Behavior                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `<P/>`          | Create an instance. Render its static `template` if present, otherwise render the default slot. |
| `use(P)`        | Resolve the nearest visible instance of P. Report a missing provider.                           |
| `<P.someView/>` | Resolve P as above and instantiate its static `someView` template at this location.             |
| `<P.template/>` | Render the default template of an existing P.                                                   |

Owl enters the instance context before field initializers run, constructs the
object, and calls its `setup()` method once if defined. The runtime keeps its
own metadata. A class can use ordinary inheritance, and Odoo can patch methods
without a framework superclass. Synchronous construction lets the instance
exist while the data it reads is loading.

A child reading props can run entirely in a reusable synchronous call frame.
The compiler marks templates that never read their host node. For those
templates, a child only allocates a `ComponentNode` if a hook needs it.
Capturing the scope during a field initializer, in patched `setup()` or
while rendering produces the same stable identity for that invocation.
The constructor and `setup()` always run exactly once.

A view borrows the instance as `this`. The insertion site owns its DOM, render
effects, refs and nested instances. Removing one view leaves the other views
and the instance intact. Creating a second view never calls `setup()` again.

Instance props are readonly arguments captured at construction. A named
view receives local arguments and slots, much like `t-call`.
In `<Notebook.tab index="2"/>`, read the bare name `index` inside the tab
template. Two tabs can pass different values. Both see the same `this.props`
on the shared notebook. A view needing its own imperative state
or a single-element ref can instantiate a local component. A single ref on a
shared instance cannot identify two simultaneous DOM elements.

Keep class lookup in a template distinct from instance lookup. The template
namespace identifies the class P. The enclosing scope supplies its instance.
Look up the closest instance satisfying `instance instanceof P`. Inside a
constructor or `setup()`, start at the parent. Inside a view, start at the
insertion site. A caller-authored slot keeps the caller's template namespace
and can see the providers around its insertion site. A subclass can override a
static view.

### Arguments are values

Evaluate each argument once when the component, named view, template call
or slot is created. Pass the result through unchanged. A function stays a
function, whether it is a signal, a computed, a callback or a reader written
inline. The consumer decides when to call it.

| Parent | Child | Behavior |
| --- | --- | --- |
| `initial="this.count()"` | `this.props.initial` | Captures the current count. |
| `count="this.count"` | `this.props.count()` | Reads the shared signal. Its setter is available too. |
| `count="() => this.count()"` | `this.props.count()` | Reads the count without sharing its setter. |
| `count="() => row.quantity * 2"` | `this.props.count()` | Computes on each call using the current row. |

```js
class Total {
  static template = xml`<b t-out="this.total()"/>`;
  props = useProps(["price", "quantity"]);
  total = computed(() => this.props.price() * this.props.quantity());
}
```

With `<Total price="() => row.price" quantity="this.count"/>`, the total
tracks both reads. Destructuring the readers is safe. Calling one during
`setup()` gives an initial value. Call it in a template, computed or effect
to follow changes. For an expensive shared derivation, pass a computed.

`useProps()` returns a shallow, frozen snapshot. Select keys with an array,
or use a schema for validation and defaults. A default factory runs once per
declaration per instance. Use `t.function()` for a reader and `t.signal()`
when the child needs a writable signal. A `t-props` spread captures the keys
and their values at construction. Explicit attributes take precedence.
Objects, proxies and signals keep their identity.

A keyed row keeps its child when the record changes under the same key.
Pass `record="() => row"` to follow replacements. Use `t-key` to request
a fresh instance when identity changes. A different dynamic class also
gets fresh arguments. For ordered portals pass `position="() => row_index"`.

Use `save.bind="this.save"` to keep the receiver or
`save="(id) => this.save(id)"` to adapt arguments. Both callbacks keep their
identity for this invocation. Owl 4 accepts only `.bind` and `.translate`,
one at a time. Remove `.alike` and `.signal` and recompile templates when
migrating. Review each expression that used to propagate updates, including
those in named views and slots.

### Template locals

A `t-set` introduces a name for the rest of the current block. Its expression
can read an earlier binding of the same name. Each branch and loop iteration
gets its own locals. An event handler sees the bindings in scope where it
was defined, including later updates to their reactive inputs.

For example, `<t t-set="price" t-value="price * this.rate()"/>` derives a
local price from the outer one. Owl evaluates the expression on demand.
Use a computed on the instance for a total across rows.

Pass `<Notebook.tab title="this.title()" data="this.data"/>` to capture
the title now and let the view call `data()` when needed. The same rule
applies to `t-call`, metadata on `t-set-slot` and arguments on `t-call-slot`.
For example, `<t t-call-slot="default" label="() => row.label"/>` lets a
caller with `t-slot-scope="item"` read `item.label()`. The slot body keeps
its caller's lexical context. A slot scope can shadow an outer name.

### Template calls

A called template starts with its own arguments. A caller's `t-set` names,
loop variables and arguments stay local. Pass each value the callee needs.
The receiver `this` stays the same unless the caller supplies
`t-call-context`. The lazy body rendered by `t-out="0"` runs in its original
scope. A nested call gets a body only if the caller supplies one.

```xml
<t t-foreach="this.items()" t-as="item" t-key="item.id">
  <t t-call="label" text="() => item.label"/>
</t>

<t t-name="label">
  <span t-out="text()"/>
</t>
```

The reader follows a replacement record with the same key. To capture
the initial label instead, pass `text="item.label"` and read `text`.

### Providing an instance without rendering it

Use `new App({ providers: [Selection] })` to share an instance across roots.
Use `provide([Selection])` in a field initializer or `setup()` to limit its
lifetime to the current scope. Either way, `use(Selection)` and
`<Selection.badge/>` can share it. A nested `<Selection/>` creates a fresh
instance. Only rendered instances have props and a template owner.

The same scope owns construction, effects and cleanup in all three cases.
An app exposes its scope as `app.scope`. A separate root can inherit lookup
from another scope with `app.createRoot(C, { scope })`. The caller still owns
the root's lifetime.

- Class identity replaces plugin IDs. At a given scope, check its visible
  instance, then an exact registration, then the first registered subclass.
  Asking for an undeclared class throws. A provider can look past itself to
  the instance it shadows.
- `useConfig(key, type?)` reads inherited configuration. Pass `config` to
  the app or provide a local configuration with `provide([C], config)`.
- A static `scoped(instance, consumerScope)` method can return a consumer API
  for each `use(C)` call. Named views always borrow the underlying instance.
- Both registration APIs also accept a `Resource` of classes. Additions
  start once per scope. Removing a class from the resource leaves the live
  instance available until scope disposal.

The prototype drops the `Component` and `Plugin` base classes, `PluginManager`,
`usePlugin`, `providePlugins`, and the `plugins` app option.

## Templates as functions

A template takes `(ctx, node)` and returns DOM content. The receiver is the
instance whose view is being rendered. The insertion node supplies the app.
Components and named views accept the function directly. A string still
requests a named template from that app, including Odoo's lookup callback.

```js
import { Counter, Badge, templates } from "./templates.js";

class Model {
  static template = Counter;
  static badge = Badge;
}

class Screen {
  static template = "app.Screen";
  static components = { Model };
}

mount(Screen, target, { templates });
```

The `xml` tag returns a callable template. Its first render in each app
compiles the source with that app's translation and directive settings.
The resulting function is cached weakly by app. Interpolated `t-call` targets
stay local to the enclosing template. No inline name is registered globally.
Generated functions carry an `isTemplate` marker so a view called `scoped`
can coexist with the convention for consumer APIs.

For ahead-of-time builds, run `npm run compile_templates -- path/to/xml -o templates.js`.
Use `@odoo/owl-runtime` for the app. Generated modules import the helpers
they use from `@odoo/owl-runtime/internal`. The two entries share a runtime.
The module exports a `templates` map for named lookup and individual functions
for identifier names other than `templates`. Import individual functions
when the bundler should discard other views. Recompile existing templates
when upgrading the runtime. The generated calling convention for component
templates, events and `t-call` has changed. Keyed component rows now use
the ordinary component helper. Regenerate modules that import `componentRows`.

Importing a runtime utility alone leaves the app registry untouched. Owl
publishes the DevTools hook when the first app is constructed. Individual
reactive primitives can be imported without bringing in `App`. The signal
function keeps its collection factories, including `signal.Array`.

Translations and custom directives are compile-time choices for precompiled
templates. `compileModule(sources, options)` accepts them at build time.
Calls by name and `__globals__` still resolve per app. The DevTools extension
uses `--global` to share the full browser script's runtime with its views.

## Rendering

A block exists only during compilation. Both compiler paths emit a static
tree description, DOM access paths, setters and insertion points. The first
use builds an inert DOM prototype. Each instance gets a deep clone with
`cloneNode(true)`. Dynamic tags cache one prototype per tag at that site.

A template returns a native node or a range of sibling nodes. The generated
function resolves its DOM references before inserting children. It installs
handlers and refs once. Rows share compiled readers and setters. Each live
effect keeps its targets, context and previous values.

Group attributes and properties in one effect and text in another. Updating
a class leaves the labels alone. Bindings in one group can reevaluate their
neighbors, but only changed values reach the DOM. A plain `t-out` writes to
a cloned text node. Markup and template bodies allocate a region on demand.
A structural child ends a text group to preserve setup order. Inside
`Loading`, give each binding its own effect so pending requests start together
and retry independently. Render effects and user effects share execution
and cleanup code.

Each keyed row has one branch, which also stores the item as an atom.
A component and its surrounding markup can share this branch. Moving a row
preserves the instance and its subscriptions. Removing the key releases
all work owned by the branch, including resources acquired by arguments.

An empty list tracks its collection and keeps an anchor. Self-contained
rows can read the owner's atoms directly. Other loops create shared getters
when the first items arrive. Clearing releases the getters and all rows.
Unchanged keys reuse the row array. A change of keys between two
populated lists builds a temporary map to match rows and identify removals.
A swap leaves rows at unchanged indices in place.

[Content](packages/owl-runtime/src/rendering/content.ts) describes a movable
DOM range. Its owner determines what ends when the range is discarded.

Batch ordinary updates in a microtask. Run structural work before affected
descendants and leaf bindings. For
`<t t-if="this.user()"><span t-out="this.user().name"/></t>`, clearing the
user must dispose the span before it reads the missing user's name. If a
single binding needs more than 100 retries in one render flush, Owl reports
a render loop to its error boundary and drains the remaining work. A later
input change can retry the binding. Separate flushes have independent limits.

### DOM effects

Use a ref for work that needs an inserted element. The first run of the
effect sees `null`. When Owl inserts the element, publishing the ref schedules
the effect through the ordinary microtask queue.

```js
class Editor {
  static template = xml`<textarea t-ref="this.el"/>`;
  el = signal.ref(HTMLTextAreaElement);

  setup() {
    effect(() => {
      const el = this.el();
      if (!el) return;
      const editor = createEditor(el);
      return () => editor.destroy();
    });
  }
}
```

A keyed move keeps the same element. Replacing it cleans up the old editor
before starting the next one. Removing the range detaches its DOM before
cleanup, so capture the element in the closure. A prepared tree discarded
before insertion never starts an editor. A ref records the element's lifetime.
It can remain populated while `Loading` temporarily detaches the range.

This replaces `onMounted` and `onWillUnmount`. There is no before-detach
callback. Register instance cleanup with `onCleanup` in `setup()` in place
of `onWillDestroy`. Use closures for access to `this`. Use `effect` and
`immediateEffect` directly in place of their `use` aliases. The latter runs
during writes and may see intermediate state.

Two convenience helpers build on those primitives. `useListener` ignores
the event that caused the listener to be installed. `useOnChange` compares
tuples and isolates reads and writes made by the callback.

### Synchronous initialization

Every instance runs `setup()` synchronously if present. Returning a promise
raises an `OwlError`. Owl declares a whole registration group before starting
it in order. A dependency on a later class starts it immediately. This
replaces plugin sequence numbers. Cleanup runs in reverse setup completion
order.

An instance is visible once its constructor returns. During `A.setup()`,
`use(B)` can start B, and B can already call `use(A)`. A cycle that needs A
before its constructor returns raises an `OwlError`. Move the lookup into
`setup()` on the side that starts first.

Use a computed for the data previously fetched in `onWillStart` or
`onWillUpdateProps`. The placement of the read determines what can start.

```js
class Editor {
  static template = xml`<span t-out="this.record().name"/>`;
  props = useProps(["library", "id"]);
  record = computed(() => fetchRecord(this.props.id(), getAbortSignal()));
  setup() {
    this.editor = new this.props.library.Editor();
    onCleanup(() => this.editor.destroy());
  }
}

class Screen {
  static components = { Loading, Editor };
  static template = xml`
    <Loading>
      <t t-set-slot="fallback">Loading editor…</t>
      <Editor t-if="this.library()" library="this.library()" id="this.id"/>
    </Loading>`;
  library = computed(() => loadEditor(getAbortSignal()));
  id = signal(1);
}
```

The library has no reactive inputs. The tracked `t-if` waits for it before
the editor is constructed. Reading a pending computed directly in an
argument throws an `OwlError` even inside `Loading`, because construction
runs outside tracking. The editor can use it in
`setup()`. For a loader returning `Promise<void>`, return `true` after the
await and read it in a `t-if` around the consumer. For an operation that must
start eagerly, start it once in `setup()` and close over its promise in a
computed. A computed alone is lazy.

The editor reads its own `record()` in its template. Changing the ID
invalidates that request. The same child reads the new ID through the signal.
An older response cannot overwrite a newer one.

`root.prepare()` builds a detached tree and starts the reads it encounters.
`mount()` resolves after insertion, possibly with a fallback visible. Only
the nearest `Loading` waits. Rejections go to normal error handling. There
is no app-wide readiness promise or implicit wait for descendants. Destroying
a root or its app before insertion rejects the mount promise with `AbortError`,
including when the first mount is attempted after disposal. A prepared root
can still be discarded without awaiting its mount. A failed render retains
its original error through teardown.

## Async as a property of the graph

Explore the [Solid 2 async model](https://www.solidjs.com/blog/solid-2-0-the-long-hold/)
with a smaller initial goal. A derived value can depend on an unavailable
input and resume through normal dependency tracking.

```js
const id = signal(1);
const user = computed(() => fetchUser(id()));
const company = computed(() => fetchCompany(user().companyId));
const title = computed(() => user().name + " at " + company().name);

effect(() => console.log(title()));
```

A returned promise is unwrapped automatically. Only the producer
knows it performs I/O. The same consumers work with a synchronous data source.
Keep mutations such as saving a record explicit. A computation may run again.

### First read

1. Reading `title` starts the user request. A read of an unavailable value
   records the dependency **before** interrupting the reader.
2. A private suspension token can unwind ordinary JavaScript calls. The
   nearest computation records that it is waiting. A real error stays an error.
   Neither path supplies a fake value such as `undefined`.
3. When the request resolves, notify subscribers. Retry the affected computation
   from the beginning. Reading the user now succeeds and starts the company
   request. Once both are available, the effect prints the title.
4. A changed input can make a suspended read unnecessary. A conditional getter
   must be able to switch branches even while the old request is unresolved.

Keep invalidation separate from availability. Owl 3's `PENDING` flag already
means that an upstream computation needs checking. A request in flight has
different semantics. Becoming ready must wake suspended readers even if the
new value compares equal to a previous result.

Only reads before the first `await` establish dependencies. An `async` getter
can turn a thrown suspension token into a promise rejection. Handle that case
without losing a wakeup if the dependency settles first. Test broad user
`catch` blocks, untracked reads and error recovery. A suspension token is an
implementation experiment, not an application-facing error.

A pending read without tracking throws `OwlError`. This includes direct reads
in event handlers, `untrack` and code after an `await`. Replaying an event
handler could repeat a mutation. Once ready, the same read returns the value.
Keep the suspension token internal. A broad catch in a getter cannot publish a
placeholder as if the pending dependency had been resolved.

### Error handling

An instance can register a synchronous `onError` handler during setup.
Returning handles the failure. Throwing passes the error to the next handler
outwards. Reads in the handler do not subscribe the failing computation.
Construction failures release the partial instance and unwind to its host.
An unhandled error rejects the initial mount or tears down a mounted app.

A computed reports a failure when read. Render bindings, effects and their
cleanup report failures to the owning component. Nested effects and locally
provided services inherit that destination. A rejected promise returned by
an effect belongs to that run. A subsequent run or disposal ends its lifetime.
An async effect can suspend before its first `await`. Owl releases any partial
work immediately and retries on readiness, including for standalone effects.
Register cleanup synchronously with `onCleanup`. After an `await`, neither
tracking nor ownership is implicit. Disposal ignores late rejections but
cannot stop arbitrary JavaScript from continuing after the await.

Template events and `useListener` run outside tracking, once per dispatch.
A thrown error or rejected promise returned by the handler follows the same
route. Return or await asynchronous work inside the handler so Owl can observe
failures. A late rejection after the host is destroyed is ignored. A slot
retains the caller's `this` and uses the insertion site's error boundary.

```xml
<ErrorBoundary error="this.error">
  <t t-set-slot="fallback">
    <button t-on-click="() => this.error.set(null)">Back to form</button>
  </t>
  <button t-on-click="this.save">Save</button>
</ErrorBoundary>
```

With `error = signal(null)`, the first failure selects the fallback.
Resetting the signal recreates the default content without repeating
`save`. Errors in the fallback go to the enclosing boundary.

### Invalidation and cancellation

Invalidate an obsolete run immediately. Ignore both fulfillment and rejection
from it, even if cancellation is unavailable or two runs return the same
promise. Abort underlying work when supported. Allocate cancellation state only
for work that needs it. Coalesce synchronous writes before starting replacement
requests. Verify that independent requests can start together.

Call `getAbortSignal()` synchronously in a getter to opt into cancellation.
For example, `computed(() => fetchUser(id(), getAbortSignal()))` can pass the
signal on to `fetch`. Use `signal.trigger(user)` to invalidate a request
explicitly. This replaces the separate `asyncComputed` producer. Its initial
value, loading, error and promise accessors are gone. Readiness is observable
through normal reads, including after a refresh with an equal result.

### What the user sees

Use `Loading` around the smallest part of the screen that needs to appear
together. Register it in `static components` like any other class.

```js
class Screen {
  static components = { Loading, Editor };
  id = signal(1);
  user = computed(() => fetchUser(this.id(), getAbortSignal()));

  static template = xml`
    <Loading>
      <t t-set-slot="fallback">Loading record…</t>
      <h1 t-out="this.id()"/>
      <Editor user="this.user()"/>
    </Loading>`;
}
```

On first load and refresh, a pending template read shows the nearest
boundary's fallback. Omitting the fallback leaves an empty position.
A pending fallback can suspend an enclosing boundary. Outside a boundary,
a pending template read raises `OwlError`. A rejection follows normal error
handling and can be caught by `ErrorBoundary`.

**Hiding is independent of disposal.** When switching from record A to B,
detach the whole default slot so the old actions are unavailable. Keep its
instances, DOM, refs and reactive subscriptions alive. Its bindings continue
updating while detached. Reveal it once every waiting binding has succeeded
or left the tree. Removing a branch with `t-if` or changing a key still
ends the corresponding lifetime. Key the editor by record ID if changing
records should discard its local state.

An existing child keeps its setup and mount lifetime. A new child waits for
its first visible insertion before publishing its refs. Restore focus to a surviving
control when focus would otherwise stay on the document body. Portals follow
their enclosing boundaries. Removing the boundary disposes both the retained
body and any visible fallback.

## Which helpers earn their place?

Use `effect` by default. Both kinds of effect run immediately on creation.
An `immediateEffect` also reruns during the write. Odoo's mail composer
sets a flag around an editor-originated write so the editor can ignore its
own changes. A batched reader sees the flag after it has been reset. A
computed value alone cannot deliver an imperative update during the write.
The [editor test](packages/owl-core/tests/immediate_effect.test.ts) captures
the distinction. The two schedules share tracking, cleanup and error handling
with render effects. All three queues finish their work before surfacing the
first failure.

Keep the following conveniences outside the list of reactive primitives.

- `useOnChange` combines computed tuple equality, an effect and an untracked
  callback. If the callback writes an input, reading the tuple again ensures
  future changes can notify the effect. `useListener` adds event handling
  and cleanup, including the rule that opening a menu cannot immediately
  close it with the same event.
- `batched` coalesces direct calls such as requests queued by a service.
  These calls need no signal or long-lived subscriber.
- `Resource` accepts repeated values in sequence order. `Registry` provides
  unique keys, lookup and replacement. Both support `.use()` for an entry
  owned by the current scope or effect run. Cleanup removes exactly that
  registration, even when two owners supply the same value.
- `static scoped` lets a shared ORM guard a request with the lifetime of
  its consumer. The provider can outlive that consumer. Use
  `scope.isDestroyed()` to check lifetime. Only the renderer tracks whether
  a component has been mounted. App and provider scopes have no DOM state.
- `proxy` serves existing mutable object graphs. Collection signals share
  its tracking code and wrap only the collection itself.

### Reading a collection

A shallow collection and a deep proxy of the same raw collection share
subscriptions. Inserting a plain object into `signal.Array` preserves its
identity. A deep view wraps the object on read.

- `has(k)` follows presence. `get(k)` follows the value. Inserting an
  absent key with value `undefined` changes only presence. Replacing an
  existing value changes only the value when it differs by `Object.is`.
- `size` and `keys()` follow additions and removals. Iterating map values
  or entries, including `forEach`, subscribes once to the whole map, even
  if the loop exits early. Use `get(k)` to track a single value.
- Object keys are weakly held by the tracking index, including on misses.
  `set`, `add` and the collection argument of `forEach` preserve the
  reactive wrapper so later writes remain observable.

## Implementation order

Use small commits with tests. After each step, review what became simpler and
what can now be deleted.

1. **Ownership in `owl-core`.** Test standalone computed values, nested cleanup,
   disposal during a queued update, failed initialization and pure getters.
2. **Async reactivity without a DOM.** Test the chain above, cancellation,
   rejection and recovery, switching branches, and A → B → A with B resolving last.
3. **Instances and views.** Mount two views of one instance, remove either,
   shadow the provider, move a keyed row and throw during `setup()`. Verify
   instance identity, initialization count and cleanup count.
4. **Rendering and consistency.** Reveal a synchronous title and a slow child
   together. Swapping their XML order must not change what becomes visible
   while waiting. Test actions on retained records, focus, refs and portals.
5. **Cost.** Compare source and compressed size, heap retention, creation,
   localized edits, prop updates across many children and teardown. Keep the
   [list benchmark](tools/benchmark/README.md). Add a form and a table of
   child components. The render queue now groups effects by depth. Check that
   updating a shared prop scales with the number of children and preserves
   [execution order](packages/owl-core/tests/render_effects.test.ts).

Treat legacy tests as evidence about useful guarantees. Preserve behavior
that matters to applications and replace assertions tied to fibers or frame
counts. Delete superseded machinery as each replacement proves itself.
